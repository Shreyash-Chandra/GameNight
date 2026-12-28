const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Uno = require('./games/uno');
const Bluff = require('./games/bluff');
const Liars = require('./games/liars');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 });
app.use(express.static(path.join(__dirname, 'public')));

const MAX_PLAYERS = 5;
const SKIP_AFTER = 30000;       // disconnected player's turn is skipped
const ROOM_TTL = 30 * 60 * 1000; // empty rooms are removed
const rooms = new Map();

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
const newId = () => crypto.randomBytes(8).toString('hex');

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function sync(room, fx = []) {
  for (const p of room.players) {
    if (!p.connected) continue;
    io.to(p.sid).emit('sync', {
      room: {
        code: room.code,
        host: room.host,
        type: room.type,
        decks: room.decks,
        players: room.players.map(({ id, name, connected, wins, streak, lies }) => ({ id, name, connected, wins, streak, lies }))
      },
      you: p.id,
      game: room.game ? room.game.view(p.id) : null,
      // Only the player who drew gets to see the cards.
      fx: fx.map((f) => (f.t === 'draw' && f.to !== p.id ? { ...f, cards: undefined } : f))
    });
  }
}

function afterMove(room) {
  const g = room.game;
  if (!g) return;
  const fx = g.fx;
  // Titles: win streaks and how often someone is caught lying.
  for (const f of fx) {
    if ((f.t !== 'reveal' && f.t !== 'liarReveal') || f.truthful) continue;
    const liar = room.players.find((p) => p.id === f.accused);
    if (liar) liar.lies++;
  }
  if (g.winner && !room.scored) {
    room.scored = true;
    for (const p of room.players) {
      if (p.id === g.winner) {
        p.wins++;
        p.streak++;
      } else p.streak = 0;
    }
  }
  sync(room, fx);
  clearTimeout(room.winTimer);
  if (g.winAt) {
    room.winTimer = setTimeout(() => {
      if (room.game === g && g.finish()) afterMove(room);
    }, Math.max(0, g.winAt - Date.now()));
  }
  watchTurn(room);
}

function watchTurn(room) {
  const g = room.game;
  const waiting = g && !g.winner ? room.players.find((p) => p.id === g.waitingOn()) : null;
  const key = waiting && !waiting.connected ? waiting.id : null;
  if (key === room.skipFor) return;
  clearTimeout(room.skipTimer);
  room.skipFor = key;
  if (!key) return;
  room.skipTimer = setTimeout(() => {
    room.skipFor = null;
    if (room.game === g && !g.skip(key)) afterMove(room);
    else watchTurn(room);
  }, SKIP_AFTER);
}

