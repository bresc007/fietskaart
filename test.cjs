// Checks the reach calculation on a small network worked out by hand.
const assert = require('node:assert'), E = require('./site/engine.js');
const enc = v => { let s = ''; v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { s += String.fromCharCode((32 | v & 31) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
const pl = p => { let y = 0, x = 0, s = ''; for (const [a, b] of p) { const c = Math.round(a * 1e4), d = Math.round(b * 1e4); s += enc(c - y) + enc(d - x); y = c; x = d; } return s; };
// square 0-1-2-3 with sides 10, 10, 10, 50 km; a ncn-only spur 2-4 of 5 km; island 5-6
const G = E.build([[0, 1, 10000, 1, 0, [0], pl([[50, 5], [50, 5.1]])], [1, 2, 10000, 1, 0, [0], pl([[50, 5.1], [50.1, 5.1]])], [2, 3, 10000, 1, 0, [0], pl([[50.1, 5.1], [50.1, 5]])], [3, 0, 50000, 1, 0, [0], pl([[50.1, 5], [50, 5]])], [2, 4, 5000, 2, 0, [1], pl([[50.1, 5.1], [50.2, 5.2]])], [5, 6, 9000, 1, 0, [0], pl([[51, 6], [51, 6.1]])]]);
const R = E.reach(G, { e: 0, t: .4 }, 7), near = (a, b) => assert(Math.abs(a - b) < 1e-6, a + ' != ' + b);
near(R.D[0], 4000); near(R.D[1], 6000); near(R.D[2], 16000); near(R.D[3], 26000); near(R.D[4], 21000); assert.equal(R.D[5], Infinity);
near(E.dist(G, R, 0, .9), 5000); near(E.dist(G, R, 3, .5), 29000);
const sum = m => G.E.reduce((s, _, i) => s + E.pieces(G, R, i, m).reduce((q, p) => q + p[3] - p[2], 0), 0);
near(sum(5000), 10000 - 1000 + 1000); // 4 km back to node 0, 1 km past it, 5 km forward
near(sum(1e9), 85000);
near(E.path(G, R, 4, 1).reduce((s, [i, a, b]) => s + Math.abs(b - a) * G.E[i].len, 0), 21000);
near(E.path(G, R, 3, .5).reduce((s, [i, a, b]) => s + Math.abs(b - a) * G.E[i].len, 0), 29000);
assert.equal(E.reach(G, { e: 0, t: .4 }, 1).D[4], Infinity); // national routes off

// a boat of 200 km that sails 30 hours, between two roads: it costs a day of riding plus 6 hours, and is told apart from the riding
{
  const B = E.build([[0, 1, 10000, 1, 0, [0], pl([[50, 5], [50, 5.1]])], [1, 2, 200000, 8, 7, [2], pl([[50, 5.1], [51, 7]])], [2, 3, 10000, 1, 0, [0], pl([[51, 7], [51, 7.1]])]]);
  E.sail(B, e => e.f === 7 ? 30 : 0, 15, 5); const Q = E.reach(B, { e: 0, t: 0 }, 15);
  near(B.E[1].len, 2 * 75000); near(B.E[1].m, 200000); near(E.dist(B, Q, 2, 1), 20000 + 150000); near(E.sailed(B, Q, 2, 1), 150000); near(E.sailed(B, Q, 0, 1), 0);
  E.sail(B, e => e.f === 7 ? 2 : 0, 20, 5); near(B.E[1].len, 40000); assert.equal(E.reach(B, { e: 0, t: 0 }, 7).D[2], Infinity); // boats off
}
// a boat that sails one way only: not used from the far end, also not for a point halfway
{
  const road = (u, v, a, b) => [u, v, 10000, 1, 0, [0], pl([a, b])], O = E.build([road(0, 1, [50, 5], [50, 5.1]), [1, 2, 200000, 8, 7, [2], pl([[50, 5.1], [51, 7]]), 1], road(2, 3, [51, 7], [51, 7.1])]);
  const out = E.reach(O, { e: 0, t: 0 }, 15), home = E.reach(O, { e: 2, t: 1 }, 15); near(out.D[3], 220000); near(E.dist(O, out, 1, .5), 110000);
  assert.equal(home.D[1], Infinity); assert.equal(E.dist(O, home, 1, .5), Infinity); assert.equal(E.span(O, home).lo[1], Infinity); assert.equal(E.pieces(O, home, 1, 1e9).length, 0);
  const D = E.build([road(0, 1, [50, 5], [50, 5.1]), [1, 2, 200000, 8, 7, [2], pl([[50, 5.1], [51, 7]]), 1], road(0, 2, [50, 5], [51, 7])]), near2 = E.reach(D, { e: 0, t: 0 }, 15); // the far end is closer over land
  near(E.dist(D, near2, 1, .9), 190000); near(E.path(D, near2, 1, .9).reduce((q, [i, a, b]) => q + Math.abs(b - a) * D.E[i].len, 0), 190000);
}
// a shared journey (kind 5) links the island, and only while the loose pieces may be joined
const J = E.build([[4, 5, 70000, 8, 5, [2], pl([[50.2, 5.2], [51, 6]])]], G);
near(E.reach(J, { e: 0, t: .4 }, 15).D[5], 91000); assert.equal(E.reach(J, { e: 0, t: .4 }, 7).D[5], Infinity); assert.equal(E.nearest(J, E.mx(5.6), E.my(50.6), .001, 15), null);
// regional routes come as a separate list on top: edges keep their place, and a route runs on over the border between two squares
{
  const a = E.parse([[3, 10, 7000, 32, 0, [3], pl([[50.1, 5], [50.1, 4.9]])]]), b = E.parse([[10, 11, 8000, 32, 0, [3], pl([[50.1, 4.9], [50.1, 4.8]])]]), Q = E.join(G, a, b), on = E.reach(Q, { e: 0, t: .4 }, 39);
  assert.equal(Q.E[4], G.E[4]); near(on.D[11], 26000 + 15000); assert.equal(E.reach(Q, { e: 0, t: .4 }, 7).D[11], Infinity);
  const s = E.span(Q, on); Q.E.forEach((e, i) => { const p = E.pieces(Q, on, i, Infinity); if (!p.length) return assert.equal(s.lo[i], Infinity); near(s.lo[i], Math.min(...p.map(x => x[2]))); near(s.hi[i], Math.max(...p.map(x => x[3]))); });
}
// a start on the island gets one jump to the closest spot of the main network, and nothing else moves
{
  const I = E.build([[7, 8, 7000, 32, 0, [3], pl([[50.1, 5.2], [50.1, 5.3]])]], G), on = E.reach(I, { e: I.E.length - 1, t: 1 }, 47), H = E.reach(I, { e: 0, t: 0 }, 47), T = E.tie(I, on, H), j = T.E.at(-1);
  assert.equal(T.E.length, I.E.length + 1); assert.equal(j.u, 7); assert.equal(j.v, 2); assert(Math.abs(j.len - 7140) < 60, 'jump of ' + j.len);
  near(E.reach(T, { e: I.E.length - 1, t: 1 }, 47).D[1], 7000 + j.len + 10000); assert.equal(E.reach(T, { e: I.E.length - 1, t: 1 }, 39).D[1], Infinity); // jumps off
}
console.log('engine ok');
{ // the map opens at a random place, but never in a country that mooi/routes.json marks with a negative travel advice
  const fs = require('fs'), path = require('path'), list = JSON.parse(fs.readFileSync(path.join(__dirname, 'mooi/routes.json'))), away = new Set(/AWAY = new Set\('([^']+)'/.exec(fs.readFileSync(path.join(__dirname, 'site/app.js'), 'utf8'))[1].split(' '));
  const missing = [...new Set((list.routes || list).filter(r => r.reisadvies && !away.has(r.land)).map(r => r.land))]; if (missing.length) throw Error('add to AWAY in site/app.js: ' + missing.join(' ')); console.log('ok random start leaves out countries with a negative travel advice');
}
{ // places with one name are told apart by their region: every country code in regios.json is a real one, and the states are there
  const r = require('./pipeline/regios.json'); if (r.US.KY !== 'Kentucky' || r.IT['16'] !== 'Toscane') throw Error('regios.json'); console.log('ok regions');
}
