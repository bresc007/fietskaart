// Place names for the "Teken je rit" page, from GeoNames (CC BY): node pipeline/plaatsen.mjs, after relief.py
import fs from 'node:fs'; import { createRequire } from 'node:module';
const cities = createRequire(import.meta.url)('all-the-cities'), [{ bbox: [s, w, n, e] }] = JSON.parse(fs.readFileSync('site/teken-info.json'));
const r = cities.filter(c => { const [x, y] = c.loc.coordinates; return y > s && y < n && x > w && x < e && !/PPLX/.test(c.featureCode); }).sort((a, b) => b.population - a.population)
  .map(c => [c.name, +c.loc.coordinates[1].toFixed(4), +c.loc.coordinates[0].toFixed(4), c.population > 20000 ? 0 : c.population > 9000 ? 1 : 2]);
fs.writeFileSync('site/teken-plaatsen.json', '[\n' + r.map(x => JSON.stringify(x)).join(',\n') + '\n]\n'); console.log(r.length, 'places');
