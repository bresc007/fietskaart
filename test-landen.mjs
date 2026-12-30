// Checks the country lookup, the count of loose parts and the comparison with an earlier run.
import assert from 'node:assert'; import { country, codes, ringOf, compare, pieces } from './pipeline/landen.mjs';
const at = (lat, lon) => codes[country(lon, lat)] ?? null;
for (const [cc, lat, lon] of [['BE', 51.05, 3.73], ['BE', 50.63, 5.57], ['BE', 51.23, 2.91], ['NL', 50.85, 5.69], ['NL', 53.4, 5.77], ['FR', 50.63, 3.06], ['DE', 47.99, 7.85], ['CH', 47.56, 7.59], ['LU', 49.61, 6.13], ['DK', 55.68, 12.57], ['LS', -29.6, 28.2], ['US', 40.7, -74], ['JP', 35.7, 139.7]]) assert.equal(at(lat, lon), cc, `${lat}, ${lon}`);
assert.equal(at(54.5, 3), null); // North Sea
assert.equal(ringOf.get('BE'), 0); assert.equal(ringOf.get('TR'), 1); assert.equal(ringOf.get('IR'), 2); assert(!(ringOf.get('BR') < 3)); assert.equal(ringOf.get('JP'), undefined);
assert.equal(pieces([[1, 2, 3], [3, 4], [5, 2]]), 1); assert.equal(pieces([[1, 2], [3, 4]]), 2);
const land = (lang, knoop, punten) => ({ naam: 'x', lang, knoop, punten }), full = { BE: land(4468, 25839, 8446), NL: land(4053, 36833, 12261), DE: land(17369, 45775, 11992), FR: land(25973, 7375, 2164), AT: land(4276, 317, 125) }, run = (osm, l) => ({ osm, landen: { ...full, ...l } });
assert.deepEqual(compare(run('2026-12-28', {}), run('2026-12-21', {})), []);
assert.deepEqual(compare(run('2026-12-28', { AT: land(4000, 300, 110) }), run('2026-12-21', {})), []); // small changes are normal
assert.equal(compare(run('2026-12-28', { AT: land(2000, 317, 125) }), run('2026-12-21', {})).length, 1);
const gone = run('2026-12-28', {}); delete gone.landen.AT; assert.equal(compare(gone, run('2026-12-21', {})).length, 3);
assert.equal(compare(run('2026-12-28', { NL: land(10, 0, 0) }), {}).length, 2); // the first run has nothing to compare with
assert.equal(compare(run('2026-12-14', {}), run('2026-12-21', {})).length, 1);
console.log('landen ok');
