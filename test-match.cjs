// Checks the drawn-profile search on the real network: draws the profile of an existing ride and looks for it.
const assert = require('node:assert'), fs = require('node:fs'), M = require('./site/match.js');
const net = M.join(['50.5_3'].map(k => M.cell(JSON.parse(fs.readFileSync(`${__dirname}/site/teken/${k}.json`))))), G = M.build(net.rows, net.points);
assert.deepEqual(M.unpack('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 2), [3850000, -12020000, 4070000, -12095000, 4325200, -12645300]);
assert.equal(M.climb([0, 50, 20, 60]), 90); assert.equal(M.climb([0, 2, 0, 2, 0]), 0); assert.equal(M.climb([50, 0, 30]), 30);
const same = M.compare([0, 10, 0], [0, 10, 0]); assert.equal(same.off, 0); assert.equal(same.shape, 0);
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const numbered = G.points.map((p, i) => i).filter(i => G.points[i][2] && G.points[i][0] > 50.74 && G.points[i][0] < 50.88 && G.points[i][1] > 3.5 && G.points[i][1] < 3.85);
const found = [], other = [], ms = [];
for (let n = 0, g = 0; n < 12 && g < 60; g++) {
  const s = numbered[Math.floor(rnd() * numbered.length)], D = 25000 + rnd() * 35000, wild = Array.from({ length: 9 }, () => rnd() * 90 - 45), rides = M.search(G, s, [0, ...wild, 0], D, { width: 60, per: 2 }); // a ride nobody searched for on shape
  if (!rides.length) continue; n++; const ride = rides[Math.floor(rnd() * rides.length)], p = M.profile(G, ride, 100);
  const t = Date.now(), best = M.find(G, [s], p.h, p.len); ms.push(Date.now() - t); assert(best.length);
  const r = best[0]; assert(Math.abs(r.len - p.len) <= .061 * p.len); r.arcs.forEach((k, i) => i && assert.equal(G.A[r.arcs[i - 1]].b, G.A[k].a)); assert.equal(G.A[r.arcs[0]].a, s); assert.equal(G.A[r.arcs.at(-1)].b, s);
  found.push(r.off); other.push((x => x ? M.compare(M.profile(G, x).h, p.h).off : NaN)(M.search(G, s, [0, 0], p.len)[0]));
  if (process.argv.includes('-v')) console.log(G.points[s][2], (p.len / 1000).toFixed(1), 'km', Math.round(M.climb(p.h)), 'm up: off', r.off.toFixed(1), 'm, flattest ride', other.at(-1).toFixed(1), 'm,', ms.at(-1), 'ms, twice', Math.round(r.twice), best.map(b => b.off.toFixed(1)).join(' '));
}
assert(other.every(x => x > 0));
assert(found.length === 12 && mean(found) < 5 && mean(found) < mean(other) / 2, 'search does not find known rides'); console.log('match ok: mean', mean(found).toFixed(1), 'm off, against', mean(other).toFixed(1), 'm for the flattest ride of that length;', Math.max(...ms), 'ms at most');
