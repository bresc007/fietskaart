{
const $ = i => document.getElementById(i), nf = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 1 }), RAD = Math.PI / 180, N = 100, SPEED = 16, STEEP = .03;
const mx = lon => (lon + 180) / 360, my = lat => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2, KEY = 'teken-je-rit';
const cells = new Map(), known = new Map(), OLD = 24, NEAR = 1.5e5; // map cells in memory; those that exist; how many to keep; zoom from which they show
const map = $('map'), cx = map.getContext('2d'), prof = $('prof'), px = prof.getContext('2d');
let G, rows, points, gid, info, land = null, dots = null, towns = null, active = '', C = {}, W = 0, H = 0, dpr = 1, PW = 0, PH = 0, view = { x: 0, y: 0, k: 1 }, raf = 0;
let start = -1, F = null, undo = [], range = [0, 1], best = [], wait = false, pick = 0, hover = null, job = 0, busy = false, queued = null, part = 0, worker, pen = null, tip = 0, soon = false, timer = 0, moved = false;
const old = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })(), save = () => { try { localStorage.setItem(KEY, JSON.stringify({ at: points[start], F, D: +$('dist').value, loop: $('loop').checked, rad: +$('rad').value, drawn: tip === null })); } catch {} };
const D = () => $('dist').value * 1000, loop = () => $('loop').checked, km = m => nf.format(Math.round(m / 100) / 10) + ' km';
const time = m => { const t = Math.round(m / 1000 / SPEED * 12) * 5; return (t >= 60 ? Math.floor(t / 60) + ' u ' : '') + (t % 60 || t < 60 ? String(t % 60).padStart(t >= 60 ? 2 : 1, '0') + (t < 60 ? ' min' : '') : ''); };
const dist = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * RAD));
const label = i => points[i][2] ? 'knooppunt ' + points[i][2] : 'dit punt', near = i => { let b = null, m = Infinity; for (const c of cells.values()) for (const p of c.places || []) { const d = dist([p[1], p[2]], points[i]) * (1 + p[3] * .15); if (d < m) { m = d; b = p; } } return b ? b[0] : ''; };

