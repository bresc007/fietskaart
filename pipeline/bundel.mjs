// Write the squares with regional routes. One version of the page holds at most 512 files, so small squares share one file per block of 20 by 20 degrees.
import fs from 'node:fs'; import path from 'node:path';
const SMALL = 20000, BLOCK = 20;
export function bundle(dir, squares) { // squares: name -> JSON text; returns which square sits in which shared file
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); const packs = new Map(), files = {};
  for (const [k, s] of squares) {
    if (s.length >= SMALL) { fs.writeFileSync(path.join(dir, k + '.json'), s); continue; }
    const name = 'samen_' + k.split('_').map(v => Math.floor(v / BLOCK) * BLOCK).join('_'); if (!packs.has(name)) packs.set(name, []); packs.get(name).push(JSON.stringify(k) + ':' + s); files[k] = name;
  }
  for (const [name, list] of packs) fs.writeFileSync(path.join(dir, name + '.json'), '{' + list.join(',') + '}');
  return files;
}
