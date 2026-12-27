const socket = io();
const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let state = null;
let selected = [];      // ids of picked cards, in the order they were tapped
let lockUntil = 0;
let winAt = 0;

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const COLOR_NAME = { r: 'Red', y: 'Yellow', g: 'Green', b: 'Blue' };
const HEX = { r: '#e5383b', y: '#f4ac00', g: '#169b62', b: '#1c6fe0' };
const MARK = { r: '▲', y: '●', g: '■', b: '◆', w: '' }; // shapes help if colours are hard to tell apart
const FACE = { skip: '⊘', rev: '⇄', wild: '✦' };

const RULES = {
  uno: [
    'Everyone gets 7 cards. Match the colour or the number/symbol on top.',
    'Nothing to play? Tap the deck. You draw until you get a card that works.',
    'Same number cards can go down together, in any colours. The last one you tap ends on top.',
    'Jump-in: if you hold the exact same card as the top one (colour and value), play it even out of turn. Wilds cannot jump in.',
    '7: swap hands with a player you pick. 0: everyone passes their hand on in the direction of play.',
    '+2 and +4: the next player draws and misses a turn. No stacking.',
    'Press Uno! when you are down to one card. If someone catches you first, draw 2. The catch closes a few seconds later, once another player moves.',
    'Your last card must be a number. You cannot finish on an action or wild card.',
  ],
  bluff: [
    'All cards are dealt. There are 2 Jokers per deck.',
    'The player starting a round names a card (say, Kings) and puts some face down. They may be lying.',
    'Everyone after them must claim the same card, or pass.',
    'Anyone can call Bluff on the last cards played, until someone else plays.',
    'A Joker counts as whatever card was claimed.',
    'Caught lying: the liar takes the whole pile. Wrong call: the caller takes it. Whoever was right starts next.',
    'If everyone else passes, the pile is set aside and the last player to put cards down starts a new round.',
    'First to run out wins. Your final cards can still be challenged for 8 seconds.',
  ],
};

/* ---------- helpers ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(text, cls, onClick) {
  const b = el('button', 'btn ' + (cls || ''), text);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}
const store = {
  get() { try { return JSON.parse(sessionStorage.getItem('cardnight')); } catch { return null; } },
  set(v) { try { sessionStorage.setItem('cardnight', JSON.stringify(v)); } catch {} },
};
const nameOf = (id) => (state.room.players.find((p) => p.id === id) || {}).name || 'Player';
const who = (id) => (id === state.you ? 'You' : nameOf(id));
const RANK_NAME = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King' };
const single = (rank) => RANK_NAME[rank] || rank;
const plural = (rank) => (rank === '6' ? '6es' : single(rank) + 's');

function cardEl(c) {
  if (!c) return el('div', 'card back');
  if (c.v !== undefined) {
    const e = el('div', 'card uno ' + c.c);
    const face = FACE[c.v] || c.v;
    e.append(el('small', '', face + '\n' + MARK[c.c]), el('b', '', face));
    e.firstChild.style.whiteSpace = 'pre';
    e.setAttribute('aria-label', `${COLOR_NAME[c.c] || ''} ${c.v}`);
    return e;
  }
  const joker = c.r === 'JK';
  const e = el('div', 'card french' + (joker ? ' joker' : c.s === 'H' || c.s === 'D' ? ' red' : ''));
  e.append(el('b', '', joker ? '★' : c.r), el('i', '', joker ? 'Joker' : SUIT[c.s]));
  if (joker) e.lastChild.style.fontSize = '.75rem';
  e.setAttribute('aria-label', joker ? 'Joker' : `${c.r} ${SUIT[c.s]}`);
  return e;
}

/* ---------- dialogs ---------- */
const dialog = $('#dialog');
function openDialog(title, build, kind = '') {
  dialog.replaceChildren(el('h3', '', title));
  build(dialog);
  dialog.dataset.kind = kind;
  if (!dialog.open) dialog.showModal();
}
const closeDialog = () => { if (dialog.open) dialog.close(); dialog.dataset.kind = ''; };
function showRules() {
  const type = state.room.type;
  openDialog(type === 'uno' ? 'Uno rules' : 'Bluff rules', (d) => {
    const ul = el('ul');
    RULES[type].forEach((r) => ul.append(el('li', '', r)));
    d.append(ul, button('Got it', 'primary', closeDialog));
  }, 'rules');
}
function choose(title, options, kind) {
  openDialog(title, (d) => {
    const grid = el('div', 'grid');
    options.forEach((o) => grid.append(button(o.label, o.cls, () => { closeDialog(); o.pick(); })));
    d.append(grid, button('Cancel', 'small', closeDialog));
  }, kind);
}

