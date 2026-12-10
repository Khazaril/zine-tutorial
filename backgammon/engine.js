/*
 * Backgammon rules engine + computer opponent.
 * Pure logic, no DOM: works in the browser (window.BGEngine) and in Node (module.exports).
 *
 * Board model
 *   pts[0..23]  checker counts: positive = White, negative = Black.
 *               White moves 23 -> 0 and bears off below 0 (White's home = 0..5).
 *               Black moves 0 -> 23 and bears off above 23 (Black's home = 18..23).
 *   bar[p], off[p]  counts for player p (0 = White, 1 = Black).
 */
(function (root) {
  'use strict';

  const WHITE = 0, BLACK = 1;
  const BAR = 'bar', OFF = 'off';
  const sign = (p) => (p === WHITE ? 1 : -1);

  function initialState() {
    const pts = new Array(24).fill(0);
    pts[23] = 2; pts[12] = 5; pts[7] = 3; pts[5] = 5;
    pts[0] = -2; pts[11] = -5; pts[16] = -3; pts[18] = -5;
    return { pts, bar: [0, 0], off: [0, 0] };
  }

  function clone(s) {
    return { pts: s.pts.slice(), bar: s.bar.slice(), off: s.off.slice() };
  }

  function own(s, p, i) { const v = s.pts[i] * sign(p); return v > 0 ? v : 0; }
  function opp(s, p, i) { const v = -s.pts[i] * sign(p); return v > 0 ? v : 0; }

  function stateKey(s) {
    return s.pts.join(',') + '|' + s.bar[0] + ',' + s.bar[1] + '|' + s.off[0] + ',' + s.off[1];
  }

  function entryPoint(p, d) { return p === WHITE ? 24 - d : d - 1; }

  function allHome(s, p) {
    if (s.bar[p]) return false;
    if (p === WHITE) { for (let i = 6; i < 24; i++) if (s.pts[i] > 0) return false; }
    else { for (let i = 0; i < 18; i++) if (s.pts[i] < 0) return false; }
    return true;
  }

  /** Every legal single-checker move for one die value (ignores the "use both dice" rules). */
  function singleMoves(s, p, d) {
    const res = [];
    if (s.bar[p] > 0) {
      const t = entryPoint(p, d);
      const o = opp(s, p, t);
      if (o < 2) res.push({ from: BAR, to: t, die: d, hit: o === 1 });
      return res;
    }
    const dir = p === WHITE ? -1 : 1;
    const home = allHome(s, p);
    for (let i = 0; i < 24; i++) {
      if (!own(s, p, i)) continue;
      const t = i + dir * d;
      if (t >= 0 && t < 24) {
        const o = opp(s, p, t);
        if (o < 2) res.push({ from: i, to: t, die: d, hit: o === 1 });
      } else if (home) {
        const dist = p === WHITE ? i + 1 : 24 - i;
        if (dist === d) {
          res.push({ from: i, to: OFF, die: d, hit: false });
        } else if (d > dist) {
          // Overshoot is only allowed from the rearmost occupied point.
          let further = false;
          if (p === WHITE) { for (let j = i + 1; j < 6; j++) if (s.pts[j] > 0) { further = true; break; } }
          else { for (let j = i - 1; j >= 18; j--) if (s.pts[j] < 0) { further = true; break; } }
          if (!further) res.push({ from: i, to: OFF, die: d, hit: false });
        }
      }
    }
    return res;
  }

  function applyMove(s, p, m) {
    const n = clone(s), sg = sign(p);
    if (m.from === BAR) n.bar[p]--; else n.pts[m.from] -= sg;
    if (m.to === OFF) {
      n.off[p]++;
    } else {
      if (opp(n, p, m.to) === 1) { n.pts[m.to] = 0; n.bar[1 - p]++; }
      n.pts[m.to] += sg;
    }
    return n;
  }

  function expandDice(d1, d2) { return d1 === d2 ? [d1, d1, d1, d1] : [d1, d2]; }

  function removeDie(dice, d) {
    const r = dice.slice();
    r.splice(r.indexOf(d), 1);
    return r;
  }

  function diceKey(dice) { return dice.slice().sort().join(''); }

  /** The largest number of dice that can be played from this position. */
  function maxPlayable(s, p, dice, memo) {
    if (!dice.length) return 0;
    memo = memo || new Map();
    const key = stateKey(s) + '#' + diceKey(dice);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let best = 0;
    const tried = new Set();
    outer: for (const d of dice) {
      if (tried.has(d)) continue;
      tried.add(d);
      const rest = removeDie(dice, d);
      for (const m of singleMoves(s, p, d)) {
        const v = 1 + maxPlayable(applyMove(s, p, m), p, rest, memo);
        if (v > best) { best = v; if (best === dice.length) break outer; }
      }
    }
    memo.set(key, best);
    return best;
  }

  /**
   * Single moves that are legal right now, under the full rules:
   * you must play as many dice as possible, and if only one of two
   * different dice can be played, you must play the larger one.
   */
  function allowedMoves(s, p, dice) {
    const memo = new Map();
    const total = maxPlayable(s, p, dice, memo);
    if (total === 0) return [];
    let out = [];
    const tried = new Set();
    for (const d of dice) {
      if (tried.has(d)) continue;
      tried.add(d);
      const rest = removeDie(dice, d);
      for (const m of singleMoves(s, p, d)) {
        if (1 + maxPlayable(applyMove(s, p, m), p, rest, memo) === total) out.push(m);
      }
    }
    if (total === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const hi = Math.max(dice[0], dice[1]);
      if (out.some((m) => m.die === hi)) out = out.filter((m) => m.die === hi);
    }
    return out;
  }

  /** All distinct legal complete turns: [{moves, state}]. */
  function legalTurns(s, p, dice) {
    const memo = new Map();
    const total = maxPlayable(s, p, dice, memo);
    if (total === 0) return [{ moves: [], state: s }];
    const results = new Map();
    const visited = new Set();
    function rec(st, rem, moves) {
      if (moves.length === total) {
        const k = stateKey(st);
        if (!results.has(k)) results.set(k, { moves, state: st });
        return;
      }
      const vk = stateKey(st) + '#' + diceKey(rem);
      if (visited.has(vk)) return;
      visited.add(vk);
      const need = total - moves.length - 1;
      const tried = new Set();
      for (const d of rem) {
        if (tried.has(d)) continue;
        tried.add(d);
        const rest = removeDie(rem, d);
        for (const m of singleMoves(st, p, d)) {
          const ns = applyMove(st, p, m);
          if (maxPlayable(ns, p, rest, memo) === need) rec(ns, rest, moves.concat([m]));
        }
      }
    }
    if (total === 1) {
      // allowedMoves already applies the "play the larger die" rule.
      for (const m of allowedMoves(s, p, dice)) {
        const ns = applyMove(s, p, m);
        const k = stateKey(ns);
        if (!results.has(k)) results.set(k, { moves: [m], state: ns });
      }
    } else {
      rec(s, dice, []);
    }
    return [...results.values()];
  }

  function winner(s) {
    if (s.off[WHITE] === 15) return WHITE;
    if (s.off[BLACK] === 15) return BLACK;
    return -1;
  }

  /** 1 = single game, 2 = gammon, 3 = backgammon. */
  function winValue(s, w) {
    const l = 1 - w;
    if (s.off[l] > 0) return 1;
    if (s.bar[l] > 0) return 3;
    for (let i = 0; i < 24; i++) {
      const inWinnersHome = w === WHITE ? i < 6 : i >= 18;
      if (inWinnersHome && own(s, l, i) > 0) return 3;
    }
    return 2;
  }

  function pipCount(s, p) {
    let t = s.bar[p] * 25;
    for (let i = 0; i < 24; i++) {
      const c = own(s, p, i);
      if (c) t += c * (p === WHITE ? i + 1 : 24 - i);
    }
    return t;
  }

  function checkerTotal(s, p) {
    let t = s.bar[p] + s.off[p];
    for (let i = 0; i < 24; i++) t += own(s, p, i);
    return t;
  }

  // ---------------------------------------------------------------------------
  // Computer opponent: a hand-tuned positional evaluation, plus (on Hard) a
  // one-ply look-ahead over all 21 possible replies.
  // ---------------------------------------------------------------------------

  /** Player p's checkers in p's own frame: index 0 = p's 1-point, 23 = p's 24-point. */
  function frame(s, p) {
    const me = new Array(24), them = new Array(24);
    for (let i = 0; i < 24; i++) {
      const idx = p === WHITE ? i : 23 - i;
      me[i] = own(s, p, idx);
      them[i] = opp(s, p, idx);
    }
    return { me, them, myBar: s.bar[p], theirBar: s.bar[1 - p], myOff: s.off[p], theirOff: s.off[1 - p] };
  }

  // Value of owning (2+ checkers on) each point, in our own frame.
  const POINT_VALUE = [
    4, 6, 8, 10, 14, 13,        // home board: 1..6 (5-point most valuable)
    11, 7, 3, 2, 2, 2,          // bar point, 8-point, outfield
    1.5, 1.5, 1.5, 1.5, 1.5, 1.5,
    5, 9, 7, 5, 3, 3,           // anchors in opponent's home (their 6..1)
  ];
  const PRIME_BONUS = [0, 0, 2, 6, 12, 22, 38];

  /** Positional features for "me" in frame f. blotWeight scales the risk of our blots. */
  function positional(f, blotWeight) {
    const { me, them, theirBar } = f;
    let score = 0;
    let run = 0, bestRun = 0;
    for (let i = 0; i < 24; i++) {
      if (me[i] >= 2) {
        score += POINT_VALUE[i];
        run++; if (run > bestRun) bestRun = run;
        if (me[i] > 3) score -= (me[i] - 3) * 1.5;
      } else {
        run = 0;
      }
    }
    score += PRIME_BONUS[Math.min(bestRun, 6)];

    // Closed points in our home while the opponent is on the bar.
    if (theirBar) {
      let closed = 0;
      for (let i = 0; i < 6; i++) if (me[i] >= 2) closed++;
      score += theirBar * (4 + closed * closed * 1.2);
    }

    // Blot exposure. Opponent checkers move from our low indices to high ones,
    // so a blot at i can be hit by checkers at j < i (or from the bar, j = -1).
    if (blotWeight) {
      for (let i = 0; i < 24; i++) {
        if (me[i] !== 1) continue;
        let shots = 0;
        if (theirBar) { const d = i + 1; shots += d <= 6 ? 1 : d <= 12 ? 0.3 : 0; }
        for (let j = 0; j < i; j++) {
          if (!them[j]) continue;
          const d = i - j;
          if (d <= 6) shots += 1; else if (d <= 12) shots += 0.3;
        }
        if (!shots) continue;
        const prob = Math.min(0.85, shots * 0.3);
        const pipsLost = 24 - i;
        score -= blotWeight * prob * (pipsLost * 0.5 + 5);
      }
    }
    return score;
  }

  function evaluate(s, p) {
    const w = winner(s);
    if (w === p) return 10000 + winValue(s, p) * 100;
    if (w === 1 - p) return -10000 - winValue(s, 1 - p) * 100;

    const f = frame(s, p);
    const myPip = pipCount(s, p), theirPip = pipCount(s, 1 - p);

    // Is there still contact? (Some opponent checker sits behind one of ours.)
    let myMax = -1, theirMin = 24;
    if (f.myBar) myMax = 24; else for (let i = 23; i >= 0; i--) if (f.me[i]) { myMax = i; break; }
    if (f.theirBar) theirMin = -1; else for (let i = 0; i < 24; i++) if (f.them[i]) { theirMin = i; break; }
    const contact = myMax > theirMin;

    if (!contact) {
      // Pure race: pip count, plus a nudge to get checkers off / not stack deep.
      let wastage = 0;
      for (let i = 0; i < 6; i++) if (f.me[i] > 2) wastage += (f.me[i] - 2) * 0.4;
      return (theirPip - myPip) + f.myOff * 2.5 - wastage;
    }

    const rf = frame(s, 1 - p);
    return (theirPip - myPip) * 0.9
      + positional(f, 1.0)
      - positional(rf, 0.35);
  }

  const ALL_ROLLS = (() => {
    const r = [];
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) r.push({ dice: expandDice(a, b), weight: a === b ? 1 : 2 });
    return r;
  })();

  /**
   * Pick a turn for player p. level: 'easy' | 'normal' | 'hard'.
   * Returns {moves, state}.
   */
  function chooseTurn(s, p, dice, level, rng) {
    rng = rng || Math.random;
    const turns = legalTurns(s, p, dice);
    if (turns.length === 1) return turns[0];

    let scored = turns.map((t) => ({ t, v: evaluate(t.state, p) }));

    if (level === 'easy') {
      for (const x of scored) x.v += (rng() - 0.5) * 70;
    } else if (level === 'hard') {
      scored.sort((a, b) => b.v - a.v);
      const top = scored.slice(0, 6);
      for (const x of top) {
        if (winner(x.t.state) === p) { x.v = 1e9; continue; }
        let total = 0;
        for (const r of ALL_ROLLS) {
          const replies = legalTurns(x.t.state, 1 - p, r.dice);
          let bestV = -Infinity;
          for (const rep of replies) {
            const v = evaluate(rep.state, 1 - p);
            if (v > bestV) bestV = v;
          }
          // After their reply it is our turn, so score it from their side, negated.
          total -= r.weight * bestV;
        }
        x.v = total / 36;
      }
      scored = top;
    }

    let best = scored[0];
    for (const x of scored) if (x.v > best.v) best = x;
    return best.t;
  }

  const api = {
    WHITE, BLACK, BAR, OFF,
    initialState, clone, own, opp, stateKey, allHome,
    singleMoves, applyMove, expandDice, removeDie,
    maxPlayable, allowedMoves, legalTurns,
    winner, winValue, pipCount, checkerTotal,
    evaluate, chooseTurn,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BGEngine = api;
})(typeof window !== 'undefined' ? window : this);
