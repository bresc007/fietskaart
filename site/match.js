// Finds rides whose height profile looks like a drawn one. No DOM: runs as a worker, and in node for the test.
//
// Search: a beam search over the network, layer by layer in distance ridden. Every partial ride carries the
// squared height difference with the drawing so far; per layer only the best ones go on. Rides that can no
// longer get back to the start in time are dropped, and riding the same road twice costs extra.
const Match = (() => {
  const BIN = 250;
  // Numbers packed as text: differences, five bits per character; k values take turns (2 for latitude, longitude).
  function unpack(s, k = 1) { const o = []; for (let i = 0; i < s.length;) { let r = 0, b, q = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << q; q += 5; } while (b >= 32); o.push((r & 1 ? ~(r >> 1) : r >> 1) + (o.length >= k ? o[o.length - k] : 0)); } return o; }
  // One network out of map cells. A cell file holds [id, lat, lon, number], [id, id, metres, directions, group, heights, line] and [place, lat, lon, rank, country].
  function join(cells) {
    const id = new Map(), points = [], gid = [], rows = []; let g = 0;
    for (const c of cells) for (const r of c.points) if (!id.has(r[0])) { id.set(r[0], points.length); gid.push(r[0]); points.push([r[1], r[2], r[3]]); }
    for (const c of cells) { for (const r of c.rows) rows.push([id.get(r[0]), id.get(r[1]), r[2], r[3], r[4] + g, r[5], r[6]]); g += c.rows.length; }
    return { points, rows, id, gid };
  }
  function cell(list) { const c = { points: [], rows: [], places: [] }; for (const r of list) if (typeof r[0] === 'string') c.places.push(r); else if (r.length === 4) c.points.push(r); else c.rows.push([...r.slice(0, 5), unpack(r[5]).map(v => v / 10), unpack(r[6], 2).map(v => v / 1e5)]); return c; }
  // rows: [u, v, metres, directions (1 forward, 3 both), road group, heights at equal steps, line]
  function build(rows, points) {
    const n = points.length, A = [], out = Array.from({ length: n }, () => []), into = Array.from({ length: n }, () => []);
    rows.forEach(([u, v, len, dir, grp, h], i) => {
      const add = (a, b, hs, back) => { const k = A.length; A.push({ i, back, a, b, len, grp, h: Float64Array.from(hs) }); out[a].push(k); into[b].push(k); };
      add(u, v, h, false); if (dir === 3) add(v, u, [...h].reverse(), true);
    });
    const H = new Float64Array(n).fill(NaN); for (const e of A) { H[e.a] = e.h[0]; H[e.b] = e.h[e.h.length - 1]; }
    return { n, A, out, into, H, points };
  }
  // Shortest way back to s after riding an arc, without turning around on the spot.
  function back(G, s, max = Infinity) {
    const D = new Float64Array(G.A.length).fill(Infinity), q = [], put = (d, k) => { if (d >= D[k]) return; D[k] = d; let lo = 0, hi = q.length; while (lo < hi) { const m = (lo + hi) >> 1; q[m][0] > d ? lo = m + 1 : hi = m; } q.splice(lo, 0, [d, k]); };
    for (const k of G.into[s]) put(0, k);
    while (q.length) { const [d, k] = q.pop(); if (d > D[k]) continue; const e = G.A[k]; for (const p of G.into[e.a]) if (G.A[p].i !== e.i) if (d + e.len <= max) put(d + e.len, p); }
    return D;
  }
  const at = (T, s) => { const x = Math.max(0, Math.min(1, s)) * (T.length - 1), i = Math.min(T.length - 2, x | 0); return T[i] + (T[i + 1] - T[i]) * (x - i); };
  // T: drawn heights relative to the start, at equal steps. D: wanted metres. Returns finished rides as lists of arcs.
  function search(G, s, T, D, { loop = true, width = 400, per = 4, avoid = null } = {}) {
    const max = D * 1.06, B = loop ? back(G, s, max) : null, min = D * .94, L = Math.ceil(max / BIN) + 1, layers = Array.from({ length: L + 1 }, () => []), h0 = G.H[s], ends = [];
    const span = Math.max(...T) - Math.min(...T), again = (8 + span * .35) ** 2; // cost per metre of a road ridden twice
    if (!G.out[s].length) return ends;
    layers[0].push({ x: s, d: 0, c: 0, arc: -1, up: null });
    for (let l = 0; l <= L; l++) {
      const cur = layers[l]; if (!cur.length) continue; cur.sort((p, q) => p.c / (p.d + 500) - q.c / (q.d + 500));
      const seen = new Map(); let kept = 0;
      for (const p of cur) {
        if (kept >= width) break; const m = seen.get(p.x) || 0; if (m >= per) continue; seen.set(p.x, m + 1); kept++;
        for (const k of G.out[p.x]) {
          const e = G.A[k], d = p.d + e.len; if (d > max || (loop && d + B[k] > max)) continue;
          if (p.arc >= 0 && G.A[p.arc].i === e.i) continue; // no turning on the spot
          let c = 0; const n = e.h.length - 1; for (let j = 1; j <= n; j++) { const v = e.h[j] - h0 - at(T, (p.d + e.len * j / n) / D); c += v * v; } c *= e.len / n;
          for (let q = p; q && q.arc >= 0; q = q.up) if (G.A[q.arc].grp === e.grp) { c += again * e.len; break; }
          if (avoid?.has(e.grp)) c += again * .5 * e.len;
          const r = { x: e.b, d, c: p.c + c, arc: k, up: p };
          if (d >= min && (!loop || e.b === s)) ends.push(r);
          if (!(loop && e.b === s && d >= min)) layers[Math.floor(d / BIN)].push(r); // a short road may stay in this layer
        }
      }
      layers[l] = null;
    }
    if (!ends.length && width < 4000) return search(G, s, T, D, { loop, width: width * 5, per: per * 2, avoid }); // the beam ran dry
    ends.sort((p, q) => p.c / p.d - q.c / q.d);
    return ends.slice(0, 60).map(r => { const arcs = []; for (let q = r; q && q.arc >= 0; q = q.up) arcs.push(q.arc); return arcs.reverse(); });
  }
  // Heights of a ride relative to its start, at m + 1 equal steps.
  function profile(G, arcs, m = 200) {
    const d = [0], h = [G.A[arcs[0]].h[0]]; let t = 0; for (const k of arcs) { const e = G.A[k], n = e.h.length - 1; for (let j = 1; j <= n; j++) { d.push(t + e.len * j / n); h.push(e.h[j]); } t += e.len; }
    const o = new Array(m + 1); for (let i = 0, k = 1; i <= m; i++) { const x = t * i / m; while (k < d.length - 1 && d[k] < x) k++; o[i] = h[k - 1] + (h[k] - h[k - 1]) * Math.max(0, Math.min(1, (x - d[k - 1]) / (d[k] - d[k - 1] || 1))) - h[0]; }
    return { len: t, h: o, h0: h[0] };
  }
  // Climbing in metres; wiggles under 3 m are measuring noise and don't count.
  function climb(h) { let up = 0, lo = h[0], hi = h[0]; for (const v of h) { if (v > hi) hi = v; if (hi - v > 3) { if (hi - lo > 3) up += hi - lo; lo = hi = v; } if (v < lo) { if (hi - lo > 3) up += hi - lo; lo = hi = v; } } return up + (hi - lo > 3 ? hi - lo : 0); }
  // Mean height difference with the drawing: straight above each other, and with hills allowed to sit up to 4% earlier or later.
  function compare(h, T) {
    const n = h.length, t = h.map((_, i) => at(T, i / (n - 1))), w = Math.round(n * .04); let off = 0; for (let i = 0; i < n; i++) off += Math.abs(h[i] - t[i]); off /= n;
    let a = new Float64Array(n).fill(Infinity), b = a.slice(); a[0] = Math.abs(h[0] - t[0]);
    for (let j = 1; j <= w; j++) a[j] = a[j - 1] + Math.abs(h[0] - t[j]);
    for (let i = 1; i < n; i++) { b.fill(Infinity); for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) b[j] = Math.abs(h[i] - t[j]) + Math.min(a[j], j ? a[j - 1] : Infinity, j ? b[j - 1] : Infinity); [a, b] = [b, a]; }
    return { off, shape: a[n - 1] / n };
  }
  function rate(G, arcs, T, start) {
    const p = profile(G, arcs), c = compare(p.h, T), seen = new Set(); let twice = 0; for (const k of arcs) { const e = G.A[k]; if (seen.has(e.grp)) twice += e.len; seen.add(e.grp); }
    const span = Math.max(12, Math.max(...T) - Math.min(...T)); return { arcs, start, len: p.len, h: p.h, h0: p.h0, up: climb(p.h), twice, off: c.off, score: (c.off + c.shape * 1.5) / 2.5 + twice / p.len * span * .35 };
  }
  // Share of the shorter ride that both have in common.
  function overlap(G, a, b) { const g = new Set(a.arcs.map(k => G.A[k].grp)), seen = new Set(); let same = 0; for (const k of b.arcs) { const e = G.A[k]; if (g.has(e.grp) && !seen.has(e.grp)) same += e.len; seen.add(e.grp); } return same / Math.min(a.len, b.len); }
  // The best rides from any of the starts, each different enough from the ones before it.
  function find(G, starts, T, D, { loop = true, count = 3, step } = {}) {
    const all = [], by = (p, q) => p.score - q.score, run = (s, o) => { const r = search(G, s, T, D, { loop, ...o }).map(x => rate(G, x, T, s)).sort(by); all.push(...r); return r[0]?.score ?? Infinity; };
    let top = starts; if (starts.length > 4) { step?.(0); top = starts.map((s, i) => { const v = run(s, { width: 120, per: 2 }); step?.((i + 1) / starts.length * .5); return [v, s]; }).sort((p, q) => p[0] - q[0]).slice(0, 4).map(x => x[1]); }
    const best = [], avoid = new Set();
    for (let n = 0; n < count; n++) {
      top.forEach(s => run(s, { width: 700, per: 6, avoid: n ? avoid : null })); step?.(.5 + (n + 1) / count * .5);
      const r = all.sort(by).find(r => best.every(b => overlap(G, b, r) < .6)); if (!r) break; best.push(r); for (const k of r.arcs) avoid.add(G.A[k].grp);
    }
    return best.sort(by);
  }
  return { unpack, cell, join, build, back, search, profile, climb, compare, rate, find, at };
})();
if (typeof module !== 'undefined') module.exports = Match;
else if (typeof importScripts === 'function') {
  let G; onmessage = ({ data: q }) => { if (q.rows) { G = Match.build(q.rows, q.points); return; } const t = performance.now(); try { postMessage({ id: q.id, best: Match.find(G, q.starts, q.T, q.D, { loop: q.loop, step: v => postMessage({ id: q.id, part: v }) }), ms: performance.now() - t }); } catch (e) { postMessage({ id: q.id, error: String(e) }); } };
}
