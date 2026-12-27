const { shuffle, pick } = require('./util');

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const PLAY_LOCK = 3000;   // time everyone gets to call Bluff before the next move
const WIN_WINDOW = 8000;  // time to challenge a player's final cards

// Keep in step with revealMs() in public/client.js.
const revealMs = (n) => 3200 + Math.min(n * 500, 3000);

function buildDeck(decks) {
  const deck = [];
  let id = 0;
  for (let d = 0; d < decks; d++) {
    for (const s of ['S', 'H', 'D', 'C']) for (const r of RANKS) deck.push({ id: 'b' + id++, r, s });
    deck.push({ id: 'b' + id++, r: 'JK' }, { id: 'b' + id++, r: 'JK' });
  }
  return shuffle(deck);
}

class Bluff {
  constructor(ids, opts = {}) {
    this.order = [...ids];
    this.hands = Object.fromEntries(ids.map((p) => [p, []]));
    const start = Math.floor(Math.random() * ids.length);
    buildDeck(opts.decks === 2 ? 2 : 1).forEach((c, i) => this.hands[ids[(start + i) % ids.length]].push(c));
    this.turn = start;
    this.rank = null;
    this.pile = [];
    this.last = null;
    this.lockUntil = 0;
    this.winAt = 0;
    this.winner = null;
    this.fx = [{ t: 'deal' }];
  }

  get current() { return this.order[this.turn]; }

  step() { this.turn = (this.turn + 1) % this.order.length; }

  action(pid, m) {
    this.fx = [];
    if (this.winner) return 'The game is over.';
    if (m.type === 'bluff') return this.call(pid);
    if (this.winAt) return 'Waiting to see if anyone calls Bluff on the last cards.';
    if (pid !== this.current) return 'Not your turn.';
    if (Date.now() < this.lockUntil) return 'Hold on, others can still call Bluff.';
    if (m.type === 'play') return this.play(pid, m.ids, m.rank);
    if (m.type === 'pass') return this.pass();
    return 'Unknown move.';
  }

  play(pid, ids, rank) {
    const cards = pick(this.hands[pid], ids);
    if (!cards) return 'Select cards from your hand.';
    if (!this.rank) {
      if (!RANKS.includes(rank)) return 'Choose which card you are claiming.';
      this.rank = rank;
    }
    this.hands[pid] = this.hands[pid].filter((c) => !cards.includes(c));
    this.pile.push(...cards);
    this.last = { pid, cards };
    this.lockUntil = Date.now() + PLAY_LOCK;
    this.fx.push({ t: 'claim', from: pid, n: cards.length, rank: this.rank });
    if (!this.hands[pid].length) this.winAt = Date.now() + WIN_WINDOW;
    this.step();
    return null;
  }

  pass() {
    if (!this.rank) return 'You are starting the round, so you have to play.';
    this.fx.push({ t: 'say', pid: this.current, text: 'Pass' });
    this.step();
    if (this.last && this.current === this.last.pid) {
      this.fx.push({ t: 'clear', n: this.pile.length });
      this.pile = [];
      this.rank = null;
      this.last = null;
      this.lockUntil = 0;
    }
    return null;
  }

  call(pid) {
    if (!this.last) return 'There is nothing to call right now.';
    if (this.last.pid === pid) return 'You cannot call Bluff on yourself.';
    const { pid: accused, cards } = this.last;
    const truthful = cards.every((c) => c.r === this.rank || c.r === 'JK');
    const loser = truthful ? pid : accused;
    const starter = truthful ? accused : pid;
    this.fx.push({ t: 'reveal', caller: pid, accused, cards, rank: this.rank, truthful, loser });
    this.fx.push({ t: 'take', to: loser, n: this.pile.length });
    this.hands[loser].push(...this.pile);
    this.pile = [];
    this.rank = null;
    this.last = null;
    this.winAt = 0;
    this.turn = this.order.indexOf(starter);
    this.lockUntil = Date.now() + revealMs(cards.length);
    if (!this.hands[accused].length) {
      this.winner = accused;
      this.fx.push({ t: 'win', pid: accused });
    }
    return null;
  }

  // Called by the server once the final challenge window has passed.
  finish() {
    this.fx = [];
    if (this.winner || !this.winAt || !this.last) return false;
    this.winner = this.last.pid;
    this.winAt = 0;
    this.fx.push({ t: 'win', pid: this.winner });
    return true;
  }

  skip(pid) {
    this.fx = [];
    if (this.current !== pid || this.winner || this.winAt) return 'Nothing to skip.';
    if (this.rank) return this.pass();
    this.step();
    return null;
  }

  waitingOn() { return this.current; }

  view(pid) {
    const now = Date.now();
    return {
      kind: 'bluff',
      hand: this.hands[pid],
      counts: Object.fromEntries(this.order.map((p) => [p, this.hands[p].length])),
      order: this.order,
      turn: this.current,
      rank: this.rank,
      ranks: RANKS,
      pileSize: this.pile.length,
      last: this.last && { pid: this.last.pid, n: this.last.cards.length },
      lockMs: Math.max(0, this.lockUntil - now),
      winMs: this.winAt ? Math.max(0, this.winAt - now) : 0,
      winner: this.winner
    };
  }
}

module.exports = Bluff;
