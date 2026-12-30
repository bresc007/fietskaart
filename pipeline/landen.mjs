// Splits the raw world files into one file per country, counts what each country has and compares that with an earlier run.
//   node --max-old-space-size=10000 pipeline/landen.mjs --in raw --out landen [--previous overzicht.json]
// Ends with code 3 when a country lost a lot of data: then someone should look before the new data is used.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import readline from 'node:readline'; import { createRequire } from 'node:module';
import { MODES, args } from './config.mjs';
const require = createRequire(import.meta.url), a = args(), mode = MODES[a.mode || 'bike'], inp = a.in || 'raw', out = a.out || 'landen';
const topo = require('topojson-client'), atlas = require('world-atlas/countries-50m.json'), cities = require('all-the-cities');
const EUROPE = 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK'.split(' ');
// These must always be there, so that the first run, with nothing to compare with, is checked as well: km of signposted routes, km of junction network.
const MINIMUM = { BE: [1500, 15000], NL: [3000, 25000], DE: [15000, 25000], FR: [10000, 3000] };
const DROP = .1, SMALL = 50; // a loss of more than 10 % and more than 50 km (or 50 junctions) counts as suspicious

// 1. which country is a point in? Cells of a quarter degree without a border in them are looked up once.
export const inRings = (x, y, rings) => { let o = false; for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const p = ring[i], q = ring[j]; if (p[1] > y !== q[1] > y && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]) o = !o; } return o; };
const geo = atlas.objects.countries.geometries, polys = [];
topo.feature(atlas, atlas.objects.countries).features.forEach((f, c) => { for (const rings of !f.geometry ? [] : f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) { const b = [999, 999, -999, -999]; for (const [x, y] of rings[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } polys.push({ c, rings, b }); } });
const S = 4, cells = new Map(), cell = (cx, cy) => {
  const k = cx * 10000 + cy; let r = cells.get(k); if (r) return r;
  const x0 = cx / S, y0 = cy / S, x1 = x0 + 1 / S, y1 = y0 + 1 / S, near = polys.filter(p => p.b[0] < x1 + .25 && p.b[2] > x0 - .25 && p.b[1] < y1 + .25 && p.b[3] > y0 - .25);
  // a border runs through the cell, or close to it, when a stretch of it has a bounding box that touches the cell
  const edge = near.some(p => p.rings.some(g => g.some((q, i) => { const o = g[i ? i - 1 : g.length - 1]; return Math.min(q[0], o[0]) < x1 + .15 && Math.max(q[0], o[0]) > x0 - .15 && Math.min(q[1], o[1]) < y1 + .15 && Math.max(q[1], o[1]) > y0 - .15; })));
  r = { near, all: edge ? undefined : near.find(p => inRings(x0 + .5 / S, y0 + .5 / S, p.rings))?.c ?? -1 }; cells.set(k, r); return r;
};
export function country(x, y) { // index in `geo`, or -1 at sea; the outlines are coarse, so just off the coast counts as the nearest country
  const c = cell(Math.floor(x * S), Math.floor(y * S)); if (c.all !== undefined) return c.all;
  for (const p of c.near) if (x >= p.b[0] && x <= p.b[2] && y >= p.b[1] && y <= p.b[3] && inRings(x, y, p.rings)) return p.c;
  let best = -1, d = .15 ** 2; const kx = Math.cos(y * Math.PI / 180);
  for (const p of c.near) for (const g of p.rings) for (let i = 1; i < g.length; i++) { const ax = (g[i - 1][0] - x) * kx, ay = g[i - 1][1] - y, bx = (g[i][0] - x) * kx - ax, by = g[i][1] - y - ay, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / L)) : 0, q = (ax + t * bx) ** 2 + (ay + t * by) ** 2; if (q < d) { d = q; best = p.c; } }
  return best;
}

