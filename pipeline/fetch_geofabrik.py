"""Extracts signposted routes from Geofabrik country files, in the shape build.mjs reads.
Restartable: finished countries are kept, and each large .osm.pbf is deleted after use.
  pip install osmium
  python3 pipeline/fetch_geofabrik.py --mode bike --out raw [--regional] [--only netherlands,belgium] [--file x.osm.pbf]
"""
import argparse, gzip, json, os, re, shutil, subprocess, sys
import osmium
from osmium.osm import NODE, WAY, RELATION

BASE = 'https://download.geofabrik.de/europe/'
COUNTRIES = '''netherlands belgium luxembourg germany france switzerland austria liechtenstein italy spain portugal
great-britain ireland-and-northern-ireland denmark norway sweden finland estonia latvia lithuania poland czech-republic slovakia
hungary slovenia croatia bosnia-herzegovina serbia montenegro kosovo macedonia albania greece bulgaria romania moldova
ukraine malta cyprus andorra monaco'''.split()
MODES = {  # keep in step with config.mjs
    'bike': ('bicycle', {'icn', 'ncn'}, 'rcn', re.compile(r'^LF')),
    'hike': ('hiking', {'iwn', 'nwn'}, 'rwn', re.compile(r'^GR')),
}

def extract(pbf, mode, regional):
    route, nets, reg, ref = MODES[mode]
    rels, way_ids = [], set()
    for r in osmium.FileProcessor(pbf, RELATION).with_filter(osmium.filter.TagFilter(('route', route))):
        t = dict(r.tags)
        if t.get('type') != 'route' or t.get('state') == 'proposed':
            continue
        if not (t.get('network') in nets or (t.get('network') == reg and ref.search(t.get('ref', ''))) or
                (regional and t.get('network') == reg and t.get('network:type') != 'node_network')):
            continue
        m = [x.ref for x in r.members if x.type == 'w']
        if m:
            way_ids.update(m)
            rels.append({'type': 'relation', 'id': r.id, 'tags': t, 'members': [{'type': 'way', 'ref': x} for x in m]})
    ways, node_ids = [], set()
    if way_ids:
        for w in osmium.FileProcessor(pbf, WAY).with_filter(osmium.filter.IdFilter(way_ids)):
            n = [x.ref for x in w.nodes]
            node_ids.update(n)
            ways.append((w.id, n, w.tags.get('route')))
    loc = {}
    if node_ids:
        for n in osmium.FileProcessor(pbf, NODE).with_filter(osmium.filter.IdFilter(node_ids)):
            loc[n.id] = {'lat': round(n.location.lat, 6), 'lon': round(n.location.lon, 6)}
    els = rels + [{'type': 'way', 'id': i, 'nodes': n, 'geometry': [loc.get(x) for x in n], 'tags': {'route': r} if r else {}} for i, n, r in ways]
    head = osmium.io.Reader(pbf, osmium.osm.NOTHING).header()
    return {'osm3s': {'timestamp_osm_base': head.get('osmosis_replication_timestamp') or ''}, 'elements': els}, len(rels), len(ways)

def save(name, out, data):
    f = os.path.join(out, name + '.json.gz')
    with gzip.open(f + '.tmp', 'wt', compresslevel=4) as h:
        json.dump(data, h, separators=(',', ':'))
    os.replace(f + '.tmp', f)

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--mode', default='bike'); p.add_argument('--out', default='raw'); p.add_argument('--tmp', default='pbf')
    p.add_argument('--regional', action='store_true'); p.add_argument('--only'); p.add_argument('--file')
    a = p.parse_args(); os.makedirs(a.out, exist_ok=True); os.makedirs(a.tmp, exist_ok=True)
    if a.file:
        d, r, w = extract(a.file, a.mode, a.regional); save(os.path.basename(a.file).split('.')[0], a.out, d); print(r, 'routes', w, 'ways'); return
    failed = []
    for c in a.only.split(',') if a.only else COUNTRIES:
        if os.path.exists(os.path.join(a.out, c + '.json.gz')):
            continue
        f = os.path.join(a.tmp, c + '.osm.pbf')
        try:
            subprocess.run(['curl', '-fsSL', '--retry', '4', '-C', '-', '-o', f, f'{BASE}{c}-latest.osm.pbf'], check=True)
            size = os.path.getsize(f) / 1e6
            d, r, w = extract(f, a.mode, a.regional); save(c, a.out, d); os.remove(f)
            print(f'{c}: {size:.0f} MB, {r} routes, {w} ways, {shutil.disk_usage(a.tmp).free / 1e9:.0f} GB free', flush=True)
        except Exception as e:
            failed.append(c); print(f'{c}: FAILED {e}', flush=True)
    if failed:
        sys.exit('FAILED: ' + ','.join(failed))

if __name__ == '__main__':
    main()
