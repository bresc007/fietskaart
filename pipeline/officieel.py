#!/usr/bin/env python3
"""Official cycle routes (governments, EuroVelo) that OpenStreetMap does not have yet.

  pip install numpy scipy geopandas orjson
  python3 pipeline/officieel.py --in raw --out raw [--cache officieel-cache] [--alleen dk-knooppunten,us-oh]

Reads the sources in officieel/bronnen.json, keeps only the stretches that do not lie along a route we already have, ties
their ends to the nearest OpenStreetMap node, and writes them in the format of fetch_planet.py, so build.mjs takes them
like any other route:
  planet-officieel.json.gz            long routes, always loaded   ("net": "hoofd")
  planet-regional-officieel.json.gz   the other routes, per square ("net": "streek")
  planet-gepland.json.gz              routes that are planned or not signposted yet ("net": "gepland", tagged state=proposed)
  planet-ruig.json.gz                 rough roads without signposts, such as Iceland's F-roads ("net": "ruig", tagged rough=yes)
officieel.json next to them says per source how many km were found and how many are new, for the list of sources.
A source that cannot be fetched falls back to the copy in --cache; without a copy it is skipped with a warning.
"""
import argparse, glob, gzip, json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np

ap = argparse.ArgumentParser(); A = ap.add_argument
A('--in', dest='inp', default='raw'); A('--out', default='raw'); A('--cache', default='officieel-cache'); A('--alleen', default=''); A('--vers', action='store_true', help='fetch again even if there is a copy')
HERE = os.path.dirname(os.path.abspath(__file__))
CELL = .0009                 # about 100 m; a point counts as known when a known route touches its cell or a neighbour
GAP, TAIL, SHORTEST, SNAP = 400, 400, 1000, 150   # metres
ID = 10 ** 14                # ids of our own, far above those of OpenStreetMap


