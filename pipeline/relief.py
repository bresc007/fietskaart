"""Builds the data of the "Teken je rit" page: a cycle node network with heights, and a relief picture.
  pip install numpy pillow
  python3 pipeline/relief.py --bbox 50.68,3.40,50.95,3.95 --raw raw/vlaamse-ardennen.json --out site
Downloads the network from Overpass when the raw file is missing. Fine for one small area, not for a country.
Heights: Terrain Tiles on AWS (Terrarium), zoom 13.
"""
import argparse, collections, io, json, math, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

Z, STEP = 13, 100          # tile zoom, metres between stored heights
ap = argparse.ArgumentParser()
ap.add_argument('--bbox', default='50.68,3.40,50.95,3.95'); ap.add_argument('--raw', default='raw/vlaamse-ardennen.json')
ap.add_argument('--out', default='site'); ap.add_argument('--name', default='Vlaamse Ardennen')
ap.add_argument('--overpass', default='https://overpass.kumi.systems/api/interpreter')
a = ap.parse_args(); S, W, N, E = map(float, a.bbox.split(','))

if not os.path.exists(a.raw):
    b = f'({S},{W},{N},{E})'; q = f'[out:json][timeout:170];relation["route"="bicycle"]["network"="rcn"]{b}->.r;.r out body;way(r.r){b}->.w;.w out body geom;node["rcn_ref"]{b};out body;'
    os.makedirs(os.path.dirname(a.raw) or '.', exist_ok=True)
    with urllib.request.urlopen(a.overpass, urllib.parse.urlencode({'data': q}).encode(), timeout=200) as r: d = r.read()
    assert b'"remark"' not in d, d[-400:]
    open(a.raw, 'wb').write(d)
J = json.load(open(a.raw))

# heights: one big array in Mercator pixels
def px(lat, lon):
    n = 256 * 2 ** Z; return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
x0, y0 = px(N, W); x1, y1 = px(S, E); tx0, ty0 = int(x0 // 256), int(y0 // 256) ; tx1, ty1 = int(x1 // 256), int(y1 // 256)
cache = os.path.join(os.path.dirname(a.raw) or '.', 'terrarium'); os.makedirs(cache, exist_ok=True)
H = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
def tile(tx, ty):
    f = f'{cache}/{Z}_{tx}_{ty}.png'
    if not os.path.exists(f):
        with urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png', timeout=60) as r: d = r.read()
        open(f, 'wb').write(d)
    return f
with ThreadPoolExecutor(8) as pool: files = {k: pool.submit(tile, *k) for k in ((x, y) for x in range(tx0, tx1 + 1) for y in range(ty0, ty1 + 1))}
for ty in range(ty0, ty1 + 1):
    for tx in range(tx0, tx1 + 1):
        t = np.asarray(Image.open(files[tx, ty].result()).convert('RGB'), np.float32)
        H[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
def blur(m, s):
    r = int(s * 3); k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s)); k /= k.sum()
    for ax in (0, 1): m = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode='edge'), k, 'valid'), ax, m)
    return m
mpp = 40075016.7 * math.cos(math.radians((S + N) / 2)) / (256 * 2 ** Z)
HS = blur(H, 20 / mpp)     # takes out pixel noise, keeps the climbs
def height(lat, lon):
    x, y = px(lat, lon); x -= tx0 * 256 + .5; y -= ty0 * 256 + .5; i, j = int(y), int(x); u, v = y - i, x - j
    return (HS[i, j] * (1 - v) + HS[i, j + 1] * v) * (1 - u) + (HS[i + 1, j] * (1 - v) + HS[i + 1, j + 1] * v) * u

def hav(p, q):
    la, lo, lb, lp = map(math.radians, (*p, *q)); return 12742017.6 * math.asin(math.sqrt(math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin((lp - lo) / 2) ** 2))

# segments of ways, each with the directions a bicycle may take: 1 forward, 2 backward
pos, nb, ref = {}, collections.defaultdict(dict), {}
for e in J['elements']:
    if e['type'] == 'node': ref[e['id']] = e['tags']['rcn_ref']
    if e['type'] != 'way': continue
    t = e.get('tags', {}); one = t.get('oneway:bicycle') or ('no' if any('opposite' in t.get(k, '') for k in ('cycleway', 'cycleway:left', 'cycleway:right')) else t.get('oneway') or ('yes' if t.get('junction') == 'roundabout' else 'no'))
    d = {'yes': 1, '1': 1, 'true': 1, '-1': 2}.get(one, 3); g = [p if p and S < p['lat'] < N and W < p['lon'] < E else None for p in e['geometry']]; n = e['nodes']
    for i, p in zip(n, g):
        if p: pos[i] = (p['lat'], p['lon'])
    for u, v, p, q in zip(n, n[1:], g, g[1:]):
        if u == v or not p or not q: continue
        nb[u][v] = nb[u].get(v, 0) | d; nb[v][u] = nb[v].get(u, 0) | (d >> 1 | (d & 1) << 1)
# largest connected piece
seen, best = set(), []
for s in nb:
    if s in seen: continue
    c, st = [s], [s]; seen.add(s)
    while st:
        for v in nb[st.pop()]:
            if v not in seen: seen.add(v); c.append(v); st.append(v)
    if len(c) > len(best): best = c
