// Fits the win-probability curves used by the doubling cube.
// Run: node backgammon/tests/calibrate-cube.js [games]
// Plays Normal vs Normal, records each position after a move, and fits
// P(mover wins) = sigmoid(a * feature + b) separately for contact and race positions.
const E = require('../engine.js');
let seed = 2024;
const rng = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
const die = () => 1 + Math.floor(rng() * 6);
const N = +process.argv[2] || 3000;
const data = { contact: [], race: [] };
for (let g = 0; g < N; g++) {
  let s = E.initialState(), p = g % 2;
  const rec = [];
  while (E.winner(s) < 0) {
    s = E.chooseTurn(s, p, E.expandDice(die(), die()), 'normal', rng).state;
    if (E.winner(s) < 0) { const f = E.cubeFeature(s, p); rec.push([f, p]); }
    p = 1 - p;
  }
  const w = E.winner(s);
  for (const [f, mover] of rec) data[f.race ? 'race' : 'contact'].push([f.x, mover === w ? 1 : 0]);
}
// Equal-count bins, then pool adjacent violators so the table only goes up.
function table(rows, nb) {
  rows.sort((a, b) => a[0] - b[0]);
  let bins = [];
  for (let k = 0; k < nb; k++) {
    const part = rows.slice(Math.floor(k * rows.length / nb), Math.floor((k + 1) * rows.length / nb));
    bins.push({ x: part.reduce((t, r) => t + r[0], 0) / part.length, y: part.reduce((t, r) => t + r[1], 0) / part.length, n: part.length });
  }
  for (let changed = true; changed;) {
    changed = false;
    for (let k = 1; k < bins.length; k++) {
      if (bins[k].y < bins[k - 1].y) {
        const a = bins[k - 1], b = bins[k], n = a.n + b.n;
        bins.splice(k - 1, 2, { x: (a.x * a.n + b.x * b.n) / n, y: (a.y * a.n + b.y * b.n) / n, n });
        changed = true; break;
      }
    }
  }
  return bins.map((b) => [+b.x.toFixed(3), +b.y.toFixed(3)]);
}
const out = { contact: table(data.contact, 30), race: table(data.race, 20) };
console.log(N, 'games;', data.contact.length, 'contact /', data.race.length, 'race positions');
console.log('    contact: ' + JSON.stringify(out.contact) + ',');
console.log('    race: ' + JSON.stringify(out.race) + ',');
