// Turns the raw tiles into a routable network for the page.
//   node --max-old-space-size=12000 pipeline/build.mjs --mode bike --in raw --out site [--bridge 500] [--reizen site/reizen.json] [--zonder-tochten] [--verbindingen verbindingen/lijnen.json | --zonder-verbindingen]
import { regions } from './regio.mjs';
import { bundle } from './bundel.mjs';
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import readline from 'node:readline'; import { createRequire } from 'node:module';
import { MODES, args } from './config.mjs';
const require = createRequire(import.meta.url), a = args(), mode = MODES[a.mode || 'bike'], inp = a.in || 'raw', out = a.out || 'site', BRIDGE = +(a.bridge || 500), TOL = +(a.tol || 35);
const R = 6371008.8, rad = Math.PI / 180;
const hav = (la, lo, lb, lp) => { const x = Math.sin((lb - la) * rad / 2), y = Math.sin((lp - lo) * rad / 2); return 2 * R * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(la * rad) * Math.cos(lb * rad) * y * y))); };
const t0 = Date.now(), log = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...x);

// 1. read tiles, dropping ways that several tiles return
const shards = Array.from({ length: 16 }, () => new Map()), lat = [], lon = [];
const nid = (id, p) => { const m = shards[id % 16]; let i = m.get(id); if (i === undefined) { i = lat.length; m.set(id, i); lat.push(p.lat); lon.push(p.lon); } return i; };
const rels = new Map(), ways = new Map(), numbers = []; let newest = '';
// Junction networks (knooppunten) come from a file of their own (fetch_planet.py --junctions) and only for these countries.
const JUNCTIONS = String(a.junctions || 'Belgium,Netherlands,France,Germany,Poland,Austria,Denmark,Spain,Ukraine,Luxembourg,Switzerland,Czechia,Belarus').split(','), topo = require('topojson-client'), atlas = require('world-atlas/countries-50m.json'), world = topo.feature(atlas, atlas.objects.countries).features;
const shapes = world.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(([ring]) => ({ yes: JUNCTIONS.includes(f.properties.name), ring, b: ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [999, 999, -999, -999]) }))).filter(p => p.b[2] > -10 && p.b[0] < 25 && p.b[3] > 35);
const inside = (x, y, ring) => { let o = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const p = ring[i], q = ring[j]; if (p[1] > y !== q[1] > y && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]) o = !o; } return o; };
const wanted = (x, y) => { let near = false; for (const p of shapes) { if (x < p.b[0] - .05 || x > p.b[2] + .05 || y < p.b[1] - .05 || y > p.b[3] + .05) continue; if (inside(x, y, p.ring)) return p.yes; if (p.yes && p.ring.some(q => Math.abs(q[0] - x) < .15 && Math.abs(q[1] - y) < .1)) near = true; } return near; }; // the outlines are coarse, so a point just off the coast counts
async function* elements(file) { // the planet file has one element per line, too much for a single JSON.parse
  const gz = fs.createReadStream(file).pipe(zlib.createGunzip()); let first = true; const stamp = j => { newest = [newest, j.osm3s?.timestamp_osm_base || ''].sort().pop(); };
  if (!/planet/.test(path.basename(file))) { const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(file))); stamp(j); yield* j.elements; return; }
  for await (const l of readline.createInterface({ input: gz, crlfDelay: Infinity })) { if (first) { stamp(JSON.parse(l + ']}')); first = false; } else if (l[0] === '{') yield JSON.parse(l.endsWith(',') ? l.slice(0, -1) : l); }
}
// Layers that someone can switch off on their own: planet-gepland.json.gz (planned routes) and planet-ruig.json.gz (rough roads). Each gets its own file and its
// own level; the other files know nothing of them, so without them the reach stays what it was.
const EXTRA = [['gepland', 64, 200], ['ruig', 128, 700]]; // file name, level, and how many metres a loose end may be from the rest: rough roads only pass near our own lines, whose points lie up to 1 km apart
for (const f of fs.readdirSync(inp).filter(f => f.endsWith('.json.gz'))) {
  const junctions = /junctions/.test(f), regional = /regional/.test(f), extra = EXTRA.findIndex(([n]) => f.includes(n));
  for await (const e of elements(path.join(inp, f))) {
    if (junctions) {
      if (e.type === 'node') { numbers.push([e.id, e.ref, e.lat, e.lon]); continue; } if (e.type !== 'way') continue;
      const g = e.geometry.filter(Boolean), m = g[g.length >> 1]; if (!m || !wanted(m.lon, m.lat)) continue; const old = ways.get(e.id); if (old) { old.k = 1; continue; }
    }
    if (e.type === 'relation') { if (!rels.has(e.id)) rels.set(e.id, { g: extra >= 0 ? 2 + extra : +regional, t: e.tags || {}, w: e.members.filter(m => m.type === 'way').map(m => m.ref) }); }
    else if (e.type === 'way' && !ways.has(e.id) && e.geometry) {
      const n = []; e.nodes.forEach((id, k) => { if (e.geometry[k]) n.push(nid(id, e.geometry[k])); });
      ways.set(e.id, { n, ferry: e.tags?.route === 'ferry', r: [], k: junctions ? 1 : 0, x: extra + 1 });
    }
  }
}
log(rels.size, 'relations', ways.size, 'ways', lat.length, 'nodes');