// 2. two-letter codes (the outlines have none: take the code of most cities inside) and rings around Europe
const votes = geo.map(() => new Map()); for (const c of cities) { const i = country(...c.loc.coordinates); if (i >= 0) votes[i].set(c.country, (votes[i].get(c.country) || 0) + 1); }
const FIX = { Somaliland: 'SO', 'N. Cyprus': 'CY', Kosovo: 'XK', Vatican: 'VA', Monaco: 'MC', 'Åland': 'AX' };
export const codes = geo.map((g, i) => FIX[g.properties.name] || [...votes[i]].sort((p, q) => q[1] - p[1])[0]?.[0] || null);
const nl = new Intl.DisplayNames(['nl'], { type: 'region' });
export const ringOf = new Map(EUROPE.map(c => [c, 0])); // 0 Europe, 1 its neighbours, 2 their neighbours...; not in the map: no land border that leads to Europe
{ const next = topo.neighbors(geo); let edge = geo.map((_, i) => i).filter(i => ringOf.has(codes[i])); for (let r = 1; edge.length; r++) { const more = []; for (const i of edge) if (!(r === 1 && ['FR', 'NL'].includes(codes[i]))) for (const j of next[i]) if (codes[j] && !ringOf.has(codes[j])) { ringOf.set(codes[j], r); more.push(j); } edge = more; } } // French Guiana does not make Brazil a neighbour of Europe

export function compare(now, before) { // the losses that need a human eye
  const o = [];
  for (const [cc, b] of Object.entries(before.landen || {})) for (const [k, what] of [['lang', 'km bewegwijzerde routes'], ['knoop', 'km knooppuntennetwerk'], ['punten', 'knooppunten']]) { const x = b[k] || 0, y = now.landen[cc]?.[k] || 0; if (x - y > SMALL && y < x * (1 - DROP)) o.push(`${b.naam}: ${what} van ${x} naar ${y}`); }
  for (const [cc, [lang, knoop]] of Object.entries(MINIMUM)) { const n = now.landen[cc] || {}; if ((n.lang || 0) < lang) o.push(`${cc}: maar ${n.lang || 0} km bewegwijzerde routes, minstens ${lang} verwacht`); if ((n.knoop || 0) < knoop) o.push(`${cc}: maar ${n.knoop || 0} km knooppuntennetwerk, minstens ${knoop} verwacht`); }
  if (before.osm && now.osm < before.osm) o.push(`de data van ${now.osm} is ouder dan die van ${before.osm}`);
  return o;
}

export function pieces(lists) { // in how many loose parts do these ways fall apart?
  const up = new Map(), find = x => { let r = x; while (up.get(r) !== r) r = up.get(r); while (x !== r) { const n = up.get(x); up.set(x, r); x = n; } return r; };
  for (const l of lists) for (const n of l) { if (!up.has(n)) up.set(n, n); up.set(find(n), find(l[0])); }
  let n = 0; for (const [x, y] of up) if (x === y) n++; return n;
}

