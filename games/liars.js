const { shuffle, pick } = require('./util');

const TABLE_CARDS = ['A', 'K', 'Q'];
const CHAMBERS = 6;
// Keep in step with liarsMs() in public/liars.js.
const showMs = (n) => 9300 + n * 500;

function buildDeck(players) {
  // 20 cards for up to 4 players; a few more so 5 players can get 5 each.
  const [each, jokers] = players > 4 ? [8, 3] : [6, 2];
  const deck = [];
  let id = 0;
  for (const r of TABLE_CARDS) {
    for (let i = 0; i < each; i++) deck.push({ id: 'l' + id++, r, s: ['S', 'H', 'D', 'C'][i % 4] });
  }
  for (let i = 0; i < jokers; i++) deck.push({ id: 'l' + id++, r: 'JK' });
  return shuffle(deck);
}

class Liars {
  constructor(ids) {
    this.order = [...ids];
    this.shots = Object.fromEntries(ids.map((p) => [p, 0]));
    // Which pull of the trigger is the loaded one, per player.
    this.loaded = Object.fromEntries(ids.map((p) => [p, 1 + Math.floor(Math.random() * CHAMBERS)]));
    this.out = []; // eliminated players, first one out first
    this.winner = null;
    this.lockUntil = 0;
    this.deal(Math.floor(Math.random() * ids.length));
    this.fx = [{ t: 'deal' }];
  }

  alive(p) { return !this.out.includes(p); }
  get current() { return this.order[this.turn]; }

  deal(starter) {
    const players = this.order.filter((p) => this.alive(p));
    const deck = buildDeck(this.order.length);
    this.hands = Object.fromEntries(this.order.map((p) => [p, this.alive(p) ? deck.splice(0, 5) : []]));
    this.table = TABLE_CARDS[Math.floor(Math.random() * TABLE_CARDS.length)];
    this.pile = 0;
    this.last = null;
    this.turn = starter;
    while (!players.includes(this.current)) this.turn = (this.turn + 1) % this.order.length;
  }

  // Next player who still has cards.
  step() {
    do this.turn = (this.turn + 1) % this.order.length;
    while (!this.hands[this.current].length);
  }

  // If nobody else has cards left, you cannot play on. You have to call.
  get mustCall() {
    return !!this.last && this.order.every((p) => p === this.current || !this.hands[p].length);
  }

  action(pid, m) {
    this.fx = [];
    if (this.winner) return 'The game is over.';
    if (pid !== this.current) return 'Not your turn.';
    if (Date.now() < this.lockUntil) return 'Hold on.';
    if (m.type === 'play') return this.play(pid, m.ids);
    if (m.type === 'liar') return this.call(pid);
    return 'Unknown move.';
  }

  play(pid, ids) {
    if (this.mustCall) return 'You are the only one with cards. You have to call Liar.';
    const cards = pick(this.hands[pid], ids);
    if (!cards || cards.length > 3) return 'Pick 1 to 3 cards.';
    this.hands[pid] = this.hands[pid].filter((c) => !cards.includes(c));
    this.pile += cards.length;
    this.last = { pid, cards };
    this.fx.push({ t: 'claim', from: pid, n: cards.length, rank: this.table });
    // With one player left holding cards, the turn stays with them so they can call.
    if (this.order.some((p) => p !== pid && this.hands[p].length)) this.step();
    return null;
  }

  call(pid) {
    if (!this.last) return 'There is nothing to call yet.';
    const { pid: accused, cards } = this.last;
    if (accused === pid) return 'You cannot call yourself.';
    const truthful = cards.every((c) => c.r === this.table || c.r === 'JK');
    const loser = truthful ? pid : accused;
    this.shots[loser]++;
    const hit = this.shots[loser] >= this.loaded[loser];
    if (hit) this.out.push(loser);
    this.fx.push({ t: 'liarReveal', caller: pid, accused, cards, rank: this.table, truthful, loser, hit, shot: this.shots[loser] });
    const left = this.order.filter((p) => this.alive(p));
    if (left.length === 1) {
      this.winner = left[0];
      this.fx.push({ t: 'win', pid: this.winner });
      return null;
    }
    this.lockUntil = Date.now() + showMs(cards.length);
    this.deal(this.order.indexOf(loser)); // the loser starts, or the next survivor
    this.fx.push({ t: 'newround' });
    return null;
  }

  // A disconnected player calls if forced, otherwise puts down their first card.
  skip(pid) {
    this.fx = [];
    if (this.current !== pid || this.winner) return 'Nothing to skip.';
    return this.mustCall ? this.call(pid) : this.play(pid, [this.hands[pid][0].id]);
  }

  waitingOn() { return this.current; }

  view(pid) {
    return {
      kind: 'liars',
      hand: this.hands[pid],
      counts: Object.fromEntries(this.order.map((p) => [p, this.hands[p].length])),
      order: this.order,
      turn: this.current,
      table: this.table,
      pileSize: this.pile,
      last: this.last && { pid: this.last.pid, n: this.last.cards.length },
      mustCall: this.mustCall,
      shots: this.shots,
      out: this.out,
      // Finishing order for the podium: winner first, first one out last.
      ranking: this.winner ? [this.winner, ...[...this.out].reverse()] : null,
      lockMs: Math.max(0, this.lockUntil - Date.now()),
      winner: this.winner
    };
  }
}

module.exports = Liars;