// 2. routes: one entry per ref + level, so the parts of one long route count once
const routes = [], rkey = new Map(), beyond = new Map(); // beyond: routes of an extra layer
// Where to read more about a route: its own website, else its page on OpenStreetMap. Tags are free text, so only plain https links pass.
const site = (t, id) => { for (const k of ['website:nl', 'website', 'contact:website', 'url', 'website:en']) for (const u of (t[k] || '').split(';')) if (/^https:\/\/[\w.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(u.trim())) return u.trim(); return 'https://www.openstreetmap.org/relation/' + id; };
const REGIONAL = 32; let basis = 0; // the level of a regional route
for (const [id, { t, w, g }] of [...rels].sort((p, q) => p[1].g - q[1].g || (q[1].t.type === 'superroute') - (p[1].t.type === 'superroute') || q[1].w.length - p[1].w.length)) {
  if (g && !basis) { basis = routes.length; for (const y of ways.values()) y.base = y.r.length > 0; } // from here on the regional routes, which leave the ways of the main network alone
  const level = g > 1 ? EXTRA[g - 2][1] : g ? REGIONAL : mode.level[t.network] || 4, cn = t.cycle_network || '';
  let ref = (t.ref || '').trim(); const ev = /EuroVelo\s*(\d+)/i.exec(`${ref} ${t.name || ''} ${cn}`) || (/^EV\s*(\d+)$/i.exec(ref));
  if (ev) ref = 'EV' + ev[1];
  const name = (ev ? 'EuroVelo ' + ev[1] : t.name || ref || 'Naamloze route').trim(), key = ev && !g ? ref : level + '|' + cn + '|' + (ref || name) + '|' + (/^LF/.test(ref) ? '' : ref ? name : '');
  let i = rkey.get(key); if (i === undefined) { i = routes.length; rkey.set(key, i); routes.push([ref, name, ev && !g ? 1 : level, ev ? 'https://en.eurovelo.com/ev' + ev[1] : site(t, id), ...(g > 1 && t.description ? [{ uitleg: t.description.trim() }] : [])]); if (g > 1) beyond.set(i, g); }
  for (const x of w) { const y = ways.get(x); if (y && !(g && y.base) && !y.r.includes(i)) y.r.push(i); }
}

// 3. segments between raw nodes
const sets = [], skey = new Map(), sa = [], sb = [], ss = [], sf = [], seen = new Map();
const setId = r => { const k = r.join(); let i = skey.get(k); if (i === undefined) { i = sets.length; skey.set(k, i); sets.push(r); } return i; };
const JUNCTION = routes.length; routes.push(['', 'Knooppunten', 4, 'https://knooppuntnet.nl/']);
const lone = w => w.r.length && w.r[0] >= basis && basis > 0, layer = w => w.x ? (w.r.length ? 2 + w.x : -1) : w.r.length && !lone(w) ? 0 : w.k ? 1 : w.r.length ? 2 : 3; // 0 signposted, 1 junctions, 2 regional, 3 and up an extra layer
const segments = only => { for (const w of ways.values()) {
  if (layer(w) !== only) continue; const s = setId(w.r.sort((x, y) => x - y).concat(w.k ? [JUNCTION] : []));
  for (let k = 1; k < w.n.length; k++) { const u = w.n[k - 1], v = w.n[k]; if (u !== v) { sa.push(u); sb.push(v); ss.push(s); sf.push(w.ferry ? 1 : 0); } }
} };
segments(0); // the signposted routes first: they must hang together without the junctions, which the page loads later

// 3b. --reizen reizen.json: journeys that people shared carry the reach where there is no signposted route. Only the stretches
// away from the network count; they hang on it with a short link wherever they pass by. A file built with this holds their tracks.
// The well-known tours without signposts of mooi/routes.json count in the same way: a line of our own over ordinary roads (mooi/lijnen.json).
const TRACK = 7, SKETCH = 8, NEARBY = 1500, AWAY = 50000; let journeys = 0;
const mooi = f => JSON.parse(fs.readFileSync(new URL('../mooi/' + f, import.meta.url))), drawn = a['zonder-tochten'] ? {} : mooi('lijnen.json');
const tours = a['zonder-tochten'] ? [] : mooi('routes.json').flatMap(e => e.routes.filter(r => r.lijn).map(r => { const id = e.land + '|' + r.naam; return { id, titel: r.naam, website: r.website || r.bronnen[0], delen: drawn[id].map(l => ['fiets', 0, l]) }; }));
if (a.reizen || tours.length) {
  const cell = 0.02, key = (y, x) => Math.floor(y / cell) * 100000 + Math.floor(x / cell), grid = new Map(), put = i => { const k = key(lat[i], lon[i]); let g = grid.get(k); if (!g) grid.set(k, g = []); if (g.at(-1) !== i) g.push(i); };
  for (const w of ways.values()) if (layer(w) < 2) w.n.forEach(put); // the junction networks count here too
  const beside = (y, x) => { let b = [NEARBY, -1]; const w = Math.ceil(NEARBY / (cell * 111320 * Math.max(.05, Math.cos(y * rad)))); for (let dy = -1; dy <= 1; dy++) for (let dx = -w; dx <= w; dx++) for (const i of grid.get(key(y + dy * cell, x + dx * cell)) || []) { const d = hav(y, x, lat[i], lon[i]); if (d < b[0]) b = [d, i]; } return b; };
  const decode = s => { const o = []; let i = 0, y = 0, x = 0; const n = () => { let r = 0, b, k = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += n(); x += n(); o.push([y / 1e4, x / 1e4]); } return o; };
  for (const j of [...(a.reizen ? JSON.parse(fs.readFileSync(a.reizen)).reizen : []), ...tours]) {
    const set = setId([routes.length]), fresh = []; let metres = 0;
    for (const [vehicle, , line] of j.delen) {
      if (vehicle !== 'fiets' && vehicle !== 'schets') continue; const f = vehicle === 'fiets' ? TRACK : SKETCH, p = [];
      for (const q of decode(line)) { const o = p.at(-1); if (o) { const n = Math.ceil(hav(...o, ...q) / 1000); for (let k = 1; k < n; k++) p.push([o[0] + (q[0] - o[0]) * k / n, o[1] + (q[1] - o[1]) * k / n]); } p.push(q); }
      const at = [0]; for (let k = 1; k < p.length; k++) at.push(at[k - 1] + hav(...p[k - 1], ...p[k]));
      const by = p.map(q => beside(...q)), stops = []; // where the journey is beside the network: [first, last, closest]
      for (let k = 0; k < p.length; k++) if (by[k][1] >= 0) { const o = stops.at(-1); if (o && o[1] === k - 1) { o[1] = k; if (by[k][0] < by[o[2]][0]) o[2] = k; } else stops.push([k, k, k]); }
      let from = 0, hooks = []; const take = to => { // the stretch from..to, if it is long enough away from the network
        const away = at[to] - at[from] - hooks.reduce((n, [q, r]) => n + at[Math.min(r, to)] - at[Math.max(q, from)], 0); if (away >= AWAY) { let o = -1; const ids = []; for (let k = from; k <= to; k++) { const i = lat.length; lat.push(p[k][0]); lon.push(p[k][1]); ids.push(i); fresh.push(i); if (o >= 0) { sa.push(o); sb.push(i); ss.push(set); sf.push(f); } o = i; }
          for (const [, , k] of hooks) if (k >= from && k <= to) { sa.push(ids[k - from]); sb.push(by[k][1]); ss.push(set); sf.push(SKETCH); } metres += at[to] - at[from]; } };
      for (const q of stops) { if (at[q[1]] - at[q[0]] < 10000) { hooks.push(q); continue; } if (q[0] > from) take((hooks.push([q[0], q[0], q[0]]), q[0])); from = q[1]; hooks = [[q[1], q[1], q[1]]]; }
      if (from < p.length - 1) take(p.length - 1);
    }
    fresh.forEach(put); journeys++; routes.push(['', j.titel + (j.maker ? ', gefietst door ' + j.maker : ', niet bewegwijzerd'), 8, j.website || j.bron]); log(j.id, Math.round(metres / 1000), 'km where there is no route');
  }
}

// 3c. boats that take passengers with a bicycle (pipeline/boten.json), so that only the seas without one get a straight jump.
// A port hangs on the closest route in its own country; a boat without a route near its ports hangs together with the rest through join().
const BOAT = 9, PORT = 10, HARBOUR = 130000, sea = new Set(), docks = new Set(), oneWay = new Map(); let boats = 0; // oneWay: edge set of a boat that sails in one direction only, with the port it leaves from. It does not count as a connection, so the way back keeps its straight jump
if (!a['zonder-boten']) {
  const list = JSON.parse(fs.readFileSync(new URL('./boten.json', import.meta.url))), blocks = new Map(), ports = new Map(), own = c => world.filter(f => f.properties.name === c).flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(q => q[0]));
  for (let i = 0; i < sa.length; i++) for (const n of [sa[i], sb[i]]) { const k = Math.floor(lat[n] * 10) + ',' + Math.floor(lon[n] * 10); let g = blocks.get(k); if (!g) blocks.set(k, g = []); if (g.at(-1) !== n) g.push(n); }
  const port = (p, name, country) => { let q = ports.get(name); if (q) return q; const rings = own(country); if (!rings.length) throw Error('unknown country ' + country); let b = [HARBOUR, -1];
    const near = []; for (const [k, g] of blocks) { const [y, x] = k.split(',').map(v => v / 10 + .05); if (Math.abs(y - p[0]) > 3) continue; const d = hav(...p, y, x); if (d < HARBOUR + 1e4) near.push([d, g]); }
    for (const [d, g] of near.sort((u, v) => u[0] - v[0])) { if (d - 1e4 > b[0]) break; for (const n of g) { const e = hav(...p, lat[n], lon[n]); if (e < b[0] && rings.some(r => inside(lon[n], lat[n], r))) b = [e, n]; } }
    q = { i: lat.length, link: b[1], d: b[0] }; lat.push(p[0]); lon.push(p[1]); docks.add(q.i); ports.set(name, q); return q; };
  const ends = list.map(b => [port(b.lijn[0], b.van, b.landen[0]), port(b.lijn.at(-1), b.naar, b.landen[1])]);
  list.forEach((b, k) => { const [p, q] = ends[k];
    const set = setId([routes.length]); if (b.enkel) oneWay.set(set, p.i); let o = p.i; b.lijn.forEach((c, n) => { if (!n) return; let i = q.i; if (n < b.lijn.length - 1) { i = lat.length; lat.push(c[0]); lon.push(c[1]); sea.add(i); } sa.push(o); sb.push(i); ss.push(set); sf.push(BOAT); o = i; });
    routes.push(['', `Boot ${b.van} – ${b.naar}`, 8, b.bron, { van: [b.van, ...b.lijn[0]], naar: [b.naar, ...b.lijn.at(-1)], uren: b.uren, fiets: b.fiets, door: b.door, nota: b.nota }]); boats++; });
  for (const [name, p] of ports) if (p.link >= 0) { sa.push(p.i); sb.push(p.link); ss.push(setId([])); sf.push(PORT); log(name, Math.round(p.d / 1000), 'km from a route'); }
  log(boats, 'boats');
}
// 3d. connections of our own between loose pieces (verbindingen/lijnen.json): quiet and beautiful roads, chosen by pipeline/verbind.py.
// Both ends hang on the closest point of the network. They count as a track, so that join() needs no straight jump there.
const verbindingen = a['zonder-verbindingen'] ? [] : JSON.parse(fs.readFileSync(a.verbindingen || new URL('../verbindingen/lijnen.json', import.meta.url)));
// On a straight road the points of a route lie far apart. A connection that ends halfway such a piece gets its own end point in that piece: split() puts it there.
function split(from) { // from: the first edge that may be changed
  const SIDE = 200, long = []; let seen = from; const grow = () => { for (; seen < sa.length; seen++) { const i = seen; if ((sf[i] === 0 || sf[i] === TRACK) && hav(lat[sa[i]], lon[sa[i]], lat[sb[i]], lon[sb[i]]) > 300) long.push(i); } };
  return (q, end, far) => { grow(); let b = [Math.min(SIDE, far - 100), -1]; const k = Math.cos(q[0] * rad); for (const i of long) { const y = lat[sa[i]] - q[0], x = (lon[sa[i]] - q[1]) * k, dy = lat[sb[i]] - lat[sa[i]], dx = (lon[sb[i]] - lon[sa[i]]) * k; if (Math.abs(y) > 1 || Math.abs(x) > 1) continue;
      const t = Math.min(1, Math.max(0, -(y * dy + x * dx) / (dy * dy + dx * dx || 1))), d = 111320 * Math.hypot(y + t * dy, x + t * dx); if (d < b[0]) b = [d, i]; }
    const i = b[1]; if (i < 0 || Math.min(hav(...q, lat[sa[i]], lon[sa[i]]), hav(...q, lat[sb[i]], lon[sb[i]])) < b[0] + 100) return false; /* a point of the route is as close */ sa.push(end); sb.push(sb[i]); ss.push(ss[i]); sf.push(sf[i]); sb[i] = end; return true; };
}
let made; const inNet = new Set(); // ends that already lie in the main network
const inSquare = new Set(); // edge sets of the connections that belong to a regional route (regio), and so to its square
function lay(list, junctions, from = 0) {
  if (!list.length) return;
  const HOOK = 600, cell = .02, key = (y, x) => Math.floor(y / cell) * 100000 + Math.floor(x / cell), grid = new Map(), put = i => { const k = key(lat[i], lon[i]); let g = grid.get(k); if (!g) grid.set(k, g = []); if (g.at(-1) !== i) g.push(i); };
  for (let i = 0; i < sa.length; i++) if (!sea.has(sa[i]) && !sea.has(sb[i])) { put(sa[i]); put(sb[i]); } if (junctions) for (const w of ways.values()) if (layer(w) === 1) w.n.forEach(put);
  const closest = ([y, x]) => { let b = [HOOK, -1]; const w = Math.ceil(HOOK / (cell * 111320 * Math.max(.05, Math.cos(y * rad)))); for (let dy = -1; dy <= 1; dy++) for (let dx = -w; dx <= w; dx++) for (const i of grid.get(key(y + dy * cell, x + dx * cell)) || []) { const d = hav(y, x, lat[i], lon[i]); if (d < b[0]) b = [d, i]; } return b; };
  const cut = split(from); let laid = 0, todo = list, left = Infinity; while (todo.length && todo.length < left) { left = todo.length; const again = []; for (const v of todo) { // once more for those that hang on another connection further down the list
    const p = v.lijn, had = [0, p.length - 1].map(k => made?.get(v)?.[k]), ends = [p[0], p.at(-1)].map(closest), own = had.map((i, k) => { if (i !== undefined && inNet.has(i)) return i; const q = k ? p.at(-1) : p[0]; if (i === undefined) { i = lat.length; lat.push(q[0]); lon.push(q[1]); } return cut(q, i, ends[k][0] < HOOK ? ends[k][0] : 1e9) ? i : -1 - i; });
    const [u, w] = own.map((i, k) => i >= 0 ? i : ends[k][1]); if (u < 0 || w < 0 || u === w) { again.push(v); continue; }
    const set = setId([routes.length]); if (v.regio) inSquare.add(set); routes.push(['', `Verbinding ${v.van} – ${v.naar}, onze keuze, niet bewegwijzerd`, 8, 'https://github.com/bresc007/fietskaart/blob/main/verbindingen/README.md', { uitleg: `Verbinding van onszelf, niet bewegwijzerd en niet nagereden. ${v.waarom}` }]);
    const o0 = sa.length; let o = u; for (const [k, q] of p.entries()) { let i = k && k < p.length - 1 ? made?.get(v)?.[k] : own[k ? 1 : 0]; if (i === undefined) { i = lat.length; lat.push(q[0]); lon.push(q[1]); } if (i < 0) i = -1 - i; if (i === o) continue; sa.push(o); sb.push(i); ss.push(set); sf.push(TRACK); o = i; } if (o !== w) { sa.push(o); sb.push(w); ss.push(set); sf.push(TRACK); } for (let i = o0; i < sa.length; i++) { put(sa[i]); put(sb[i]); } laid++;
  } todo = again; }
  for (const v of todo) log('connection', v.id || '', v.van, '-', v.naar, 'no longer reaches the network');
  log(laid, 'of', list.length, 'connections laid');
}
lay(verbindingen.filter(v => !v.regio), 1);
made = new Map(verbindingen.filter(v => v.regio).map(v => [v, v.lijn.map(q => { lat.push(q[0]); lon.push(q[1]); return lat.length - 1; })])); // their points now, before the arrays below get their size; laid in step 4d
{ const cut = split(0); for (const [v, l] of made) for (const k of [0, l.length - 1]) if (cut(v.lijn[k], l[k], 1e9)) inNet.add(l[k]); } // an end beside a long piece of the main network: only now, because step 4d may not change that
const NN = lat.length;
function adjacency() { const h = new Int32Array(NN + 1); for (let i = 0; i < sa.length; i++) { h[sa[i] + 1]++; h[sb[i] + 1]++; } for (let i = 0; i < NN; i++) h[i + 1] += h[i]; const p = h.slice(), l = new Int32Array(sa.length * 2); for (let i = 0; i < sa.length; i++) { l[p[sa[i]]++] = i; l[p[sb[i]]++] = i; } return [h, l]; }
let [h, l] = adjacency();