total = len(nb); keep = set(best)
def junction(u):
    n = nb[u]
    if len(n) != 2 or u in ref: return True
    p, q = n; return nb[p][u] != n[q]
edges, done, ids = [], set(), {}
num = lambda u: ids.setdefault(u, len(ids))
for s in best:
    if not junction(s): continue
    for v in nb[s]:
        if (s, v) in done: continue
        line, u, w = [s, v], s, v; d = nb[s][v]
        while not junction(w): u, w = w, next(k for k in nb[w] if k != u); line.append(w)
        done.add((s, v)); done.add((line[-1], line[-2])); edges.append((line, d))
def simplify(p, tol=6):
    if len(p) < 3: return p
    kx, ky = 111320 * math.cos(math.radians(p[0][0])), 111320; P = np.array([(q[1] * kx, q[0] * ky) for q in p]); A = P[0]; B = P[-1] - A; L = B @ B
    t = np.clip((P - A) @ B / L, 0, 1) if L else np.zeros(len(P)); d = np.hypot(*(P - A - t[:, None] * B).T); i = int(d.argmax())
    return simplify(p[:i + 1], tol)[:-1] + simplify(p[i:], tol) if d[i] > tol else [p[0], p[-1]]
def along(p, step):       # points at equal distances, ends included
    c = np.cumsum([0] + [hav(q, r) for q, r in zip(p, p[1:])]); n = max(1, round(c[-1] / step)); s = np.linspace(0, c[-1], n + 1); P = np.array(p)
    return np.c_[np.interp(s, c, P[:, 0]), np.interp(s, c, P[:, 1])], c[-1]
rows, dense = [], []
for line, d in edges:
    p = [pos[i] for i in line]
    if d == 2: p, line, d = p[::-1], line[::-1], 1
    pts, L = along(p, STEP); dense.append(along(p, 25)[0]); h = [round(float(height(*q)), 1) for q in pts]
    rows.append([num(line[0]), num(line[-1]), max(1, round(L)), d, 0, h, [c for q in simplify(p) for c in (round(q[0], 5), round(q[1], 5))]])
# carriageways next to each other count as the same road: same group number
par = list(range(len(rows)))
def root(i):
    while par[i] != i: i = par[i]
    return i
K = np.array([111320, 111320 * math.cos(math.radians(S))]); D = [q * K for q in dense]; box = [(q.min(0) - 30, q.max(0) + 30) for q in D]
for i in range(len(rows)):
    for j in range(len(rows)):
        if i == j or rows[i][2] < 60 or rows[i][2] > rows[j][2] * 1.05: continue
        if (box[i][0] > box[j][1]).any() or (box[j][0] > box[i][1]).any(): continue
        if (np.sqrt(((D[i][:, None] - D[j][None]) ** 2).sum(2)).min(1) < 28).mean() > .8: par[root(i)] = root(j)
for i, r in enumerate(rows): r[4] = root(i)
nodes = [None] * len(ids)
for u, i in ids.items(): nodes[i] = [round(pos[u][0], 5), round(pos[u][1], 5), ref.get(u, '')]

# relief picture, light and dark: height tint plus light from the north-west
c = H[int(y0 - ty0 * 256):int(y1 - ty0 * 256), int(x0 - tx0 * 256):int(x1 - tx0 * 256)]; c = blur(c, 1.6)
gy, gx = np.gradient(c, mpp); ex = 7; nz = 1 / np.sqrt(1 + (gx * ex) ** 2 + (gy * ex) ** 2); shade = (gx * ex * .5 + gy * ex * .5 + .7071) * nz
lo, hi = np.percentile(c, 1), np.percentile(c, 99.8); t = np.clip((c - lo) / (hi - lo), 0, 1)
def tint(stops, k):
    s = np.array(stops, float); i = np.linspace(0, 1, len(s)); rgb = np.stack([np.interp(t, i, s[:, n]) for n in range(3)], 2)
    return Image.fromarray(np.clip(rgb * (1 + k * (shade - .7071))[..., None], 0, 255).astype(np.uint8))
os.makedirs(a.out, exist_ok=True)
size = (1600, round(1600 * c.shape[0] / c.shape[1]))
tint([(247, 248, 247), (236, 232, 222), (221, 206, 184), (196, 170, 142)], .75).resize(size, Image.LANCZOS).save(f'{a.out}/relief-licht.webp', quality=72)
tint([(30, 35, 41), (50, 53, 57), (84, 78, 72), (134, 114, 96)], .9).resize(size, Image.LANCZOS).save(f'{a.out}/relief-donker.webp', quality=72)
def write(name, rs): open(f'{a.out}/{name}', 'w').write('[\n' + ',\n'.join(json.dumps(r, separators=(',', ':'), ensure_ascii=False) for r in rs) + '\n]\n')
write('teken-wegen.json', rows); write('teken-punten.json', nodes)
write('teken-info.json', [{'name': a.name, 'bbox': [S, W, N, E], 'step': STEP, 'osm': J['osm3s']['timestamp_osm_base'], 'km': round(sum(r[2] for r in rows) / 1000), 'low': round(float(min(min(r[5]) for r in rows))), 'high': round(float(max(max(r[5]) for r in rows)))}])
print(len(rows), 'edges', len(nodes), 'nodes', total - len(keep), 'raw nodes outside the main piece', sum(1 for n in nodes if n[2]), 'numbered', open(f'{a.out}/teken-info.json').read())
