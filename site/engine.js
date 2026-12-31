// Network and reach calculation; no DOM, so node can test it.
const Engine = (() => {
  const RAD = Math.PI / 180, mx = lon => (lon + 180) / 360, my = lat => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2;
  const unmy = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;
  function decode(s) { const o = []; let i = 0, y = 0, x = 0; const n = () => { let r = 0, b, k = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += n(); x += n(); o.push(mx(x / 1e4), my(y / 1e4)); } return new Float64Array(o); }
  // rows: [u, v, metres, level mask, kind (1 ferry, 2 bridged gap, 3 link without a route, 4 the same, not needed once the junctions are loaded, 5 a shared journey, 7 boat with a timetable), route ids, polyline, 1 if it only goes from u to v]
  // more: rows that come on top of an earlier network
  function build(rows, more) { return join(more, parse(rows)); }
  function parse(rows) {
    return rows.map(r => { const p = decode(r[6]), c = new Float64Array(p.length / 2); let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
      for (let i = 0; i < p.length; i += 2) { if (i) { const k = 1 / Math.cosh(Math.PI * (1 - 2 * p[i + 1])); c[i / 2] = c[i / 2 - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) * k; } x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      const t = c[c.length - 1] || 1; for (let i = 0; i < c.length; i++) c[i] /= t; return { u: r[0], v: r[1], len: r[2], m: r[2], lv: r[3], f: r[4], r: r[5], p, c, box: [x0, y0, x1, y1], one: r[7] === 1 }; });
  }
  function join(more, ...lists) { // a network with these edges on top of it; the edges it had keep their place
    const E = (more ? more.E : []).concat(...lists), m = E.length; let n = more ? more.n : 0; for (const add of lists) for (const e of add) n = Math.max(n, e.u + 1, e.v + 1);
    const head = new Int32Array(n + 1); for (const e of E) { head[e.u + 1]++; head[e.v + 1]++; } for (let i = 0; i < n; i++) head[i + 1] += head[i];
    const at = head.slice(), list = new Int32Array(2 * m); E.forEach((e, i) => { list[at[e.u]++] = i; list[at[e.v]++] = i; }); return { E, n, head, list };
  }
  const back = (e, R) => e.one ? Infinity : R.D[e.v]; // the distance at the far end, for whoever enters the edge there
  const boat = e => e.f === 1 || e.f === 7;
  const open = (e, mask) => e.f === 2 || (e.f >= 3 ? (mask & 8) > 0 && !(e.f === 4 && mask & 16) : (e.lv & mask) > 0);
  // A boat costs its sailing time and not its distance: an hour at sea is an hour of the day's riding, a full day at sea a full day.
  // len is what an edge costs in metres of riding, m its real length. hours(e) gives the sailing time, or 0 for an edge that is ridden.
  const cost = (h, speed, perDay) => 1000 * speed * (perDay * Math.floor(h / 24) + Math.min(perDay, h % 24));
  function sail(G, hours, speed, perDay) { for (const e of G.E) { const h = hours(e); if (h) e.len = Math.max(1, cost(h, speed, perDay)); } }
  // Shortest distance from a point on an edge to every junction.
  function reach(G, s, mask) {
    const D = new Float64Array(G.n).fill(Infinity), via = new Int32Array(G.n).fill(-1), B = new Float64Array(G.n), hd = [], hn = [];
    const push = (d, x) => { let i = hd.length; hd.push(d); hn.push(x); while (i) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hn[i] = hn[p]; i = p; } hd[i] = d; hn[i] = x; };
    const pop = () => { const d = hd[0], x = hn[0], ld = hd.pop(), ln = hn.pop(), n = hd.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hd[c + 1] < hd[c]) c++; if (hd[c] >= ld) break; hd[i] = hd[c]; hn[i] = hn[c]; i = c; } hd[i] = ld; hn[i] = ln; } return [d, x]; };
    const e = G.E[s.e]; D[e.u] = s.t * e.len; via[e.u] = s.e; push(D[e.u], e.u); const b = (1 - s.t) * e.len; if (b < D[e.v]) { D[e.v] = b; via[e.v] = s.e; push(b, e.v); }
    while (hd.length) { const [d, x] = pop(); if (d > D[x]) continue; for (let k = G.head[x]; k < G.head[x + 1]; k++) { const i = G.list[k], q = G.E[i]; if (!open(q, mask) || q.one && q.v === x) continue; const y = q.u === x ? q.v : q.u, nd = d + q.len; if (nd < D[y]) { D[y] = nd; B[y] = B[x] + (boat(q) ? q.len : 0); via[y] = i; push(nd, y); } } }
    return { D, via, B, s, mask };
  }
  // A start on a loose piece: the network with one straight jump on top, from that piece to the closest spot of the main network.
  // R is the reach from the start, H the reach from a spot on the main network.
  function tie(G, R, H) {
    const at = i => { const e = G.E[i >> 1], p = e.p; return i & 1 ? [p[p.length - 2], p[p.length - 1]] : [p[0], p[1]]; }, node = i => i & 1 ? G.E[i >> 1].v : G.E[i >> 1].u;
    const closest = (x, y, D) => { let b = -1, s = Infinity; for (let i = 0; i < 2 * G.E.length; i++) { if (D[node(i)] === Infinity) continue; const [a, o] = at(i), d = (a - x) ** 2 + (o - y) ** 2; if (d < s) { s = d; b = i; } } return b; };
    let [x, y] = point(G.E[R.s.e], R.s.t), u = -1, v = -1; for (let k = 0; k < 3; k++) { v = closest(x, y, H.D); if (v < 0) return G; u = closest(...at(v), R.D); [x, y] = at(u); }
    const p = Float64Array.from([...at(u), ...at(v)]), k = 1 / Math.cosh(Math.PI * (1 - p[1] - p[3])), m = Math.max(1, Math.hypot(p[2] - p[0], p[3] - p[1]) * k * 40075016.7);
    return join(G, [{ u: node(u), v: node(v), len: m, m, lv: 8, f: 3, r: [], p, c: Float64Array.of(0, 1), box: [Math.min(p[0], p[2]), Math.min(p[1], p[3]), Math.max(p[0], p[2]), Math.max(p[1], p[3])] }]);
  }
  // Distance to a point t (0..1) along edge i.
  function dist(G, R, i, t) { const e = G.E[i]; let d = open(e, R.mask) ? Math.min(R.D[e.u] + t * e.len, back(e, R) + (1 - t) * e.len) : Infinity; if (i === R.s.e) d = Math.min(d, Math.abs(t - R.s.t) * e.len); return d; }
  // The part of that distance spent on boats, for a point on an edge that is ridden.
  function sailed(G, R, i, t) { const e = G.E[i], u = R.D[e.u] + t * e.len, v = back(e, R) + (1 - t) * e.len; return i === R.s.e && Math.abs(t - R.s.t) * e.len <= Math.min(u, v) || Math.min(u, v) === Infinity ? 0 : R.B[u <= v ? e.u : e.v]; }
  // The nearest and the farthest distance on each edge, so that a whole edge can be judged at once; Infinity where nobody gets.
  function span(G, R) {
    const m = G.E.length, lo = new Float64Array(m).fill(Infinity), hi = lo.slice();
    for (let i = 0; i < m; i++) { const e = G.E[i]; if (!open(e, R.mask)) continue; const a = R.D[e.u], b = back(e, R); if (i === R.s.e) { lo[i] = 0; hi[i] = Math.max(R.s.t, 1 - R.s.t) * e.len; } else if (a !== Infinity || b !== Infinity) { lo[i] = Math.min(a, b); hi[i] = a === Infinity ? b + e.len : b === Infinity ? a + e.len : Math.max(a, b, (a + b + e.len) / 2); } }
    return { lo, hi };
  }
  // Pieces of an edge as [t0, t1, d0, d1] within max metres.
  function pieces(G, R, i, max) {
    const e = G.E[i], o = [], L = e.len, a = R.D[e.u], b = back(e, R); if (!open(e, R.mask)) return o;
    if (i === R.s.e) { const q = max / L; o.push([R.s.t, Math.max(0, R.s.t - q), 0, Math.min(max, R.s.t * L)], [R.s.t, Math.min(1, R.s.t + q), 0, Math.min(max, (1 - R.s.t) * L)]); return o; }
    const meet = a === Infinity && b === Infinity ? 0 : a === Infinity ? 0 : b === Infinity ? 1 : Math.max(0, Math.min(1, (b - a + L) / (2 * L)));
    if (a < max && meet > 0) { const t = Math.min(meet, (max - a) / L); o.push([0, t, a, a + t * L]); } if (b < max && meet < 1) { const t = Math.min(1 - meet, (max - b) / L); o.push([1, 1 - t, b, b + t * L]); } return o;
  }
  // Path back to the start: list of [edge, from t, to t], start first.
  function path(G, R, i, t) {
    const e = G.E[i], L = e.len; if (i === R.s.e && Math.abs(t - R.s.t) * L <= Math.min(R.D[e.u] + t * L, back(e, R) + (1 - t) * L)) return [[i, R.s.t, t]];
    let x, o; if (R.D[e.u] + t * L <= back(e, R) + (1 - t) * L) { x = e.u; o = [[i, 0, t]]; } else { x = e.v; o = [[i, 1, t]]; }
    for (let g = 0; g < G.n; g++) { const k = R.via[x], q = G.E[k]; if (k === R.s.e && (Math.abs(R.D[x] - (q.u === x ? R.s.t : 1 - R.s.t) * q.len) < 1e-6)) { o.push([k, R.s.t, q.u === x ? 0 : 1]); break; } const y = q.u === x ? q.v : q.u; o.push([k, q.u === x ? 1 : 0, q.u === x ? 0 : 1]); x = y; } return o.reverse();
  }
  function point(e, t) { let k = 1; while (k < e.c.length - 1 && e.c[k] < t) k++; const a = e.c[k - 1], b = e.c[k], f = b > a ? (t - a) / (b - a) : 0; return [e.p[2 * k - 2] + (e.p[2 * k] - e.p[2 * k - 2]) * f, e.p[2 * k - 1] + (e.p[2 * k + 1] - e.p[2 * k - 1]) * f]; }
  function nearest(G, x, y, max, mask, R, kind = 0) { // kind: 0 signposted routes, 5 shared journeys and tours without signposts
    let b = null; for (let i = 0; i < G.E.length; i++) { const e = G.E[i], q = e.box; if (e.f !== kind || !open(e, mask) || x < q[0] - max || x > q[2] + max || y < q[1] - max || y > q[3] + max || (R && R.D[e.u] === Infinity && i !== R.s.e)) continue;
      for (let k = 2; k < e.p.length; k += 2) { const ax = e.p[k - 2], ay = e.p[k - 1], bx = e.p[k] - ax, by = e.p[k + 1] - ay, L = bx * bx + by * by, f = L ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L)) : 0, d = Math.hypot(x - ax - f * bx, y - ay - f * by); if (d < max) { max = d; b = { e: i, t: e.c[k / 2 - 1] + (e.c[k / 2] - e.c[k / 2 - 1]) * f }; } } } return b; }
  return { build, parse, join, span, sail, sailed, boat, reach, tie, dist, pieces, path, point, nearest, mx, my, unmy };
})();
if (typeof module !== 'undefined') module.exports = Engine;
