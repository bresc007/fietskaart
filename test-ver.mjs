// Checks a finished build (default site/): at 40,000 km you must still get around the world, from Ghent and from other continents.
//   node test-ver.mjs [folder]      run it on the files you are about to publish
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const E = createRequire(import.meta.url)('./site/engine.js'), dir = process.argv[2] || 'site', read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const STARTS = { Gent: [51.05, 3.72], Denver: [39.74, -104.99], Taipei: [25.04, 121.56], Sydney: [-33.87, 151.21] }, ALL = 31, MIN_KM = 25000, MIN_SHARE = .9, MIN_BOATS = 25, WORLD = 40e6;
if (!fs.existsSync(path.join(dir, 'net.json'))) { if (process.argv[2]) throw Error('no net.json in ' + dir); console.log('ver: no build here, skipped'); process.exit(); }
const errors = [], G = E.build(read('knoop-net.json'), E.build(read('net.json'))), total = G.E.reduce((s, e) => s + e.m, 0);
const [meta] = read('meta.json'), routes = read('routes.json'); E.sail(G, e => e.f === 7 ? routes[e.r[0]][4].uren : e.f === 1 ? e.m / 30000 : 0, meta.speed, meta.hours); // a boat costs its sailing time, as on the page
for (const [name, [la, lo]] of Object.entries(STARTS)) {
  const at = E.nearest(G, E.mx(lo), E.my(la), .01, ALL); if (!at) { errors.push(name + ': no route nearby'); continue; }
  const R = E.reach(G, at, ALL); let far = 0, on = 0, boats = 0; for (const d of R.D) if (d <= WORLD && d > far) far = d;
  for (const e of G.E) if (Math.min(R.D[e.u], R.D[e.v]) <= WORLD) { on += e.m; if (e.f === 7) boats++; }
  console.log(`${name}: farthest ${Math.round(far / 1000)} km, ${Math.round(on / total * 100)}% of the network, ${boats} boats`);
  if (far < MIN_KM * 1000 || on < MIN_SHARE * total || boats < MIN_BOATS) errors.push(name + ' does not get around the world');
}
// boats (7) and shared journeys (5, 6) belong to the main network: a square only loads around the start
const squares = path.join(dir, 'streek'); if (fs.existsSync(path.join(dir, 'streken.json'))) for (const f of fs.readdirSync(squares)) { const d = JSON.parse(fs.readFileSync(path.join(squares, f), 'utf8')); for (const q of d.net ? [d] : Object.values(d)) { const own = new Set(q.routes.filter(([, r]) => /^Verbinding .*onze keuze/.test(r[1])).map(([i]) => i)), n = q.net.filter(r => r[4] >= 5 && r[4] <= 7 && !(r[4] === 5 && own.has(r[5][0]))).length; if (n) errors.push(`${f}: ${n} boats or journeys in a regional square`); } }
if (errors.length) { console.error(errors.slice(0, 12).join('\n') + `\nver: ${errors.length} problems, do not publish`); process.exit(1); } console.log('ver ok');
