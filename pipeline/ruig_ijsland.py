#!/usr/bin/env python3
"""Iceland's F-roads and the other gravel highland roads, for officieel/ruig.json.

  python3 pipeline/ruig_ijsland.py [copy.json]        needs numpy, scipy, shapely

Reads all numbered roads of IS 50V (Náttúrufræðistofnun, CC BY 4.0), takes the roads with an F and the gravel "Stofnvegur um
hálendið", checks the list against the Icelandic road authority, and adds the ordinary roads that lead from each loose end to
the nearest route we have (the Ring Road tour in mooi/lijnen.json, another highland road), so that nothing floats.
"""
import collections, json, os, sys, urllib.parse, urllib.request
import numpy as np, shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../officieel/ruig.json')
WFS = 'https://gis.natt.is/geoserver/IS_50V/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=IS_50V:samgongur_linur&outputFormat=application/json&srsName=EPSG:4326&cql_filter=' + urllib.parse.quote("vegnr IS NOT NULL OR BBOX(geom,-14.1,65.0,-13.9,65.12,'EPSG:4326')")   # the box: the streets of Eskifjörður, between F959 and road 92
VG = 'https://vegasja.vegagerdin.is/arcgis/rest/services/data/vegakerfi/MapServer/6/query?f=json&returnGeometry=false&returnDistinctValues=true&outFields=NRVEGUR&where=' + urllib.parse.quote("NRVEGUR LIKE 'F%'")
WEB = 'https://www.vegagerdin.is/en/the-transportation-system/the-road-system/roads/opening-of-mountain-roads'
FAR = 60000                                              # an extra loose end gets a road to the network when that is at most this long
NOTE = "F-weg, geen fietsroute. Alleen 's zomers open, meestal vanaf juni of juli. Reken op rivieren zonder brug."
# average opening 2021-2025 according to the road authority (WEB), for the roads in its table
OPEN = {'F206': '20 juni', 'F208': '2 tot 25 juni', 'F210': '29 juni tot 7 juli', 'F225': '16 juni', 'F261': '5 juli', 'F26': '6 juli', 'F752': '4 juli', 'F821': '7 juli', '35': '1 tot 6 juni'}


def encode(p):
    o = []; y = x = 0
    for a, b in np.round(np.asarray(p) * 1e5).astype(int).tolist():
        for v in (a - y, b - x):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32: o.append(chr((32 | (v & 31)) + 63)); v >>= 5
            o.append(chr(v + 63))
        y, x = a, b
    return ''.join(o)


def decode(s, unit=1e5):
    o = []; i = y = x = 0
    def n():
        nonlocal i; r = k = 0
        while True:
            b = ord(s[i]) - 63; i += 1; r |= (b & 31) << k; k += 5
            if b < 32: return ~(r >> 1) if r & 1 else r >> 1
    while i < len(s): y += n(); x += n(); o.append((y / unit, x / unit))
    return np.array(o)