// ---- map cells: a file of roads, junctions and places, and a relief picture
const cid = (la, lo) => `${Math.floor(la / info.dy) * info.dy}_${Math.floor(lo / info.dx) * info.dx}`, around = (a, b, c, d) => { const o = []; for (let y = Math.floor(a / info.dy) * info.dy; y < c; y += info.dy) for (let x = Math.floor(b / info.dx) * info.dx; x < d; x += info.dx) if (known.has(`${y}_${x}`)) o.push(`${y}_${x}`); return o; };
function cell(k) { // starts loading when needed
  let c = cells.get(k); if (c) { cells.delete(k); cells.set(k, c); return c; } const [s, w] = k.split('_').map(Number); c = { box: [mx(w), my(s + info.dy), mx(w + info.dx), my(s)], im: {}, k }; cells.set(k, c);
  c.ready = fetch(`teken/${k}.json`).then(r => { if (!r.ok) throw Error(k); return r.json(); }).then(j => { Object.assign(c, Match.cell(j)); c.lines = c.rows.map(r => { const p = new Float64Array(r[6].length); let x0 = 9, y0 = 9, x1 = -9, y1 = -9; for (let i = 0; i < p.length; i += 2) { const x = p[i] = mx(r[6][i + 1]), y = p[i + 1] = my(r[6][i]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { p, box: [x0, y0, x1, y1] }; }); draw(); return c; }).catch(e => { cells.delete(k); throw e; });
  c.ready.catch(() => {}); if (cells.size > OLD) for (const [q, v] of cells) { if (cells.size <= OLD) break; if (!active.split(' ').includes(q) && !inView(v.box)) cells.delete(q); } return c;
}
const relief = c => { const t = dark() ? 'donker' : 'licht'; if (!c.im[t]) { c.im[t] = new Image(); c.im[t].onload = draw; c.im[t].src = `teken/${c.k}-${t}.webp`; } return c.im[t]; }, inView = b => sx(b[2]) > 0 && sx(b[0]) < W && sy(b[3]) > 0 && sy(b[1]) < H;
let turn = 0, loading = null, home = null;
function network(la, lo) { // the cells that a ride from here can touch, joined into one network; true when it is ready
  const r = (loop() ? D() / 2 : D() * .75) * .85 + $('rad').value * 1000, dy = r / 111320, dx = dy / Math.cos(la * RAD), ks = around(la - dy, lo - dx, la + dy, lo + dx), name = ks.join(' '); if (name === active) return loading;
  active = name; return loading = bring(ks, ++turn);
}
async function bring(ks, me) {
  busy = true; wait = true; show(); let cs; try { cs = await Promise.all(ks.map(k => cell(k).ready)); } catch (e) { console.error(e); if (me === turn) { active = ''; busy = wait = false; $('rt').textContent = 'De kaart kon hier niet geladen worden'; } return false; }
  if (me !== turn) return false; const n = Match.join(cs); ({ rows, points, gid } = n); G = Match.build(rows, points); job++; queued = null; if (worker) worker.terminate(); worker = new Worker('match.js'); worker.onmessage = answer; worker.onerror = e => { console.error(e.message); busy = false; $('rt').textContent = 'Zoeken lukt niet in deze browser'; }; worker.postMessage({ rows, points }); busy = wait = false; return true;
}
async function depart(la, lo) { // start at the numbered junction closest to this spot
  home = [la, lo]; best = []; pick = 0; if (!await network(la, lo)) return false; let m = Infinity, b = -1; points.forEach((q, j) => { const d = dist(q, [la, lo]); if (q[2] && d < m) { m = d; b = j; } }); if (b < 0) return false; start = b; home = points[b].slice(0, 2); return true;
}
async function again() { const p = home; if (await network(p[0], p[1])) { start = nearest(p); return true; } return false; }
const nearest = p => { let m = Infinity, b = 0; points.forEach((q, j) => { const d = dist(q, p); if (d < m) { m = d; b = j; } }); return b; };
// ---- drawing: F holds N + 1 heights as a share of the range that this area offers
const wave = f => Array.from({ length: N + 1 }, (_, i) => f(i / N)), bump = (x, m, w) => Math.exp(-(((x - m) / w) ** 2));
const PRE = { 'Eén grote klim': x => .8 * bump(x, .5, .15), 'Drie bulten': x => Math.max(.5 * bump(x, .2, .06), .75 * bump(x, .5, .07), .5 * bump(x, .8, .06)), 'Zaagtand': x => .5 * (1 - Math.abs(((x * 5) % 1) - .5) * 2), 'Klim op het eind': x => .8 * bump(x, .84, .07), 'Vlak': () => 0 }; // share of the climbing room above the start
const zero = () => (0 - range[0]) / (range[1] - range[0]);
function pin(f) { const z = Math.max(0, Math.min(1, zero())), g = f.slice(), n = 6, a = z - g[0], b = z - g[N]; for (let i = 0; i <= n; i++) { g[i] += a * (1 - i / n); if (loop()) g[N - i] += b * (1 - i / n); } return g.map(v => Math.max(0, Math.min(1, v))); }
const shape = f => { const z = Math.max(0, zero()); return pin(wave(x => z + (1 - z) * f(x))); };
const T = () => pin(F).map(v => range[0] + v * (range[1] - range[0]));
function reach() { // heights that lie within reach of the start, relative to it
  const r = (loop() ? D() / 2 : D()) * .75, h0 = G.H[start], p = points[start]; let lo = 0, hi = 0; for (const e of rows) if (dist(points[e[0]], p) < r) for (const h of e[5]) { lo = Math.min(lo, h - h0); hi = Math.max(hi, h - h0); } range = [Math.floor(lo / 10) * 10 - 5, Math.max(20, Math.ceil(hi / 10) * 10 + 5)];
}
// ---- search
function ask() { clearTimeout(timer); soon = true; timer = setTimeout(go, 180); show(); }
function go() {
  soon = false;
  if (!F) return; const r = $('rad').value * 1000; let s = [start]; if (r) { const p = points[start], c = points.map((q, i) => [dist(p, q), i]).filter(q => q[0] <= r && points[q[1]][2] && q[1] !== start).sort((a, b) => a[0] - b[0]), n = Math.min(23, c.length); for (let i = 0; i < n; i++) s.push(c[Math.floor(i * c.length / n)][1]); }
  const q = { id: ++job, starts: s, T: T(), D: D(), loop: loop() }; if (busy) queued = q; else send(q);
}
function send(q) { busy = true; part = 0; worker.postMessage(q); show(); }
function answer({ data: m }) {
  if (m.part !== undefined) { part = m.part; if (m.id === job) show(); return; }
  busy = false; if (queued) { const q = queued; queued = null; return send(q); }
  best = m.best || []; pick = 0; if (m.error) console.error(m.error); best.forEach(geo); show(); fit(); draw(); paint();
}
function geo(b) { // line on the map as [x, y, metres], plus km marks and climbing stretches
  const o = []; let t = 0; for (const k of b.arcs) { const e = G.A[k], p = []; const l = rows[e.i][6]; for (let j = 0; j < l.length; j += 2) p.push([mx(l[j + 1]), my(l[j])]); if (e.back) p.reverse(); const c = [0]; for (let j = 1; j < p.length; j++) c.push(c[j - 1] + Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1])); const L = c.at(-1) || 1; p.forEach((q, j) => o.push([q[0], q[1], t + e.len * c[j] / L])); t += e.len; }
  b.line = o; const n = b.h.length - 1, w = Math.max(1, Math.round(150 / (b.len / n))); b.steep = b.h.map((_, i) => { const a = Math.max(0, i - w), z = Math.min(n, i + w); return (b.h[z] - b.h[a]) / ((z - a) * b.len / n) > STEEP; });
  b.nodes = []; b.stops = []; for (const i of [G.A[b.arcs[0]].a, ...b.arcs.map(k => G.A[k].b)]) { const r = points[i][2]; if (r && b.nodes.at(-1) !== r) { b.nodes.push(r); b.stops.push(i); } }
}
const spot = (b, m) => { const l = b.line; let i = 1; while (i < l.length - 1 && l[i][2] < m) i++; const p = l[i - 1], q = l[i], f = q[2] > p[2] ? Math.max(0, Math.min(1, (m - p[2]) / (q[2] - p[2]))) : 0; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; };
function show() {
  const d = D(), r = +$('rad').value; $('distO').textContent = $('dist').value + ' km'; $('timeO').textContent = '± ' + time(d); $('radO').textContent = r ? `binnen ${r} km` : 'exact hier'; $('hint').textContent = start < 0 ? 'Kaart laden…' : `Vertrek: ${label(start)}, ${near(start)}` + (W > 600 ? '. Tik op de kaart om te verplaatsen.' : ''); $('undo').disabled = !undo.length;
  const b = best[pick]; $('alts').replaceChildren(...best.map((q, i) => { const e = document.createElement('button'); e.textContent = ['Beste', 'Tweede', 'Derde'][i]; e.setAttribute('aria-pressed', i === pick); e.onclick = () => { pick = i; show(); fit(); paint(); }; return e; }));
  document.querySelector('.act').hidden = !b; $('nums').textContent = b ? b.nodes.join(' – ') : ''; $('plan').hidden = !b; if (b) { const n = Math.max(2, Math.round(b.len / 2000)); $('plan').href = Delen.planner(Array.from({ length: n + 1 }, (_, i) => spot(b, b.len * i / n)).map(([x, y]) => [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD])); }
  if (wait) { $('rt').textContent = 'Kaart laden'; $('rs').textContent = $('rd').textContent = ''; return; }
  if (soon || busy && part < 1) { $('rt').textContent = `Zoeken, ${Math.round(soon ? 0 : part * 100)}%`; if (!b) { $('rs').textContent = $('rd').textContent = ''; } return; }
  if (!b) { $('rt').textContent = 'Geen rit gevonden'; $('rs').textContent = 'Kies een andere afstand of een ruimer vertrek.'; $('rd').textContent = ''; return; }
  const span = Math.max(20, Math.max(...T()) - Math.min(...T())), q = b.off / span; $('rt').textContent = q < .07 ? 'Volgt je tekening heel dicht' : q < .13 ? 'Lijkt goed op je tekening' : q < .2 ? 'Lijkt er ongeveer op' : 'Dit komt het dichtst in de buurt';
  $('rs').textContent = `${km(b.len)}, ${Math.round(b.up / 10) * 10} hoogtemeters, ± ${time(b.len)}`;
  const s = G.A[b.arcs[0]].a; $('rd').textContent = `Gemiddeld ${Math.max(1, Math.round(b.off))} m naast je lijn.` + (s !== start ? ` Vertrek aan ${label(s)}, ${near(s)}.` : '') + (b.twice > 1000 ? ` ${km(b.twice)} rijd je twee keer.` : '') + (range[1] - range[0] < 45 ? ' Het is hier bijna vlak.' : '');
}
// ---- map
const sx = x => (x - view.x) * view.k + W / 2, sy = y => (y - view.y) * view.k + H / 2, draw = () => { raf ||= requestAnimationFrame(render); }, font = (c, s, w) => { c.font = `${w} ${s}px Overpass,"Segoe UI",sans-serif`; };
const dark = () => getComputedStyle(document.documentElement).colorScheme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
function colours() { for (const v of ['bg', 'net', 'ink', 'soft', 'near', 'path', 'draw', 'line', 'panel']) { const e = document.createElement('i'); e.style.color = `var(--${v})`; document.body.append(e); C[v] = getComputedStyle(e).color; e.remove(); } }
function text(s, x, y, c, w = 4) { cx.lineWidth = w; cx.lineJoin = 'round'; cx.strokeStyle = C.bg; cx.strokeText(s, x, y); cx.fillStyle = c; cx.fillText(s, x, y); }
function render() {
  raf = 0; cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.fillStyle = C.bg; cx.fillRect(0, 0, W, H); if (!info) return; const z = view.k / 4e6;
  cx.lineJoin = cx.lineCap = 'round'; const close = view.k > NEAR, un = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD, vb = [(0 - W / 2) / view.k + view.x, (0 - H / 2) / view.k + view.y, (W / 2) / view.k + view.x, (H / 2) / view.k + view.y];
  if (land) { cx.strokeStyle = C.line; cx.lineWidth = 1; cx.beginPath(); for (const r of land) { if (r.box[2] < vb[0] || r.box[0] > vb[2] || r.box[3] < vb[1] || r.box[1] > vb[3]) continue; let X = 1e9, Y = 1e9; for (let i = 0; i < r.p.length; i += 2) { const x = sx(r.p[i]), y = sy(r.p[i + 1]); if (i && Math.abs(x - X) + Math.abs(y - Y) < 1.5) continue; i ? cx.lineTo(x, y) : cx.moveTo(x, y); X = x; Y = y; } } cx.stroke(); }
  const vis = close ? around(un(vb[3]), vb[0] * 360 - 180, un(vb[1]), vb[2] * 360 - 180).map(cell) : [];
  cx.imageSmoothingQuality = 'high'; for (const c of vis) { const im = relief(c), x = Math.floor(sx(c.box[0])), y = Math.floor(sy(c.box[1])); if (im.complete && im.naturalWidth) cx.drawImage(im, x, y, Math.ceil(sx(c.box[2])) - x, Math.ceil(sy(c.box[3])) - y); }
  if (!close && dots) { cx.fillStyle = C.path; const q = Math.max(1.2, Math.min(3, z * 60)); for (let i = 0; i < dots.length; i += 2) { const x = sx(dots[i]), y = sy(dots[i + 1]); if (x > 0 && x < W && y > 0 && y < H) cx.fillRect(x - q / 2, y - q / 2, q, q); } }
  cx.strokeStyle = C.net; cx.globalAlpha = .7; cx.lineWidth = Math.max(.8, Math.min(2, z * 1.3)); cx.beginPath(); for (const c of vis) for (const l of c.lines || []) { if (l.box[2] < vb[0] || l.box[0] > vb[2] || l.box[3] < vb[1] || l.box[1] > vb[3]) continue; const p = l.p; for (let i = 0; i < p.length; i += 2) i ? cx.lineTo(sx(p[i]), sy(p[i + 1])) : cx.moveTo(sx(p[0]), sy(p[1])); } cx.stroke(); cx.globalAlpha = 1; if (start < 0 || !G) return;
  const s = points[start], X = sx(mx(s[1])), Y = sy(my(s[0])), R = $('rad').value * 1000 / (40075016.7 * Math.cos(s[0] * RAD)) * view.k; if (R) { cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.setLineDash([5, 6]); cx.strokeStyle = C.ink; cx.lineWidth = 1.5; cx.stroke(); cx.setLineDash([]); }
  const b = best[pick], used = new Set(b ? b.nodes : []); best.forEach((q, i) => { if (i !== pick) { trace(q.line); cx.strokeStyle = C.path; cx.globalAlpha = .4; cx.lineWidth = 2.5; cx.stroke(); cx.globalAlpha = 1; } });
  if (b) { trace(b.line); cx.strokeStyle = C.bg; cx.lineWidth = 9; cx.stroke(); cx.strokeStyle = C.path; cx.lineWidth = 5; cx.stroke(); const n = b.h.length - 1; cx.strokeStyle = C.near; cx.beginPath(); let on = false; for (const p of b.line) { const st = b.steep[Math.round(p[2] / b.len * n)], x = sx(p[0]), y = sy(p[1]); if (st) { on ? cx.lineTo(x, y) : cx.moveTo(x, y); } on = st; } cx.stroke(); }
  const taken = [], free = (x, y, w, h) => { if (taken.some(t => x < t[2] && x + w > t[0] && y < t[3] && y + h > t[1])) return false; taken.push([x, y, x + w, y + h]); return true; };
  if (b) { font(cx, 13, 800); cx.textAlign = 'center'; for (let m = 5000; m < b.len - 1500; m += b.len > 45000 ? 10000 : 5000) { const p = spot(b, m), x = sx(p[0]), y = sy(p[1]); if (!free(x - 13, y - 11, 26, 22)) continue; cx.beginPath(); cx.arc(x, y, 11, 0, 7); cx.fillStyle = C.path; cx.fill(); cx.strokeStyle = C.bg; cx.lineWidth = 2; cx.stroke(); cx.fillStyle = C.bg; cx.fillText(m / 1000, x, y + 5); } }
  disc(X, Y, C.near); free(X - 10, Y - 10, 20, 20); if (b) { const q = points[G.A[b.arcs[0]].a]; disc(sx(mx(q[1])), sy(my(q[0])), C.path); if (!loop()) { const e = b.line.at(-1); cx.fillStyle = C.path; cx.strokeStyle = C.bg; cx.lineWidth = 2; cx.beginPath(); cx.rect(sx(e[0]) - 7, sy(e[1]) - 7, 14, 14); cx.fill(); cx.stroke(); } }
  if (z > 1) { font(cx, 13, 600); for (const c of vis) for (const [, ...p] of c.points || []) { if (!p[2]) continue; const x = sx(mx(p[1])), y = sy(my(p[0])); if (x < 0 || x > W || y < 0 || y > H || !free(x - 9, y - 8, 18, 16)) continue; text(p[2], x, y + 5, used.has(p[2]) ? C.path : C.soft, 3); } }
  cx.textAlign = 'left'; const names = close ? vis.flatMap(c => c.places || []).sort((a, b) => a[3] - b[3]) : (towns || []).filter(p => p[3] < 1).slice(0, 400); for (const p of names) { if (p[3] > 1 && z < .7) break; const x = sx(mx(p[2])), y = sy(my(p[1])); if (x < 0 || x > W || y < 0 || y > H) continue; font(cx, p[3] > 1 ? 13 : 15, p[3] > 1 ? 400 : 600); const w = cx.measureText(p[0]).width; if (free(x - w / 2 - 4, y - 10, w + 8, 20)) text(p[0], x - w / 2, y + 5, C.ink); }
  if (hover !== null && b) { const p = spot(b, hover * b.len); disc(sx(p[0]), sy(p[1]), C.ink); }
}
function disc(x, y, c) { cx.beginPath(); cx.arc(x, y, 7, 0, 7); cx.fillStyle = c; cx.fill(); cx.strokeStyle = C.bg; cx.lineWidth = 2.5; cx.stroke(); }
function trace(l) { cx.beginPath(); l.forEach((p, i) => i ? cx.lineTo(sx(p[0]), sy(p[1])) : cx.moveTo(sx(p[0]), sy(p[1]))); }
function zoom(f, x = W / 2, y = H / 2) { moved = true; const a = (x - W / 2) / view.k + view.x, b = (y - H / 2) / view.k + view.y; view.k = Math.max(4000, Math.min(6e7, view.k * f)); view.x = a - (x - W / 2) / view.k; view.y = b - (y - H / 2) / view.k; draw(); }
function fly() { const p = points[start], r = (loop() ? .42 : .6) * D() / 40075016.7 / Math.cos(p[0] * RAD); view = { x: mx(p[1]), y: my(p[0]), k: Math.min(W, H * 1.25) / (2 * r) }; draw(); }
function fit() { moved = false; const b = best[pick]; if (!b) return; const s = points[start], xs = [mx(s[1]), ...b.line.map(p => p[0])], ys = [my(s[0]), ...b.line.map(p => p[1])], x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), top = W > 600 ? 24 : 84, low = 34; view.k = Math.min((W - 50) / (x1 - x0), (H - top - low - 16) / (y1 - y0), 3e7); view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2 - (top - low) / 2 / view.k; draw(); }
async function tap(x, y) {
  const X = (x - W / 2) / view.k + view.x, Y = (y - H / 2) / view.k + view.y; let b = null, m = 40 / view.k; const look = (px, py) => { const d = Math.hypot(px - X, py - Y); if (d < m) { m = d; b = [px, py]; } };
  if (view.k > NEAR) { for (const c of cells.values()) for (const p of c.points || []) if (p[3]) look(mx(p[2]), my(p[1])); } else if (dots) for (let i = 0; i < dots.length; i += 2) look(dots[i], dots[i + 1]);
  if (b) go2(Math.atan(Math.sinh(Math.PI * (1 - 2 * b[1]))) / RAD, b[0] * 360 - 180, view.k <= NEAR);
}
async function go2(la, lo, jump) { if (await depart(la, lo)) change(jump); }
const pts = new Map(); let from = null, spread = 0; const xy = e => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
map.addEventListener('pointerdown', e => { map.setPointerCapture(e.pointerId); pts.set(e.pointerId, xy(e)); from = pts.size === 1 ? xy(e) : null; spread = 0; });
map.addEventListener('pointermove', e => { const o = pts.get(e.pointerId); if (!o) return; const n = xy(e); if (from && Math.hypot(n[0] - from[0], n[1] - from[1]) < 6) return; from = null; moved = true; pts.set(e.pointerId, n); if (pts.size === 1) { view.x -= (n[0] - o[0]) / view.k; view.y -= (n[1] - o[1]) / view.k; draw(); } else { const [a, b] = [...pts.values()], s = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(s / spread, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); spread = s; } });
for (const t of ['pointerup', 'pointercancel']) map.addEventListener(t, e => { if (t === 'pointerup' && from && G) tap(...from); pts.delete(e.pointerId); from = null; spread = 0; });
map.addEventListener('wheel', e => { e.preventDefault(); if (G) zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0016)), ...xy(e)); }, { passive: false }); $('zin').onclick = () => zoom(1.6); $('zout').onclick = () => zoom(1 / 1.6);
// ---- profile
const L0 = 54, B0 = 20, T0 = 8, vx = s => L0 + s * (PW - L0 - 8), vy = v => T0 + (range[1] - v) / (range[1] - range[0]) * (PH - B0 - T0);
function paint() {
  px.setTransform(dpr, 0, 0, dpr, 0, 0); px.clearRect(0, 0, PW, PH); if (!G) return; font(px, 13, 400); const base = vy(range[0]), step = range[1] - range[0] > 90 ? 50 : range[1] - range[0] > 40 ? 20 : 10;
  px.textAlign = 'right'; for (let v = Math.ceil(range[0] / step) * step; v <= range[1]; v += step) { px.strokeStyle = v ? C.line : C.soft; px.lineWidth = 1; px.beginPath(); px.moveTo(L0, vy(v)); px.lineTo(PW - 8, vy(v)); px.stroke(); px.fillStyle = C.soft; px.fillText((v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' m', L0 - 6, vy(v) + 4); }
  px.textAlign = 'center'; const d = D() / 1000, ks = [5, 10, 20].find(k => k / d * PW > 48) || 20; for (let k = 0; k <= d; k += ks) px.fillText(k || 'vertrek', vx(k / d) + (k ? 0 : 14), PH - 4);
  if (!F) { px.fillStyle = C.ink; font(px, 17, 600); px.fillText('Teken hier je hoogteprofiel', (L0 + PW) / 2, PH / 2); return; }
  const t = pen ? F.map(v => range[0] + v * (range[1] - range[0])) : T(); px.beginPath(); px.moveTo(vx(0), base); t.forEach((v, i) => px.lineTo(vx(i / N), vy(v))); px.lineTo(vx(1), base); px.fillStyle = C.draw; px.globalAlpha = .75; px.fill(); px.globalAlpha = 1;
  const b = best[pick]; if (b && !pen) { if (tip) px.globalAlpha = .25; else { px.textAlign = 'right'; px.fillStyle = C.near; px.fillText('rood: steiler dan 3%', PW - 10, T0 + 14); } px.lineJoin = px.lineCap = 'round'; const n = b.h.length - 1, w = b.len / D(), scale = i => vx(Math.min(1, i / n)); for (let i = 1; i <= n; i++) { px.beginPath(); px.moveTo(scale(i - 1), vy(b.h[i - 1])); px.lineTo(scale(i), vy(b.h[i])); px.strokeStyle = b.steep[i] ? C.near : C.path; px.lineWidth = 3; px.stroke(); } }
  px.globalAlpha = 1; if (tip && !pen) example();
  if (hover !== null && b) { const v = Match.at(b.h, hover); px.beginPath(); px.arc(vx(hover), vy(v), 6, 0, 7); px.fillStyle = C.ink; px.fill(); }
}
// Until someone draws: a line that draws itself, over and over, with a fingertip at its end.
const still = matchMedia('(prefers-reduced-motion: reduce)'), EX = x => .08 + .42 * bump(x, .3, .1) + .56 * bump(x, .68, .13);
function example() {
  const s = still.matches ? 1 : Math.min(1, ((performance.now() - tip) % 4600) / 3200), e = .5 - Math.cos(Math.PI * s) / 2, y = x => T0 + (1 - EX(x)) * (PH - B0 - T0), end = .05 + .9 * e;
  px.lineJoin = px.lineCap = 'round'; px.beginPath(); for (let x = .05; x < end; x += .01) px.lineTo(vx(x), y(x)); px.lineTo(vx(end), y(end)); px.strokeStyle = C.panel; px.lineWidth = 8; px.stroke(); px.strokeStyle = C.ink; px.lineWidth = 4; px.stroke();
  px.beginPath(); px.arc(vx(end), y(end), 17, 0, 7); px.globalAlpha = .2; px.fillStyle = C.ink; px.fill(); px.globalAlpha = 1; px.beginPath(); px.arc(vx(end), y(end), 9, 0, 7); px.fill(); px.strokeStyle = C.panel; px.lineWidth = 2.5; px.stroke();
}
function invite() { tip = performance.now() || 1; $('tip').hidden = false; const step = () => { if (tip === null) return; paint(); if (!still.matches) requestAnimationFrame(step); }; step(); }
const pos = e => { const r = prof.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left - L0) / (PW - L0 - 8))), Math.max(0, Math.min(1, 1 - (e.clientY - r.top - T0) / (PH - B0 - T0)))]; };
function stroke(a, b) { const i = Math.round(a[0] * N), j = Math.round(b[0] * N), n = Math.abs(j - i); for (let k = 0; k <= n; k++) F[i + Math.sign(j - i) * k] = n ? a[1] + (b[1] - a[1]) * k / n : b[1]; }
prof.addEventListener('pointerdown', e => { if (!G || !e.isPrimary) return; prof.setPointerCapture(e.pointerId); tip = null; $('tip').hidden = true; undo.push(F && F.slice()); if (undo.length > 30) undo.shift(); F ||= Array(N + 1).fill(Math.max(0, zero())); pen = pos(e); stroke(pen, pen); hover = null; paint(); });
prof.addEventListener('pointermove', e => { if (!G) return; if (!pen) { if (!F) return; if (e.pointerType === 'mouse' && best[pick]) { hover = pos(e)[0]; paint(); draw(); } return; } if (!e.isPrimary) return; for (const q of e.getCoalescedEvents?.() || [e]) { const n = pos(q); stroke(pen, n); pen = n; } paint(); });
for (const t of ['pointerup', 'pointercancel']) prof.addEventListener(t, e => { if (!pen || !e.isPrimary) return; pen = null; F = pin(F); best = []; save(); show(); paint(); draw(); ask(); }); prof.addEventListener('pointerleave', () => { hover = null; paint(); draw(); });
for (const [n, f] of Object.entries(PRE)) { const b = document.createElement('button'); b.textContent = n; b.onclick = () => { if (!G) return; undo.push(F && F.slice()); F = shape(f); best = []; change(); }; $('pre').append(b); }
{ const b = document.createElement('button'); b.id = 'undo'; b.textContent = 'Terug'; b.disabled = true; b.onclick = () => { F = undo.pop(); best = []; change(); }; $('pre').prepend(b); }
async function change(view) { if (!await again()) return; reach(); save(); show(); if (view) fly(); draw(); paint(); ask(); }
$('dist').addEventListener('input', () => { best = []; change(true); }); $('rad').addEventListener('input', () => { change(); }); for (const i of ['loop', 'line']) $(i).addEventListener('change', () => { best = []; change(true); });
$('copy').onclick = async () => { const s = best[pick].nodes.join(' - '); try { await navigator.clipboard.writeText(s); $('copy').textContent = 'Gekopieerd'; } catch { getSelection().selectAllChildren($('nums')); $('copy').textContent = 'Geselecteerd'; } setTimeout(() => { $('copy').textContent = 'Kopieer knooppunten'; }, 1800); };
function gpx(b) { const n = b.h.length - 1, un = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD; return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Fietskaart" xmlns="http://www.topografix.com/GPX/1/1"><metadata><copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/</license></copyright></metadata>${b.stops.map(i => `<wpt lat="${points[i][0]}" lon="${points[i][1]}"><name>${String(points[i][2]).replace(/[<&]/g, '')}</name></wpt>`).join('')}<trk><name>Getekende rit ${km(b.len)}</name><trkseg>\n${b.line.map(p => `<trkpt lat="${un(p[1]).toFixed(5)}" lon="${(p[0] * 360 - 180).toFixed(5)}"><ele>${(b.h0 + Match.at(b.h, p[2] / b.len)).toFixed(1)}</ele></trkpt>`).join('\n')}\n</trkseg></trk></gpx>\n`; }
window.claude?.use?.('downloads').then(d => { if (!d) return; $('gpx').hidden = false; $('gpx').onclick = async () => { try { await d.save({ filename: `rit-${Math.round(best[pick].len / 1000)}-km.gpx`, data: gpx(best[pick]) }); } catch (e) { console.warn(e); } }; }).catch(() => {});
function size() { dpr = Math.min(2, devicePixelRatio || 1); const a = map.getBoundingClientRect(), b = prof.getBoundingClientRect(), first = !W; W = a.width; H = a.height; PW = b.width; PH = b.height; map.width = W * dpr; map.height = H * dpr; prof.width = PW * dpr; prof.height = PH * dpr; if (G && start >= 0 && (first || !moved)) best[pick] ? fit() : fly(); if (G) render(); paint(); }
const sized = new ResizeObserver(size), theme = () => { colours(); draw(); paint(); }; colours(); sized.observe(map); sized.observe(prof); new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme); document.fonts?.ready.then(() => { draw(); paint(); });
// ---- search for a place
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), lands = new Intl.DisplayNames('nl', { type: 'region' });
const get = async f => { const r = await fetch(f); if (!r.ok) throw Error(f); return r.json(); };
$('q').addEventListener('input', () => { const q = plain($('q').value.trim()), u = $('hits'); u.replaceChildren(); if (q.length < 2 || !towns) return; const hit = towns.filter(p => plain(p[0]).startsWith(q)).slice(0, 5); for (const p of hit) { const l = document.createElement('li'), b = document.createElement('button'); b.textContent = `${p[0]}, ${lands.of(p[4])}`; b.onclick = () => { u.replaceChildren(); $('q').value = ''; $('q').blur(); go2(p[1], p[2], true); }; l.append(b); u.append(l); } if (!hit.length) { const l = document.createElement('li'); l.textContent = 'Geen plaats gevonden bij een knooppuntennetwerk'; u.append(l); } });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); if (e.key === 'Escape') $('hits').replaceChildren(); });
(async () => {
  try {
    const [i, ...list] = await get('teken/vakken.json'); for (const [k, n] of list) known.set(k, n); info = i; if (i.osm) $('stamp').textContent = ', stand ' + new Date(i.osm + 'T12:00').toLocaleDateString('nl-BE');
    if (old.D) $('dist').value = old.D; if (old.loop === false) $('line').checked = true; if (old.rad >= 0) $('rad').value = old.rad;
    get('teken/plaatsen.json').then(p => { towns = p; draw(); }).catch(console.error); get('teken/stippen.json').then(([s]) => { const p = Match.unpack(s, 2); dots = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { dots[i] = mx(p[i + 1] / 1e3); dots[i + 1] = my(p[i] / 1e3); } draw(); }).catch(console.error);
    get('land.json').then(l => { land = l.map(r => { const p = r.flatMap(([x, y]) => [mx(x), my(y)]), X = p.filter((_, i) => !(i & 1)), Y = p.filter((_, i) => i & 1), lo = a => a.reduce((m, v) => Math.min(m, v)), hi = a => a.reduce((m, v) => Math.max(m, v)); return { p, box: [lo(X), lo(Y), hi(X), hi(Y)] }; }); draw(); }).catch(() => {});
    const at = old.at || [50.8445, 3.6045]; view = { x: mx(at[1]), y: my(at[0]), k: 6e5 }; draw(); if (!await depart(at[0], at[1])) throw Error('start');
    reach(); F = Array.isArray(old.F) && old.F.length === N + 1 ? old.F : shape(PRE['Drie bulten']); if (W) fly(); show(); if (old.drawn) tip = null; else invite(); paint(); go();
  } catch (err) { console.error(err); $('hint').textContent = 'De kaart kon niet geladen worden. Herlaad de pagina om het opnieuw te proberen.'; }
})();
}