async function main() {
  const R = 6371008.8, rad = Math.PI / 180, hav = (p, q) => { const x = Math.sin((q.lat - p.lat) * rad / 2), y = Math.sin((q.lon - p.lon) * rad / 2); return 2 * R * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * y * y))); };
  const t0 = Date.now(), log = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...x);
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const L = new Map(), get = cc => { let q = L.get(cc); if (!q) L.set(cc, q = { icn: 0, ncn: 0, lf: 0, lang: 0, knoop: 0, punten: 0, routes: new Set(), los: 0, trajecten: 0 }); return q; }; let osm = '';
  for (const [file, junctions] of [['planet.json.gz', false], ['planet-junctions.json.gz', true]]) {
    const f = path.join(inp, file); if (!fs.existsSync(f)) throw Error(f + ' is missing');
    const rels = [], level = new Map(), where = new Map(), nodes = new Map(), onNet = new Set(), parts = new Map(); let first = true;
    const add = (cc, line) => { let p = parts.get(cc); if (!p) parts.set(cc, p = { gz: zlib.createGzip({ level: 6 }), buf: [] }, p.done = new Promise((yes, no) => p.gz.pipe(fs.createWriteStream(path.join(out, cc + (junctions ? '-knooppunten' : '-routes') + '.json.gz'))).on('finish', yes).on('error', no)), p.gz.write(`{"osm3s":{"timestamp_osm_base":"${osm}"},"elements":[\n`)); p.buf.push(line); if (p.buf.length > 2000) flush(p); };
    const flush = p => { if (p.buf.length) { p.gz.write((p.some ? ',\n' : '') + p.buf.join(',\n')); p.some = 1; p.buf = []; } };
    for await (let l of readline.createInterface({ input: fs.createReadStream(f).pipe(zlib.createGunzip()), crlfDelay: Infinity })) {
      if (first) { osm = JSON.parse(l + ']}').osm3s.timestamp_osm_base; first = false; continue; } if (l[0] !== '{') continue; if (l.endsWith(',')) l = l.slice(0, -1); const e = JSON.parse(l);
      if (e.type === 'relation') { rels.push([e.id, l, e.tags, e.members.map(m => m.ref)]); const v = mode.level[e.tags.network] || 4; for (const m of e.members) level.set(m.ref, Math.min(level.get(m.ref) || 9, v)); continue; }
      if (e.type === 'node') { const cc = codes[country(e.lon, e.lat)]; if (cc && onNet.has(e.id)) { get(cc).punten++; add(cc, l); } continue; }
      const g = e.geometry.filter(Boolean); if (!g.length) continue; const m = g[g.length >> 1], cc = codes[country(m.lon, m.lat)] || codes[country(g[0].lon, g[0].lat)] || 'zee';
      where.set(e.id, cc); nodes.set(e.id, e.nodes); if (junctions) for (const n of e.nodes) onNet.add(n); add(cc, l); let s = 0; for (let k = 1; k < g.length; k++) s += hav(g[k - 1], g[k]); s /= 1000;
      const q = get(cc); if (junctions) q.knoop += s; else { q.lang += s; const v = level.get(e.id); q[v === 1 ? 'icn' : v === 2 ? 'ncn' : 'lf'] += s; }
    }
    for (const [id, l, t, w] of rels) {
      const ccs = new Set(w.map(x => where.get(x)).filter(Boolean)); for (const cc of ccs) { add(cc, l); if (!junctions) get(cc).routes.add(t.ref || t.name || id); }
      if (junctions && ccs.size) { const q = get([...ccs][0]); q.trajecten++; if (pieces(w.map(x => nodes.get(x)).filter(Boolean)) > 1) q.los++; }
    }
    for (const p of parts.values()) { flush(p); p.gz.end('\n]}\n'); } await Promise.all([...parts.values()].map(p => p.done)); log(file, rels.length, 'routes,', where.size, 'ways,', parts.size, 'countries');
  }
  const naam = cc => cc === 'zee' ? 'Op zee' : cc === 'XK' ? 'Kosovo' : nl.of(cc), order = cc => ringOf.get(cc) ?? 99;
  const landen = Object.fromEntries([...L].map(([cc, q]) => [cc, { naam: naam(cc), ring: ringOf.get(cc) ?? null, ...Object.fromEntries(['lang', 'icn', 'ncn', 'lf', 'knoop', 'punten'].map(k => [k, Math.round(q[k])])), routes: q.routes.size, trajecten: q.trajecten, onderbroken: q.los }]).sort((p, q) => order(p[0]) - order(q[0]) || q[1].knoop + q[1].lang - p[1].knoop - p[1].lang));
  const now = { osm, landen }, before = a.previous && fs.existsSync(a.previous) ? JSON.parse(fs.readFileSync(a.previous)) : {}, bad = compare(now, before); now.waarschuwingen = bad;
  fs.writeFileSync(path.join(out, 'overzicht.json'), JSON.stringify(now, null, 1) + '\n');
  const nf = new Intl.NumberFormat('nl-BE'), title = r => r === 0 ? 'Europa' : r === null ? 'Zonder landgrens richting Europa' : r === 1 ? 'Buurlanden van Europa' : `Ring ${r}`; let md = `# Fietsdata per land\n\nOpenStreetMap, stand ${osm.slice(0, 10)}. © OpenStreetMap contributors, ODbL.\n\n${bad.length ? '**Na te kijken**\n\n' + bad.map(x => '- ' + x).join('\n') : 'Alle controles zijn in orde.'}\n`, ring;
  for (const [, q] of Object.entries(landen)) { if (q.ring !== ring) { ring = q.ring; md += `\n## ${title(ring)}\n\n| Land | Bewegwijzerde routes | waarvan internationaal | Knooppuntennetwerk | Knooppunten | Trajecten met een onderbreking |\n|---|--:|--:|--:|--:|--:|\n`; } md += `| ${q.naam} | ${nf.format(q.lang)} km | ${nf.format(q.icn)} km | ${q.knoop ? nf.format(q.knoop) + ' km' : ''} | ${q.punten ? nf.format(q.punten) : ''} | ${q.trajecten ? Math.round(100 * q.onderbroken / q.trajecten) + '%' : ''} |\n`; }
  fs.writeFileSync(path.join(out, 'overzicht.md'), md); log(Object.keys(landen).length, 'countries'); for (const x of bad) console.log('NA TE KIJKEN:', x);
  if (bad.length) process.exitCode = 3;
}
if (process.argv[1] && import.meta.url === new URL('file://' + path.resolve(process.argv[1])).href) await main();
