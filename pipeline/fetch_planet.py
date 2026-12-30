"""Extracts signposted routes for all of Europe from the weekly OpenStreetMap planet file on AWS
(the official mirror), in the shape build.mjs reads. The file (about 95 GB) is streamed in chunks and
never stored whole. Restartable: finished chunks are kept in --work.
  pip install osmium
  python3 pipeline/fetch_planet.py --mode bike --out raw [--regional] [--key planet/pbf/2026/planet-261221.osm.pbf]
The planet file is sorted: nodes, ways, relations. It is read back to front: relations, their ways, their nodes.
"""
import argparse, gc, gzip, itertools, json, multiprocessing, os, pickle, re, struct, subprocess, sys, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed
import osmium
from osmium.osm import NODE, WAY, RELATION
from fetch_geofabrik import MODES

BUCKET = 'https://osm-planet-eu-central-1.s3.amazonaws.com/'
MARK, CHUNK, TAIL = b'\x0a\x07OSMData', 128 << 20, 6 << 20
BBOX = 34, -25, 71.5, 45  # south, west, north, east: Europe; ways outside are dropped, unless --world
SHM = '/dev/shm' if os.path.isdir('/dev/shm') else None

def get(url, a, b):
    for t in range(6):
        r = subprocess.run(['curl', '-sS', '--fail', '-m', '300', '-r', f'{a}-{b - 1}', url], capture_output=True)
        if r.returncode == 0 and len(r.stdout) == b - a:
            return r.stdout
        time.sleep(3 * (t + 1))
    raise RuntimeError(f'range {a}-{b}: {r.stderr[-200:]!r}, {len(r.stdout)} bytes')

def varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 127) << s; s += 7
        if c < 128:
            return r, i

def frame(d, p):
    """End of the blob whose 4-byte length starts at p, or None when no blob starts there."""
    n = struct.unpack('>I', d[p:p + 4])[0] if p + 4 <= len(d) else 0
    if not 11 <= n <= 64 or d[p + 4:p + 13] != MARK:
        return None
    i, end, size = p + 13, p + 4 + n, None
    while i < end:
        k, i = varint(d, i)
        v, i = varint(d, i)
        if k & 7 == 2: i += v
        elif k >> 3 == 3: size = v
    return None if size is None else end + size

def blobs(url, size, a, b):
    """The whole blobs that start in [a, b)."""
    d = get(url, a, min(size, b + TAIL)); p = 0
    if a:
        while True:
            p = d.index(MARK, p) - 4
            q = frame(d, p) if p >= 0 else None
            if q and (a + q == size or q < len(d) and frame(d, q)): break
            p += 5
    else:
        p = struct.unpack('>I', d[:4])[0] + 4; p = d.index(MARK, p) - 4
    s = p
    while a + p < min(b, size):
        q = frame(d, p)
        if q is None: raise RuntimeError(f'lost the blob chain at {a + p}')
        if q > len(d): d += get(url, a + len(d), min(size, a + q + TAIL))
        p = q
    return memoryview(d)[s:p]

ids = None # an osmium.IdTracker, filled before the workers fork so that they share its memory

def kind(url, size, a):
    """Type of the first object at or after offset a."""
    d = blobs(url, size, a, min(size, a + TAIL)); return scan_type(d, url)

def tmpfile(url, data, tag):
    f = os.path.join(SHM or '.', f'planet-{os.getpid()}-{tag}.osm.pbf')
    with open(f, 'wb') as h:
        h.write(HEAD(url)); h.write(data)
    return f

_head = {}
def HEAD(url):
    if url not in _head:
        d = get(url, 0, 1 << 16); _head[url] = d[:d.index(MARK) - 4]
    return _head[url]

def scan_type(data, url):
    f = tmpfile(url, bytes(data[:frame(data, 0)]), 't')
    try:
        for o in osmium.FileProcessor(f):
            return 'n' if o.is_node() else 'w' if o.is_way() else 'r'
    finally:
        os.remove(f)

def work(job):
    url, size, a, b, what, route, out, refkey = job
    f = tmpfile(url, blobs(url, size, a, b), 'd'); o = []
    try:
        if what == 'r':
            for r in osmium.FileProcessor(f, RELATION).with_filter(osmium.filter.TagFilter(('route', route))):
                o.append((r.id, dict(r.tags), [(m.type, m.ref, m.role) for m in r.members if m.type != 'n']))
        elif what == 'w':
            for w in osmium.FileProcessor(f, WAY).with_filter(ids.id_filter()):
                o.append((w.id, [n.ref for n in w.nodes], w.tags.get('route')))
        else:
            for n in osmium.FileProcessor(f, NODE).with_filter(ids.id_filter()):
                o.append((n.id, round(n.location.lat, 6), round(n.location.lon, 6)))
            if refkey:
                for n in osmium.FileProcessor(f, NODE).with_filter(osmium.filter.KeyFilter(refkey)):
                    o.append((n.id, round(n.location.lat, 6), round(n.location.lon, 6), n.tags[refkey]))
    finally:
        os.remove(f)
    with open(out + '.tmp', 'wb') as h: pickle.dump(o, h)
    os.replace(out + '.tmp', out)
    return b - a, len(o)

