"""Builds the data of the "Teken je rit" page from the junction networks: map cells of half a degree by one degree.
  pip install numpy scipy pillow
  node pipeline/plaatsen.mjs
  python3 pipeline/relief.py --raw raw/knooppunten-europa-2026-12-21.json.gz --oneway raw/oneway.json --out site/teken [--only 50.5_3]
Per cell: <key>.json (one record per line: junctions, roads with heights, place names) and a light and a dark relief picture.
Heights: Terrain Tiles on AWS (Terrarium).
"""
import argparse, collections, gzip, http.client, json, math, os, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

Z, STEP, DY, DX, MIN = 12, 100, .5, 1, 20000   # tile zoom, metres between heights, cell size, shortest network kept
def enc(vals):            # numbers as text: differences, five bits per character
    o = []; prev = 0
    for v in vals:
        d = v - prev; prev = v; d = ~(d << 1) if d < 0 else d << 1
        while d >= 32: o.append(chr((32 | d & 31) + 63)); d >>= 5
        o.append(chr(d + 63))
    return ''.join(o)
def enc2(p):              # the same for points, latitude and longitude in turn
    o = []; a = b = 0
    for la, lo in p: o += (enc([la - a]), enc([lo - b])); a, b = la, lo
    return ''.join(o)
def px(lat, lon):
    n = 256 * 2 ** Z; return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
def tile(tx, ty):
    f = f'{CACHE}/{Z}_{tx}_{ty}.png'
    for t in range(5):
        try:
            if not os.path.exists(f):
                with urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png', timeout=40) as r: d = r.read()
                open(f'{f}.{os.getpid()}', 'wb').write(d); os.replace(f'{f}.{os.getpid()}', f)
            c = np.asarray(Image.open(f).convert('RGB'), np.float32); return c[..., 0] * 256 + c[..., 1] + c[..., 2] / 256 - 32768
        except (OSError, http.client.HTTPException):
            if os.path.exists(f): os.remove(f)
            if t == 4: raise
            time.sleep(1 + t)
def simplify(P, tol):     # Douglas-Peucker on an array of metres; returns the indexes kept
    keep, st = {0, len(P) - 1}, [(0, len(P) - 1)]
    while st:
        i, j = st.pop()
        if j - i < 2: continue
        A = P[i]; B = P[j] - A; L = B @ B; Q = P[i + 1:j] - A; t = np.clip(Q @ B / L, 0, 1) if L else np.zeros(len(Q)); d = np.hypot(*(Q - t[:, None] * B).T); k = int(d.argmax())
        if d[k] > tol: k += i + 1; keep.add(k); st += [(i, k), (k, j)]
    return sorted(keep)