def cells(lat, lon, dy=0):
    y = np.floor(lat / CELL).astype(np.int64) + dy
    k = np.maximum(np.cos(np.radians((y // 200) * 200 * CELL)), .05)
    return y, np.floor(lon * k / CELL).astype(np.int64)


def key(y, x): return (y + 200000) * 1000000 + (x + 500000)


def dense(p, step=50):
    """Points every `step` metres on line p (lat, lon), with the metres each one stands for and the segment it is on."""
    la, lo = p[:, 0], p[:, 1]
    d = np.hypot(np.diff(lo) * 111320 * np.cos(np.radians((la[1:] + la[:-1]) / 2)), np.diff(la) * 111320)
    n = np.maximum(1, np.ceil(d / step)).astype(int); i = np.repeat(np.arange(len(d)), n)
    t = (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + .5) / n[i]
    return la[i] + (la[i + 1] - la[i]) * t, lo[i] + (lo[i + 1] - lo[i]) * t, d[i] / n[i], i


class Known:
    """The cells that routes already touch: a sorted array for OpenStreetMap, a set for what this run adds (with a table of
    hashes in front, so that nearly all points are answered without looking in the set)."""
    def __init__(self, base): self.base, self.new, self.table = base, set(), np.zeros(1 << 26, bool)
    def add(self, la, lo): k = np.unique(key(*cells(la, lo))); self.new.update(k.tolist()); self.table[k % len(self.table)] = True
    def near(self, la, lo):
        hit = np.zeros(len(la), bool)
        for dy in (-1, 0, 1):
            y, x = cells(la, lo, dy)
            for dx in (-1, 0, 1):
                k = key(y, x + dx)
                i = np.searchsorted(self.base, k); i[i == len(self.base)] = 0; hit |= self.base[i] == k
                for q in np.flatnonzero(self.table[k % len(self.table)] & ~hit): hit[q] = int(k[q]) in self.new
        return hit


def osm(folder):
    """Cells and nodes of all routes in the raw files."""
    import orjson
    def one(f):
        ids, lat, lon, cs, a, b = [], [], [], [], [], []
        def flush():
            if a: cs.append(np.unique(key(*cells(np.concatenate(a), np.concatenate(b))))); a.clear(); b.clear()
        for line in gzip.open(f, 'rb'):
            if b'"way"' not in line[:40]: continue
            e = orjson.loads(line.rstrip().rstrip(b',')); g = [(n, q['lat'], q['lon']) for n, q in zip(e['nodes'], e.get('geometry') or []) if q]
            if len(g) < 2: continue
            m = np.array(g, float); ids.append(m[:, 0]); lat.append(m[:, 1]); lon.append(m[:, 2])
            la, lo, _, _ = dense(m[:, 1:]); a.append(la); b.append(lo)
            if len(a) >= 100000: flush()
        flush(); return (np.unique(np.concatenate(cs)), np.concatenate(ids), np.concatenate(lat), np.concatenate(lon)) if ids else None
    files = [f for f in glob.glob(os.path.join(folder, '*.json.gz')) if not re.search('officieel|gepland|ruig', f) and 'junctions' not in f] + glob.glob(os.path.join(folder, '*junctions*.json.gz'))
    from multiprocessing import get_context
    global _one; _one = one
    with get_context('fork').Pool(min(3, len(files))) as p: r = [x for x in p.map(_call, files) if x]
    print('OpenStreetMap:', [os.path.basename(f) for f in files], flush=True)
    return np.unique(np.concatenate([x[0] for x in r])), *[np.concatenate([x[i] for x in r]) for i in (1, 2, 3)]


def _call(f): return _one(f)


def osm_copy(folder, cache):
    """osm(), but read from a copy as long as the raw files stay the same."""
    stamp = json.dumps(sorted((os.path.basename(f), os.path.getsize(f), int(os.path.getmtime(f))) for f in glob.glob(os.path.join(folder, '*.json.gz')) if not re.search('officieel|gepland|ruig', f))); f = os.path.join(cache, 'osm.npz')
    if os.path.exists(f):
        with np.load(f) as z:
            if str(z['stamp']) == stamp: return [z[k] for k in ('cells', 'ids', 'lat', 'lon')]
    r = osm(folder); os.makedirs(cache, exist_ok=True); np.savez(f, stamp=stamp, cells=r[0], ids=r[1], lat=r[2], lon=r[3]); return r


# --- fetching ---------------------------------------------------------------------------------------------------------
def http(url, tries=4):
    for k in range(tries):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; fietskaart)'}), timeout=120).read()
        except Exception as e: err = e; time.sleep(2 ** k)
    raise err


def cached(path, fetch, fresh):
    if os.path.exists(path) and not fresh: return open(path, 'rb').read()
    try: data = fetch()
    except Exception as e:
        if not os.path.exists(path): raise
        print('  ', os.path.basename(path), 'not reachable, using the copy:', str(e)[:80]); return open(path, 'rb').read()
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True); open(path + '.tmp', 'wb').write(data); os.replace(path + '.tmp', path); return data


def arcgis(b):
    def q(**p):
        r = json.loads(http(b['url'] + ('/query' if p.get('where') else '') + '?' + urllib.parse.urlencode({**p, 'f': 'json'})))
        if 'error' in r: raise RuntimeError(r['error'])
        return r
    size = min(q().get('maxRecordCount') or 1000, 2000); total = q(where=b['waar'], returnCountOnly='true')['count']; out = []
    while True:
        r = q(where=b['waar'], outFields='*', outSR=4326, returnGeometry='true', maxAllowableOffset=.0001, geometryPrecision=5, resultOffset=len(out), resultRecordCount=size)
        F = r.get('features', []); out += [(f['attributes'], (f.get('geometry') or {}).get('paths', [])) for f in F]
        if not F or not r.get('exceededTransferLimit'): break
    if len(out) < total: raise RuntimeError(f'{len(out)} of {total} objects')
    return json.dumps(out).encode()


def lines_of(b, cache, fresh):
    """Yields (attributes, [line, ...]) with every line an array of lat, lon."""
    turn = lambda L: [np.array(l, float)[:, 1::-1] for l in L if len(l) > 1]
    if b['soort'] == 'arcgis':
        for at, paths in json.loads(cached(f"{cache}/{b['id']}.json", lambda: arcgis(b), fresh)): yield at, turn([[c[:2] for c in p] for p in paths])
    elif b['soort'] == 'eurovelo':
        for n, i in b['nummers'].items():
            s = cached(f"{cache}/eurovelo-{n}.gpx", lambda: http(b['url'].format(i)), fresh).decode()
            for t in re.findall(r'<trk>.*?</trk>', s, re.S):
                name = (re.search('<name>(.*?)</name>', t) or [0, ''])[1]
                yield {'nr': n, 'plan': 'Undeveloped' in name}, [np.array(re.findall(r'lat="([-\d.]+)" lon="([-\d.]+)"', g), float) for g in re.findall(r'<trkseg>.*?</trkseg>', t, re.S)]
    elif b['soort'] == 'lijnen':                             # lines of our own in officieel/, made by ruig_*.py
        from ruig_ijsland import decode
        for x in json.load(open(os.path.join(HERE, '../officieel', b['bestand']))): yield {k: v for k, v in x.items() if k != 'lijnen'}, [decode(l) for l in x['lijnen']]
    else:
        import geopandas, warnings; warnings.filterwarnings('ignore')
        f = f"{cache}/{b['bestand']}"; cached(f, lambda: http(b['url']), fresh and b['bestand'] not in _done); _done.add(b['bestand'])
        inner = b.get('laag', ''); g = geopandas.read_file(f'/vsizip/{f}/{inner}' if inner.endswith('.shp') else f, **({'layer': inner} if inner and not inner.endswith('.shp') else {})).to_crs(4326)
        at = g.drop(columns='geometry').to_dict('records')
        for x, s in zip(at, g.geometry):
            if s is not None: yield x, turn([[c[:2] for c in l.coords] for l in getattr(s, 'geoms', [s])])


_done = set()


def name_of(b, at):
    if b['soort'] == 'eurovelo': return f"Geplande Europese route EV{at['nr']} (nog niet uitgewerkt)" if at['plan'] else f"EuroVelo {at['nr']}"
    if b.get('naamsjabloon'): return b['naamsjabloon'].format(**{k: '' if v is None else v for k, v in at.items()}).strip()
    v = at.get(b['naamveld']) if b.get('naamveld') else None
    v = re.sub(r'\s+', ' ', str(v)).strip() if v is not None and v == v else ''
    return v if v.lower() not in ('', '-', 'none', 'nan', '<null>') else ''


def pick(b, at):
    if any(at.get(k) not in v for k, v in b.get('filter', {}).items()): return False
    return not (b.get('zonder') and re.search(b['zonder'], name_of(b, at), re.I))


# --- cutting ----------------------------------------------------------------------------------------------------------
def runs(mask):
    e = np.flatnonzero(np.diff(np.r_[0, mask.astype(np.int8), 0])); return list(zip(e[::2], e[1::2]))


def joined(L):
    """Pieces that meet end to end become one line: official data often has one object per street."""
    import shapely
    if len(L) < 2: return L
    m = shapely.line_merge(shapely.multilinestrings([shapely.linestrings(l) for l in L])); return [np.array(g.coords) for g in getattr(m, 'geoms', [m])]


def new_parts(p, known):
    """Cuts line p into the stretches that are not known yet. Short known stretches (a crossing, a shared bridge) stay in."""
    la, lo, m, seg = dense(p); near = known.near(la, lo); s = np.r_[0, np.cumsum(m)]
    for i, j in runs(near):
        if s[j] - s[i] <= (GAP if i and j < len(near) else TAIL): near[i:j] = False
    out = []
    for i, j in runs(~near):
        part = m[i:j].sum(); really = m[i:j][~known.near(la[i:j], lo[i:j])].sum()
        if part < SHORTEST and not (i == 0 and j == len(near) and really > .5 * part and part > 100) or really < .3 * part: continue
        inside = p[seg[i] + 1:seg[j - 1] + 1]
        a = p[:1] if i == 0 else [[la[i], lo[i]]]; z = p[-1:] if j == len(near) else [[la[j - 1], lo[j - 1]]]
        out.append(np.vstack([a, inside, z]))
    return out


def main():
    a = ap.parse_args(); t0 = time.time(); log = lambda *x: print(f'{time.time() - t0:.0f}s', *x, flush=True)
    from scipy.spatial import cKDTree
    B = json.load(open(os.path.join(HERE, '../officieel/bronnen.json'))); B = [b for b in B if not b.get('uit') and (not a.alleen or b['id'] in a.alleen.split(','))]
    B.sort(key=lambda b: ['gepland', 'ruig'].index(b['net']) if b['net'] in ('gepland', 'ruig') else -1)   # a planned route gives way to a real one, a rough road comes last
    base, ids, lat, lon = osm_copy(a.inp, a.cache); known = Known(base); log(len(base), 'cells,', len(ids), 'nodes')
    ball = lambda la, lo: np.c_[np.cos(np.radians(la)) * np.cos(np.radians(lo)), np.cos(np.radians(la)) * np.sin(np.radians(lo)), np.sin(np.radians(la))] * 6371008.8
    tree = cKDTree(ball(lat, lon), leafsize=32, balanced_tree=False, compact_nodes=False); log('nodes indexed')
    files = {'hoofd': [], 'streek': [], 'gepland': [], 'ruig': []}; report = []; own = {}; count = ID;

    def fetch(b):   # only the web part runs side by side
        try: return list(lines_of(b, a.cache, a.vers))
        except Exception as e: return e
    zipped = [b for b in B if b['soort'] == 'bestand']; web = [b for b in B if b['soort'] != 'bestand']
    with ThreadPoolExecutor(6) as ex: got = dict(zip([b['id'] for b in web], ex.map(fetch, web)))
    for b in B:
        data = got.pop(b['id']) if b['id'] in got else fetch(b)
        if isinstance(data, Exception): log('WARNING', b['id'], 'skipped:', str(data)[:150]); report.append({'id': b['id'], 'fout': str(data)[:150]}); continue
        routes = {}; total = 0; new = 0; n = 0
        if b['net'] == 'gepland' and count < 2 * ID: count = 2 * ID; own = {}   # numbers of their own, so that no other file shares a way or a node of ours
        if b['net'] == 'ruig' and count < 3 * ID:
            from ruig_ijsland import decode
            count = 3 * ID; own = {}; known = Known(base)     # here a planned route does not count as known, but the drawn tours of mooi/ do
            for t in json.load(open(os.path.join(HERE, '../mooi/lijnen.json'))).values():
                for l in t: known.add(*dense(decode(l, 1e4))[:2])
            for w in (w for k in ('hoofd', 'streek') for w in files[k] if w['type'] == 'way'): known.add(*dense(np.array([(q['lat'], q['lon']) for q in w['geometry']]))[:2])
        for at, L in data:
            if not pick(b, at): continue
            n += 1; name = name_of(b, at) or b['naam']; r = routes.setdefault(name, {'web': str(at.get(b.get('webveld')) or ''), 'plan': at.get('plan'), 'nota': at.get('nota'), 'lines': []}); r['lines'] += [l for l in L if len(l) > 1]
        for name, r in routes.items():
            ways = []
            for p in joined(r['lines']):
                total += dense(p, 1e9)[2].sum() / 1000
                for q in new_parts(p, known):
                    la, lo, m, seg = dense(q, 25); d, near = tree.query(ball(la, lo), distance_upper_bound=SNAP)
                    put = {}; hit = np.isfinite(d)
                    for i, j in runs(hit):                 # one node per meeting: the closest
                        c = i + int(np.argmin(d[i:j])); put.setdefault(int(seg[c]), []).append((c, int(near[c])))
                    nodes, geo = [], []
                    ends = [i for i in (0, len(la) - 1) if hit[i]]
                    def osm_node(x): nodes.append(int(ids[x])); geo.append((lat[x], lon[x]))
                    if 0 in ends: osm_node(near[0])
                    for i, (y, x) in enumerate(q):
                        k = (round(y * 1e5), round(x * 1e5)); w = own.get(k)
                        if w is None: count += 1; w = own[k] = count
                        if not nodes or nodes[-1] != w: nodes.append(w); geo.append((y, x))
                        for _, o in put.get(i, []):
                            if ids[o] not in nodes[:1]: osm_node(o)
                    if ends and ends[-1]: osm_node(near[-1])
                    count += 1; keep = [i for i in range(len(nodes)) if i == 0 or nodes[i] != nodes[i - 1]]
                    if len(keep) < 2: continue
                    ways.append(({'type': 'way', 'id': count, 'nodes': [nodes[i] for i in keep], 'tags': {}, 'geometry': [{'lat': round(float(geo[i][0]), 6), 'lon': round(float(geo[i][1]), 6)} for i in keep]}))
                    new += m.sum() / 1000
                    if b['net'] != 'ruig': known.add(la, lo)   # those lines share their junctions and don't overlap
            if not ways: continue
            tags = {'type': 'route', 'route': 'bicycle', 'name': name, 'network': 'icn' if b['soort'] == 'eurovelo' else 'ncn' if b['net'] == 'hoofd' else 'rcn', 'cycle_network': 'officieel:' + b['id'], 'source': b['uitgever']}
            if b['id'] == 'eurovelo' and not r['plan']: tags['ref'] = 'EV' + name.split()[-1]; tags.pop('cycle_network')
            if b['net'] == 'gepland': tags['state'] = 'proposed'
            if b['net'] == 'ruig': tags |= {'network': 'ncn', 'rough': 'yes', 'description': r['nota']}
            tags['website'] = r['web'] if re.match(r'https://[\w.-]+\.[a-z]{2,}(/[^\s"\'<>]*)?$', r['web']) else b['bron']
            count += 1; files[b['net']] += [{'type': 'relation', 'id': count, 'tags': tags, 'members': [{'type': 'way', 'ref': w['id']} for w in ways]}] + ways
        report.append({k: b.get(k) for k in ('id', 'land', 'regio', 'naam', 'uitgever', 'licentie', 'licentie_url', 'vermelding', 'bron')} | {'km': round(total), 'nieuw': round(new), 'routes': len(routes)}); log(b['id'], n, 'objects,', round(total), 'km, new', round(new), 'km')
    stamp = json.loads(gzip.open(sorted(glob.glob(os.path.join(a.inp, 'planet*.json.gz')))[0]).readline() + b']}')['osm3s'] ; os.makedirs(a.out, exist_ok=True)
    for net, name in (('hoofd', 'planet-officieel'), ('streek', 'planet-regional-officieel'), ('gepland', 'planet-gepland'), ('ruig', 'planet-ruig')):
        E = sorted(files[net], key=lambda e: e['type'] != 'relation')
        with gzip.open(f'{a.out}/{name}.json.gz', 'wt', 5) as f: f.write(json.dumps({'osm3s': stamp, 'elements': []})[:-2] + '\n' + ',\n'.join(json.dumps(e, ensure_ascii=False, separators=(',', ':')) for e in E) + '\n]}\n')
        log(name, len(E), 'elements')
    json.dump({'dag': time.strftime('%Y-%m-%d'), 'bronnen': report}, open(f'{a.out}/officieel.json', 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__': main()