/* ---------- server ---------- */
function move(m) {
  socket.emit('move', m, (res) => { if (res.error) toast(res.error); });
}
function enter(event, data) {
  socket.emit(event, data, (res) => {
    if (res.error) return toast(res.error);
    store.set({ code: res.code, token: res.token });
    history.replaceState(null, '', '?room=' + res.code);
  });
}
socket.on('connect', () => {
  const saved = store.get();
  if (!saved) return;
  socket.emit('rejoin', saved, (res) => {
    if (res.error) { store.set(null); goHome(); toast('That room has closed. Create a new one.'); }
  });
});
socket.on('disconnect', () => toast('Connection lost. Reconnecting…'));

function goHome() {
  state = null;
  selected = [];
  closeDialog();
  $('#home').hidden = false;
  $('#lobby').hidden = $('#table').hidden = $('#reveal').hidden = true;
  history.replaceState(null, '', location.pathname);
}

socket.on('sync', (next) => {
  const before = snapshot();
  const prev = state;
  state = next;
  const g = next.game;

  $('#home').hidden = true;
  $('#lobby').hidden = !!g;
  $('#table').hidden = !g;
  if (!g) {
    selected = [];
    $('#reveal').hidden = true;
    $('#hand').replaceChildren();
    $('#pile').replaceChildren();
    if (prev && prev.game) closeDialog();
    return renderLobby();
  }
  if (next.fx.some((f) => f.t === 'deal')) {
    selected = [];
    $('#hand').replaceChildren();
    $('#pile').replaceChildren();
    $('#reveal').hidden = true;
    closeDialog();
  }
  selected = selected.filter((id) => g.hand.some((c) => c.id === id));
  lockUntil = Date.now() + (g.lockMs || 0);
  winAt = g.winMs ? Date.now() + g.winMs : 0;
  if (g.winner && dialog.dataset.kind !== 'win') closeDialog();

  renderTable(before);
  animate(next.fx, before);
});

/* ---------- lobby ---------- */
function renderLobby() {
  const r = state.room;
  const host = r.host === state.you;
  $('#roomCode').textContent = r.code;
  $('#playerList').replaceChildren(...r.players.map((p) => {
    const li = el('li', '', '');
    const note = [p.id === r.host && 'host', p.wins && `${p.wins} won`, !p.connected && 'offline'].filter(Boolean);
    li.append(el('span', '', p.id === state.you ? p.name + ' (you)' : p.name), el('span', '', note.join(', ')));
    return li;
  }));
  document.querySelectorAll('.game').forEach((b) => {
    b.setAttribute('aria-checked', b.dataset.type === r.type);
    b.disabled = !host;
  });
  $('#deckRow').hidden = r.type !== 'bluff';
  $('#decks').value = r.decks;
  $('#decks').disabled = !host;
  $('#startBtn').hidden = !host;
  $('#startBtn').disabled = r.players.filter((p) => p.connected).length < 2;
  $('#startBtn').textContent = $('#startBtn').disabled ? 'Waiting for a friend' : 'Start game';
  $('#waitText').hidden = host;
}