def cell(job):
    key, edges, nodes, places, out = job; S, W = map(float, key.split('_')); N, E = S + DY, W + DX; kx, ky = 111320 * math.cos(math.radians(S + DY / 2)), 111320
    pts = [np.array(p) for _, _, _, p in edges]; al = np.concatenate(pts); s, w, n, e = min(S, al[:, 0].min()) - .003, min(W, al[:, 1].min()) - .003, max(N, al[:, 0].max()) + .003, max(E, al[:, 1].max()) + .003
    x0, y0 = px(n, w); x1, y1 = px(s, e); tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    with ThreadPoolExecutor(12) as pool: got = list(pool.map(lambda q: tile(*q), [(x, y) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]))
    nx = tx1 - tx0 + 1; H = np.block([[got[r * nx + c] for c in range(nx)] for r in range(ty1 - ty0 + 1)]); del got
    mpp = 40075016.7 * math.cos(math.radians(S + DY / 2)) / (256 * 2 ** Z); HS = gaussian_filter(H, 20 / mpp)
    rows, D, own, lens = [], [], [], []
    for i, (u, v, d, _) in enumerate(edges):
        P = pts[i]; M = P * (ky, kx); c = np.r_[0, np.cumsum(np.hypot(*np.diff(M, axis=0).T))]; L = c[-1]
        k = max(1, round(L / STEP)); q = np.linspace(0, L, k + 1); la, lo = np.interp(q, c, P[:, 0]), np.interp(q, c, P[:, 1]); x, y = px(la, lo)
        h = map_coordinates(HS, [y - ty0 * 256 - .5, x - tx0 * 256 - .5], order=1, mode='nearest')
        q = np.linspace(0, L, max(1, round(L / 25)) + 1); D.append(np.c_[np.interp(q, c, M[:, 0]), np.interp(q, c, M[:, 1])]); own.append(np.full(len(q), i)); lens.append(L)
        rows.append([u, v, max(1, round(L)), d, i, enc([round(z * 10) for z in h.tolist()]), enc2([(round(a * 1e5), round(b * 1e5)) for a, b in P[simplify(M, 6)].tolist()])])
    # carriageways next to each other count as the same road: same group number
    A, own, lens = np.concatenate(D), np.concatenate(own), np.array(lens); pairs = cKDTree(A).query_pairs(28, output_type='ndarray'); pairs = np.r_[pairs, pairs[:, ::-1]]
    a, b = own[pairs[:, 0]], own[pairs[:, 1]]; m = (a != b) & (lens[a] >= 60) & (lens[a] <= lens[b] * 1.05); one = np.unique(np.c_[a[m], b[m], pairs[m, 0]], axis=0)
    two, count = np.unique(one[:, :2], axis=0, return_counts=True) if len(one) else (np.zeros((0, 2), int), np.zeros(0)); size = np.bincount(own); par = list(range(len(rows)))
    def root(i):
        while par[i] != i: i = par[i]
        return i
    for (i, j), k in zip(two.tolist(), count.tolist()):
        if k > .8 * size[i]: par[root(i)] = root(j)
    for i, r in enumerate(rows): r[4] = root(i)
    # relief picture, light and dark: height tint plus light from the north-west
    x0, y0 = px(N, W); x1, y1 = px(S, E); c = H[round(y0) - ty0 * 256:round(y1) - ty0 * 256, round(x0) - tx0 * 256:round(x1) - tx0 * 256]; c = gaussian_filter(c, .8)
    gy, gx = np.gradient(c, mpp); ex = 7 / (1 + np.hypot(gx, gy).mean() * 14); nz = 1 / np.sqrt(1 + (gx * ex) ** 2 + (gy * ex) ** 2); shade = (gx * ex * .5 + gy * ex * .5 + .7071) * nz
    t = np.interp(c, [0, 20, 160, 400, 900, 2500], [0, .05, .8, 1.1, 1.4, 1.8]) / 1.8
    def tint(stops, k):
        z = np.array(stops, float); i = np.linspace(0, 1, len(z)); rgb = np.stack([np.interp(t, i, z[:, n]) for n in range(3)], 2); return Image.fromarray(np.clip(rgb * (1 + k * (shade - .7071))[..., None], 0, 255).astype(np.uint8))
    size = (1400, round(1400 * c.shape[0] / c.shape[1]))
    tint([(248, 249, 248), (240, 235, 224), (222, 206, 183), (203, 184, 160), (190, 178, 166)], .75).resize(size, Image.LANCZOS).save(f'{out}/{key}-licht.webp', quality=62, method=6)
    tint([(28, 33, 39), (50, 53, 57), (96, 86, 77), (126, 110, 95), (140, 128, 118)], .9).resize(size, Image.LANCZOS).save(f'{out}/{key}-donker.webp', quality=62, method=6)
    with open(f'{out}/{key}.json', 'w') as f: f.write('[\n' + ',\n'.join(json.dumps(r, separators=(',', ':'), ensure_ascii=False) for r in nodes + rows + places) + '\n]\n')
    return key, round(sum(lens) / 1000), len(rows), os.path.getsize(f'{out}/{key}.json')

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--raw', required=True); ap.add_argument('--oneway', required=True); ap.add_argument('--places', default='raw/plaatsen.json'); ap.add_argument('--out', default='site/teken'); ap.add_argument('--only'); ap.add_argument('--procs', type=int, default=os.cpu_count())
    a = ap.parse_args(); global CACHE; CACHE = 'raw/terrarium'; os.makedirs(CACHE, exist_ok=True); os.makedirs(a.out, exist_ok=True); t0 = time.time(); log = lambda *x: print(f'{time.time() - t0:.0f}s', *x, flush=True)
    one = {int(k): v for k, v in json.load(open(a.oneway)).items()}; pos, nb, ref = {}, collections.defaultdict(dict), {}; osm = ''
    # segments of ways, each with the directions a bicycle may take: 1 forward, 2 backward
    for l in gzip.open(a.raw, 'rt'):
        if l.startswith('{"osm3s"'): osm = l[l.index(':"') + 2:][:10]; continue
        if l.startswith('{"type":"node"'): e = json.loads(l.rstrip().rstrip(',')); ref[e['id']] = e['ref']; continue
        if not l.startswith('{"type":"way"'): continue
        e = json.loads(l.rstrip().rstrip(',')); d = one.get(e['id'], 3); n = e['nodes']; g = e['geometry']
        for i, p in zip(n, g):
            if p: pos[i] = (p['lat'], p['lon'])
        for u, v, p, q in zip(n, n[1:], g, g[1:]):
            if u == v or not p or not q: continue
            nb[u][v] = nb[u].get(v, 0) | d; nb[v][u] = nb[v].get(u, 0) | (d >> 1 | (d & 1) << 1)
    log(len(nb), 'points')
    def junction(u):
        n = nb[u]
        if len(n) != 2 or u in ref: return True
        p, q = n; return nb[p][u] != nb[u][q]
    J = [u for u in nb if junction(u)]; done, edges = set(), []
    for s in J:
        for v in nb[s]:
            if (s, v) in done: continue
            line, u, w = [s, v], s, v; d = nb[s][v]
            while w not in ref and not junction(w): u, w = w, next(k for k in nb[w] if k != u); line.append(w)
            done.add((s, v)); done.add((line[-1], line[-2]))
            if d == 2: line.reverse(); d = 1
            edges.append((line, d))
    # drop networks shorter than MIN
    par = {}
    def root(i):
        while par.setdefault(i, i) != i: par[i] = par[par[i]]; i = par[i]
        return i
    km = collections.Counter(); length = lambda l: sum(math.hypot((pos[p][0] - pos[q][0]) * 111320, (pos[p][1] - pos[q][1]) * 111320 * math.cos(math.radians(pos[p][0]))) for p, q in zip(l, l[1:]))
    for l, _ in edges: par[root(l[0])] = root(l[-1])
    L = [length(l) for l, _ in edges]
    for (l, _), x in zip(edges, L): km[root(l[0])] += x
    ids, cells, cn = {}, collections.defaultdict(list), collections.defaultdict(dict); key = lambda p: f'{math.floor(p[0] / DY) * DY:g}_{math.floor(p[1] / DX) * DX:g}'
    for l, d in edges:
        if km[root(l[0])] < MIN: continue
        k = key(pos[l[len(l) // 2]]); u, v = (ids.setdefault(i, len(ids)) for i in (l[0], l[-1])); cells[k].append((u, v, d, [pos[i] for i in l]))
        for i in (l[0], l[-1]): cn[k][ids[i]] = [ids[i], round(pos[i][0], 5), round(pos[i][1], 5), ref.get(i, '')]
    log(len(edges), 'roads', round(sum(L) / 1000), 'km', len(cells), 'cells'); near = collections.defaultdict(list); P = json.load(open(a.places)); seek = []
    for n, la, lo, r, cc in P: near[key((la, lo))].append([n, la, lo, r, cc])
    jobs = [(k, v, list(cn[k].values()), near[k], a.out) for k, v in cells.items() if not a.only or k in a.only.split(',')]; jobs.sort(key=lambda j: -len(j[1])); info = []; nb.clear(); edges.clear()
    with ProcessPoolExecutor(a.procs) as ex:
        for i, r in enumerate(ex.map(cell, jobs)):
            info.append(r)
            if i % 10 == 0: log(i + 1, *r)
    if a.only: print(info); return
    # overview: every numbered junction as a dot, and the places one can search for
    dots = [(round(p[1] * 1e3), round(p[2] * 1e3)) for k in sorted(cn) for p in cn[k].values() if p[3]]; dots = sorted(set(dots)); tree = cKDTree(np.array(dots) / 1e3 * (1, .62))
    for q in P:
        if tree.query((q[1], q[2] * .62))[0] < .06: seek.append(q)
    w = lambda n, rs: open(f'{a.out}/{n}', 'w').write('[\n' + ',\n'.join(json.dumps(r, separators=(',', ':'), ensure_ascii=False) for r in rs) + '\n]\n')
    w('vakken.json', [{'osm': osm, 'dy': DY, 'dx': DX, 'step': STEP, 'km': sum(r[1] for r in info)}] + [[r[0], r[1]] for r in sorted(info)]); w('stippen.json', [enc2(dots)]); w('plaatsen.json', seek)
    log(len(info), 'cells', sum(r[1] for r in info), 'km', round(sum(r[3] for r in info) / 1e6, 1), 'MB of roads,', len(dots), 'dots,', len(seek), 'places')
if __name__ == '__main__': main()
