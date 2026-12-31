"""Prepares the work folder WERK: an index of the Overture row groups and the ways that belong to a cycle route.
  WERK=/tmp/werk python3 verbindingen/voorbereiden.py --release 2026-12-16.0 --planet planet/pbf/2026/planet-261221.osm.pbf
The second needs only the end of the planet file (1.4 GB, a minute): pipeline/fetch_planet.py --stop-after r."""
import argparse, glob, json, os, pickle, subprocess, sys, numpy as np, pyarrow.fs as fs, pyarrow.parquet as pq
from concurrent.futures import ThreadPoolExecutor
HIER = os.path.dirname(os.path.abspath(__file__)); WERK = os.environ.get('WERK', '/tmp/werk')
LAGEN = {'segment': 'theme=transportation/type=segment', 'land_use': 'theme=base/type=land_use', 'water': 'theme=base/type=water', 'land': 'theme=base/type=land', 'infra': 'theme=base/type=infrastructure'}

def index(release):
    P = os.environ.get('HTTPS_PROXY'); S = fs.S3FileSystem(anonymous=True, region='us-west-2', **({'proxy_options': P} if P else {}))
    def one(p):
        m = pq.ParquetFile(S.open_input_file(p)).metadata; ix = {m.row_group(0).column(i).path_in_schema: i for i in range(m.row_group(0).num_columns)}; o = []
        for g in range(m.num_row_groups):
            r = m.row_group(g); s = lambda n: r.column(ix[n]).statistics; o.append((p, g, s('bbox.xmin').min, s('bbox.ymin').min, s('bbox.xmax').max, s('bbox.ymax').max, r.num_rows))
        return o
    out = {}
    for n, t in LAGEN.items():
        fl = [f.path for f in S.get_file_info(fs.FileSelector(f'overturemaps-us-west-2/release/{release}/{t}')) if f.path.endswith('parquet')]
        out[n] = [x for l in ThreadPoolExecutor(16).map(one, fl) for x in l]; print(n, len(out[n]), flush=True)
    pickle.dump(out, open(os.path.join(WERK, 'index.pickle'), 'wb'))

def fietswegen(key): # way id -> 1 national or international, 2 regional, 3 local cycle route
    subprocess.run([sys.executable, os.path.join(HIER, '../pipeline/fetch_planet.py'), '--mode', 'bike', '--world', '--key', key, '--work', os.path.join(WERK, 'planet'), '--out', os.path.join(WERK, 'raw'), '--stop-after', 'r'], check=True)
    R = pickle.load(open(max(glob.glob(os.path.join(WERK, 'planet/*/relations.pickle')), key=os.path.getmtime), 'rb')); W = {}
    def down(i, seen):
        if i in seen or i not in R or R[i][0].get('state') == 'proposed': return
        seen.add(i)
        for k, r, _ in R[i][1]:
            if k == 'w': yield r
            else: yield from down(r, seen)
    for i, (t, _) in R.items():
        v = {'icn': 1, 'ncn': 1, 'rcn': 2}.get(t.get('network'), 3)
        for w in down(i, set()): W[w] = min(v, W.get(w, 9))
    k = np.array(sorted(W), np.int64); np.savez(os.path.join(WERK, 'fietsroute-wegen.npz'), k=k, v=np.array([W[x] for x in k.tolist()], np.int8)); print(len(k), 'ways on a cycle route')

if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--release', required=True); p.add_argument('--planet', required=True); a = p.parse_args(); os.makedirs(WERK, exist_ok=True); index(a.release); fietswegen(a.planet)
    js = "const t=require('topojson-client'),a=require('world-atlas/countries-50m.json');process.stdout.write(JSON.stringify(t.feature(a,a.objects.countries).features.map(x=>({naam:x.properties.name,geometry:x.geometry}))))"
    open(os.path.join(WERK, 'landen.json'), 'w').write(subprocess.run(['node', '-e', js], cwd=os.path.join(HIER, '..'), check=True, capture_output=True, text=True).stdout)
