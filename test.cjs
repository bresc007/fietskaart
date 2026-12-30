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
// a shared journey (kind 5) links the island, and only while the loose pieces may be joined
const J = E.build([[4, 5, 70000, 8, 5, [2], pl([[50.2, 5.2], [51, 6]])]], G);
near(E.reach(J, { e: 0, t: .4 }, 15).D[5], 91000); assert.equal(E.reach(J, { e: 0, t: .4 }, 7).D[5], Infinity); assert.equal(E.nearest(J, E.mx(5.6), E.my(50.6), .001, 15), null);
console.log('engine ok');
