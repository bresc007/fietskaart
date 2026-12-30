// Downloads signposted routes from OpenStreetMap (Overpass) tile by tile. Restartable: finished tiles are kept.
//   NODE_USE_ENV_PROXY=1 node pipeline/fetch.mjs --mode bike --out raw [--bbox s,w,n,e] [--regional] [--step 4]
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { MODES, EUROPE, args } from './config.mjs';
const a = args(), mode = MODES[a.mode || 'bike'], out = a.out || 'raw', step = +(a.step || 4);
const [S, W, N, E] = a.bbox ? a.bbox.split(',').map(Number) : EUROPE;
const hosts = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
const filters = [...mode.filters, ...(a.regional ? [mode.regional] : [])];
const query = b => `[out:json][timeout:300][maxsize:1500000000];(${filters.map(f => `rel["type"="route"]["route"="${mode.route}"]${f}(${b});`).join('')})->.r;.r out body;way(r.r)(${b});out body geom;`;
let turn = 0; const failed = [];
async function tile(s, w, n, e, depth = 0) {
  const b = [s, w, n, e].map(x => +x.toFixed(4)).join(','), file = path.join(out, b.replaceAll(',', '_') + '.json.gz');
  if (fs.existsSync(file)) return;
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(hosts[turn++ % hosts.length], { method: 'POST', body: new URLSearchParams({ data: query(b) }), headers: { 'User-Agent': 'route-reach-map/0.1' }, signal: AbortSignal.timeout(330000) });
      if (r.status === 429 || r.status >= 500) { await r.arrayBuffer(); throw Error('HTTP ' + r.status); }
      if (!r.ok) throw Object.assign(Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 300)), { fatal: true });
      const text = await r.text(), j = JSON.parse(text);
      // Overpass reports a timeout or full memory in "remark" with status 200 and a partial answer.
      if (j.remark && /error|timed out|memory/i.test(j.remark)) throw Object.assign(Error(j.remark), { split: true });
      fs.writeFileSync(file + '.tmp', zlib.gzipSync(text)); fs.renameSync(file + '.tmp', file);
      console.log(b, j.elements.length, 'elements', (text.length / 1e6).toFixed(1) + ' MB'); await sleep(1500); return;
    } catch (err) {
      if (err.fatal) throw err;
      console.log(b, 'retry:', err.message.slice(0, 140));
      if ((err.split || t === 3) && depth < 3) {
        const m = (s + n) / 2, l = (w + e) / 2;
        for (const q of [[s, w, m, l], [s, l, m, e], [m, w, n, l], [m, l, n, e]]) await tile(...q, depth + 1);
        return;
      }
      await sleep(10000 * (t + 1));
    }
  }
  failed.push(b);
}
for (let s = S; s < N; s += step) for (let w = W; w < E; w += step) await tile(s, w, Math.min(N, s + step), Math.min(E, w + step));
console.log(failed.length ? 'FAILED tiles: ' + failed.join(' | ') : 'all tiles done'); process.exit(failed.length ? 1 : 0);