/* ---------- table ---------- */
function renderTable(before) {
  const g = state.game;
  const uno = g.kind === 'uno';
  $('#gameTitle').textContent = uno ? 'Uno' : 'Bluff';
  $('#endBtn').hidden = state.room.host !== state.you;

  // Opponents, listed in turn order starting after you.
  const mine = g.order.indexOf(state.you);
  const others = g.order.map((_, i) => g.order[(mine + 1 + i) % g.order.length]).filter((id) => id !== state.you);
  $('#seats').replaceChildren(...others.map((id) => {
    const p = state.room.players.find((x) => x.id === id);
    const seat = el('div', 'seat' + (g.turn === id && !g.winner ? ' turn' : '') + (p && !p.connected ? ' away' : ''));
    seat.dataset.pid = id;
    const stack = el('div', 'stack');
    for (let i = 0; i < Math.min(g.counts[id], 8); i++) stack.append(el('div', 'card back'));
    const uno1 = uno && g.declared.includes(id) && g.counts[id] === 1;
    seat.append(el('div', 'name', nameOf(id)), stack,
      el('div', 'count', p && !p.connected ? 'offline' : `${g.counts[id]} card${g.counts[id] === 1 ? '' : 's'}${uno1 ? ', Uno!' : ''}`));
    if (uno && g.catchable.includes(id)) seat.append(button('Catch!', 'danger small', () => move({ type: 'catch', target: id })));
    return seat;
  }));

  renderCenter();
  renderHand(before);
  renderControls();

  if (uno && g.pendingSwap === state.you && dialog.dataset.kind !== 'swap') {
    openDialog('Swap hands with…', (d) => {
      const grid = el('div', 'grid');
      others.forEach((id) => grid.append(button(`${nameOf(id)} (${g.counts[id]} cards)`, '', () => {
        closeDialog();
        move({ type: 'swap', target: id });
      })));
      d.append(grid);
    }, 'swap');
  }
}

const tilt = (i) => ((i * 47) % 31) - 15; // steady "random" angle for piled cards

function renderCenter() {
  const g = state.game;
  const uno = g.kind === 'uno';
  const pile = $('#pile');
  const deck = $('#deck');
  deck.hidden = !uno;
  pile.classList.toggle('glow', uno);
  if (uno) {
    pile.style.setProperty('--glow', HEX[g.color]);
    deck.lastElementChild.textContent = g.canDraw ? 'Tap to draw' : `${g.deckSize} left`;
    deck.disabled = !g.canDraw;
    deck.classList.toggle('ready', g.canDraw);
    pile.replaceChildren(...[...g.under, g.top].map((c, i, all) => {
      const e = cardEl(c);
      e.dataset.id = c.id;
      e.style.transform = i === all.length - 1 ? 'rotate(2deg)' : `rotate(${tilt(Number(c.id.slice(1)))}deg)`;
      return e;
    }));
  } else {
    pile.replaceChildren(...Array.from({ length: Math.min(g.pileSize, 14) }, (_, i) => {
      const e = cardEl(null);
      e.style.transform = `rotate(${tilt(i)}deg) translate(${tilt(i + 3) / 3}px, ${-i}px)`;
      return e;
    }));
  }
}

const unoValue = (v) => ['0','1','2','3','4','5','6','7','8','9','skip','rev','+2','wild','+4'].indexOf(v);
const rankValue = (r) => ['A','2','3','4','5','6','7','8','9','10','J','Q','K','JK'].indexOf(r);
const sorted = (hand) => [...hand].sort((a, b) =>
  a.v !== undefined
    ? 'rygbw'.indexOf(a.c) - 'rygbw'.indexOf(b.c) || unoValue(a.v) - unoValue(b.v)
    : rankValue(a.r) - rankValue(b.r));

