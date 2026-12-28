// Sound, titles, drama moments, the podium and drag-to-play.

/* ---------- sound (made in the browser, no audio files) ---------- */
let audio = null;
let muted = false;
try { muted = localStorage.getItem('cardnight-muted') === '1'; } catch {}

function tone(freq, start, length, type = 'triangle', volume = 0.14, slideTo) {
  const t = audio.currentTime + start;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + length);
}
function noise(start, length, volume = 0.2, cutoff = 2500) {
  const t = audio.currentTime + start;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  source.buffer = buffer;
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(audio.destination);
  source.start(t);
}
const SOUNDS = {
  card: () => noise(0, 0.09, 0.35, 3500),
  deal: () => { for (let i = 0; i < 12; i++) noise(i * 0.07, 0.05, 0.22, 4000); },
  turn: () => { tone(660, 0, 0.14); tone(990, 0.12, 0.22); },
  pop: () => tone(300, 0, 0.16, 'sine', 0.2, 900),
  uno: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.18, 'square', 0.07)),
  boom: () => { tone(160, 0, 0.5, 'sawtooth', 0.2, 40); noise(0, 0.4, 0.3, 700); },
  splat: () => { noise(0, 0.25, 0.5, 900); tone(220, 0, 0.2, 'sine', 0.2, 60); },
  win: () => [523, 523, 523, 784, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.24, 'square', 0.08)),
};
function sound(name, delay = 0) {
  if (muted || !audio || audio.state !== 'running') return;
  setTimeout(() => SOUNDS[name](), delay);
}
function drumroll(seconds) {
  if (muted || !audio || audio.state !== 'running') return;
  for (let t = 0; t < seconds; t += 0.055) noise(t, 0.05, 0.08 + (t / seconds) * 0.2, 1200);
}
// Browsers only allow sound after the player has touched the page.
const unlock = () => {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audio = audio || new Ctx();
  if (audio.state === 'suspended') audio.resume();
};
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

const muteBtn = $('#muteBtn');
muteBtn.textContent = muted ? '🔇' : '🔊';
muteBtn.onclick = () => {
  muted = !muted;
  muteBtn.textContent = muted ? '🔇' : '🔊';
  try { localStorage.setItem('cardnight-muted', muted ? '1' : '0'); } catch {}
};

/* ---------- titles ---------- */
const titlesOf = (p) => [p.streak >= 2 && '👑', p.lies >= 3 && '🤥'].filter(Boolean).join('');

function dressUp() {
  const players = state.room.players;
  for (const spot of document.querySelectorAll('.seat[data-pid], #playerList li[data-pid]')) {
    const p = players.find((x) => x.id === spot.dataset.pid);
    if (!p) continue;
    const avatar = spot.querySelector('.avatar');
    spot.querySelector('.titles')?.remove();
    const titles = titlesOf(p);
    if (titles) {
      const t = el('span', 'titles', titles);
      t.title = [p.streak >= 2 && `${p.streak} wins in a row`, p.lies >= 3 && 'Pinocchio'].filter(Boolean).join(', ');
      avatar.append(t);
    }
    const g = state.game;
    if (!g || !spot.classList.contains('seat')) continue;
    spot.classList.toggle('onfire', g.kind === 'uno' && g.counts[p.id] === 1 && g.declared.includes(p.id));
    if (p.lies >= 3) spot.querySelector('.count').textContent ||= 'Pinocchio';
  }
}

/* ---------- drama ---------- */
function flash(colour) {
  if (reduced) return;
  const e = el('div', 'flash');
  e.style.background = colour;
  $('#fx').append(e);
  e.animate([{ opacity: 0 }, { opacity: .55, offset: .15 }, { opacity: 0, offset: .4 }, { opacity: .35, offset: .55 }, { opacity: 0 }], { duration: 700, fill: 'both' }).onfinish = () => e.remove();
}
function quake(delay) {
  if (reduced) return;
  const frames = [0, -14, 13, -11, 9, -7, 5, -2, 0].map((x, i) => ({ translate: `${x}px ${i % 2 ? 6 : -4}px` }));
  frames[0] = frames[8] = { translate: '0 0' };
  $('#arena').animate(frames, { duration: 650, delay });
}

