// Liar's Table: buttons, seat markers and the toy gun showdown.

// Keep in step with showMs() in games/liars.js.
const liarsMs = (n) => 9300 + n * 500;
// How long the reveal overlay for this batch of events lasts (0 if none).
function showTime(fx) {
  const bluff = fx.find((f) => f.t === 'reveal');
  const liars = fx.find((f) => f.t === 'liarReveal');
  return bluff ? revealMs(bluff.cards.length) : liars ? liarsMs(liars.cards.length) : 0;
}

// A heavy cartoon revolver in dark steel.
const GUN = `<svg viewBox="0 0 220 130" aria-hidden="true">
  <path d="M50 60 L94 62 L78 121 Q74 128 64 126 L42 119 Q34 115 39 107 Z" fill="#4a2a1c" stroke="#05030a" stroke-width="5" stroke-linejoin="round"/>
  <path d="M56 78 L76 84 M52 90 L72 97 M49 102 L68 109" stroke="#2a150c" stroke-width="4" stroke-linecap="round"/>
  <path d="M94 70 Q112 104 80 96" fill="none" stroke="#8b93a3" stroke-width="6" stroke-linecap="round"/>
  <rect x="38" y="28" width="92" height="46" rx="12" fill="#5b6270" stroke="#05030a" stroke-width="5"/>
  <rect x="118" y="30" width="96" height="24" rx="3" fill="#6d7585" stroke="#05030a" stroke-width="5"/>
  <rect x="118" y="54" width="70" height="12" rx="4" fill="#3b404b" stroke="#05030a" stroke-width="4"/>
  <path d="M124 36 H208" stroke="#cdd3de" stroke-width="3" stroke-linecap="round"/>
  <path d="M204 30 L204 20 L212 30 Z" fill="#6d7585" stroke="#05030a" stroke-width="3"/>
  <g class="drum"><circle cx="86" cy="52" r="28" fill="#878fa0" stroke="#05030a" stroke-width="5"/>
    <g fill="#05030a"><circle cx="86" cy="35" r="6"/><circle cx="101" cy="43" r="6"/><circle cx="101" cy="61" r="6"/><circle cx="86" cy="69" r="6"/><circle cx="71" cy="61" r="6"/><circle cx="71" cy="43" r="6"/></g>
    <circle cx="86" cy="52" r="5" fill="#cdd3de"/></g>
  <path class="hammer" d="M42 32 L22 14 Q30 8 38 14 L54 30 Z" fill="#8b93a3" stroke="#05030a" stroke-width="4" stroke-linejoin="round"/>
</svg>`;

// Cracks that burst across the screen on a hit.
const CRACKS = `<svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <path d="M0 0 L18 -30 L14 -55 L34 -100 M0 0 L40 -12 L62 -30 L100 -38 M0 0 L32 22 L44 52 L78 100 M0 0 L-6 40 L-24 62 L-20 100 M0 0 L-38 16 L-60 40 L-100 52 M0 0 L-34 -14 L-52 -44 L-100 -62 M0 0 L-10 -38 L-30 -100 M18 -30 L40 -12 M32 22 L-6 40 M-38 16 L-34 -14 L-10 -38"
    fill="none" stroke="#fff" stroke-width="1.1" stroke-linejoin="bevel"/></svg>`;

// A low drone that climbs and swells, then stops dead.
function drone(seconds) {
  if (muted || !audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.001, t);
  gain.gain.exponentialRampToValueAtTime(0.11, t + seconds);
  gain.connect(audio.destination);
  for (const [from, to] of [[48, 130], [51, 139]]) {
    const osc = audio.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + seconds);
  }
}
const buzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch {} };