def stage(what, a, b, url, size, route, wd, want, procs, refkey=None):
    global ids
    if want is not None:
        ids = osmium.IdTracker(); add = ids.add_way if what == 'w' else ids.add_node
        for i in want: add(i)
    cuts = [(x, min(b, x + CHUNK)) for x in range(a, b, CHUNK)]; outs = [os.path.join(wd, f'{what}-{x}.pickle') for x, _ in cuts]
    jobs = [(url, size, x, y, what, route, o, refkey) for (x, y), o in zip(cuts, outs) if not os.path.exists(o)]
    t = time.time(); done = 0
    gc.collect(); gc.freeze() # keeps the workers from copying the lists of this process
    with ProcessPoolExecutor(procs, mp_context=multiprocessing.get_context('fork')) as ex:
        for i, f in enumerate(as_completed([ex.submit(work, j) for j in jobs])):
            done += f.result()[0]
            if i % 20 == 0 or i == len(jobs) - 1:
                print(f'{what}: {i + 1}/{len(jobs)} chunks, {done / 1e6 / (time.time() - t):.0f} MB/s', flush=True)
    for o in outs:
        yield from pickle.load(open(o, 'rb'))

def boundary(url, size, lo, hi, first):
    """Offset where objects of a type in `first` begin, to within one chunk (rounded down)."""
    while hi - lo > CHUNK:
        m = (lo + hi) // 2
        if kind(url, size, m) in first: hi = m
        else: lo = m
    return lo

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--mode', default='bike'); p.add_argument('--out', default='raw'); p.add_argument('--work', default='planet-work')
    p.add_argument('--regional', action='store_true'); p.add_argument('--world', action='store_true')
    p.add_argument('--junctions', action='store_true', help='only the numbered junction networks (knooppunten), with the junctions themselves')
    p.add_argument('--both', action='store_true', help='the signposted routes, the junction networks and the regional routes in one pass, as three files'); p.add_argument('--print-key', action='store_true', help='only name the newest planet file'); p.add_argument('--key'); p.add_argument('--procs', type=int, default=(os.cpu_count() or 4) * 2 + 2)
    p.add_argument('--stop-after', choices=['r', 'w'])
    a = p.parse_args(); os.makedirs(a.out, exist_ok=True); os.makedirs(a.work, exist_ok=True)
    if not a.key:
        keys = []
        for y in (time.gmtime().tm_year, time.gmtime().tm_year - 1):
            x = urllib.request.urlopen(f'{BUCKET}?list-type=2&prefix=planet/pbf/{y}/').read().decode(); keys += re.findall(r'<Key>([^<]*planet-\d+\.osm\.pbf)</Key>', x)
            if keys: break
        a.key = max(keys)
    if a.print_key: return print(a.key)
    url = BUCKET + a.key
    size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD')).headers['Content-Length'])
    wd = os.path.join(a.work, os.path.basename(a.key).split('.')[0] + '-' + a.mode + ('-both' if a.both else '-junctions' if a.junctions else '-regional' if a.regional else '')); os.makedirs(wd, exist_ok=True)
    route, nets, reg, ref = MODES[a.mode]
    bf = os.path.join(wd, 'bounds.json')
    if not os.path.exists(bf):
        rb = boundary(url, size, size // 2, size, 'r'); wb = boundary(url, size, 0, rb, 'wr'); json.dump([wb, rb], open(bf, 'w'))
    wb, rb = json.load(open(bf)); print(f'{a.key}: {size / 1e9:.1f} GB, ways from {wb / 1e9:.1f}, relations from {rb / 1e9:.1f}', flush=True)
    rels = {i: (t, m) for i, t, m in stage('r', rb, size, url, size, route, wd, None, a.procs)}
    pickle.dump(rels, open(os.path.join(wd, 'relations.pickle'), 'wb'))
    def wanted(t, junctions):
        if junctions == 'regional': return t.get('network') == reg and t.get('network:type') != 'node_network' and t.get('route') == route and not ref.search(t.get('ref', ''))
        if junctions: return t.get('network') == reg and t.get('network:type') == 'node_network' and t.get('route') == route
        return t.get('network') in nets or t.get('network') == reg and bool(ref.search(t.get('ref', ''))) or (a.regional and t.get('network') == reg and t.get('network:type') != 'node_network')
    # A long route is often a superroute whose stages are relations of their own, so members are followed down.
    def down(i, seen):
        if i in seen or i not in rels or rels[i][0].get('state') == 'proposed': return
        seen.add(i)
        for k, r, role in rels[i][1]:
            if k == 'w': yield r
            else: yield from down(r, seen)
    def select(junctions):
        sel = []
        for i, (t, m) in rels.items():
            if t.get('type') in ('route', 'superroute') and t.get('state') != 'proposed' and wanted(t, junctions):
                w = list(dict.fromkeys(down(i, set())))
                if w: sel.append((i, t, w))
        # Stages of a superroute with the same ref are the same route, so only the whole is kept.
        ev = re.compile(r'EuroVelo\s*(\d+)', re.I)
        def same(p, c):
            x, y = (ev.search(' '.join((t.get('ref', ''), t.get('name', ''), t.get('cycle_network', '')))) for t in (p, c))
            if x or y: return bool(x and y and x[1] == y[1])
            return not p.get('ref') or not c.get('ref') or p['ref'] == c['ref']
        chosen, stages = {i: t for i, t, _ in sel}, set()
        for i, t, _ in sel:
            if t.get('type') == 'superroute':
                seen = set(); list(down(i, seen)); stages |= {c for c in seen if c != i and c in chosen and same(t, chosen[c])}
        return [x for x in sel if x[0] not in stages]
    sets = {j: select(j) for j in ([False, True, 'regional'] if a.both else [a.junctions])}
    want = {w for sel in sets.values() for _, _, ws in sel for w in ws}; print(len(rels), 'relations,', sum(map(len, sets.values())), 'kept,', len(want), 'ways', flush=True)
    if a.stop_after == 'r': return
    ways = list(stage('w', wb, min(size, rb + CHUNK), url, size, route, wd, want, a.procs)); nodes = {n for _, ns, _ in ways for n in ns}
    print(len(ways), 'of', len(want), 'ways found,', len(nodes), 'nodes needed', flush=True)
    if a.stop_after == 'w': return
    s, w0, n0, e = (-90, -180, 90, 180) if a.world else BBOX
    loc, numbered = {}, []
    for i, la, lo, *n in stage('n', 0, min(size, wb + CHUNK), url, size, route, wd, nodes, a.procs, reg + '_ref' if a.junctions or a.both else None):
        if n: numbered.append({'type': 'node', 'id': i, 'lat': la, 'lon': lo, 'ref': n[0]})
        else: loc[i] = (la, lo)
    numbered = list({n['id']: n for n in numbered if s <= n['lat'] <= n0 and w0 <= n['lon'] <= e}.values())
    print(len(loc), 'of', len(nodes), 'nodes found', flush=True)
    d = re.search(r'planet-(\d\d)(\d\d)(\d\d)', a.key).groups()
    for junctions, sel in sets.items():
        have, mine = set(), {w for _, _, ws in sel for w in ws}
        for i, ns, r in ways:
            if i not in mine: continue
            g = [loc.get(x) for x in ns]
            if any(q and s <= q[0] <= n0 and w0 <= q[1] <= e for q in g): have.add(i)
        def lines(): # one by one: all of them together would not fit in memory
            for i, ns, r in ways:
                if i not in have: continue
                g = [loc.get(x) for x in ns]
                yield ({'type': 'way', 'id': i, 'nodes': ns, 'geometry': [q and {'lat': q[0], 'lon': q[1]} for q in g], 'tags': {'route': r} if r else {}})
        rel = [{'type': 'relation', 'id': i, 'tags': t, 'members': [{'type': 'way', 'ref': x} for x in w if x in have]} for i, t, w in sel]
        rel = [r for r in rel if r['members']]; dots = numbered if junctions is True else []
        f = os.path.join(a.out, {True: 'planet-junctions.json.gz', False: 'planet.json.gz', 'regional': 'planet-regional.json.gz'}[junctions])
        with gzip.open(f + '.tmp', 'wt', compresslevel=4) as h: # one element per line, so build.mjs can stream it
            h.write('{"osm3s":{"timestamp_osm_base":"20%s-%s-%sT00:00:00Z"},"elements":[\n' % d)
            for k, x in enumerate(itertools.chain(rel, lines(), dots)): h.write((',\n' if k else '') + json.dumps(x, separators=(',', ':')))
            h.write('\n]}\n')
        os.replace(f + '.tmp', f); print(len(rel), 'routes,', len(have), 'ways,', len(dots), 'numbered junctions,', f'{os.path.getsize(f) / 1e6:.0f} MB', flush=True)

if __name__ == '__main__':
    main()