/* ---------- winner's podium ---------- */
const podium = $('#podium');
function showPodium() {
  const g = state.game;
  if (!g || !g.winner) return;
  const ranked = g.ranking || [...g.order].sort((a, b) => (a === g.winner ? -1 : b === g.winner ? 1 : g.counts[a] - g.counts[b]));
  const last = ranked[ranked.length - 1];
  const stage = el('div', 'stage');
  // Second place stands on the left, the winner in the middle.
  for (const place of [1, 0, 2]) {
    const pid = ranked[place];
    if (!pid) continue;
    const column = el('div', `step p${place + 1}`);
    const face = el('div', 'face');
    face.append(el('div', `avatar c${g.order.indexOf(pid)}`, nameOf(pid).charAt(0).toUpperCase()));
    if (place === 0) face.append(el('span', 'crown', '👑'));
    if (pid === last) face.append(el('span', 'cloud', '🌧️'));
    column.append(face, el('strong', '', who(pid)), el('div', 'block', String(place + 1)));
    stage.append(column);
  }
  const rest = ranked.slice(3).map((pid) => `${ranked.indexOf(pid) + 1}. ${who(pid)}${pid === last ? ' 🌧️' : ''}`);
  podium.replaceChildren(
    el('h2', '', g.winner === state.you ? 'You win!' : `${nameOf(g.winner)} wins!`),
    stage,
    el('p', 'rest', rest.join('   ')),
    button('Continue', 'primary', () => { podium.hidden = true; }),
  );
  podium.hidden = false;
  sound('win');
  if (reduced) return;
  for (let burst = 0; burst < 6; burst++) {
    const x = 10 + Math.random() * 80;
    const y = 8 + Math.random() * 35;
    const colour = ['#ffc83d', '#ff5a6e', '#6fb1ff', '#52d69a'][burst % 4];
    for (let i = 0; i < 18; i++) {
      const dot = el('div', 'spark');
      Object.assign(dot.style, { left: x + '%', top: y + '%', background: colour });
      $('#fx').append(dot);
      const angle = (i / 18) * Math.PI * 2;
      dot.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${Math.cos(angle) * 90}px, ${Math.sin(angle) * 90 + 30}px) scale(.2)`, opacity: 0 },
      ], { duration: 900, delay: burst * 450, fill: 'both', easing: 'ease-out' }).onfinish = () => dot.remove();
    }
  }
}

/* ---------- react to what happens ---------- */
let wasTurn = false;
let podiumTimer = 0;
socket.on('sync', ({ fx }) => {
  const g = state.game;
  dressUp();
  if (!g || !g.winner) {
    clearTimeout(podiumTimer);
    podium.hidden = true;
  }
  if (!g) { wasTurn = false; return; }

  const reveal = fx.find((f) => f.t === 'reveal');
  const show = showTime(fx); // how long a reveal is on screen
  for (const f of fx) {
    if (f.t === 'deal') sound('deal');
    if (f.t === 'play' || f.t === 'claim') sound('card');
    if (f.t === 'draw' && !show) sound('card', 200);
    if (f.t === 'say' && f.text === 'Uno!') { flash('#e5383b'); sound('uno'); }
    if (f.t === 'say' && f.text === 'Caught you!') sound('boom');
    if (f.t === 'special' && f.v === '+4') { quake(500); sound('boom', 500); }
    if (f.t === 'reveal') {
      const gap = Math.min(0.5, 3 / f.cards.length);
      drumroll(1 + gap * f.cards.length);
      sound(f.truthful ? 'uno' : 'boom', (1.2 + gap * f.cards.length) * 1000);
    }
    if (f.t === 'win') {
      clearTimeout(podiumTimer);
      podiumTimer = setTimeout(showPodium, show || 1200);
    }
  }
  const mine = g.turn === state.you && !g.winner;
  if (mine && !wasTurn) sound('turn', show || 250);
  wasTurn = mine;
});

/* ---------- drag a card up to play it ---------- */
let drag = null;
let swallowClick = false;
const hand = $('#hand');

hand.addEventListener('pointerdown', (e) => {
  const card = e.target.closest('.card');
  if (!card || e.button) return;
  swallowClick = false;
  drag = { card, id: card.dataset.id, x: e.clientX, y: e.clientY, lastX: e.clientX, ghost: null };
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.ghost) {
    if (dy > -14 || Math.abs(dx) > Math.abs(dy)) return;
    drag.ghost = drag.card.cloneNode(true);
    drag.ghost.classList.remove('sel', 'dim');
    drag.ghost.classList.add('ghost');
    $('#fx').append(drag.ghost);
    drag.card.style.opacity = '.3';
  }
  const tiltBy = Math.max(-30, Math.min(30, (e.clientX - drag.lastX) * 3));
  drag.lastX = e.clientX;
  Object.assign(drag.ghost.style, { left: e.clientX + 'px', top: e.clientY + 'px', rotate: tiltBy + 'deg' });
  $('#arena').classList.toggle('drop', dy < -80);
});
function endDrag(e) {
  if (!drag) return;
  const { card, id, ghost, y } = drag;
  drag = null;
  $('#arena').classList.remove('drop');
  if (!ghost) return;
  swallowClick = true;
  ghost.remove();
  card.style.opacity = '';
  if (e.type !== 'pointerup' || e.clientY - y > -80 || !state.game) return;
  if (!selected.includes(id)) toggle(id);
  const play = $('#actions .btn.primary');
  if (play && !play.disabled && state.game.turn === state.you) play.click();
  else if (play && !play.disabled && state.game.kind === 'uno') play.click(); // jump-in
  else toast('You cannot play that right now.');
}
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);
// A drag must not also count as a tap.
hand.addEventListener('click', (e) => {
  if (swallowClick) { e.stopPropagation(); swallowClick = false; }
}, true);
