// Emotes sent from one player to another.
(() => {
  const EMOTES = {
    angry: { icon: '😡', label: 'Angry', extra: '💢' },
    laugh: { icon: '😂', label: 'Laughing', extra: '🤣' },
    sorry: { icon: '🙏', label: 'Sorry', extra: '💛' },
    rose: { icon: '🌹', label: 'Rose', extra: '🌸' },
    sad: { icon: '😢', label: 'Sad', extra: '💧' },
  };

  const picker = el('dialog');
  picker.id = 'emotes';
  document.body.append(picker);
  picker.onclick = (e) => { if (e.target === picker) picker.close(); }; // tap outside to close
  let target = null;

  function open(preferred) {
    if (!state) return;
    const others = state.room.players.filter((p) => p.id !== state.you && p.connected);
    if (!others.length) return toast('No one else is here yet.');
    target = [preferred, target].find((id) => others.some((p) => p.id === id)) || others[0].id;

    const names = el('div', 'grid');
    others.forEach((p) => {
      const b = button(p.name, p.id === target ? 'primary' : '', () => {
        target = p.id;
        for (const other of names.children) other.classList.toggle('primary', other === b);
      });
      names.append(b);
    });

    const row = el('div', 'emoteRow');
    Object.entries(EMOTES).forEach(([kind, e]) => {
      const b = el('button', 'emote');
      b.type = 'button';
      b.append(el('b', '', e.icon), el('span', '', e.label));
      b.onclick = () => {
        picker.close();
        socket.emit('react', { to: target, kind }, (res) => res.error && toast(res.error));
      };
      row.append(b);
    });

    picker.replaceChildren(el('h3', '', 'Send an emote to'), names, row);
    if (!picker.open) picker.showModal();
  }

  document.querySelectorAll('.emoteBtn').forEach((b) => { b.onclick = () => open(); });
  // Tapping a player's seat opens the picker with them already chosen.
  document.addEventListener('click', (e) => {
    const seat = e.target.closest('.seat[data-pid], #playerList li[data-pid]');
    if (seat && !e.target.closest('button') && seat.dataset.pid !== state.you) open(seat.dataset.pid);
  });

  // Where a player is on screen right now.
  function spot(pid) {
    const seat = [...document.querySelectorAll('.seat[data-pid], #playerList li[data-pid]')]
      .find((e) => e.dataset.pid === pid && e.offsetParent);
    const box = seat || ($('#table').hidden ? null : $('#hand'));
    if (!box) return { x: innerWidth / 2, y: innerHeight * 0.7 };
    const r = box.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function float(cls, text, x, y, frames, options) {
    const e = el('div', cls, text);
    Object.assign(e.style, { left: x + 'px', top: y + 'px' });
    $('#fx').append(e);
    e.animate(frames, { fill: 'both', ...options }).onfinish = () => e.remove();
  }

  const at = (dx, dy, scale = 1, turn = 0) => `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${scale}) rotate(${turn}deg)`;

  function show({ from, to, kind }) {
    if (!state) return;
    const e = EMOTES[kind];
    const line = `${who(from)} → ${to === state.you ? 'you' : nameOf(to)}`;
    if (reduced) return toast(`${line}: ${e.icon} ${e.label}`);

    const a = spot(from);
    const b = spot(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const size = to === state.you ? 1.5 : 1; // bigger when it is meant for you

    // 1. Fly across the table.
    float('emoji', e.icon, a.x, a.y, [
      { transform: at(0, 0, 0.3) },
      { transform: at(dx / 2, dy / 2 - 90, 1.3, 200), offset: 0.5 },
      { transform: at(dx, dy, 1, 360) },
    ], { duration: 700, easing: 'ease-in-out' });

    // 2. Land with its own movement.
    const moves = {
      angry: [0, -14, 14, -14, 14, -8, 0].map((x) => ({ transform: at(x, 0, size * 1.4) })),
      laugh: [0, -22, 0, -18, 0, -12, 0].map((y, i) => ({ transform: at(0, y, size * 1.4, i % 2 ? 18 : -18) })),
      sorry: [1.4, 1.1, 1.5, 1.1, 1.4].map((s) => ({ transform: at(0, 0, size * s) })),
      rose: [{ transform: at(0, 0, size, -40) }, { transform: at(0, 0, size * 1.7, 12) }, { transform: at(0, 0, size * 1.5, 0) }],
      sad: [{ transform: at(0, -8, size * 1.4) }, { transform: at(0, 16, size * 1.2, -12) }, { transform: at(0, 20, size * 1.2, -12) }],
    };
    float('emoji', e.icon, b.x, b.y, moves[kind], { delay: 700, duration: 1400, fill: 'forwards' });

    // 3. Little bits bursting out (tears fall, petals and hearts rise).
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2;
      const x = Math.cos(angle) * (50 + Math.random() * 40);
      const y = kind === 'sad' ? 60 + Math.random() * 70 : Math.sin(angle) * 60 - (kind === 'rose' || kind === 'sorry' ? 50 : 0);
      float('emoji bit', e.extra, b.x, b.y, [
        { transform: at(0, 0, 0.3), opacity: 0 },
        { transform: at(x / 2, y / 2, 1), opacity: 1, offset: 0.3 },
        { transform: at(x, y, 0.8, x), opacity: 0 },
      ], { delay: 750 + i * 60, duration: 1100, easing: 'ease-out' });
    }
    const half = 70;
    float('emoteTag', line, Math.min(innerWidth - half, Math.max(half, b.x)), b.y + 52, [
      { opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 },
    ], { delay: 600, duration: 1800 });
  }

  socket.on('react', show);
})();