SOUNDS.beat = () => { tone(75, 0, 0.16, 'sine', 0.7, 40); tone(62, 0.17, 0.16, 'sine', 0.5, 35); };
SOUNDS.tick = () => { noise(0, 0.025, 0.4, 5000); tone(900, 0, 0.025, 'square', 0.06); };
SOUNDS.cock = () => { noise(0, 0.05, 0.6, 3000); tone(500, 0, 0.05, 'square', 0.12); noise(0.14, 0.07, 0.8, 2000); tone(260, 0.14, 0.08, 'square', 0.14); };
SOUNDS.click = () => { noise(0, 0.04, 0.9, 6000); tone(1600, 0, 0.05, 'square', 0.16); };
SOUNDS.shot = () => { noise(0, 0.9, 1, 1800); noise(0, 0.15, 1, 8000); tone(150, 0, 0.8, 'sawtooth', 0.4, 28); tone(3000, 0.3, 1.2, 'sine', 0.05); };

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

  // Part 2: lights out. One spotlight, and the gun comes out of the dark.
  const aim = 1800 + n * 500;
  later(aim, () => {
    box.classList.add('dark');
    const target = el('div', 'target');
    target.append(faceOf(f.loser), el('strong', '', you ? 'YOU' : nameOf(f.loser)));
    const gun = el('div', 'gun');
    gun.innerHTML = GUN; // fixed artwork, no player text in it
    const chambers = el('div', 'chambers');
    for (let i = 1; i <= 6; i++) chambers.append(el('i', i < f.shot ? 'used' : i === f.shot ? 'now' : ''));
    const left = 7 - f.shot; // chambers not yet fired, counting this one
    const line = el('p', 'suspense', you ? 'It is pointing at you.' : `It is pointing at ${nameOf(f.loser)}.`);
    const odds = el('p', 'odds', left === 1 ? 'Last chamber. There is no way out.' : `1 in ${left} chance this is the one.`);
    const scene = el('div', 'scene');
    scene.append(target, gun, chambers, line, odds);
    box.replaceChildren(scene);

    const drum = gun.querySelector('.drum');
    if (!reduced) {
      gun.animate([{ transform: 'translateY(60vh) rotate(-90deg) scale(2)', opacity: 0 }, { transform: 'translateY(0) rotate(-90deg) scale(1)', opacity: 1 }],
        { duration: 900, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
      drum.animate([{ rotate: '0deg' }, { rotate: '1800deg' }], { duration: 1900, easing: 'cubic-bezier(.1,.7,.2,1)' });
      // The camera creeps closer the whole time.
      scene.animate([{ scale: 1 }, { scale: 1.16 }], { duration: 5000, easing: 'ease-in', fill: 'forwards' });
    }
    // Drum ticks, slowing down.
    [0, 80, 165, 260, 365, 485, 620, 780, 970, 1200, 1500, 1900].forEach((t) => later(t, () => sound('tick')));

    // The hammer goes back.
    later(2100, () => {
      sound('cock');
      gun.classList.add('cocked');
      drone(3);
    });

    // Heartbeats, faster and faster.
    later(2300, () => box.classList.add('tense'));
    [2300, 2950, 3500, 3950, 4320, 4650, 4930].forEach((t) => later(t, () => {
      sound('beat');
      if (you) buzz(60);
    }));
    later(3700, () => box.classList.add('frantic'));

    // Dead silence. Nobody breathes.
    later(5150, () => {
      box.classList.remove('tense', 'frantic');
      box.classList.add('silence');
      line.textContent = '…';
      odds.textContent = '';
    });

    // Part 3: click or bang.
    later(5950, () => {
      box.classList.remove('silence');
      if (f.hit) {
        sound('shot');
        buzz([200, 60, 300]);
        box.classList.add('bang');
        const flash = el('div', 'muzzle', '💥');
        const cracks = el('div', 'cracks');
        cracks.innerHTML = CRACKS;
        const word = el('div', 'boomWord', 'BANG!');
        box.append(flash, cracks, word);
        line.textContent = you ? 'You are out.' : `${nameOf(f.loser)} is out.`;
        target.append(el('span', 'sweat', '💀'));
      } else {
        sound('click');
        buzz(40);
        box.classList.add('clicked');
        line.textContent = '*click*';
        later(700, () => {
          box.classList.replace('clicked', 'safe');
          line.textContent = you ? 'You live… this time.' : `${nameOf(f.loser)} lives… this time.`;
          target.append(el('span', 'sweat', '😮‍💨'));
        });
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
