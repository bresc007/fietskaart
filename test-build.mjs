// Builds a tiny map and checks that boats and shared journeys sit in the main network, not in a square that only loads around the start.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import { execFileSync } from 'node:child_process';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaart-')), out = path.join(dir, 'out'); fs.mkdirSync(path.join(dir, 'in'));
try {
  let n = 0; const file = (name, network, id, la, lo) => { // one route of 20 points, about 40 km
    const nodes = Array.from({ length: 20 }, (_, i) => ({ type: 'node', id: ++n, lat: la + i * .015, lon: lo + i * .015 }));
    fs.writeFileSync(path.join(dir, 'in', name), zlib.gzipSync(JSON.stringify({ elements: [{ type: 'relation', id, tags: { type: 'route', route: 'bicycle', network, name: 'R' + id }, members: [{ type: 'way', ref: id }] }, { type: 'way', id, nodes: nodes.map(p => p.id), geometry: nodes.map(p => ({ lat: p.lat, lon: p.lon })) }, ...nodes] }, null, 0).replace(/\},\{"type"/g, '},\n{"type"').replace('[{"type"', '[\n{"type"').replace(/\]\}$/, '\n]}')));
  };
  file('planet.json.gz', 'ncn', 1, 51, 3.7); file('planet-regional.json.gz', 'rcn', 2, 48, 16);
  fs.writeFileSync(path.join(dir, 'reizen.json'), JSON.stringify({ reizen: [{ id: 'proef', titel: 'Proefreis', maker: 'Iemand', website: 'https://example.org', bron: 'https://example.org', licentie: 'geen', jaar: 2020, km: 300, delen: [['fiets', 300000, line([[45, 70], [45.5, 71], [46, 73]])]] }] }));
  function line(p) { let s = '', y = 0, x = 0; const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { s += String.fromCharCode((32 | v & 31) + 63); v >>= 5; } s += String.fromCharCode(v + 63); }; for (const [a, b] of p) { const q = Math.round(a * 1e4), r = Math.round(b * 1e4); enc(q - y); enc(r - x); y = q; x = r; } return s; }
  execFileSync('node', ['pipeline/build.mjs', '--mode', 'bike', '--in', path.join(dir, 'in'), '--out', out, '--reizen', path.join(dir, 'reizen.json')], { stdio: ['ignore', 'ignore', 'inherit'] });
  const kinds = rows => rows.reduce((o, r) => ({ ...o, [r[4]]: (o[r[4]] || 0) + 1 }), {}), read = f => JSON.parse(fs.readFileSync(path.join(out, f))), main = kinds(read('net.json'));
  assert(main[7] > 30, 'the boats are missing from net.json'); assert(main[5] > 0, 'the shared journey is missing from net.json');
  let regional = 0; for (const f of fs.readdirSync(path.join(out, 'streek'))) { const d = read('streek/' + f); for (const q of d.net ? [d] : Object.values(d)) { const k = kinds(q.net); regional += k[0] || 0; assert(!k[3] && !k[4] && !k[5] && !k[7], f + ' holds a boat, a jump or a journey'); } }
  assert(regional > 0, 'the regional route is missing from streek/');
  // a planned route and a rough road hang on the main route by one of its nodes: each in a file of its own, and the main route as long as before
  const metres = f => read(f).reduce((s, r) => s + (r[4] ? 0 : r[2]), 0), before = metres('net.json'), hang = (name, id, tags) => fs.writeFileSync(path.join(dir, 'in', name), zlib.gzipSync(['{"elements": [', JSON.stringify({ type: 'relation', id, tags: { type: 'route', route: 'bicycle', network: 'ncn', name: 'R' + id, ...tags }, members: [{ type: 'way', ref: id }] }) + ',', JSON.stringify({ type: 'way', id, nodes: [10, 2e14 + id, 2e14 + id + 1], geometry: [[51.135, 3.835], [51.2, 3.7], [51.3, 3.7 + id / 100]].map(([lat, lon]) => ({ lat, lon })) }), ']}'].join('\n')));
  hang('planet-gepland.json.gz', 91, { state: 'proposed' }); hang('planet-ruig.json.gz', 93, { rough: 'yes', description: 'Alleen in de zomer open' });
  execFileSync('node', ['pipeline/build.mjs', '--mode', 'bike', '--in', path.join(dir, 'in'), '--out', out, '--reizen', path.join(dir, 'reizen.json')], { stdio: ['ignore', 'ignore', 'inherit'] });
  assert(Math.abs(metres('net.json') - before) < 3, 'an extra layer changed the main network'); assert(!read('net.json').some(r => r[3] & 192));
  for (const [f, level] of [['gepland.json', 64], ['ruig.json', 128]]) { const q = read(f), on = new Set(read('net.json').flatMap(r => [r[0], r[1]])); assert(q.net.length && q.net.every(r => r[4] === 2 || r[3] === level), f + ' has another level'); assert(q.net.some(r => on.has(r[0]) || on.has(r[1])), f + ' does not hang on the network'); assert(q.net.every(r => r[5].every(i => q.routes.some(([k]) => k === i)))); }
  assert.equal(read('ruig.json').routes[0][1][4].uitleg, 'Alleen in de zomer open'); 
  // a connection of our own takes the place of the straight jump between two routes, and one that reaches nothing is left out
  const two = path.join(dir, 'twee'), jumps = () => read('net.json').filter(r => r[4] === 3 || r[4] === 4).length; fs.mkdirSync(two); fs.renameSync(path.join(dir, 'in', 'planet.json.gz'), path.join(two, 'planet.json.gz')); file('planet-officieel.json.gz', 'ncn', 5, 51.4, 3.9); fs.renameSync(path.join(dir, 'in', 'planet-officieel.json.gz'), path.join(two, 'planet-officieel.json.gz'));
  const lay = list => { fs.writeFileSync(path.join(dir, 'v.json'), JSON.stringify(list)); execFileSync('node', ['pipeline/build.mjs', '--mode', 'bike', '--in', two, '--out', out, '--zonder-tochten', '--zonder-boten', '--verbindingen', path.join(dir, 'v.json')], { stdio: ['ignore', 'ignore', 'inherit'] }); };
  const v = { van: 'A', naar: 'B', waarom: 'Rustig.', lijn: [[51.285, 3.986], [51.35, 3.92], [51.4, 3.901]] };
  lay([]); assert.equal(jumps(), 1); lay([v, { ...v, lijn: [[10, 10], [10.1, 10]] }]); assert.equal(jumps(), 0, 'the connection did not replace the jump'); assert.equal(read('routes.json').filter(r => /^Verbinding A – B/.test(r[1])).length, 1); console.log('build ok');
} finally { fs.rmSync(dir, { recursive: true }); }
