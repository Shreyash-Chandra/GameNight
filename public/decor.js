// Background and home page animations. Purely visual; the game works without this file.
(() => {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // Suits and shapes floating up behind everything.
  if (!reduced) {
    for (let i = 0; i < 22; i++) {
      const s = el('i', '', pick(['♠', '♥', '♦', '♣', '★']));
      const time = 18 + Math.random() * 22;
      s.style.left = Math.random() * 100 + '%';
      s.style.fontSize = 18 + Math.random() * 54 + 'px';
      s.style.color = pick(['#ffc83d', '#ff5a6e', '#6fb1ff', '#52d69a', '#fffdf7']);
      s.style.animationDuration = time + 's';
      s.style.animationDelay = -Math.random() * time + 's';
      s.style.setProperty('--sway', Math.random() * 160 - 80 + 'px');
      s.style.setProperty('--turn', Math.random() * 720 - 360 + 'deg');
      $('#sky').append(s);
    }
  }

  // Title letters drop in one at a time.
  let n = 0;
  $('#title').replaceChildren(...['Card', 'Night'].map((word) => {
    const w = el('span', 'word');
    w.setAttribute('aria-hidden', 'true');
    for (const letter of word) {
      const l = el('span', '', letter);
      l.style.setProperty('--d', n++ * 0.08 + 's');
      w.append(l);
    }
    return w;
  }));

  // A hand of cards that gathers, shuffles and fans out again.
  const colours = ['r', 'y', 'g', 'b'];
  const randomCard = () => Math.random() < 0.5
    ? { c: pick(colours), v: pick(['1', '3', '7', '9', 'skip', 'rev', '+2']) }
    : { r: pick(['A', 'K', 'Q', 'J', '10', 'JK']), s: pick(['S', 'H', 'D', 'C']) };
  const fan = $('#fan');
  const opening = [{ c: 'r', v: '7' }, { r: 'K', s: 'H' }, { c: 'g', v: 'rev' }, { r: 'A', s: 'S' }, { c: 'w', v: 'wild' }, { r: 'Q', s: 'D' }, { c: 'b', v: '+2' }];
  const slots = opening.map((card, i) => {
    const slot = el('div', 'slot');
    slot.style.setProperty('--a', (i - 3) * 13 + 'deg');
    slot.style.setProperty('--d', i * -0.35 + 's');
    slot.append(cardEl(card));
    fan.append(slot);
    return slot;
  });
  let busy = false;
  function shuffle() {
    if (busy) return;
    busy = true;
    fan.classList.add('gathered');
    setTimeout(() => {
      slots.forEach((slot) => slot.replaceChildren(cardEl(randomCard())));
      fan.classList.remove('gathered');
      busy = false;
    }, 520);
  }
  fan.onclick = shuffle;
  fan.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); shuffle(); } };
  if (!reduced) {
    // Spread out on first load, then reshuffle now and then.
    fan.classList.add('gathered');
    setTimeout(() => fan.classList.remove('gathered'), 350);
    setInterval(() => { if (!$('#home').hidden && !document.hidden) shuffle(); }, 7000);
  }

  // Looping previews of the two games.
  [{ c: 'r', v: '5' }, { c: 'y', v: '5' }, { c: 'b', v: '5' }].forEach((card, i) => {
    const e = cardEl(card);
    e.style.setProperty('--d', i * 0.45 + 's');
    e.style.setProperty('--end', (i - 1) * 16 + 'deg');
    e.style.setProperty('--from', (i % 2 ? 110 : -110) + 'px');
    $('#demoUno').append(e);
  });
  const flipper = el('div', 'flipper');
  flipper.append(cardEl({ r: '2', s: 'S' }), cardEl(null));
  $('#demoBluff').append(flipper, el('div', 'stamp', 'Bluff!'));
})();
