// Liar's Table: buttons, seat markers and the toy gun showdown.

// Keep in step with showMs() in games/liars.js.
const liarsMs = (n) => 6500 + n * 500;
// How long the reveal overlay for this batch of events lasts (0 if none).
function showTime(fx) {
  const bluff = fx.find((f) => f.t === 'reveal');
  const liars = fx.find((f) => f.t === 'liarReveal');
  return bluff ? revealMs(bluff.cards.length) : liars ? liarsMs(liars.cards.length) : 0;
}

// A chunky plastic toy: orange body, teal drum, cork in the barrel.
const GUN = `<svg viewBox="0 0 220 130" aria-hidden="true">
  <path d="M52 62 L94 62 L80 120 Q77 127 68 126 L48 122 Q40 119 43 111 Z" fill="#7b2cbf" stroke="#22132b" stroke-width="5" stroke-linejoin="round"/>
  <path d="M94 70 Q108 100 82 96" fill="none" stroke="#22132b" stroke-width="6" stroke-linecap="round"/>
  <rect x="36" y="30" width="120" height="42" rx="18" fill="#ff8c1a" stroke="#22132b" stroke-width="5"/>
  <rect x="140" y="36" width="56" height="28" rx="8" fill="#ffc83d" stroke="#22132b" stroke-width="5"/>
  <rect class="cork" x="194" y="39" width="18" height="22" rx="7" fill="#c98b52" stroke="#22132b" stroke-width="4"/>
  <g class="drum"><circle cx="86" cy="52" r="27" fill="#14b8a6" stroke="#22132b" stroke-width="5"/>
    <g fill="#22132b"><circle cx="86" cy="36" r="5"/><circle cx="100" cy="44" r="5"/><circle cx="100" cy="60" r="5"/><circle cx="86" cy="68" r="5"/><circle cx="72" cy="60" r="5"/><circle cx="72" cy="44" r="5"/></g></g>
  <path d="M40 30 L28 18 L46 22 Z" fill="#ff8c1a" stroke="#22132b" stroke-width="4" stroke-linejoin="round"/>
</svg>`;

SOUNDS.beat = () => { tone(70, 0, 0.14, 'sine', 0.5, 45); tone(60, 0.18, 0.14, 'sine', 0.35, 40); };
SOUNDS.click = () => { noise(0, 0.03, 0.5, 6000); tone(1400, 0, 0.04, 'square', 0.1); };

function liarsControls(out) {
  const g = state.game;
  const locked = Date.now() < lockUntil;
  const mine = g.turn === state.you;
  const table = plural(g.table);
  const claim = g.last && `${who(g.last.pid)} put down ${g.last.n} ${g.last.n === 1 ? single(g.table) : table}.`;
  if (g.out.includes(state.you)) say("You're out 👻", `Table card: ${table}. You can still throw things.`);
  else if (mine && g.mustCall) say('You have to call!', `${claim} Nobody else has cards.`);
  else if (mine) say(`Your turn: ${table}`, claim ? `${claim} Play, or call it.` : 'Put down 1 to 3 cards.');
  else say(`Table card: ${table}`, claim ? `${claim} ${nameOf(g.turn)} decides.` : `${nameOf(g.turn)} starts.`);
  if (!mine) return;
  if (!g.mustCall) {
    const play = button(selected.length ? `Put down ${selected.length}` : 'Select cards', 'primary', () => move({ type: 'play', ids: [...selected] }));
    play.disabled = locked || !selected.length;
    out.push(play);
  }
  if (g.last && g.last.pid !== state.you) {
    const liar = button('Liar!', 'danger', () => move({ type: 'liar' }));
    liar.disabled = locked;
    out.push(liar);
  }
}

const faceOf = (pid) => el('div', `avatar c${state.game.order.indexOf(pid)}`, nameOf(pid).charAt(0).toUpperCase());

let showTimers = [];
const later = (ms, fn) => showTimers.push(setTimeout(fn, ms));
function stopShow() {
  showTimers.forEach(clearTimeout);
  showTimers = [];
  $('#showdown').hidden = true;
}