function renderHand() {
  const g = state.game;
  const box = $('#hand');
  const old = new Map([...box.children].map((e) => [e.dataset.id, e]));
  const cards = sorted(g.hand);
  box.replaceChildren(...cards.map((c) => {
    let e = old.get(c.id);
    if (!e) {
      e = cardEl(c);
      e.dataset.id = c.id;
      e.tabIndex = 0;
      e.setAttribute('role', 'button');
      e.onclick = () => toggle(c.id);
      e.onkeydown = (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); toggle(c.id); } };
    }
    return e;
  }));
  fitHand();
  markHand();
}

// Overlap the cards just enough to fit; very big hands scroll sideways.
function fitHand() {
  const box = $('#hand');
  const n = box.children.length;
  // Big Bluff hands wrap into rows so every card stays readable.
  const wrap = state && state.game && state.game.kind === 'bluff' && n > 9;
  box.classList.toggle('wrap', wrap);
  if (wrap || n < 2) { box.style.removeProperty('--overlap'); return; }
  const w = box.children[0].offsetWidth;
  const space = box.clientWidth - 16;
  const overlap = Math.min(6, (space - n * w) / (n - 1));
  box.style.setProperty('--overlap', Math.max(overlap, 26 - w) + 'px');
}
addEventListener('resize', fitHand);

function markHand() {
  const g = state.game;
  for (const e of $('#hand').children) {
    const id = e.dataset.id;
    e.classList.toggle('sel', selected.includes(id));
    e.setAttribute('aria-pressed', selected.includes(id));
    e.classList.toggle('dim', g.kind === 'uno' && !g.playable.includes(id) && (g.turn === state.you || g.playable.length > 0));
  }
}

function toggle(id) {
  const g = state.game;
  if (g.winner) return;
  if (selected.includes(id)) selected = selected.filter((x) => x !== id);
  else if (g.kind === 'bluff') selected.push(id);
  else {
    const card = g.hand.find((c) => c.id === id);
    const first = g.hand.find((c) => c.id === selected[0]);
    const stackable = first && /^\d$/.test(card.v) && card.v === first.v;
    selected = stackable ? [...selected, id] : [id];
  }
  markHand();
  renderControls();
}

function playUno() {
  const g = state.game;
  // The first card down has to match the pile, so move a matching one to the front.
  const lead = selected.find((id) => g.playable.includes(id));
  const ids = lead ? [lead, ...selected.filter((id) => id !== lead)] : [...selected];
  const top = g.hand.find((c) => c.id === ids[ids.length - 1]);
  const send = (color) => move({ type: 'play', ids, color });
  if (top.c !== 'w') return send();
  choose('Pick a colour', Object.keys(COLOR_NAME).map((c) => ({
    label: COLOR_NAME[c], cls: 'swatch ' + c, pick: () => send(c),
  })), 'color');
}

function playBluff() {
  const g = state.game;
  const ids = [...selected];
  if (g.rank) return move({ type: 'play', ids });
  choose(`You are putting down ${ids.length}. Claim they are…`, g.ranks.map((r) => ({
    label: plural(r), pick: () => move({ type: 'play', ids, rank: r }),
  })), 'rank');
}

