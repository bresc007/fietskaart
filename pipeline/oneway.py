"""One-way streets among the ways of the junction networks: raw/oneway.json, {way id: 1 (only along the way) or 2 (only against it)}.
fetch_planet.py keeps no way tags, so this streams the ways of the same planet file once more (nothing is stored whole; restartable).
  python3 pipeline/oneway.py --raw raw/knooppunten-europa-2026-12-21.json.gz --key planet/pbf/2026/planet-261221.osm.pbf
"""
import argparse, gc, gzip, json, multiprocessing, os, re, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed
import osmium
from osmium.osm import WAY
import fetch_planet as P

def direction(t):
    if any('opposite' in t.get(k, '') for k in ('cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both')): return 3
    v = t.get('oneway:bicycle') or t.get('oneway') or ('yes' if t.get('junction') in ('roundabout', 'circular') else 'no')
    return {'yes': 1, '1': 1, 'true': 1, '-1': 2, 'reverse': 2}.get(v, 3)

def work(job):
    url, size, a, b, out = job; f = P.tmpfile(url, P.blobs(url, size, a, b), 'o'); o = {}; n = 0
    try:
        for w in osmium.FileProcessor(f, WAY).with_filter(P.ids.id_filter()):
            n += 1; d = direction(dict(w.tags))
            if d != 3: o[w.id] = d
    finally: os.remove(f)
    json.dump([n, o], open(out + '.tmp', 'w')); os.replace(out + '.tmp', out); return b - a

def main():
    p = argparse.ArgumentParser(); p.add_argument('--raw', required=True); p.add_argument('--key', required=True); p.add_argument('--out', default='raw/oneway.json'); p.add_argument('--work', default='planet-work/oneway'); p.add_argument('--procs', type=int, default=(os.cpu_count() or 4) * 2 + 2)
    a = p.parse_args(); os.makedirs(a.work, exist_ok=True); url = P.BUCKET + a.key; size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD')).headers['Content-Length'])
    P.ids = osmium.IdTracker(); want = 0; first = re.compile(r'\{"type":"way","id":(\d+)')
    for l in gzip.open(a.raw, 'rt'):
        m = first.match(l)
        if m: P.ids.add_way(int(m[1])); want += 1
    bf = f'{a.work}/bounds.json'
    if not os.path.exists(bf): rb = P.boundary(url, size, size // 2, size, 'r'); json.dump([P.boundary(url, size, 0, rb, 'wr'), rb], open(bf, 'w'))
    wb, rb = json.load(open(bf)); end = min(size, rb + P.CHUNK); jobs = [(url, size, x, min(end, x + P.CHUNK), f'{a.work}/{x}.json') for x in range(wb, end, P.CHUNK)]
    todo = [j for j in jobs if not os.path.exists(j[4])]; t = time.time(); done = 0; gc.collect(); gc.freeze(); print(want, 'ways wanted,', len(todo), 'chunks,', round((end - wb) / 1e9), 'GB', flush=True)
    with ProcessPoolExecutor(a.procs, mp_context=multiprocessing.get_context('fork')) as ex:
        for i, f in enumerate(as_completed([ex.submit(work, j) for j in todo])):
            done += f.result()
            if i % 20 == 0: print(f'{i + 1}/{len(todo)}, {done / 1e6 / (time.time() - t):.0f} MB/s', flush=True)
    r, n = {}, 0
    for j in jobs: c, o = json.load(open(j[4])); n += c; r.update(o)
    json.dump(r, open(a.out, 'w'), separators=(',', ':')); print(n, 'of', want, 'ways found,', len(r), 'one-way')

if __name__ == '__main__': main()
