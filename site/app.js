{
const tools = () => ({ sx, sy, W, H, k: view.k }), Kaart = window.Kaart = { layers: [], redraw: () => draw(), frame: b => { if (W < 721) $('opts').open = false; const c = document.getElementById('reis'), low = c && !c.hidden && c.offsetHeight && W < 721 ? c.getBoundingClientRect().top - 20 : H - 60; frame(b, W < 721 ? $('side').getBoundingClientRect().bottom + 20 : 70, low, 4e5, c && !c.hidden && c.offsetWidth && W > 1000 ? c.getBoundingClientRect().left : W); } }; // other scripts may add a layer: { draw(cx, tools), tap(x, y, tools) }; frame zooms to [x0, y0, x1, y1]
const $ = i => document.getElementById(i), cv = $('map'), cx = cv.getContext('2d'), nf = new Intl.NumberFormat('nl-BE'), lands = new Intl.DisplayNames('nl', { type: 'region' });
let base, full = null, numbers = new Map(), spots = [], JUNCTION = -1, fetching = 0, G, routes, places, land, meta, start = null, R = null, trip = null, W = 0, H = 0, dpr = 1, view = { x: .518, y: .33, k: 9000 }, raf = 0, moving = 0, C = {}, placed = [], S = {};
const store = { get() { try { return JSON.parse(localStorage.getItem('fietskaart') || '{}'); } catch { return {}; } }, set() { try { localStorage.setItem('fietskaart', JSON.stringify({ ...S, nets: [1, 2, 4, 8].filter(n => $('n' + n).checked), mode: meta.mode, at: start && start.ll, name: start && start.name })); } catch {} } };
const time = m => { const min = Math.round(m / 1000 / S.speed * 60), h = Math.floor(min / 60); return h ? `${nf.format(h)} u ${String(min % 60).padStart(2, '0')}` : `${min} min`; };
const sailing = e => e.f === 7 ? routes[e.r[0]][4].uren : e.f === 1 ? e.m / 30000 : 0, atSea = h => h < 1 ? `${Math.round(h * 60)} min varen` : h < 40 ? `${nf.format(Math.round(h * 2) / 2)} u varen` : `${nf.format(Math.round(h / 24))} dagen varen`; // a ferry without a known time does about 30 km an hour
const km = m => m < 9950 ? nf.format(Math.round(m / 100) / 10) + ' km' : nf.format(Math.round(m / 1000)) + ' km', perDay = () => S.speed * S.hours * 1000, day = m => Math.max(1, Math.ceil(m / perDay() - 1e-9)), max = () => S.dist * 1000, days = () => Math.max(1, Math.ceil(max() / perDay() - 1e-9)), step = d => { const n = C.lim.findIndex(l => d <= l); return n < 0 ? C.lim.length - 1 : n; }, mask = () => [1, 2, 4, 8].reduce((a, n) => a | ($('n' + n).checked ? n : 0), full && G === full.G ? 16 : 0);
// one slider for distance: fine steps for a day out, coarse ones for a long tour
const STEPS = []; for (let d = 5; d <= 40000; d += d < 100 ? 5 : d < 300 ? 10 : d < 1000 ? 50 : d < 3000 ? 200 : d < 10000 ? 1000 : 5000) STEPS.push(d);
const sx = x => (x - view.x) * view.k + W / 2, sy = y => (y - view.y) * view.k + H / 2, ux = x => (x - W / 2) / view.k + view.x, uy = y => (y - H / 2) / view.k + view.y;
const rgb = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
function colours() { for (const v of ['bg', 'land', 'net', 'ink', 'soft', 'near', 'path']) C[v] = rgb('--' + v); const n = days(); C.lim = Array.from({ length: Math.min(7, n) }, (_, i) => n < 8 ? i + 1 : Math.max(i + 1, Math.round(n / 2 ** (6 - i)))); C.ramp = C.lim.map((_, i) => rgb(`--d${i + 1}`)); } // the last day of each colour: one per day up to a week, then periods that double
const draw = () => { raf ||= requestAnimationFrame(paint); };
// On a slow device a full map takes too long per frame, so while the map moves the last full picture is shifted and scaled.
const snap = document.createElement('canvas'); let snapped = null, cost = 0, settle = 0, quick = 0, res = 1; // quick: while the slider moves, draw at one dot per pixel
const move = () => { if (cost < 24 || !snapped) return draw(); clearTimeout(settle); settle = setTimeout(draw, 140); moving ||= requestAnimationFrame(() => { moving = 0; if (raf) return; const f = view.k / snapped.k; cx.setTransform(res, 0, 0, res, 0, 0); cx.fillStyle = C.bg; cx.fillRect(0, 0, W, H); cx.drawImage(snap, sx(snapped.x) - W / 2 * f, sy(snapped.y) - H / 2 * f, W * f, H * f); }); };
function line(e, t0, t1) { if (e.box[2] > 1) { const x = view.x; view.x += 1; stretch(e, t0, t1); view.x = x; } stretch(e, t0, t1); } // over the date line: at both edges of the map
function stretch(e, t0, t1) { // part of an edge, skipping points closer than 1.5 px
  const back = t0 > t1, a = Math.min(t0, t1), b = Math.max(t0, t1), p = e.p; let q = a > 0 ? Engine.point(e, a) : p, X = sx(q[0]), Y = sy(q[1]); cx.moveTo(X, Y);
  for (let k = 1; k < e.c.length - 1; k++) if (e.c[k] > a && e.c[k] < b) { const x = sx(p[2 * k]), y = sy(p[2 * k + 1]); if (Math.abs(x - X) + Math.abs(y - Y) > (quick ? 5 : 1.5)) { cx.lineTo(x, y); X = x; Y = y; } }
  q = b < 1 ? Engine.point(e, b) : p.slice(-2); cx.lineTo(sx(q[0]), sy(q[1]));
}
// Many short strokes are far cheaper than one stroke over a path with thousands of lines.
function strokes(list, whole) { let n = 0; cx.beginPath(); for (const q of list) { whole ? line(q, 0, 1) : line(...q); if (++n === 150) { cx.stroke(); cx.beginPath(); n = 0; } } cx.stroke(); }
const seen = e => { const b = e.box; return b[2] > 1 || sx(b[2]) > -5 && sx(b[0]) < W + 5 && sy(b[3]) > -5 && sy(b[1]) < H + 5; };
function paint() {
  raf = 0; clearTimeout(settle); const t0 = performance.now(); res = quick ? 1 : dpr; if (cv.width !== Math.floor(W * res)) { cv.width = W * res; cv.height = H * res; } cx.setTransform(res, 0, 0, res, 0, 0); cx.fillStyle = C.bg; cx.fillRect(0, 0, W, H); if (!land) return; cx.lineJoin = cx.lineCap = 'round';
  cx.strokeStyle = C.land; cx.lineWidth = 1; cx.beginPath(); for (const r of land) for (let i = 0; i < r.length; i += 2) i ? cx.lineTo(sx(r[i]), sy(r[i + 1])) : cx.moveTo(sx(r[i]), sy(r[i + 1])); cx.stroke();
  if (!G) return; const z = Math.log2(view.k / 9000), lw = Math.max(1, Math.min(5, 1.7 + z * .45)), mk = mask();
  cx.strokeStyle = C.net; cx.lineWidth = lw * .55; strokes(G.E.filter(e => e.f < 2 && e.lv & mk && e.lv !== 4 && seen(e)), 1);
  if (mk & 16 && mk & 4 && view.k > 9e4) { cx.lineWidth = lw * .4; cx.lineJoin = 'bevel'; strokes(G.E.filter(e => e.lv === 4 && seen(e)), 1); cx.lineJoin = 'round'; }
  if (mk & 8) { cx.save(); cx.lineCap = 'butt'; cx.setLineDash([11, 6]); cx.lineWidth = lw * .55; cx.beginPath(); for (const e of G.E) if (e.f === 7 && seen(e)) line(e, 0, 1); cx.stroke(); cx.restore(); }
  if (R) { const M = max(), P = perDay(), ends = C.lim.map(l => l * P), by = C.ramp.map(() => []), gaps = C.ramp.map(() => []), ships = C.ramp.map(() => []), fine = C.ramp.map(() => []); 
    for (let i = 0; i < G.E.length; i++) { const e = G.E[i]; if (!seen(e)) continue; for (const [t0, t1, d0, d1] of Engine.pieces(G, R, i, M)) { let d = d0; while (d < d1 - 1e-6) { let n = 0; while (n < by.length - 1 && ends[n] <= d + 1e-6) n++; const z = Math.min(d1, ends[n]), f = v => t0 + (t1 - t0) * (v - d0) / (d1 - d0); (e.f === 7 ? ships : e.f >= 3 ? gaps : e.lv === 4 ? fine : by)[n].push([e, f(d), f(z)]); if (z <= d) break; d = z; } } }
    cx.lineWidth = lw * 1.25; for (let n = by.length - 1; n >= 0; n--) { cx.strokeStyle = C.ramp[n]; if (fine[n].length) { cx.lineWidth = Math.max(1, lw * .6); cx.lineJoin = 'bevel'; cx.lineCap = 'butt'; strokes(fine[n]); cx.lineJoin = cx.lineCap = 'round'; cx.lineWidth = lw * 1.25; } strokes(by[n]); if (gaps[n].length) { cx.save(); cx.setLineDash([2, 7]); cx.lineWidth = lw; cx.beginPath(); for (const q of gaps[n]) line(...q); cx.stroke(); cx.restore(); cx.lineWidth = lw * 1.25; } if (ships[n].length) { cx.save(); cx.lineCap = 'butt'; cx.setLineDash([11, 6]); cx.lineWidth = lw * 1.25; cx.beginPath(); for (const q of ships[n]) line(...q); cx.stroke(); cx.restore(); } } }
  if (trip) { cx.strokeStyle = C.bg; cx.lineWidth = lw * 1.8 + 4; cx.beginPath(); for (const [i, a, b] of trip.path) line(G.E[i], a, b); cx.stroke(); cx.strokeStyle = C.path; cx.lineWidth = lw * 1.8; cx.stroke(); }
  for (const y of Kaart.layers) y.draw?.(cx, tools());
  labels(z, lw); junctions();
  requestAnimationFrame(() => { cost = performance.now() - t0; }); // until the next frame, so drawing done on the graphics card counts too
  if (quick) return; if (snap.width !== cv.width || snap.height !== cv.height) { snap.width = cv.width; snap.height = cv.height; } const q = snap.getContext('2d'); q.drawImage(cv, 0, 0); snapped = { ...view };
}
function dot(x, y, r, fill, edge) { cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = fill; cx.fill(); cx.strokeStyle = edge; cx.lineWidth = 2; cx.stroke(); }
function labels(z) {
  const boxes = []; placed = []; const free = (x, y, w, h) => { for (const b of boxes) if (x < b[2] && x + w > b[0] && y < b[3] && y + h > b[1]) return false; boxes.push([x, y, x + w, y + h]); return true; };
  const put = (name, X, Y, bold, sub, dots, must) => { cx.font = `${bold ? 600 : 400} ${bold ? 14 : 13}px Overpass,"Segoe UI",sans-serif`; const w = Math.max(cx.measureText(name).width, sub ? cx.measureText(sub).width : 0) + 6, h = sub ? 32 : 17; let x = X + 8, y = Y - 9; if (x + w > W) x = X - 8 - w; if (!free(x - 3, y - 2, w + 6, h + 4) && !must) return false; if (dots) dot(X, Y, 3.5, C.bg, dots); cx.lineWidth = 4; cx.strokeStyle = C.bg; cx.fillStyle = C.ink; cx.strokeText(name, x, Y + 5); cx.fillText(name, x, Y + 5); if (sub) { cx.font = '13px Overpass,"Segoe UI",sans-serif'; cx.fillStyle = C.soft; cx.strokeText(sub, x, Y + 20); cx.fillText(sub, x, Y + 20); } return true; };
  if (start) { const [x, y] = start.xy.map((v, i) => i ? sy(v) : sx(v)); put(start.name, x, y, 1, '', null, 1); dot(x, y, 7, C.near, C.bg); }
  if (trip) { for (const n of trip.nights) { const x = sx(n.xy[0]), y = sy(n.xy[1]); dot(x, y, 5, C.bg, C.path); if (z > -.5) put(n.name, x, y, 1, 'nacht ' + n.n); } const x = sx(trip.xy[0]), y = sy(trip.xy[1]); put(trip.name, x, y, 1, '', null, 1); dot(x, y, 7, C.path, C.bg); }
  if (view.k > 2.2e5 && mask() & 16 && mask() & 4) for (const s of spots) { const x = sx(s.x), y = sy(s.y); if (x < 0 || x > W || y < 0 || y > H) continue; const d = R ? R.D[s.node] : Infinity, on = d <= max(); if (!free(x - 10, y - 10, 20, 20)) continue; dot(x, y, 10, on ? C.ramp[step(day(d))] : C.bg, on ? C.bg : C.net); cx.font = '600 11px Overpass,"Segoe UI",sans-serif'; cx.textAlign = 'center'; cx.fillStyle = on ? C.bg : C.ink; cx.fillText(s.ref, x, y + 4); cx.textAlign = 'start'; placed.push([x, y, s]); }
  const floor = 6e5 / 2 ** (z * 1.7), M = max(); let n = 0, lim = Math.min(90, W * H / 9000);
  for (const pass of [1, 0]) for (const p of places) { if (n > lim) return; if (p.pop < (pass ? floor / 5 : floor)) break; const near = R && p.d <= M; if (!!pass !== !!near) continue; const x = sx(p.x), y = sy(p.y); if (x < -5 || x > W || y < 0 || y > H || (start && p.name === start.name && p.d < 5000)) continue; if (put(p.name, x, y, near && p.pop > floor, near && z > .8 ? `${km(p.d - p.b)}, ${time(p.d - p.b)}${p.b ? ' + boot' : ''}` : '', near ? C.ramp[step(day(p.d))] : C.net)) { n++; placed.push([x, y, p]); } }
}
function calc() { Engine.sail(G, sailing, S.speed, S.hours); for (const p of places) p.d = Infinity; if (start) { R = Engine.reach(G, start, mask()); for (const p of places) { p.d = Engine.dist(G, R, p.e, p.t); p.b = Engine.sailed(G, R, p.e, p.t); } } else R = null; if (trip) openTrip(trip.at, trip.given); summary(); draw(); }
function legend() { // which days each colour stands for
  $('days').replaceChildren(...C.lim.map((z, i) => { const e = document.createElement('li'), a = i ? C.lim[i - 1] + 1 : 1; e.style.borderColor = `var(--d${i + 1})`; e.textContent = (i ? '' : 'dag ') + (z > a ? `${a}–${z}` : a); return e; }));
}
function summary() {
  for (const k of ['hours', 'speed']) $(k).value = S[k]; const nd = days(); $('dist').max = STEPS.length - 1; $('dist').value = STEPS.findIndex(d => d >= S.dist); $('dist').setAttribute('aria-valuetext', S.dist + ' km'); $('distO').textContent = nf.format(S.dist) + ' km'; $('timeO').textContent = `${time(max())} fietsen${nd > 1 ? `, ${nd} dagen` : ''}`; $('hoursO').textContent = S.hours + ' uur'; $('speedO').textContent = S.speed + ' km/u'; legend();
  if (!R) return; const M = max(); let far = 0, tot = 0; const rs = new Set(), cs = new Set(), bs = []; G.E.forEach((e, i) => { let q = 0; for (const [, , a, b] of Engine.pieces(G, R, i, M)) { q += b - a; far = Math.max(far, b); } if (e.f === 7 && q >= e.len - 1) bs.push(e); if (q && !e.f) { tot += q; if (q > 500) e.r.forEach(r => r !== JUNCTION && rs.add(r)); } }); for (const p of places) if (p.d <= M) cs.add(p.cc); const near = mask() & 16 && mask() & 4 ? spots.reduce((n, s) => n + (R.D[s.node] <= M), 0) : 0;
  $('name').textContent = start.name; const n = $('sum'); n.replaceChildren(); const add = (t, b) => { const e = document.createElement(b ? 'strong' : 'span'); e.textContent = t; n.append(e); };
  add(`${far < M - 1000 ? `Het verste punt ligt op ${km(far)}. ` : ''}${km(tot)} binnen bereik, op ${nf.format(rs.size)} ${rs.size === 1 ? 'route' : 'routes'}${near ? ` en ${nf.format(near)} knooppunten` : ''}${cs.size > 1 ? ` in ${cs.size} landen` : ''}.${bs.length ? ` ${bs.length === 1 ? 'Eén boot' : bs.length + ' boten'} over zee, een dag varen telt als een reisdag.` : ''}`);
  store.set();
}
const town = (xy, r = .0006) => { let b = null, s = Infinity; for (const p of places) { const d = Math.hypot(p.x - xy[0], p.y - xy[1]); if (d < r && d / Math.log(p.pop) < s) { s = d / Math.log(p.pop); b = p; } } return b; };
function setStart(at, name) { const xy = Engine.point(G.E[at.e], at.t); start = { ...at, xy, name: name || town(xy)?.name || 'Punt op de route', ll: [Engine.unmy(xy[1]), xy[0] * 360 - 180] }; trip = null; $('trip').hidden = true; calc(); }
function openTrip(at, given) {
  const d = Engine.dist(G, R, at.e, at.t), xy = Engine.point(G.E[at.e], at.t); $('trip').hidden = false; $('tl').replaceChildren();
  const li = (a, b, to) => { const l = document.createElement('li'); for (const t of [a, b]) { const s = document.createElement('span'); if (t === a && /^https:\/\//.test(to || '')) { const u = document.createElement('a'); u.href = to; u.target = '_blank'; u.rel = 'noopener'; u.textContent = t; s.append(u); } else s.textContent = t; l.append(s); } $('tl').append(l); };
  const name = given || town(xy)?.name || 'Punt op de route'; $('tn').textContent = name;
  if (d === Infinity) { trip = null; $('plan').hidden = true; $('tk').textContent = 'Niet verbonden via deze routes'; trip = { at, given, name, xy, path: [], nights: [] }; return draw(); }
  const path = Engine.path(G, R, at.e, at.t), nights = [], P = perDay(), legs = []; let acc = 0, next = P, cur = null, ferry = 0, aboard = 0;
  for (const [i, a, b] of path) { const e = G.E[i], L = Math.abs(b - a) * e.len; while (next <= acc + L && next < d - 1000) { const q = Engine.point(e, a + (b - a) * (next - acc) / L); nights.push({ xy: q, n: nights.length + 1, name: e.f === 7 ? 'op zee' : town(q, .0012)?.name || 'onderweg' }); next += P; } acc += L; if (Engine.boat(e)) { aboard += L; const h = sailing(e) * Math.abs(b - a); if (e.f === 1) ferry += h; else { cur = { r: e.r[0], m: L, h }; legs.push(cur); continue; } } if (e.f === 2 && cur) { cur.m += L; continue; } if (e.f >= 3) { cur = { r: -1, m: L }; legs.push(cur); continue; } const keep = cur && e.r.includes(cur.r); if (keep) cur.m += L; else { const r = [...e.r].sort((x, y) => routes[x][2] - routes[y][2])[0]; cur = { r, m: L, nums: [] }; legs.push(cur); } if (cur.r === JUNCTION) for (const t of [a, b]) { const x = t === 0 ? numbers.get(e.u) : t === 1 ? numbers.get(e.v) : 0; if (x && x !== cur.nums.at(-1)) cur.nums.push(x); } }
  trip = { at, given, name, xy, path, nights }; plan(path, d); $('tk').textContent = `${km(d - aboard)}, ${time(d - aboard)} fietsen${aboard ? ' en ' + atSea(legs.reduce((n, l) => n + (l.h || 0), ferry)) : ''}, ${day(d)} ${day(d) === 1 ? 'dag' : 'dagen'}`;
  const m = []; for (const l of legs) { const q = m.at(-1); if (q && !l.h && !q.h && (q.r === l.r || l.m < 1000)) { q.m += l.m; if (q.r === JUNCTION && l.nums) q.nums.push(...(l.nums[0] === q.nums.at(-1) ? l.nums.slice(1) : l.nums)); } else m.push(l); } for (const l of m.slice(0, 14)) { const r = routes[l.r]; li(l.r === JUNCTION ? 'Knooppunten ' + l.nums.slice(0, 40).join(' – ') + (l.nums.length > 40 ? '…' : '') : r ? (/\d/.test(r[0]) && !r[1].includes(r[0]) && r[2] !== 1 ? r[0] + ' ' + r[1] : r[1]) : l.r === -1 ? 'Zonder bewegwijzerde route, in vogelvlucht' : 'Verbindingsstuk', l.h ? atSea(l.h) : km(l.m), r?.[3]); if (l.h) li([r[4].door, r[4].nota, r[4].fiets === 'ja' ? 'Fiets mag mee.' : 'Vraag na of je fiets mee mag.'].filter(Boolean).join('. ').replace('..', '.'), ''); } if (m.length > 14) li(`en nog ${m.length - 14} stukken`, ''); if (ferry) li('Overzetboten samen', atSea(ferry)); if (nights.length > 30) { li(`${nights.length} overnachtingen`, ''); trip.nights = []; } else if (nights.length) li('Overnachten bij ' + nights.filter((n, i) => n.name !== nights[i - 1]?.name).slice(0, 8).map(n => n.name).join(', ') + (nights.length > 8 ? '…' : ''), ''); draw();
}
function plan(path, d) { // hand the ride over with points along the way; a planner can't cross an ocean, so not for trips with long jumps
  const ok = d > 500 && d <= 2e6 && !path.some(([i, a, b]) => G.E[i].f >= 3 && Math.abs(b - a) * G.E[i].len > 3e4); $('plan').hidden = !ok; if (!ok) return;
  const step = Math.max(3000, d / 50), out = [start.xy]; let acc = 0, next = step; for (const [i, a, b] of path) { const e = G.E[i], L = Math.abs(b - a) * e.len; for (; next <= acc + L; next += step) if (!e.f && next < d - step / 2) out.push(Engine.point(e, a + (b - a) * (next - acc) / L)); acc += L; }
  const [i, , t] = path.at(-1); out.push(Engine.point(G.E[i], t)); $('plan').href = Delen.planner(out.map(([x, y]) => [x * 360 - 180, Engine.unmy(y)]));
}
function tap(x, y) {
  for (const y0 of Kaart.layers) if (y0.tap?.(x, y, tools())) return;
  let p = null, b = 18; for (const q of placed) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < b) { b = d; p = q[2]; } }
  const at = p ? { e: p.e, t: p.t } : Engine.nearest(G, ux(x), uy(y), 40 / view.k, mask(), null); if (!at) return; if (!start) return setStart(at, p?.name); openTrip(at, p?.name); show();
}
function show() { // on a phone the panels can cover the trip: zoom out until it fits between them
  if (!trip || W > 720) return; const b = [1, 1, 0, 0], see = ([x, y]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
  see(start.xy); see(trip.xy); for (const [i, t0, t1] of trip.path) for (const t of [t0, (t0 + t1) / 2, t1]) see(Engine.point(G.E[i], t));
  const top = $('side').getBoundingClientRect().bottom + 24, low = $('trip').getBoundingClientRect().top - 24; if (low - top < 60 || (sy(b[1]) >= top && sy(b[3]) <= low && sx(b[0]) >= 20 && sx(b[2]) <= W - 60)) return;
  frame(b, top, low, view.k);
}
function zoom(f, x = W / 2, y = H / 2) { const a = ux(x), b = uy(y); view.k = Math.max(Math.min(W, H) * .8, Math.min(4e6, view.k * f)); view.x = a - (x - W / 2) / view.k; view.y = b - (y - H / 2) / view.k; move(); }
const pts = new Map(); let from = null, spread = 0;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); from = pts.size === 1 ? [e.clientX, e.clientY] : null; spread = 0; });
cv.addEventListener('pointermove', e => { const o = pts.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY]; if (from && Math.hypot(n[0] - from[0], n[1] - from[1]) < 6) return; from = null; pts.set(e.pointerId, n); if (pts.size === 1) { view.x -= (n[0] - o[0]) / view.k; view.y -= (n[1] - o[1]) / view.k; move(); } else { const [a, b] = [...pts.values()], s = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(s / spread, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); spread = s; } });
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => { if (t === 'pointerup' && from && G && pts.size === 1) tap(e.clientX, e.clientY); pts.delete(e.pointerId); from = null; spread = 0; });
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0016)), e.clientX, e.clientY); }, { passive: false });
$('zin').onclick = () => zoom(1.6); $('zout').onclick = () => zoom(1 / 1.6); $('shut').onclick = () => { trip = null; $('trip').hidden = true; draw(); }; $('go').onclick = () => trip && setStart(trip.at, trip.given);
for (const k of ['dist', 'hours', 'speed']) $(k).addEventListener('input', () => { S[k] = k === 'dist' ? STEPS[+$(k).value] : +$(k).value; colours(); if (k !== 'dist' && start) calc(); else { if (trip) openTrip(trip.at, trip.given); summary(); } clearTimeout(quick); quick = setTimeout(() => { quick = 0; draw(); }, 180); draw(); }); $('dist').addEventListener('change', () => start && !trip && fly()); // once the slider is let go, show the whole reach
for (const n of [1, 2, 8]) $('n' + n).addEventListener('change', () => G && calc()); $('n4').addEventListener('change', () => { if (G) { use($('n4').checked && full ? full : base); draw(); } });
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
$('q').addEventListener('input', () => { const q = plain($('q').value.trim()), u = $('hits'); u.replaceChildren(); if (q.length < 2 || !places) return; for (const p of places.filter(p => plain(p.name).startsWith(q) || p.alt && plain(p.alt).startsWith(q)).slice(0, 6)) { const l = document.createElement('li'), b = document.createElement('button'); b.textContent = `${p.name}, ${lands.of(p.cc)}`; b.onclick = () => { u.replaceChildren(); $('q').value = ''; setStart({ e: p.e, t: p.t }, p.name); fly(); }; l.append(b); u.append(l); } });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); if (e.key === 'Escape') $('hits').replaceChildren(); });
function frame(b, top, low, most, right = W) { const left = W > 1000 ? $('side').getBoundingClientRect().right : 0; if (right - left < 300) right = W; low = Math.max(low, top + 100); const k = Math.max(Math.min(W, H) * .8, Math.min(most, (low - top) / (b[3] - b[1] || 1e-9), (right - left - 90) / (b[2] - b[0] || 1e-9))); view.k = k; view.x = (b[0] + b[2]) / 2 + (W / 2 - (left + right) / 2) / k; view.y = (b[1] + b[3]) / 2 + (H / 2 - (top + low) / 2) / k; draw(); }
const place = q => ({ name: q[0], cc: q[1], y: Engine.my(q[2]), x: Engine.mx(q[3]), pop: q[4], e: q[5], t: q[6], d: Infinity, alt: q[8], key: q[2] + ',' + q[3] });
// The junction networks are a second, larger file. They are fetched when the start or the view is in their area.
const within = (x, y) => { const a = Math.floor(Engine.unmy(y)), o = Math.floor(x * 360 - 180); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (meta.near.includes(`${a + i}_${o + j}`)) return true; return false; }; // degree squares with junctions, and the ones around them
function use(net) { // change to another network and keep the start and the destination in place
  if (G === net.G) return; G = net.G; places = net.places; const again = (xy, name) => { const p = places.find(p => p.name === name && Math.hypot(p.x - xy[0], p.y - xy[1]) < .001); return p ? { e: p.e, t: p.t } : Engine.nearest(G, xy[0], xy[1], .001, 7); };
  const t = trip; trip = null; if (start) { const at = again(start.xy, start.name); if (at) start = { ...start, ...at, xy: Engine.point(G.E[at.e], at.t) }; } calc(); if (t) { const at = again(t.xy, t.given); if (at) openTrip(at, t.given); }
}
async function junctions() {
  if (fetching || JUNCTION < 0 || !base || !$('n4').checked || !(start && within(...start.xy) || view.k > 6e4 && within(view.x, view.y))) return; fetching = 1; $('more').hidden = false;
  try {
    const [n, k, p] = await Promise.all([load('knoop-net.json', 1), load('knoop-punten.json', 1), load('knoop-plaatsen.json', 1)]), g = Engine.build(n, base.G), m = new Map(base.places.map(q => [q.key, q]));
    for (const q of p.map(place)) m.set(q.key, q); full = { G: g, places: [...m.values()].sort((a, b) => b.pop - a.pop) };
    for (const [node, ref] of k) { numbers.set(node, ref); const e = g.list[g.head[node]], q = g.E[e], t = q.u === node ? 0 : 1; spots.push({ node, ref, name: 'Knooppunt ' + ref, e, t, x: q.p[t ? q.p.length - 2 : 0], y: q.p[t ? q.p.length - 1 : 1] }); }
    if ($('n4').checked) use(full);
  } catch (err) { console.error(err); setTimeout(() => { fetching = 0; }, 20000); } $('more').hidden = true;
}
function fly() { // show everything within reach, next to or below the panel
  const b = [...start.xy, ...start.xy], M = max(); for (let i = 0; i < G.E.length; i++) for (const [t0, t1] of G.E[i].f === 3 || G.E[i].f === 7 && Math.max(R.D[G.E[i].u], R.D[G.E[i].v]) > M ? [] : Engine.pieces(G, R, i, M)) for (const t of [t0, t1]) { const [x, y] = Engine.point(G.E[i], t); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  frame(b, W < 721 ? $('side').getBoundingClientRect().bottom + 20 : 30, H - 60, 4e5);
}
function size() { W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; draw(); }
const sized = new ResizeObserver(size); sized.observe(document.documentElement); const theme = () => { colours(); draw(); }; new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
let got = 0; async function load(f, quiet) { const r = await fetch(f); if (!r.ok) throw Error(f); const d = r.body.getReader(), o = []; for (;;) { const { done, value } = await d.read(); if (done) break; o.push(value); got += value.length; if (!quiet) $('sum').textContent = `Routes laden, ${(got / 1e6).toFixed(1)} MB`; } return JSON.parse(await new Blob(o).text()); }
(async () => {
  try {
    [meta] = await load('meta.json'); const old = store.get(), keep = old.mode === meta.mode; S = { speed: keep && old.speed || meta.speed, hours: keep && old.hours || meta.hours, dist: keep && old.dist || STEPS.find(d => d >= meta.speed * meta.hours * meta.days) }; colours(); size(); if (keep && Array.isArray(old.nets)) for (const n of [1, 2, 4, 8]) $('n' + n).checked = old.nets.includes(n);
    land = (await load('land.json')).map(r => r.flatMap(([x, y]) => [Engine.mx(x), Engine.my(y)])); draw();
    const [n, r, p] = await Promise.all([load('net.json'), load('routes.json'), load('places.json')]); routes = r; G = Engine.build(n); places = p.map(place); base = { G, places }; JUNCTION = r.findIndex(q => q[1] === 'Knooppunten' && q[2] === 4);
    if (JUNCTION < 0) $('n4l').hidden = true; $('stamp').textContent = meta.test ? ' TESTDATA, geen echte routes' : meta.osm ? ', stand ' + new Date(meta.osm).toLocaleDateString('nl-BE') : '';
    const at = keep && old.at && Engine.nearest(G, Engine.mx(old.at[1]), Engine.my(old.at[0]), .0002, 7), u = places.find(p => p.name === 'Gent' && p.cc === 'BE') || places[0]; at ? setStart(at, old.name) : setStart({ e: u.e, t: u.t }, u.name); fly();
  } catch (err) { console.error(err); $('sum').textContent = 'De routes konden niet geladen worden. Herlaad de pagina om het opnieuw te proberen.'; }
})();
}