function renderControls() {
  if (!state || !state.game) return;
  const g = state.game;
  const box = $('#actions');
  const status = $('#status');
  const myTurn = g.turn === state.you;
  const out = [];

  if (g.winner) {
    status.textContent = `${who(g.winner)} won the game!`;
    if (state.room.host === state.you) {
      out.push(button('Play again', 'primary', () => socket.emit('start', {}, (r) => r.error && toast(r.error))));
      out.push(button('Change game', '', () => socket.emit('lobby')));
    } else out.push(el('span', 'muted', 'The host can start another game.'));
  } else if (g.kind === 'uno') {
    if (g.pendingSwap) status.textContent = g.pendingSwap === state.you ? 'Pick who to swap with.' : `${nameOf(g.pendingSwap)} is picking who to swap with.`;
    else {
      const turn = myTurn ? 'Your turn' : `${nameOf(g.turn)}'s turn`;
      status.textContent = `${turn}. Colour is ${COLOR_NAME[g.color].toLowerCase()}${g.order.length > 2 ? (g.dir === 1 ? ', going clockwise ↻' : ', going anticlockwise ↺') : ''}`;
    }
    const jump = !myTurn && g.playable.length > 0;
    const play = button(jump ? 'Jump in' : selected.length > 1 ? `Play ${selected.length} cards` : 'Play card', 'primary', playUno);
    play.disabled = !selected.length || !!g.pendingSwap || (!myTurn && !jump);
    out.push(play);
    const n = g.hand.length;
    if (!g.declared.includes(state.you) && (n === 1 || (myTurn && n <= 4))) out.push(button('Uno!', 'danger', () => move({ type: 'uno' })));
  } else {
    const now = Date.now();
    const locked = now < lockUntil;
    const claim = g.last && `${who(g.last.pid)} put down ${g.last.n} ${g.last.n === 1 ? single(g.rank) : plural(g.rank)}.`;
    if (winAt) status.textContent = `${claim} Those were the last cards! ${Math.max(0, Math.ceil((winAt - now) / 1000))}s to call Bluff.`;
    else {
      const turn = myTurn ? 'Your turn' : `${nameOf(g.turn)}'s turn`;
      status.textContent = `${claim ? claim + ' ' : ''}${turn}${g.rank ? `: ${plural(g.rank)} or pass.` : ': start a new round.'}`;
    }
    if (myTurn && !winAt) {
      const label = !selected.length ? 'Select cards' : g.rank ? `Put down ${selected.length} as ${plural(g.rank)}` : `Put down ${selected.length}`;
      const play = button(label, 'primary', playBluff);
      play.disabled = locked || !selected.length;
      out.push(play);
      if (g.rank) {
        const pass = button('Pass', '', () => move({ type: 'pass' }));
        pass.disabled = locked;
        out.push(pass);
      }
    }
    if (g.last && g.last.pid !== state.you) out.push(button('Bluff!', 'danger', () => move({ type: 'bluff' })));
  }

  // Only rebuild when something changed, so a tap is never lost mid-press.
  const key = out.map((e) => e.textContent + e.disabled).join('|') + selected.join();
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.replaceChildren(...out);
  }
}
setInterval(() => { if (state && state.game && state.game.kind === 'bluff') renderControls(); }, 200);

/* ---------- animations ---------- */
function snapshot() {
  const cards = {};
  for (const e of $('#hand').children) cards[e.dataset.id] = e.getBoundingClientRect();
  return cards;
}
const rectOf = (pid) => {
  const e = pid === state.you ? $('#hand') : document.querySelector(`.seat[data-pid="${pid}"] .stack`);
  return (e || $('#pile')).getBoundingClientRect();
};
const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