function showdown(f) {
  stopShow();
  const box = $('#showdown');
  const n = f.cards.length;
  const you = f.loser === state.you;
  const name = you ? 'you' : nameOf(f.loser);
  box.className = '';

  // Part 1: flip the cards.
  const cards = el('div', 'flips');
  f.cards.forEach((c, i) => {
    const flip = el('div', 'flip');
    flip.style.animationDelay = `${0.6 + i * 0.5}s`;
    flip.append(cardEl(c), cardEl(null));
    cards.append(flip);
  });
  const stamp = el('div', 'verdict ' + (f.truthful ? 'honest' : 'liar'), f.truthful ? 'HONEST!' : 'LIAR!');
  stamp.style.animationDelay = `${0.9 + n * 0.5}s`;
  box.replaceChildren(el('h2', '', `${who(f.caller)} called Liar on ${f.accused === state.you ? 'you' : nameOf(f.accused)}`), cards, stamp);
  box.hidden = false;
  sound('card', 600);

  // Part 2: the gun swings round and locks on.
  const aim = 1800 + n * 500;
  later(aim, () => {
    const target = el('div', 'target');
    target.append(faceOf(f.loser), el('strong', '', you ? 'You' : nameOf(f.loser)));
    const gun = el('div', 'gun');
    gun.innerHTML = GUN; // fixed artwork, no player text in it
    const chambers = el('div', 'chambers');
    for (let i = 1; i <= 6; i++) chambers.append(el('i', i < f.shot ? 'used' : i === f.shot ? 'now' : ''));
    const line = el('p', 'suspense', `Shot ${f.shot} of 6 for ${name}…`);
    box.replaceChildren(target, gun, chambers, line);
    if (!reduced) {
      gun.animate([{ transform: 'rotate(90deg) scale(.4)' }, { transform: 'rotate(990deg) scale(1)' }],
        { duration: 1300, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
      gun.querySelector('.drum').animate([{ rotate: '0deg' }, { rotate: '1080deg' }], { duration: 1600, easing: 'ease-out' });
    }

    // Heartbeats that speed up while everything holds still.
    later(1300, () => box.classList.add('tense'));
    [1300, 1950, 2500, 2950].forEach((t) => later(t, () => sound('beat')));

    // Part 3: click or bang.
    later(3200 - 0, () => {
      box.classList.remove('tense');
      if (f.hit) {
        sound('boom');
        box.classList.add('bang');
        const cork = gun.querySelector('.cork');
        cork.style.opacity = 0;
        const flashStar = el('div', 'muzzle', '💥');
        const paint = el('div', 'paint');
        target.append(paint);
        box.append(flashStar);
        line.textContent = you ? 'BANG! You are out.' : `BANG! ${nameOf(f.loser)} is out.`;
      } else {
        sound('click');
        box.classList.add('safe');
        target.append(el('span', 'sweat', '😮‍💨'));
        line.textContent = you ? '*click* You live!' : `*click* ${nameOf(f.loser)} lives!`;
      }
    });
  });
  later(liarsMs(n) - 150, stopShow);
}

function markSeats() {
  const g = state.game;
  if (!g || g.kind !== 'liars') return;
  for (const seat of document.querySelectorAll('.seat[data-pid]')) {
    const pid = seat.dataset.pid;
    const dead = g.out.includes(pid);
    seat.classList.toggle('ghost-seat', dead);
    seat.querySelector('.count').textContent = dead ? '👻 Out' : `🔫 ${g.shots[pid]}/6`;
  }
}

const overlay = el('div');
overlay.id = 'showdown';
overlay.hidden = true;
document.body.append(overlay);

socket.on('sync', ({ fx }) => {
  const g = state.game;
  if (!g || g.kind !== 'liars') return stopShow();
  if (fx.some((f) => f.t === 'deal')) stopShow();
  markSeats();
  if (fx.some((f) => f.t === 'newround')) selected = [];
  const f = fx.find((x) => x.t === 'liarReveal');
  if (f) showdown(f);
});

document.querySelector('.gunMini').innerHTML = GUN;
$('#demoLiars').innerHTML = GUN;
