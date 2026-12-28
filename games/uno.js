const { shuffle, pick } = require('./util');

const COLORS = ['r', 'y', 'g', 'b'];
const isNumber = (c) => /^[0-9]$/.test(c.v);
const CATCH_GRACE = 3000;

function buildDeck() {
  const deck = [];
  let id = 0;
  const add = (c, v) => deck.push({ id: 'u' + id++, c, v });
  for (const c of COLORS) {
    add(c, '0');
    for (let n = 0; n < 2; n++) {
      for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', '+2']) add(c, v);
    }
  }
  for (let i = 0; i < 4; i++) {
    add('w', 'wild');
    add('w', '+4');
  }
  return shuffle(deck);
}

class Uno {
  constructor(ids) {
    this.order = [...ids];
    this.deck = buildDeck();
    this.hands = {};
    for (const p of ids) this.hands[p] = this.deck.splice(0, 7);
    const first = this.deck.findIndex(isNumber);
    this.discard = this.deck.splice(first, 1);
    this.color = this.discard[0].c;
    this.turn = Math.floor(Math.random() * ids.length);
    this.dir = 1;
    this.drawn = false; // has the current player already drawn this turn?
    this.declared = new Set();
    this.catchable = new Map(); // player -> time they became catchable
    this.winner = null;
    this.fx = [{ t: 'deal' }];
  }

  get current() { return this.order[this.turn]; }
  get top() { return this.discard[this.discard.length - 1]; }

  step(n = 1) {
    this.drawn = false;
    const len = this.order.length;
    this.turn = (((this.turn + this.dir * n) % len) + len) % len;
  }

  canPlay(card, hand) {
    if (hand.length === 1 && !isNumber(card)) return false; // no action card finish
    return card.c === 'w' || card.c === this.color || (this.top.c !== 'w' && card.v === this.top.v);
  }

  canJump(card) {
    return card.c !== 'w' && card.c === this.top.c && card.v === this.top.v;
  }

  give(pid, n, reason) {
    const got = [];
    while (got.length < n) {
      if (!this.deck.length) {
        if (this.discard.length <= 1) break;
        this.deck = shuffle(this.discard.splice(0, this.discard.length - 1));
      }
      got.push(this.deck.pop());
    }
    this.hands[pid].push(...got);
    this.declared.delete(pid);
    this.catchable.delete(pid);
    if (got.length) this.fx.push({ t: 'draw', to: pid, n: got.length, cards: got, reason });
    return got;
  }

  // The window to catch someone closes once another player moves.
  closeCatchWindow(actor) {
    for (const [p, since] of this.catchable) {
      if (p !== actor && Date.now() - since > CATCH_GRACE) this.catchable.delete(p);
    }
  }

  markOneCard(pid) {
    if (this.hands[pid].length !== 1) {
      this.declared.delete(pid);
      this.catchable.delete(pid);
    } else if (!this.declared.has(pid)) {
      this.catchable.set(pid, Date.now());
    }
  }

  action(pid, m) {
    this.fx = [];
    if (this.winner) return 'The game is over.';
    if (m.type === 'uno') return this.sayUno(pid);
    if (m.type === 'catch') return this.catchPlayer(pid, m.target);
    if (m.type === 'play') return this.play(pid, m.ids, m.color);
    if (m.type === 'draw') return this.draw(pid);
    if (m.type === 'keep') return this.keep(pid);
    return 'Unknown move.';
  }

