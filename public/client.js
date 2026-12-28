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
const FACE = { skip: '⊘', rev: '⇄', wild: '★' };
const VALUE_NAME = { skip: 'Skip', rev: 'Reverse', '+2': '+2' };
const PIPS = { // [left %, top %] of each suit symbol
  2: [[50,8],[50,92]],
  3: [[50,8],[50,50],[50,92]],
  4: [[10,8],[90,8],[10,92],[90,92]],
  5: [[10,8],[90,8],[50,50],[10,92],[90,92]],
  6: [[10,8],[90,8],[10,50],[90,50],[10,92],[90,92]],
  7: [[10,8],[90,8],[50,29],[10,50],[90,50],[10,92],[90,92]],
  8: [[10,8],[90,8],[50,29],[10,50],[90,50],[50,71],[10,92],[90,92]],
  9: [[10,8],[90,8],[10,36],[90,36],[50,50],[10,64],[90,64],[10,92],[90,92]],
  10: [[10,8],[90,8],[50,22],[10,36],[90,36],[10,64],[90,64],[50,78],[10,92],[90,92]],
};
const CROWN = { J: '♞', Q: '♛', K: '♚' };

const TITLES = { uno: 'Uno', bluff: 'Bluff', liars: "Liar's Table" };
const RULES = {
  liars: [
    'Everyone gets 5 cards. The deck has only Aces, Kings, Queens and Jokers.',
    'Each round names a table card, say Kings. On your turn put down 1 to 3 cards face down, claiming they are all Kings.',
    'The next player either plays their own cards or calls "Liar!". Only they can call.',
    'Jokers count as the table card.',
    'Whoever loses the call faces the toy gun. It has 6 chambers and 1 is loaded, so each survival makes the next shot riskier.',
    'Hit and you are out. A new round is dealt. The last player standing wins.',
    'If you are the only one left with cards, you have to call.',
  ],
  uno: [
    'Everyone gets 7 cards. Match the colour or the number/symbol on top.',
    'Nothing to play? Tap the deck and draw 1 card. If it fits, play it or keep it. If not, your turn passes.',
    'Same number cards can go down together, in any colours. The last one you tap ends on top.',
    'Jump-in: if you hold the exact same card as the top one (colour and value), play it even out of turn. Wilds cannot jump in.',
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

// A corner index, top left and (upside down) bottom right.
function corner(where, top, bottom) {
  const e = el('small', where);
  e.append(el('span', '', top), el('span', '', bottom));
  return e;
}
function cardEl(c) {
  if (!c) return el('div', 'card back');
  if (c.v !== undefined) {
    const e = el('div', `card uno ${c.c}`);
    const face = FACE[c.v] || c.v;
    const centre = el('div', 'medal' + (face.length > 1 ? ' two' : ''));
    centre.append(el('b', '', face));
    e.append(corner('tl', face, MARK[c.c]), centre, corner('br', face, MARK[c.c]));
    e.setAttribute('aria-label', `${COLOR_NAME[c.c] || ''} ${c.v}`);
    return e;
  }
  const joker = c.r === 'JK';
  const red = c.s === 'H' || c.s === 'D';
  const e = el('div', 'card french' + (joker ? ' joker' : red ? ' red' : ''));
  const suit = joker ? '★' : SUIT[c.s];
  const mid = el('div', 'mid');
  if (joker) mid.append(el('b', 'ace', '★'), el('em', '', 'Joker'));
  else if (c.r === 'A') mid.append(el('b', 'ace', suit));
  else if (CROWN[c.r]) {
    mid.classList.add('court');
    mid.append(el('b', '', CROWN[c.r]), el('em', '', suit));
  } else {
    for (const [x, y] of PIPS[c.r]) {
      const pip = el('i', y > 50 ? 'flipped' : '', suit);
      pip.style.left = x + '%';
      pip.style.top = y + '%';
      mid.append(pip);
    }
  }
  const rank = joker ? '★' : c.r;
  e.append(corner('tl', rank, joker ? '' : suit), mid, corner('br', rank, joker ? '' : suit));
  e.setAttribute('aria-label', joker ? 'Joker' : `${c.r} ${suit}`);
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
  openDialog(TITLES[type] + ' rules', (d) => {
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
  const wasMine = !!(prev && prev.game && prev.game.turn === prev.you);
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
  const loud = next.fx.some((f) => ['special', 'reveal', 'liarReveal', 'win', 'deal'].includes(f.t));
  if (g.turn === next.you && !wasMine && !g.winner && !loud) splash('Your turn!', '#ffc83d', 250);
});

/* ---------- lobby ---------- */
let shownCode = '';
let seated = new Set();
function renderLobby() {
  const r = state.room;
  const host = r.host === state.you;
  if (shownCode !== r.code) {
    shownCode = r.code;
    seated = new Set();
    const box = $('#roomCode');
    box.setAttribute('aria-label', r.code);
    box.replaceChildren(...[...r.code].map((letter, i) => {
      const tile = el('span', 'tile', letter);
      tile.style.animationDelay = i * 0.12 + 's';
      return tile;
    }));
  }
  // Five seats: filled ones bounce in, empty ones wait for friends.
  $('#playerList').replaceChildren(...Array.from({ length: 5 }, (_, i) => {
    const p = r.players[i];
    if (!p) {
      const empty = el('li', 'empty');
      empty.append(el('div', 'avatar', '+'), el('span', 'who', 'Open'));
      return empty;
    }
    const li = el('li', (seated.has(p.id) ? '' : 'new ') + (p.connected ? '' : 'away'));
    seated.add(p.id);
    li.dataset.pid = p.id;
    const note = [p.id === state.you && 'you', p.id === r.host && 'host', p.wins && `${p.wins} won`, !p.connected && 'offline'].filter(Boolean);
    li.append(el('div', `avatar c${i}`, p.name.charAt(0).toUpperCase()), el('span', 'who', p.name), el('span', 'note', note.join(', ')));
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

/* ---------- turn messages ---------- */
function say(head, sub = '', color) {
  const box = $('#status');
  const key = head + '|' + sub + '|' + (color || '');
  if (box.dataset.key === key) return;
  const newHead = box.dataset.head !== head;
  box.dataset.key = key;
  box.dataset.head = head;
  const line = el('p', 'sub');
  if (color) {
    const chip = el('span', 'chip ' + color, `${MARK[color]} ${COLOR_NAME[color]}`);
    line.append(chip);
  }
  line.append(el('span', '', sub));
  box.replaceChildren(el('p', 'head', head), line);
  $('#table').classList.toggle('over', !!state.game.winner);
  box.classList.toggle('mine', !!state.game && state.game.turn === state.you && !state.game.winner);
  if (newHead && !reduced) box.animate([{ transform: 'translateY(10px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'ease-out' });
}

/* ---------- table ---------- */
function renderTable(before) {
  const g = state.game;
  const uno = g.kind === 'uno';
  $('#gameTitle').textContent = TITLES[g.kind];
  $('#endBtn').hidden = state.room.host !== state.you;

  // Opponents, listed in turn order starting after you.
  const mine = g.order.indexOf(state.you);
  const others = g.order.map((_, i) => g.order[(mine + 1 + i) % g.order.length]).filter((id) => id !== state.you);
  $('#seats').replaceChildren(...others.map((id) => {
    const p = state.room.players.find((x) => x.id === id);
    const seat = el('div', 'seat' + (g.turn === id && !g.winner ? ' turn' : '') + (p && !p.connected ? ' away' : ''));
    seat.dataset.pid = id;
    const stack = el('div', 'stack');
    const shown = Math.min(g.counts[id], 7);
    for (let i = 0; i < shown; i++) {
      const back = el('div', 'card back');
      back.style.transform = `rotate(${(i - (shown - 1) / 2) * 7}deg)`;
      stack.append(back);
    }
    const uno1 = uno && g.declared.includes(id) && g.counts[id] === 1;
    const avatar = el('div', `avatar c${g.order.indexOf(id)}`, nameOf(id).charAt(0).toUpperCase());
    avatar.append(el('span', 'badge', g.counts[id]));
    seat.append(avatar, el('div', 'name', nameOf(id)), stack,
      el('div', 'count', p && !p.connected ? 'Offline' : uno1 ? 'Uno!' : ''));
    if (uno && g.catchable.includes(id)) seat.append(button('Catch!', 'danger small', () => move({ type: 'catch', target: id })));
    return seat;
  }));

  renderCenter();
  renderHand(before);
  renderControls();
}

const tilt = (i) => ((i * 47) % 31) - 15; // steady "random" angle for piled cards

function renderCenter() {
  const g = state.game;
  const uno = g.kind === 'uno';
  const pile = $('#pile');
  const deck = $('#deck');
  deck.hidden = !uno;
  const ring = $('#ring');
  ring.hidden = !uno || g.order.length < 3;
  ring.classList.toggle('back', uno && g.dir === -1);
  $('#arena').style.setProperty('--glow', uno ? HEX[g.color] : '#ffc83d');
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
  else if (g.kind === 'liars') {
    if (selected.length >= 3) return toast('You can put down 3 cards at most.');
    selected.push(id);
  }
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
  const myTurn = g.turn === state.you;
  const out = [];

  if (g.winner) {
    say(g.winner === state.you ? 'You win! 🏆' : `${nameOf(g.winner)} wins! 🏆`, 'Good game.');
    if (state.room.host === state.you) {
      out.push(button('Play again', 'primary', () => socket.emit('start', {}, (r) => r.error && toast(r.error))));
      out.push(button('Change game', '', () => socket.emit('lobby')));
    } else out.push(el('span', 'muted', 'The host can start another game.'));
  } else if (g.kind === 'uno') {
    const symbol = g.top.c === 'w' ? '' : ` or any ${VALUE_NAME[g.top.v] || g.top.v}`;
    if (myTurn) {
      say('Your turn!', g.canDraw ? 'Nothing fits. Tap the deck to draw 1.' : g.canKeep ? 'The card you drew fits. Play it or keep it.' : `Play this colour${symbol}`, g.color);
    } else if (g.playable.length) {
      say('Jump in!', 'You hold the exact same card.', g.color);
    } else {
      say(`${nameOf(g.turn)} is thinking…`, 'is the colour to match', g.color);
    }
    const jump = !myTurn && g.playable.length > 0;
    const play = button(jump ? 'Jump in' : selected.length > 1 ? `Play ${selected.length} cards` : 'Play card', 'primary', playUno);
    play.disabled = !selected.length || (!myTurn && !jump);
    out.push(play);
    if (g.canKeep) out.push(button('Keep it', '', () => move({ type: 'keep' })));
    const n = g.hand.length;
    if (!g.declared.includes(state.you) && (n === 1 || (myTurn && n <= 4))) out.push(button('Uno!', 'danger', () => move({ type: 'uno' })));
  } else if (g.kind === 'liars') {
    liarsControls(out);
  } else {
    const now = Date.now();
    const locked = now < lockUntil;
    const what = g.last && `${g.last.n} ${g.last.n === 1 ? single(g.rank) : plural(g.rank)}`;
    const claim = g.last && `${who(g.last.pid)} put down ${what}.`;
    if (winAt) {
      say('Last cards!', `${claim} ${Math.max(0, Math.ceil((winAt - now) / 1000))}s left to call Bluff.`);
    } else if (myTurn) {
      if (!g.rank) say('You start the round', 'Pick cards, then say what they are.');
      else say(`Your turn: play ${plural(g.rank)}`, claim ? `${claim} Play yours or pass.` : 'Play yours or pass.');
    } else if (claim && g.last.pid !== state.you) {
      say(`${nameOf(g.last.pid)} claims ${what}`, `Believe it? ${nameOf(g.turn)} is next.`);
    } else {
      say(`${nameOf(g.turn)} is thinking…`, claim || 'A new round is starting.');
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
setInterval(() => { if (state && state.game && state.game.kind !== 'uno') renderControls(); }, 200);

/* ---------- animations ---------- */
// Two halves of the deck split apart and weave back together.
function riffle(at) {
  if (reduced) return;
  const c = centre(at);
  for (let i = 0; i < 10; i++) {
    const node = cardEl(null);
    $('#fx').append(node);
    const x = c.x - node.offsetWidth / 2;
    const y = c.y - node.offsetHeight / 2;
    const side = i % 2 ? 1 : -1;
    node.animate([
      { transform: `translate(${x}px, ${y}px)` },
      { transform: `translate(${x + side * 62}px, ${y - i * 2}px) rotate(${side * 16}deg)`, offset: .45 },
      { transform: `translate(${x}px, ${y - i * 2}px)` },
    ], { duration: 620, delay: i * 14, easing: 'ease-in-out', fill: 'both' }).onfinish = () => node.remove();
  }
}

// Big words in the middle of the table for important moments.
function splash(text, color = '#ffc83d', delay = 0) {
  if (reduced) return;
  document.querySelectorAll('.splash').forEach((old) => old.remove()); // one message at a time
  const e = el('div', 'splash', text);
  e.style.setProperty('--c', color);
  $('#fx').append(e);
  e.animate([
    { transform: 'translate(-50%, -50%) scale(.2) rotate(-14deg)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(1.15) rotate(3deg)', opacity: 1, offset: .25 },
    { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1, offset: .75 },
    { transform: 'translate(-50%, -90%) scale(.9)', opacity: 0 },
  ], { duration: 1200, delay, fill: 'both', easing: 'ease-out' }).onfinish = () => e.remove();
}

// A coloured ring that spreads out when a card lands.
function ripple(at, color, delay) {
  if (reduced) return;
  const e = el('div', 'ripple');
  const c = centre(at);
  Object.assign(e.style, { left: c.x + 'px', top: c.y + 'px', borderColor: color });
  $('#fx').append(e);
  e.animate([{ transform: 'translate(-50%, -50%) scale(.4)', opacity: 1 }, { transform: 'translate(-50%, -50%) scale(2.4)', opacity: 0 }],
    { duration: 600, delay, fill: 'both', easing: 'ease-out' }).onfinish = () => e.remove();
}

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
      riffle(centreRect);
      wait = 650;
      [...$('#hand').children].forEach((e, i) => arrive(e, centreRect, wait + i * Math.min(90, 1200 / g.hand.length)));
      g.order.filter((p) => p !== state.you).forEach((p, j) => {
        for (let i = 0; i < 5; i++) fly(null, centreRect, rectOf(p), { delay: wait + i * 110 + j * 40, scale: .35, spin: 360 });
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
      ripple(centreRect, HEX[g.color], wait);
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
    if (f.t === 'special') {
      const name = f.target === state.you ? 'You' : f.target && nameOf(f.target);
      const text = {
        skip: `⊘ ${name} skipped`,
        rev: '⇄ Reverse!',
        '+2': `+2 for ${name === 'You' ? 'you' : name}`,
        '+4': `+4 for ${name === 'You' ? 'you' : name}`,
        wild: `★ ${COLOR_NAME[f.color]}!`,
      }[f.v];
      splash(text, HEX[g.color], wait);
    }
    if (f.t === 'say') bubble(f.pid, f.text);
    if (f.t === 'clear') {
      const off = { left: innerWidth + 100, top: centreRect.top, width: 0, height: 0 };
      for (let i = 0; i < Math.min(f.n, 8); i++) fly(null, centreRect, off, { delay: i * 60, spin: 540 });
      toast('Everyone passed. The pile is set aside.');
    }
    if (f.t === 'reveal') showReveal(f, fx);
    if (f.t === 'win') {
      const after = showTime(fx) || wait + 300;
      [0, 1500, 3000].forEach((t) => setTimeout(confetti, after + t));
    }
  }
}

// Keep in step with revealMs() in games/bluff.js.
const revealMs = (n) => 3200 + Math.min(n * 500, 3000);

function showReveal(f, fx) {
  const box = $('#reveal');
  const n = f.cards.length;
  const gap = Math.min(0.5, 3 / n);       // seconds between cards
  const stampAt = 1.2 + gap * n;
  const cards = el('div', 'flips');
  f.cards.forEach((c, i) => {
    const flip = el('div', 'flip');
    flip.style.animationDelay = `${1 + i * gap}s`;
    flip.append(cardEl(c), cardEl(null));
    cards.append(flip);
  });
  const loser = f.loser === state.you ? 'You take' : `${nameOf(f.loser)} takes`;
  const take = fx.find((x) => x.t === 'take');
  const stamp = el('div', 'verdict ' + (f.truthful ? 'honest' : 'liar'), f.truthful ? 'HONEST!' : 'LIAR!');
  const result = el('p', 'result', `${loser} ${take.n} card${take.n === 1 ? '' : 's'}.`);
  stamp.style.animationDelay = result.style.animationDelay = `${stampAt}s`;
  box.replaceChildren(
    el('h2', '', `${who(f.caller)} called Bluff on ${f.accused === state.you ? 'you' : nameOf(f.accused)}`),
    el('p', 'claimLine', `Claimed: ${n} ${n === 1 ? single(f.rank) : plural(f.rank)}`),
    cards, stamp, result,
  );
  box.hidden = false;
  clearTimeout(showReveal.timer);
  showReveal.timer = setTimeout(() => {
    box.hidden = true;
    for (let i = 0; i < Math.min(take.n, 10); i++) fly(null, $('#pile').getBoundingClientRect(), rectOf(take.to), { delay: i * 80, spin: 200, scale: .5 });
  }, revealMs(n) - 100);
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
