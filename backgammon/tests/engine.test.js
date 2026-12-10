// Run: node backgammon/tests/engine.test.js
const E = require('../engine.js');
const assert = require('assert');
const { WHITE, BLACK } = E;

function empty() { return { pts: new Array(24).fill(0), bar: [0, 0], off: [0, 0] }; }

// Must play the larger die when only one can be played.
{
  const s = empty();
  s.pts[0] = 1; s.off[0] = 14;                 // white checker on its 1-point... trivially bears off
  s.pts[23] = -15;
  const m = E.allowedMoves(s, WHITE, [2, 5]);
  assert(m.every((x) => x.die === 5), 'larger die rule (bear-off)');
}
{
  // White at idx 10; 6 lands on 4 (open) then 1 lands on 3 (blocked), 1 first lands on 9 (blocked).
  const s = empty();
  s.pts[10] = 1; s.off[0] = 14;
  s.pts[9] = -2; s.pts[3] = -2; s.pts[23] = -11;
  const m = E.allowedMoves(s, WHITE, [6, 1]);
  assert.strictEqual(m.length, 1); assert.strictEqual(m[0].die, 6);
}
// Must use both dice when possible.
{
  const s = empty();
  s.pts[12] = 1; s.off[0] = 14;
  s.pts[6] = -2; s.pts[23] = -13; // 12-6=6 blocked; 12-5=7 then 7-6=1 ok; 12-6 blocked
  const m = E.allowedMoves(s, WHITE, [6, 5]);
  assert.strictEqual(m.length, 1); assert.strictEqual(m[0].die, 5);
}
// Bar must be entered first; blocked entry -> no moves.
{
  const s = E.initialState();
  s.pts[23] = 1; s.bar[0] = 1;
  for (let i = 18; i < 24; i++) s.pts[i] = -2;
  s.pts[0] = 0; s.pts[11] = 0; s.pts[16] = 0;
  s.pts[18] = -3;
  assert.strictEqual(E.allowedMoves(s, WHITE, [3, 4]).length, 0);
}
// Overshoot bear-off only from the rearmost point.
{
  const s = empty();
  s.pts[1] = 1; s.pts[3] = 1; s.off[0] = 13; s.pts[23] = -15;
  const m = E.singleMoves(s, WHITE, 6);
  assert.deepStrictEqual(m.filter((x) => x.to === 'off').map((x) => x.from), [3]);
}
// Win values
{
  const s = empty(); s.off[0] = 15; s.pts[20] = -15;
  assert.strictEqual(E.winValue(s, WHITE), 2);
  s.pts[20] = -14; s.pts[2] = -1;
  assert.strictEqual(E.winValue(s, WHITE), 3);
}

// Self-play stress: checker conservation, every legal turn uses the max dice.
let seed = 12345;
const rng = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
const die = () => 1 + Math.floor(rng() * 6);
const levels = ['easy', 'normal', 'hard'];
let games = 0, plies = 0, t0 = Date.now();
const results = { 0: 0, 1: 0 };
for (let g = 0; g < 60; g++) {
  let s = E.initialState(), p = g % 2;
  const lv = [levels[g % 3], levels[(g + 1) % 3]];
  for (let turn = 0; turn < 1000; turn++) {
    const dice = E.expandDice(die(), die());
    const max = E.maxPlayable(s, p, dice);
    const t = E.chooseTurn(s, p, dice, lv[p] === 'hard' && g % 6 ? 'normal' : lv[p], rng);
    assert.strictEqual(t.moves.length, max, 'turn uses max dice');
    // replay via allowedMoves to make sure the UI path agrees with the AI path
    let st = s, rem = dice.slice();
    for (const m of t.moves) {
      const ok = E.allowedMoves(st, p, rem).some((a) => a.from === m.from && a.to === m.to && a.die === m.die);
      if(!ok){console.log(JSON.stringify({s,p,dice,moves:t.moves,allowed:E.allowedMoves(st,p,rem)}));} assert(ok, 'AI move is allowed');
      st = E.applyMove(st, p, m); rem = E.removeDie(rem, m.die);
    }
    assert.strictEqual(E.allowedMoves(st, p, rem).length, 0, 'nothing left to play');
    s = t.state; plies++;
    assert.strictEqual(E.checkerTotal(s, 0), 15); assert.strictEqual(E.checkerTotal(s, 1), 15);
    const w = E.winner(s);
    if (w >= 0) { results[w]++; break; }
    p = 1 - p;
  }
  assert(E.winner(s) >= 0, 'game finished');
  games++;
}
console.log(`rules ok; ${games} self-play games, ${plies} turns in ${Date.now() - t0} ms; wins`, results);

// Strength check: normal vs easy should win clearly.
seed = 999; let normalWins = 0;
for (let g = 0; g < 100; g++) {
  let s = E.initialState(), p = g % 2;
  while (E.winner(s) < 0) { s = E.chooseTurn(s, p, E.expandDice(die(), die()), p === 0 ? 'normal' : 'easy', rng).state; p = 1 - p; }
  if (E.winner(s) === 0) normalWins++;
}
console.log(`normal beat easy ${normalWins}/100`);

// ---- Doubling cube ----
{
  assert(E.canDouble({ value: 1, owner: -1 }, WHITE), 'centred cube');
  assert(E.canDouble({ value: 2, owner: WHITE }, WHITE), 'owner may redouble');
  assert(!E.canDouble({ value: 2, owner: BLACK }, WHITE), 'non-owner may not');
  assert(!E.canDouble({ value: 64, owner: WHITE }, WHITE), 'cube tops out at 64');
  // Win probabilities are monotone and sane.
  const start = E.winProbOnRoll(E.initialState(), WHITE);
  assert(start > 0.4 && start < 0.65, 'opening position is close to even: ' + start);
  assert(!E.shouldDouble(E.initialState(), WHITE, 'normal'), 'no double at the start');
  assert(E.shouldTake(E.initialState(), BLACK, 'normal'), 'easy take at the start');
  // White crushing in a race: double, and Black drops.
  const r = empty(); r.off[0] = 5; r.pts[2] = 5; r.pts[4] = 5; r.pts[20] = -5; r.pts[19] = -5; r.pts[18] = -5;
  assert(E.shouldDouble(r, WHITE, 'normal'), 'double when far ahead in a race');
  assert(!E.shouldTake(r, BLACK, 'normal'), 'drop when far behind in a race');
  // Black has 3 checkers on the bar against a 5-point board: White should double, Black should drop.
  const c = E.initialState();
  c.pts[0] = 0; c.pts[11] = -4; c.bar[1] = 3;
  c.pts[5] = 3; c.pts[4] = 2; c.pts[3] = 2; c.pts[2] = 2; c.pts[1] = 2; c.pts[7] = 2; c.pts[12] = 2; c.pts[23] = 0;
  assert.strictEqual(E.checkerTotal(c, 0), 15); assert.strictEqual(E.checkerTotal(c, 1), 15);
  const pc = E.winProbOnRoll(c, WHITE);
  assert(pc > 0.7, 'closeout is a big favourite: ' + pc);
  assert(!E.shouldTake(c, BLACK, 'normal'), 'drop a closeout');
  console.log('cube ok (start', start.toFixed(2) + ', closeout', pc.toFixed(2) + ')');
}