  play(pid, ids, color) {
    const hand = this.hands[pid];
    const cards = pick(hand, ids);
    if (!cards) return 'Select cards from your hand.';
    const first = cards[0];
    const last = cards[cards.length - 1];
    if (cards.length > 1 && !cards.every((c) => isNumber(c) && c.v === first.v)) {
      return 'Only number cards with the same number can go down together.';
    }
    const jumping = pid !== this.current;
    if (jumping) {
      if (!this.canJump(first)) return 'Not your turn. You can only jump in with the exact same card.';
    } else if (!this.canPlay(first, hand)) {
      if (hand.length === 1 && !isNumber(first)) return 'You cannot finish on an action card. Draw instead.';
      return 'That card does not match. Tap a matching card first.';
    }
    if (first.c === 'w' && !COLORS.includes(color)) return 'Pick a colour.';

    this.closeCatchWindow(pid);
    this.hands[pid] = hand.filter((c) => !cards.includes(c));
    this.discard.push(...cards);
    this.color = last.c === 'w' ? color : last.c;
    this.turn = this.order.indexOf(pid);
    this.drawn = false;
    this.fx.push({ t: 'play', from: pid, cards });
    if (jumping) this.fx.push({ t: 'say', pid, text: 'Jump-in!' });

    if (!this.hands[pid].length) {
      this.winner = pid;
      this.fx.push({ t: 'win', pid });
      return null;
    }

    const v = last.v;
    this.markOneCard(pid);
    if (v === 'skip') {
      this.step();
      this.fx.push({ t: 'special', v, target: this.current });
      this.step();
    } else if (v === 'rev') {
      this.dir *= -1;
      this.fx.push({ t: 'special', v });
      this.step(this.order.length === 2 ? 2 : 1);
    } else if (v === '+2' || v === '+4') {
      this.step();
      this.fx.push({ t: 'special', v, target: this.current });
      this.give(this.current, v === '+2' ? 2 : 4, v);
      this.step();
    } else {
      if (v === 'wild') this.fx.push({ t: 'special', v, color: this.color });
      this.step();
    }
    return null;
  }

  // Draw one card. If it fits you may play it or keep it, otherwise the turn passes.
  draw(pid) {
    if (pid !== this.current) return 'Not your turn.';
    const hand = this.hands[pid];
    if (this.drawn) return 'You already drew. Play that card or keep it.';
    if (hand.some((c) => this.canPlay(c, hand))) return 'You have a card you can play.';
    this.closeCatchWindow(pid);
    const [card] = this.give(pid, 1);
    if (card && this.canPlay(card, this.hands[pid])) this.drawn = true;
    else {
      this.fx.push({ t: 'say', pid, text: 'Pass' });
      this.step();
    }
    return null;
  }

  keep(pid) {
    if (pid !== this.current || !this.drawn) return 'There is nothing to keep.';
    this.fx.push({ t: 'say', pid, text: 'Pass' });
    this.step();
    return null;
  }

  sayUno(pid) {
    const size = this.hands[pid].length;
    if (size !== 1 && pid !== this.current) return 'Call Uno on your turn or when you have one card.';
    this.declared.add(pid);
    this.catchable.delete(pid);
    this.fx.push({ t: 'say', pid, text: 'Uno!' });
    return null;
  }

  catchPlayer(pid, target) {
    if (target === pid || !this.catchable.has(target)) return 'Too late to catch them.';
    this.fx.push({ t: 'say', pid, text: 'Caught you!' });
    this.give(target, 2, 'caught');
    return null;
  }

  // Keeps the game moving when a player has disconnected.
  skip(pid) {
    this.fx = [];
    if (this.current !== pid || this.winner) return 'Nothing to skip.';
    if (!this.drawn) this.give(pid, 1);
    this.step();
    return null;
  }

  waitingOn() { return this.current; }

  view(pid) {
    const hand = this.hands[pid];
    const mine = pid === this.current && !this.winner;
    return {
      kind: 'uno',
      hand,
      counts: Object.fromEntries(this.order.map((p) => [p, this.hands[p].length])),
      order: this.order,
      turn: this.current,
      dir: this.dir,
      top: this.top,
      under: this.discard.slice(-4, -1),
      color: this.color,
      deckSize: this.deck.length,
      playable: this.winner ? []
        : hand.filter((c) => (mine ? this.canPlay(c, hand) : this.canJump(c) && !(hand.length === 1 && !isNumber(c)))).map((c) => c.id),
      canDraw: mine && !this.drawn && !hand.some((c) => this.canPlay(c, hand)),
      canKeep: mine && this.drawn,
      catchable: [...this.catchable.keys()].filter((p) => p !== pid),
      declared: [...this.declared],
      winner: this.winner
    };
  }
}

module.exports = Uno;