// 4. bridge small gaps: a loose end joins the closest other piece within BRIDGE metres
const comp = new Int32Array(NN); for (let i = 0; i < NN; i++) comp[i] = i;
const find = x => { while (comp[x] !== x) x = comp[x] = comp[comp[x]]; return x; };
for (let i = 0; i < sa.length; i++) if (!oneWay.has(ss[i])) comp[find(sa[i])] = find(sb[i]);
const CELL = 0.01, ck = (y, x) => y * 100000 + x, used = i => h[i + 1] > h[i];
let bridged = 0;
function bridge(BRIDGE, loose, own = () => false) { // own: a node of the same extra layer, no reason to stop looking for the network
const grid = new Map(), extra = [];
for (let i = 0; i < NN; i++) if (used(i)) { const k = ck(Math.floor(lat[i] / CELL) + 9000, Math.floor(lon[i] / CELL) + 18000); let g = grid.get(k); if (!g) grid.set(k, g = []); g.push(i); }
function near(from, to, max) { // is `to` within `max` metres over the network?
  const d = new Map([[from, 0]]), q = [from];
  while (q.length) { const u = q.shift(), du = d.get(u); if (u === to) return true; for (let k = h[u]; k < h[u + 1]; k++) { const s = l[k], v = sa[s] === u ? sb[s] : sa[s], n = du + hav(lat[u], lon[u], lat[v], lon[v]); if (n <= max && n < (d.get(v) ?? Infinity)) { d.set(v, n); q.push(v); } } }
  return false;
}
for (let i = 0; i < NN; i++) if (h[i + 1] - h[i] === 1 && loose(l[h[i]])) {
  const y = Math.floor(lat[i] / CELL) + 9000, x = Math.floor(lon[i] / CELL) + 18000, wx = Math.ceil(BRIDGE / (CELL * 111320 * Math.cos(lat[i] * rad))), c = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -wx; dx <= wx; dx++) for (const j of grid.get(ck(y + dy, x + dx)) || []) if (j !== i) { const d = hav(lat[i], lon[i], lat[j], lon[j]); if (d <= BRIDGE) c.push([d, j]); }
  c.sort((p, q) => p[0] - q[0]);
  let done = 0; const tried = new Set();
  for (const [d, j] of c) { const other = find(i) !== find(j), key = find(j); if (!other && own(j)) continue; if (other ? true : (!tried.has(key) && tried.add(key) && !near(i, j, Math.max(1500, d * 5)))) { extra.push([i, j]); comp[find(i)] = find(j); bridged++; done = 1; } if (done) break; }
}
return extra;
}
const extra = bridge(BRIDGE, () => true);
// 4b. links between the pieces that are still loose, so that the whole world hangs together: each piece gets the
// shortest straight line to another piece until one is left. The page draws and names them apart from real routes.
function join() {
const links = [];
  const pts = []; for (let i = 0; i < NN; i++) if (used(i) && !sea.has(i) && (i % 20 === 0 || h[i + 1] - h[i] !== 2 || docks.has(i))) pts.push(i);
  const n = pts.length, X = new Float64Array(n * 3); pts.forEach((i, k) => { const a = lat[i] * rad, o = lon[i] * rad; X[3 * k] = Math.cos(a) * Math.cos(o); X[3 * k + 1] = Math.cos(a) * Math.sin(o); X[3 * k + 2] = Math.sin(a); });
  const LEAF = 16, tree = [], order = Int32Array.from({ length: n }, (_, k) => k);
  const make = (a, b) => { const lo = [2, 2, 2], hi = [-2, -2, -2]; for (let k = a; k < b; k++) for (let d = 0; d < 3; d++) { const v = X[3 * order[k] + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; } const t = { a, b, lo, hi, c: -1 }; tree.push(t); if (b - a > LEAF) { const d = [0, 1, 2].sort((p, q) => hi[q] - lo[q] - hi[p] + lo[p])[0]; order.subarray(a, b).sort((p, q) => X[3 * p + d] - X[3 * q + d]); const m = (a + b) >> 1; t.l = make(a, m); t.r = make(m, b); } return t; };
  const root = make(0, n), C = new Int32Array(n);
  const tag = t => { if (t.l) { const x = tag(t.l), y = tag(t.r); return t.c = x === y ? x : -1; } let c = C[order[t.a]]; for (let k = t.a; k < t.b; k++) if (C[order[k]] !== c) c = -1; return t.c = c; };
  const gap = (t, k) => { let s = 0; for (let d = 0; d < 3; d++) { const v = X[3 * k + d], g = v < t.lo[d] ? t.lo[d] - v : v > t.hi[d] ? v - t.hi[d] : 0; s += g * g; } return s; };
  for (;;) {
    const size = new Map(); for (let k = 0; k < n; k++) { C[k] = find(pts[k]); size.set(C[k], (size.get(C[k]) || 0) + 1); }
    if (size.size < 2) break; tag(root); const biggest = [...size].sort((p, q) => q[1] - p[1])[0][0], best = new Map();
    const seek = (t, k, b) => { if (t.c === C[k] || gap(t, k) >= b.d) return; if (t.l) { const [p, q] = gap(t.l, k) < gap(t.r, k) ? [t.l, t.r] : [t.r, t.l]; seek(p, k, b); seek(q, k, b); return; } for (let j = t.a; j < t.b; j++) { const o = order[j]; if (C[o] === C[k]) continue; const d = (X[3 * o] - X[3 * k]) ** 2 + (X[3 * o + 1] - X[3 * k + 1]) ** 2 + (X[3 * o + 2] - X[3 * k + 2]) ** 2; if (d < b.d) { b.d = d; b.u = k; b.v = o; } } };
    for (let k = 0; k < n; k++) if (C[k] !== biggest) { let b = best.get(C[k]); if (!b) best.set(C[k], b = { d: 9, u: 0, v: 0 }); seek(root, k, b); }
    for (const b of [...best.values()].sort((p, q) => p.d - q.d)) { const u = pts[b.u], v = pts[b.v]; if (find(u) !== find(v)) { comp[find(u)] = find(v); links.push([u, v]); } }
  }
  log(links.length, 'links between loose pieces'); return links;
}
const links = join();
const none = setId([]); for (const [u, v] of links) { sa.push(u); sb.push(v); ss.push(none); sf.push(3); }
for (const [u, v] of extra) { sa.push(u); sb.push(v); ss.push(none); sf.push(2); }
log(bridged, 'gaps bridged');

// 4c. the junction networks, with only the smallest gaps closed: a longer one could cross a canal
const base = sa.length; segments(1); [h, l] = adjacency();
for (let i = 0; i < NN; i++) comp[i] = i; for (let i = 0; i < sa.length; i++) if (sf[i] !== 3 && !oneWay.has(ss[i])) comp[find(sa[i])] = find(sb[i]);
for (const [u, v] of bridge(60, s => s >= base)) { sa.push(u); sb.push(v); ss.push(none); sf.push(5); }
[h, l] = adjacency(); // with the junctions there, the loose pieces need other and shorter jumps: these replace the first ones
for (let i = 0; i < base; i++) if (sf[i] === 3) sf[i] = 4; for (const [u, v] of join()) { sa.push(u); sb.push(v); ss.push(none); sf.push(6); }
[h, l] = adjacency(); const number = new Map(); for (const [id, ref, la, lo] of numbers) { const i = shards[id % 16].get(id); if (i !== undefined && used(i) && wanted(lo, la)) number.set(i, String(ref)); }
log(sa.length - base, 'junction segments,', number.size, 'of', numbers.length, 'numbers in use');

// 4d. the regional routes: loose ends join up over a short distance, but pieces that stay loose get no straight jumps
const wild = sa.length; if (basis) { segments(2); lay(verbindingen.filter(v => v.regio), 0, wild); [h, l] = adjacency(); for (let i = wild; i < sa.length; i++) comp[find(sa[i])] = find(sb[i]); for (const [u, v] of bridge(200, s => s >= wild)) { sa.push(u); sb.push(v); ss.push(none); sf.push(11); } [h, l] = adjacency(); log(sa.length - wild, 'regional segments'); }
// 4e. the extra layers in the same way, each without the others: what hangs on another layer comes loose when someone switches that one off
const LINK = 20, LEAP = 30, FAR = 800000;
function hang(from) { // a piece that is still loose gets one straight jump to the signposted network, if that is not too far; one jump a piece, so no short cuts
  const count = new Map(), net = new Uint8Array(NN), cells = new Map(), out = []; for (let i = 0; i < NN; i++) if (used(i)) { const c = find(i); count.set(c, (count.get(c) || 0) + 1); } const main = [...count].sort((p, q) => q[1] - p[1])[0][0], at = i => ck(Math.floor(lat[i]) + 90, Math.floor(lon[i]) + 180);
  for (let i = 0; i < base; i++) if (sf[i] < 3 || sf[i] === TRACK) net[sa[i]] = net[sb[i]] = 1; for (let i = 0; i < NN; i++) if (net[i] && find(i) === main && (i % 10 === 0 || h[i + 1] - h[i] !== 2)) { const k = at(i); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  const loose = new Map(); for (let i = from; i < sa.length; i++) for (const v of [sa[i], sb[i]]) if (find(v) !== main && (v % 10 === 0 || h[v + 1] - h[v] !== 2)) { const c = find(v); if (!loose.has(c)) loose.set(c, new Set()); loose.get(c).add(v); }
  for (const vs of loose.values()) { let b = [FAR]; for (const v of vs) { const w = Math.ceil(7.2 / Math.max(.1, Math.cos(lat[v] * rad))), k = at(v); for (let dy = -8; dy <= 8; dy++) for (let dx = -w; dx <= w; dx++) for (const i of cells.get(k + dy * 100000 + dx) || []) { if (Math.abs(lat[i] - lat[v]) * 111000 > b[0]) continue; const d = hav(lat[v], lon[v], lat[i], lon[i]); if (d < b[0]) b = [d, v, i]; } } if (b.length > 1) out.push([b[1], b[2]]); }
  log(loose.size, 'loose pieces,', out.length, 'jumps'); return out;
}
const aside = [], comp0 = comp.slice(); EXTRA.forEach(([name, , reach], n) => { const from = sa.length; segments(3 + n); if (sa.length === from) return; comp.set(comp0); [h, l] = adjacency(); for (let i = from; i < sa.length; i++) comp[find(sa[i])] = find(sb[i]); for (const [u, v] of bridge(reach, s => s >= from, j => { for (let k = h[j]; k < h[j + 1]; k++) if (l[k] < from) return false; return true; })) { sa.push(u); sb.push(v); ss.push(none); sf.push(LINK + n); } [h, l] = adjacency(); for (const [u, v] of hang(from)) { sa.push(u); sb.push(v); ss.push(none); sf.push(LEAP + n); } [h, l] = adjacency(); log(sa.length - from, 'segments', name, sf.filter(f => f === LINK + n).length, 'links'); aside.push([sa, sb, ss, sf].map(q => q.splice(from))); });
for (const part of aside) [sa, sb, ss, sf].forEach((q, k) => { for (const v of part[k]) q.push(v); }); [h, l] = adjacency();

// 5. merge chains of nodes into edges
const isNode = i => { const d = h[i + 1] - h[i]; if (!d) return false; if (d !== 2 || number.has(i)) return true; const p = l[h[i]], q = l[h[i] + 1]; return ss[p] !== ss[q] || sf[p] !== sf[q]; };
const id = new Int32Array(NN).fill(-1); let nc = 0; const done = new Uint8Array(sa.length), edges = [];
const num = i => id[i] < 0 ? (id[i] = nc++) : id[i];
function walk(u, s) { const pts = [u], first = s; let len = 0, c = u; for (;;) { done[s] = 1; const v = sa[s] === c ? sb[s] : sa[s]; len += hav(lat[c], lon[c], lat[v], lon[v]); pts.push(v); c = v; if (isNode(c) || c === u) break; const n = l[h[c]] === s ? l[h[c] + 1] : l[h[c]]; if (done[n]) break; s = n; } edges.push({ u: num(u), v: num(c), len, s: ss[first], f: sf[first], pts }); }
for (let i = 0; i < NN; i++) if (isNode(i)) for (let k = h[i]; k < h[i + 1]; k++) if (!done[l[k]]) walk(i, l[k]);
for (let s = 0; s < sa.length; s++) if (!done[s]) walk(sa[s], s); // closed loops
for (const e of edges) e.j = e.f === 5 || e.f === 6 || sets[e.s].length === 1 && sets[e.s][0] === JUNCTION; for (const e of edges) { const r = sets[e.s]; if (!e.j && (e.f === 11 || r.length && basis && r[0] >= basis && r[0] < JUNCTION || inSquare.has(e.s))) e.j = r.includes(JUNCTION) ? 1 : 2; const g = e.f >= LINK ? 2 + e.f % 10 : beyond.get(r[0]); if (g) e.j = 1 + g; } edges.sort((p, q) => p.j - q.j); const own = edges.filter(e => !e.j).length, upto = edges.filter(e => e.j < 2).length, wide = edges.filter(e => e.j < 3).length;
for (const e of edges) { const from = oneWay.get(e.s); if (from === undefined) continue; if (e.pts.at(-1) === from) { e.pts.reverse(); [e.u, e.v] = [e.v, e.u]; } if (e.pts[0] !== from) throw new Error('a one-way boat is cut in pieces'); e.one = 1; }
for (const e of edges) if (e.j === 2 && e.f !== 11 && e.f > 1 && !inSquare.has(e.s)) throw new Error('a boat or a shared journey ended up among the regional routes, which only load around the start');
log(edges.length, 'edges, of which', own, 'without junctions,', nc, 'nodes');

// 6. simplify and write
function simplify(p, TOL) { // Douglas-Peucker in metres
  const n = p.length; if (n < 3) return p; const kx = 111320 * Math.cos(lat[p[0]] * rad), ky = 111320, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [i, j] = st.pop(), ax = lon[p[i]] * kx, ay = lat[p[i]] * ky, bx = lon[p[j]] * kx - ax, by = lat[p[j]] * ky - ay, L = bx * bx + by * by; let m = 0, mi = -1;
    for (let k = i + 1; k < j; k++) { const x = lon[p[k]] * kx - ax, y = lat[p[k]] * ky - ay, t = L ? Math.max(0, Math.min(1, (x * bx + y * by) / L)) : 0, d = Math.hypot(x - t * bx, y - t * by); if (d > m) { m = d; mi = k; } }
    if (m > TOL) { keep[mi] = 1; st.push([i, mi], [mi, j]); } }
  return p.filter((_, k) => keep[k]);
}
const enc = v => { let s = ''; v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { s += String.fromCharCode((32 | v & 31) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
const rows = []; let km = 0, verts = 0; const byLevel = {};
for (const e of edges) {
  e.p = simplify(e.pts, e.j >= 2 ? 45 : e.j ? 20 : e.f >= TRACK ? 150 : TOL); e.pts = null; verts += e.p.length; let s = '', py = 0, px = 0; const wrap = [3, 4, 6, BOAT].includes(e.f) && e.p.some((i, k) => k && Math.abs(lon[i] - lon[e.p[k - 1]]) > 180); for (const i of e.p) { const y = Math.round(lat[i] * 1e4), x = Math.round((lon[i] + (wrap && lon[i] < 0 ? 360 : 0)) * 1e4); /* a link or boat over the date line runs on past 180 */ s += enc(y - py) + enc(x - px); py = y; px = x; }
  let lv = 0; for (const r of sets[e.s]) lv |= routes[r][2]; if (e.f < 2 && e.j < 2) { km += e.len / 1000; const b = lv & 1 ? 1 : lv & 2 ? 2 : 4; byLevel[b] = (byLevel[b] || 0) + e.len / 1000; }
  rows.push([e.u, e.v, Math.max(1, Math.round(e.len)), lv, e.f === 5 || e.f === 11 || e.f >= LINK && e.f < LEAP ? 2 : e.f >= LEAP || e.f === 6 || e.f === SKETCH || e.f === PORT ? 3 : e.f === BOAT ? 7 : e.f === TRACK ? 5 : e.f, sets[e.s], s, ...(e.one ? [1] : [])]);
}
fs.mkdirSync(out, { recursive: true }); const write = (n, r) => { fs.writeFileSync(path.join(out, n), '[\n' + r.map(x => JSON.stringify(x)).join(',\n') + '\n]\n'); log(n, r.length, (fs.statSync(path.join(out, n)).size / 1e6).toFixed(1) + ' MB'); };
// 6b. the regional routes per square of 5 by 5 degrees, so that a phone only fetches the ones around its start. An edge is in the square of its middle point;
// the nodes are numbered through all files, so routes stay connected over the border of a square. Routes that only occur here are listed here.
const SQUARE = 5, squares = new Map(), kept = new Set(); rows.slice(0, upto).forEach(r => r[5].forEach(x => kept.add(x)));
const local = new Set([...inSquare].map(q => sets[q][0])), general = i => i < (basis || Infinity) || i >= JUNCTION && !local.has(i) || kept.has(i), index = new Map(); { let n = 0; for (let i = 0; i < routes.length; i++) if (general(i)) index.set(i, n++); const main = [...index.keys()].map(i => routes[i]); for (let i = 0; i < routes.length; i++) if (!index.has(i)) index.set(i, n++); for (const r of rows) r[5] = r[5].map(x => index.get(x)); write('routes.json', main); }
const back = new Map([...index].map(([i, n]) => [n, i])), mainRoutes = [...index].filter(([i]) => general(i)).length;
write('net.json', rows.slice(0, own)); write('knoop-net.json', rows.slice(own, upto)); write('knoop-punten.json', [...number].filter(([i]) => id[i] >= 0).map(([i, ref]) => [id[i], ref]));
EXTRA.forEach(([name], n) => { const q = rows.filter((_, i) => edges[i].j === 3 + n), rs = new Set(q.flatMap(r => r[5])); if (!q.length) return; const f = path.join(out, name + '.json'); fs.writeFileSync(f, JSON.stringify({ net: q, routes: [...rs].map(x => [x, routes[back.get(x)]]) })); log(name + '.json', q.length, (fs.statSync(f).size / 1e6).toFixed(1) + ' MB,', Math.round(q.reduce((s, r) => s + r[2], 0) / 1000), 'km'); });
for (let i = upto; i < wide; i++) { const p = edges[i].p, m = p[p.length >> 1], k = Math.floor(lat[m] / SQUARE) * SQUARE + '_' + Math.floor(lon[m] / SQUARE) * SQUARE; let q = squares.get(k); if (!q) squares.set(k, q = { net: [], routes: new Map(), places: [] }); edges[i].at = [k, q.net.length]; q.net.push(rows[i]); for (const x of rows[i][5]) if (x >= mainRoutes) q.routes.set(x, routes[back.get(x)]); }

// 7. places on the network: closest edge within 4 km, with the distance along it
const cell = new Map(), C = 0.05; edges.forEach((e, i) => { if (e.f && e.f !== TRACK) return; for (let k = 1; k < e.p.length; k++) { const y0 = lat[e.p[k - 1]], x0 = lon[e.p[k - 1]], y1 = lat[e.p[k]], x1 = lon[e.p[k]], n = Math.max(1, Math.ceil(Math.max(Math.abs(y1 - y0), Math.abs(x1 - x0)) / C)); let last; for (let t = 0; t <= n; t++) { const q = ck(Math.floor((y0 + (y1 - y0) * t / n) / C) + 1800, Math.floor((x0 + (x1 - x0) * t / n) / C) + 3600); if (q !== last) { last = q; let g = cell.get(q); if (!g) cell.set(q, g = []); g.push([i, k]); } } } });
const DUTCH = { BE: 'Brussels=Brussel,Liège=Luik,Namur=Namen,Mons=Bergen,Tournai=Doornik,Mouscron=Moeskroen,Ostend=Oostende,Arlon=Aarlen', FR: 'Paris=Parijs,Lille=Rijsel,Dunkerque=Duinkerke,Strasbourg=Straatsburg,Marseille=Marseille,Nice=Nice', DE: 'Berlin=Berlijn,Köln=Keulen,Aachen=Aken,Trier=Trier,Munich=München,Nuremberg=Neurenberg,Hannover=Hannover', GB: 'London=Londen,Edinburgh=Edinburgh,Canterbury=Canterbury', IT: 'Milan=Milaan,Venice=Venetië,Florence=Florence,Naples=Napels,Turin=Turijn,Genoa=Genua', CH: 'Basel=Bazel,Genève=Genève,Geneva=Genève', AT: 'Vienna=Wenen', DK: 'Copenhagen=Kopenhagen', PL: 'Warsaw=Warschau,Kraków=Krakau', CZ: 'Prague=Praag', HU: 'Budapest=Boedapest', RO: 'Bucharest=Boekarest', RS: 'Belgrade=Belgrado', PT: 'Lisbon=Lissabon', GR: 'Athens=Athene', ES: 'Seville=Sevilla', NL: 'The Hague=Den Haag', LU: 'Luxembourg=Luxemburg', RU: 'Moscow=Moskou', UA: 'Kiev=Kyiv,Kyiv=Kyiv' };
const dutch = (n, c) => (DUTCH[c] || '').split(',').find(x => x.startsWith(n + '='))?.split('=')[1] || n;
const cities = require('all-the-cities'), places = [], better = [], known = new Set();
for (const all of [false, true, 2]) {
for (const c of cities) {
  const [x, y] = c.loc.coordinates; if (c.population < (all ? 1000 : 2000) || /PPLX/.test(c.featureCode) || all === true && !wanted(x, y) || all === 2 && (!basis || known.has(y + ',' + x))) continue;
  const kx = 111320 * Math.cos(y * rad), ky = 111320; const far = c.population >= 1e5 ? 8000 : 4000, wy = Math.ceil(far / (C * ky)); let b = [far]; const wx = Math.ceil(far / (C * kx)); // the centre of a big city can lie further from a route
  for (let dy = -wy; dy <= wy; dy++) for (let dx = -wx; dx <= wx; dx++) for (const [i, k] of cell.get(ck(Math.floor(y / C) + 1800 + dy, Math.floor(x / C) + 3600 + dx)) || []) { if (i >= (all === 2 ? wide : all ? upto : own)) continue; const p = edges[i].p, ax = (lon[p[k - 1]] - x) * kx, ay = (lat[p[k - 1]] - y) * ky, bx = (lon[p[k]] - x) * kx - ax, by = (lat[p[k]] - y) * ky - ay, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / L)) : 0, d = Math.hypot(ax + t * bx, ay + t * by); if (d < b[0]) b = [d, i, k, t]; }
  if (b.length < 2) continue;
  const p = edges[b[1]].p; let tot = 0, at = 0; for (let k = 1; k < p.length; k++) { const s = hav(lat[p[k - 1]], lon[p[k - 1]], lat[p[k]], lon[p[k]]); if (k < b[2]) at += s; else if (k === b[2]) at += s * b[3]; tot += s; }
  const nm = dutch(c.name, c.country); if (all === true && b[1] < own && c.population >= 2000) continue; if (all === 2 && b[1] < upto) continue; known.add(y + ',' + x); const spot = all === 2 && edges[b[1]].at; if (spot) b[1] = spot[1]; (spot ? squares.get(spot[0]).places : all ? better : places).push([nm, c.country, +y.toFixed(4), +x.toFixed(4), c.population, b[1], +(tot ? at / tot : 0).toFixed(4), Math.round(b[0]), ...(nm === c.name ? [] : [c.name])]);
}
}
places.sort((p, q) => q[4] - p[4]); write('places.json', places); better.sort((p, q) => q[4] - p[4]); write('knoop-plaatsen.json', better); // places that lie closer to a junction network, or only near one

if (basis) { const texts = new Map(); let size = 0, most = 0; const towns = [];
  for (const [k, q] of squares) { q.places.sort((x, y) => y[4] - x[4]); const s = JSON.stringify({ net: q.net, routes: [...q.routes], places: q.places }); texts.set(k, s); size += s.length; most = Math.max(most, s.length); for (const p of q.places) towns.push([p[0], p[1], p[2], p[3], p[4], k, ...(p[8] ? [p[8]] : [])]); }
  towns.sort((x, y) => y[4] - x[4]); fs.writeFileSync(path.join(out, 'streken.json'), JSON.stringify({ squares: [...squares.keys()], files: bundle(path.join(out, 'streek'), texts), places: towns })); log(squares.size, 'squares with regional routes,', (size / 1e6).toFixed(1), 'MB, the largest', (most / 1e6).toFixed(1), 'MB,', towns.length, 'more places'); }

// 8. country outlines
const land = [];
for (const f of world) for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) { const r = poly[0]; if (r.some(([, y]) => y > -60)) { let part = []; r.forEach(([x, y], i) => { if (i && Math.abs(x - r[i - 1][0]) > 180 || Math.abs(x) > 179.99) { if (part.length > 1) land.push(part); part = []; } if (Math.abs(x) <= 179.99) part.push([+x.toFixed(2), +y.toFixed(2)]); }); if (part.length > 1) land.push(part); } } // cut at the date line
write('land.json', land);
fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify([{ mode: a.mode || 'bike', title: mode.title, osm: newest, km: Math.round(km), byLevel, extra: EXTRA.filter((_, n) => edges.some(e => e.j === 3 + n)).map(([name]) => name), routes: routes.length - journeys - boats - beyond.size, bridge: BRIDGE, speed: mode.speed, hours: mode.hours, days: mode.days, near: [...new Set([...number.keys()].map(i => Math.floor(lat[i]) + '_' + Math.floor(lon[i])))], test: !!a.test }]) + '\n');
log(Math.round(km), 'km', verts, 'vertices', byLevel);
log('regio.json', JSON.stringify(regions(out)));
