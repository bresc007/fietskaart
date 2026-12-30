// Place names for the "Teken je rit" page, from GeoNames (CC BY): node pipeline/plaatsen.mjs, before relief.py
import fs from 'node:fs'; import { createRequire } from 'node:module';
const cities = createRequire(import.meta.url)('all-the-cities'), r = cities.filter(c => { const [x, y] = c.loc.coordinates; return y > 34 && y < 71.5 && x > -25 && x < 45 && c.population >= 1000 && !/PPLX/.test(c.featureCode); }).sort((a, b) => b.population - a.population)
  .map(c => [c.name, +c.loc.coordinates[1].toFixed(4), +c.loc.coordinates[0].toFixed(4), c.population > 60000 ? 0 : c.population > 15000 ? 1 : 2, c.country]);
fs.mkdirSync('raw', { recursive: true }); fs.writeFileSync('raw/plaatsen.json', JSON.stringify(r)); console.log(r.length, 'places');