// Sends a temporary card from one place on screen to another.
function fly(card, from, to, { delay = 0, spin = 0, ms = 520, scale = 1 } = {}) {
  if (reduced) return;
  const node = cardEl(card);
  $('#fx').append(node);
  const w = node.offsetWidth / 2;
  const h = node.offsetHeight / 2;
  const a = centre(from);
  const b = centre(to);
  node.animate([
    { transform: `translate(${a.x - w}px, ${a.y - h}px) rotate(0deg) scale(.8)` },
    { transform: `translate(${(a.x + b.x) / 2 - w}px, ${(a.y + b.y) / 2 - h - 60}px) rotate(${spin / 2}deg) scale(1.15)`, offset: .5 },
    { transform: `translate(${b.x - w}px, ${b.y - h}px) rotate(${spin}deg) scale(${scale})` },
  ], { duration: ms, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' }).onfinish = () => node.remove();
}

function arrive(node, from, delay) {
  if (reduced) return;
  const to = node.getBoundingClientRect();
  node.animate([
    { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) rotate(-20deg)`, opacity: 0 },
    { opacity: 1, offset: .2 },
    { transform: 'none', opacity: 1 },
  ], { duration: 500, delay, easing: 'cubic-bezier(.2,.8,.3,1.1)', fill: 'backwards' });
}

function bubble(pid, text) {
  const seat = document.querySelector(`.seat[data-pid="${pid}"]`);
  const b = el('div', 'bubble' + (seat ? '' : ' self'), text);
  (seat || $('#table')).append(b);
  setTimeout(() => b.remove(), 1800);
}

function animate(fx, before) {
  const g = state.game;
  const centreRect = $('#pile').getBoundingClientRect();
  const incoming = new Set();

  // Slide cards that stayed in your hand to their new spots.
  if (!reduced) {
    for (const e of $('#hand').children) {
      const was = before[e.dataset.id];
      if (!was) continue;
      const dx = was.left - e.getBoundingClientRect().left;
      if (Math.abs(dx) > 1) e.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
    }
  }

  let wait = 0;
  for (const f of fx) {
    if (f.t === 'deal') {
      [...$('#hand').children].forEach((e, i) => arrive(e, centreRect, i * Math.min(90, 1200 / g.hand.length)));
      g.order.filter((p) => p !== state.you).forEach((p, j) => {
        for (let i = 0; i < 5; i++) fly(null, centreRect, rectOf(p), { delay: i * 110 + j * 40, scale: .35, spin: 360 });
      });
    }
    if (f.t === 'play') {
      const target = $('#pile').lastElementChild;
      f.cards.forEach((c, i) => {
        const from = before[c.id] || rectOf(f.from);
        fly(c, from, centreRect, { delay: i * 130, spin: 360 + tilt(i), scale: 1.15 });
      });
      wait = 520 + (f.cards.length - 1) * 130;
      // Hide the real top card until the flying one lands.
      if (target && !reduced) target.animate([{ opacity: 0 }, { opacity: 0 }], { duration: wait });
    }
    if (f.t === 'claim') {
      for (let i = 0; i < Math.min(f.n, 8); i++) fly(null, rectOf(f.from), centreRect, { delay: i * 100, spin: 180 + tilt(i) });
    }
    if (f.t === 'draw') {
      const from = (g.kind === 'uno' ? $('#deck') : $('#pile')).getBoundingClientRect();
      if (f.to === state.you && f.cards) {
        f.cards.forEach((c, i) => {
          const node = $(`#hand [data-id="${c.id}"]`);
          if (node) { arrive(node, from, wait + i * 160); incoming.add(node); }
        });
        const last = [...incoming].pop();
        if (last) last.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else {
        for (let i = 0; i < Math.min(f.n, 10); i++) fly(null, from, rectOf(f.to), { delay: wait + i * 140, scale: .4 });
      }
      bubble(f.to, f.reason === 'caught' ? '+2, forgot Uno' : `+${f.n}`);
    }
    if (f.t === 'swap') {
      for (let i = 0; i < 4; i++) {
        fly(null, rectOf(f.a), rectOf(f.b), { delay: wait + i * 90, spin: 360, ms: 800, scale: .6 });
        fly(null, rectOf(f.b), rectOf(f.a), { delay: wait + i * 90, spin: -360, ms: 800, scale: .6 });
      }
      toast(`${who(f.a)} swapped hands with ${f.b === state.you ? 'you' : nameOf(f.b)}.`);
    }
    if (f.t === 'rotate') {
      const n = g.order.length;
      g.order.forEach((p, i) => {
        for (let k = 0; k < 3; k++) fly(null, rectOf(p), rectOf(g.order[(i + f.dir + n) % n]), { delay: wait + k * 90, spin: 360, ms: 800, scale: .6 });
      });
      toast('0 played. Everyone passed their hand on.');
    }
    if (f.t === 'say') bubble(f.pid, f.text);
    if (f.t === 'clear') {
      const off = { left: innerWidth + 100, top: centreRect.top, width: 0, height: 0 };
      for (let i = 0; i < Math.min(f.n, 8); i++) fly(null, centreRect, off, { delay: i * 60, spin: 540 });
      toast('Everyone passed. The pile is set aside.');
    }
    if (f.t === 'reveal') showReveal(f, fx);
    if (f.t === 'win') setTimeout(confetti, fx.some((x) => x.t === 'reveal') ? 3600 : wait);
  }
}