def main():
    get = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (compatible; fietskaart)'}), timeout=180).read())
    F = (json.load(open(sys.argv[1])) if len(sys.argv) > 1 else get(WFS))['features']
    E = []                                               # number, name, rough, line (lat, lon)
    for f in F:
        p, g = f['properties'], f['geometry']; nr = (p['vegnr'] or '').strip() or '?'
        rough = nr[0] == 'F' or (p['vegflokkun_text_is'] == 'Stofnvegur um hálendið' and p['slitlag_text_is'] == 'Malarvegur')
        for l in g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]: E.append((nr, p['nafnfitju'] or '', rough, np.array(l)[:, 1::-1]))
    ours = {e[0] for e in E if e[0][0] == 'F'}; theirs = {x['attributes']['NRVEGUR'] for x in get(VG)['features']}
    print(len(ours), 'F-roads; only here:', sorted(ours - theirs), 'only at the road authority:', sorted(theirs - ours))
    # ends that nearly meet become one point
    ends = np.array([e[3][i] for e in E for i in (0, -1)]); m = ends * [111320, 47000]; _, lab = connected_components(csr_matrix((np.ones(len(q := cKDTree(m).query_pairs(40, output_type='ndarray'))), q.T), shape=(len(m), len(m))), False)
    first = np.unique(lab, return_index=True)[1][lab]
    for i, e in enumerate(E): e[3][0], e[3][-1] = ends[first[2 * i]], ends[first[2 * i + 1]]
    tree = cKDTree(np.vstack([e[3][[0, -1]] for e in E]) * [111320, 47000])
    for e in E:                                          # a point within 15 m of an end is that end
        d, i = tree.query(e[3][1:-1] * [111320, 47000], distance_upper_bound=15); hit = np.isfinite(d)
        if hit.any(): e[3][1:-1][hit] = np.vstack([tree.data[i[hit]] / [111320, 47000]])
    k = lambda q: (round(q[0], 5), round(q[1], 5)); deg = collections.Counter(k(e[3][i]) for e in E for i in (0, -1)); own = np.repeat(np.arange(len(E)), [len(e[3]) for e in E]); allp = np.vstack([e[3] for e in E]); tree = cKDTree(allp * [111320, 47000])
    for i, e in enumerate(E[:]):                         # an end that stops just short of another road gets a short link
        for q in (e[3][0], e[3][-1]):
            if deg[k(q)] == 1:
                near = [j for j in tree.query_ball_point(q * [111320, 47000], 120) if own[j] != i]
                if near and not any(k(allp[j]) == k(q) for j in near): E.append(('?', '', False, np.vstack([q, allp[min(near, key=lambda j: np.hypot(*((allp[j] - q) * [111320, 47000])))]])))
    known = {(round(q[0], 5), round(q[1], 5)) for e in E for q in (e[3][0], e[3][-1])}; cut = []   # a side road can end halfway a line: cut there
    for nr, name, rough, l in E:
        c = [0] + [i for i in range(1, len(l) - 1) if (round(l[i][0], 5), round(l[i][1], 5)) in known] + [len(l) - 1]; cut += [(nr, name, rough, l[a:b + 1]) for a, b in zip(c, c[1:])]
    E = [e for e in cut if (round(e[3][0][0], 5), round(e[3][0][1], 5)) != (round(e[3][-1][0], 5), round(e[3][-1][1], 5)) or np.ptp(e[3], axis=0).max() > .001]
    ix = {}; node = lambda q: ix.setdefault((round(q[0], 5), round(q[1], 5)), len(ix))
    U = np.array([node(e[3][0]) for e in E]); V = np.array([node(e[3][-1]) for e in E]); XY = np.array(list(ix)); N = len(ix)
    flat = lambda q: np.c_[np.asarray(q)[:, 0] * 111320, np.asarray(q)[:, 1] * 111320 * np.cos(np.radians(65))]
    L = np.array([np.hypot(*np.diff(flat(e[3]), axis=0).T).sum() for e in E]); R = np.array([e[2] for e in E])
    tours = [decode(s, 1e4) for k, v in json.load(open(os.path.join(HERE, '../mooi/lijnen.json'))).items() if k.startswith('IS|') for s in v]
    T = cKDTree(np.vstack([flat(shapely.get_coordinates(shapely.segmentize(shapely.linestrings(flat(t)), 50)) / [111320, 111320 * np.cos(np.radians(65))]) for t in tours]))
    net = T.query(flat(XY))[0] < 120                     # nodes beside a route that is on the map already
    o = np.lexsort((L, V, U)); best = {}
    for i in range(len(E)):
        for a, b in ((U[i], V[i]), (V[i], U[i])):
            if (a, b) not in best or L[i] < L[best[a, b]]: best[a, b] = i
    G = csr_matrix(([max(L[i], .1) for i in best.values()], tuple(zip(*best))), shape=(N, N)); extra = set()
    while True:
        on = np.flatnonzero(R | np.isin(np.arange(len(E)), list(extra))); _, lab = connected_components(csr_matrix((np.ones(len(on)), (U[on], V[on])), shape=(N, N)), False)
        good = set(lab[net].tolist()); used = np.unique(np.r_[U[on], V[on]]); loose = [n for n in used if lab[n] not in good]
        if not loose: break
        D, P, _ = dijkstra(G, False, loose, return_predecessors=True, min_only=True); aim = np.array([n for n in range(N) if net[n] or (n in set(used) and lab[n] in good)]); t = aim[np.argmin(D[aim])]
        if not np.isfinite(D[t]): print('still loose:', {E[i][0] for i in on if U[i] in loose}); break
        while P[t] >= 0: extra.add(best[P[t], t]); t = P[t]
    deg = collections.Counter(np.r_[U[on], V[on]].tolist()); ends = [n for n in deg if deg[n] == 1 and not net[n] and n in set(U[R]) | set(V[R])]; used = set(np.r_[U[on], V[on]].tolist())
    for n in ends:                                       # a road that runs on beyond its rough part: follow it to the next route
        H = G.copy(); keep = np.array([i for i in on if n in (U[i], V[i])])
        for i in keep: H[U[i], V[i]] = 0; H[V[i], U[i]] = 0
        H.eliminate_zeros(); D, P = dijkstra(H, False, n, return_predecessors=True, limit=FAR); aim = np.array([m for m in range(N) if (net[m] or m in used) and m != n]); t = aim[np.argmin(D[aim])]
        if np.isfinite(D[t]):
            while P[t] >= 0: extra.add(best[P[t], t]); t = P[t]
    slim = lambda l: shapely.get_coordinates(shapely.simplify(shapely.linestrings(flat(l)), 8)) / [111320, 111320 * np.cos(np.radians(65))]
    roads = {}
    for i, (nr, name, rough, l) in enumerate(E):
        if not rough and i not in extra: continue
        k = nr if rough else ''; r = roads.setdefault(k, {'namen': collections.Counter(), 'km': 0, 'lijnen': []}); r['namen'][name] += L[i]; r['km'] += L[i] / 1000; r['lijnen'].append(encode(slim(l)))
    out = []
    for k, r in sorted(roads.items(), key=lambda x: (x[0] == '', x[0])):
        name = r['namen'].most_common(1)[0][0]
        if k == '': name, note = 'Aansluiting op de hooglandwegen (gewone weg)', 'Gewone weg naar een F-weg, geen fietsroute.'
        elif k[0] == 'F': note = NOTE + (f' Gemiddelde opening: {OPEN[k]}.' if k in OPEN else '')
        else: note = 'Onverharde hooglandweg zonder F-nummer, geen fietsroute. ' + (f"Alleen 's zomers open, gemiddeld vanaf {OPEN[k]}." if k in OPEN else "Alleen 's zomers open.")
        out.append({'bron': 'is', 'land': 'IS', 'naam': f'{k} {name}'.strip(), 'km': round(r['km']), 'nota': note, 'web': WEB, 'lijnen': r['lijnen']})
    old = [x for x in json.load(open(OUT)) if x['bron'] != 'is'] if os.path.exists(OUT) else []
    with open(OUT, 'w') as f: f.write('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False) for x in out + old) + '\n]\n')
    for x in out: print(x['naam'], x['km'], len(x['lijnen']))
    print(sum(x['km'] for x in out), 'km')


if __name__ == '__main__': main()