function removePlayer(room, id) {
  room.players = room.players.filter((p) => p.id !== id);
  if (!room.players.length) {
    clearTimeout(room.winTimer);
    clearTimeout(room.skipTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.host === id) room.host = (room.players.find((p) => p.connected) || room.players[0]).id;
  // A game cannot continue with a missing hand, so go back to the lobby.
  if (room.game && room.game.order.includes(id)) room.game = null;
  sync(room);
}

io.on('connection', (socket) => {
  let room = null;
  let me = null;

  const on = (event, handler) =>
    socket.on(event, (data, reply) => {
      const done = typeof reply === 'function' ? reply : () => {};
      try {
        done(handler(data || {}) || {});
      } catch (err) {
        console.error(err);
        done({ error: 'Something went wrong. Refresh the page.' });
      }
    });

  function attach(r, p) {
    room = r;
    me = p;
    p.sid = socket.id;
    p.connected = true;
    clearTimeout(r.emptyTimer);
    process.nextTick(() => { sync(r); watchTurn(r); });
    return { code: r.code, token: p.token };
  }

  function join(r, name) {
    const p = { id: newId(), token: newId(), name, wins: 0, streak: 0, lies: 0 };
    r.players.push(p);
    return attach(r, p);
  }

  on('create', ({ name }) => {
    if (room) return { error: 'You are already in a room.' };
    if (!clean(name)) return { error: 'Enter your name first.' };
    const code = newCode();
    const r = { code, players: [], type: 'uno', decks: 1, game: null };
    rooms.set(code, r);
    const res = join(r, clean(name));
    r.host = me.id;
    return res;
  });

  on('join', ({ name, code }) => {
    if (room) return { error: 'You are already in a room.' };
    const r = rooms.get(String(code || '').toUpperCase().trim());
    if (!clean(name)) return { error: 'Enter your name first.' };
    if (!r) return { error: 'No room with that code. Check the code and try again.' };
    if (r.game) return { error: 'That game has already started. Ask the host to return to the lobby.' };
    if (r.players.length >= MAX_PLAYERS) return { error: 'That room is full (5 players).' };
    let n = clean(name);
    if (r.players.some((p) => p.name.toLowerCase() === n.toLowerCase())) n = `${n.slice(0, 12)} 2`;
    return join(r, n);
  });

  on('rejoin', ({ code, token }) => {
    const r = rooms.get(code);
    const p = r && r.players.find((x) => x.token === token);
    if (!p) return { error: 'gone' };
    return attach(r, p);
  });

  on('settings', ({ type, decks }) => {
    if (!room || me.id !== room.host || room.game) return;
    if (['uno', 'bluff', 'liars'].includes(type)) room.type = type;
    if (decks === 1 || decks === 2) room.decks = decks;
    sync(room);
  });

  on('start', () => {
    if (!room || me.id !== room.host) return { error: 'Only the host can start.' };
    const ids = room.players.filter((p) => p.connected).map((p) => p.id);
    if (ids.length < 2) return { error: 'You need at least 2 players.' };
    room.players = room.players.filter((p) => p.connected);
    if (room.type === 'uno') room.game = new Uno(ids);
    else if (room.type === 'liars') room.game = new Liars(ids);
    else room.game = new Bluff(ids, { decks: room.decks });
    room.scored = false;
    afterMove(room);
  });

  on('move', (move) => {
    if (!room || !room.game) return { error: 'No game is running.' };
    const error = room.game.action(me.id, move);
    if (error) return { error };
    afterMove(room);
  });

  on('lobby', () => {
    if (!room || me.id !== room.host) return;
    room.game = null;
    clearTimeout(room.winTimer);
    clearTimeout(room.skipTimer);
    room.skipFor = null;
    sync(room);
  });

  // Emotes: one player to another, shown to the whole room.
  const EMOTES = ['angry', 'laugh', 'sorry', 'rose', 'sad', 'tomato', 'egg', 'slipper'];
  on('react', ({ to, kind }) => {
    if (!room || !EMOTES.includes(kind) || to === me.id) return;
    if (!room.players.some((p) => p.id === to)) return;
    if (Date.now() - (me.reactedAt || 0) < 1500) return { error: 'Easy! Wait a second before the next one.' };
    me.reactedAt = Date.now();
    for (const p of room.players) if (p.connected) io.to(p.sid).emit('react', { from: me.id, to, kind });
  });

  on('leave', () => {
    if (!room) return;
    removePlayer(room, me.id);
    room = null;
    me = null;
  });

  socket.on('disconnect', () => {
    if (!room || me.sid !== socket.id) return;
    const r = room;
    me.connected = false;
    if (r.host === me.id) {
      const next = r.players.find((p) => p.connected);
      if (next) r.host = next.id;
    }
    sync(r);
    watchTurn(r);
    if (!r.players.some((p) => p.connected)) {
      r.emptyTimer = setTimeout(() => {
        clearTimeout(r.winTimer);
        clearTimeout(r.skipTimer);
        rooms.delete(r.code);
      }, ROOM_TTL);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Card Night is running at http://localhost:${PORT}`));