function showReveal(f, fx) {
  const box = $('#reveal');
  const cards = el('div', 'flips');
  f.cards.forEach((c, i) => {
    const flip = el('div', 'flip');
    flip.style.animationDelay = `${0.4 + i * Math.min(0.15, 0.6 / f.cards.length)}s`;
    flip.append(cardEl(c), cardEl(null));
    cards.append(flip);
  });
  const loser = f.loser === state.you ? 'You take' : `${nameOf(f.loser)} takes`;
  const take = fx.find((x) => x.t === 'take');
  box.replaceChildren(
    el('h2', '', `${who(f.caller)} called Bluff on ${f.accused === state.you ? 'you' : nameOf(f.accused)}`),
    cards,
    el('div', 'verdict', `${f.truthful ? 'It was true!' : 'It was a bluff!'} ${loser} ${take.n} card${take.n === 1 ? '' : 's'}.`),
  );
  box.hidden = false;
  clearTimeout(showReveal.timer);
  showReveal.timer = setTimeout(() => {
    box.hidden = true;
    for (let i = 0; i < Math.min(take.n, 10); i++) fly(null, $('#pile').getBoundingClientRect(), rectOf(take.to), { delay: i * 80, spin: 200, scale: .5 });
  }, 3200);
}

function confetti() {
  if (reduced) return;
  const colors = [...Object.values(HEX), '#ffc83d', '#fffdf7'];
  for (let i = 0; i < 120; i++) {
    const p = el('div', 'confetti');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = colors[i % colors.length];
    $('#fx').append(p);
    p.animate([
      { transform: 'translate(0, 0) rotate(0)' },
      { transform: `translate(${Math.random() * 200 - 100}px, ${innerHeight + 60}px) rotate(${Math.random() * 1000}deg)` },
    ], { duration: 1800 + Math.random() * 1800, delay: Math.random() * 600, easing: 'ease-in', fill: 'both' }).onfinish = () => p.remove();
  }
}

/* ---------- buttons ---------- */
const myName = () => $('#name').value.trim();
$('#createBtn').onclick = () => enter('create', { name: myName() });
$('#joinForm').onsubmit = (e) => {
  e.preventDefault();
  if ($('#code').value.trim().length !== 4) return toast('Enter the 4-letter room code, or create a room.');
  enter('join', { name: myName(), code: $('#code').value });
};
$('#code').value = new URLSearchParams(location.search).get('room') || '';
$('#copyBtn').onclick = async () => {
  const link = `${location.origin}${location.pathname}?room=${state.room.code}`;
  try { await navigator.clipboard.writeText(link); toast('Invite link copied.'); }
  catch { toast(link); }
};
document.querySelectorAll('.game').forEach((b) => { b.onclick = () => socket.emit('settings', { type: b.dataset.type }); });
$('#decks').onchange = () => socket.emit('settings', { decks: Number($('#decks').value) });
$('#startBtn').onclick = () => socket.emit('start', {}, (r) => r.error && toast(r.error));
$('#deck').onclick = () => move({ type: 'draw' });
$('#endBtn').onclick = () => choose('End this game for everyone?', [{ label: 'End game', cls: 'primary', pick: () => socket.emit('lobby') }], 'end');
document.querySelectorAll('.rulesBtn').forEach((b) => { b.onclick = showRules; });
document.querySelectorAll('.leaveBtn').forEach((b) => {
  b.onclick = () => choose(state.game ? 'Leave? This ends the game for everyone.' : 'Leave this room?', [{
    label: 'Leave', cls: 'primary', pick: () => { socket.emit('leave'); store.set(null); goHome(); },
  }], 'leave');
});
