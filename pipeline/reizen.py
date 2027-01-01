#!/usr/bin/env python3
"""Turns bicycle journeys that people shared publicly into site/reizen.json.

reizen/bronnen.json lists the journeys. One is only written when its licence allows reuse on a public map, or when
the maker gave permission. See reizen/README.md for the fields and the steps.

    python3 pipeline/reizen.py                             # write site/reizen.json
    python3 pipeline/reizen.py --controle mogelijk.json    # only measure journeys, whatever the licence; writes nothing
    python3 pipeline/reizen.py --extra zonder.json         # also take journeys shared without a licence, marked as such
"""
import argparse, json, math, re, subprocess, sys
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
LICENCES = {
    'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/deed.nl',
    'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/deed.nl',
    'CC-BY-SA-4.0': 'https://creativecommons.org/licenses/by-sa/4.0/deed.nl',
    'MIT': None,  # the link goes to the maker's own licence file, which holds the notice that has to stay
    'ODbL-1.0': 'https://opendatacommons.org/licenses/odbl/1-0/',
}
PERMISSION = 'toestemming'  # the maker said yes; "bewijs" then says when and how. Yes to the map only, not to a public repository: in the --extra list
NONE = 'geen'  # shared publicly without a licence: only through --extra, and the map says permission wasn't asked
VEHICLES = {'schets','fiets', 'auto', 'bus', 'trein', 'boot', 'vliegtuig', 'te voet'}  # schets: a rough line by the maker, so how they travelled isn't certain
NEEDED = ('id', 'titel', 'maker', 'website', 'bron', 'licentie', 'bewijs', 'gecontroleerd', 'jaar', 'sporen')
CELL = .05  # degrees; the hidden circle is centred on this grid, so its edge doesn't give the exact place away
HIDE_KM = 6  # more than the furthest corner of a cell, with room to spare
SIMPLE_M = 60


def km(a, b):
    p, q = math.radians(a[0]), math.radians(b[0])
    s = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 12742 * math.asin(min(1, math.sqrt(s)))


def check(j, extra=False):
    """Returns why a journey may not be published, or None."""
    missing = [k for k in NEEDED if not j.get(k)]
    if missing:
        return 'ontbreekt: ' + ', '.join(missing)
    if extra and j['licentie'] not in (NONE, PERMISSION) or not extra and j['licentie'] == NONE:
        return 'een reis zonder licentie hoort in een lijst voor --extra, een reis met een open licentie in bronnen.json'
    if not extra and j['licentie'] != PERMISSION and j['licentie'] not in LICENCES:
        return f"licentie {j['licentie']} laat hergebruik op deze kaart niet toe: vraag de maker om toestemming"
    for k in ('website', 'bron'):
        u = urlparse(j[k])
        if u.scheme not in ('http', 'https') or not u.netloc:
            return f'{k} is geen webadres'
    return None


def read_gpx(raw):
    """Returns [[(lat, lon, time or None), ...], ...], one list per track segment or route."""
    if re.search(rb'<!(DOCTYPE|ENTITY)', raw, re.I):
        raise ValueError('GPX met een DOCTYPE of ENTITY wordt geweigerd')
    # drop extensions: not needed, and some programs write prefixes there that they never declare
    raw = re.sub(rb'<extensions>.*?</extensions>', b'', raw, flags=re.S)
    name = lambda e: e.tag.rsplit('}', 1)[-1]
    out = []
    for e in ET.fromstring(raw).iter():
        if name(e) in ('trkseg', 'rte'):
            pts = []
            for p in e:
                if name(p) in ('trkpt', 'rtept'):
                    t = next((c.text for c in p if name(c) == 'time'), None)
                    pts.append((float(p.get('lat')), float(p.get('lon')), stamp(t)))
            out.append(pts)
    return out


def read_geojson(raw):
    out = []
    for f in json.loads(raw)['features']:
        g = f.get('geometry') or {}
        for line in {'LineString': lambda c: [c], 'MultiLineString': lambda c: c}.get(g.get('type'), lambda c: [])(g.get('coordinates')):
            out.append([(p[1], p[0], None) for p in line])
    return out


def read_kml(raw, group=None):
    if re.search(rb'<!(DOCTYPE|ENTITY)', raw, re.I):
        raise ValueError('KML met een DOCTYPE of ENTITY wordt geweigerd')
    name, out = lambda e: e.tag.rsplit('}', 1)[-1], []
    for mark in (e for e in ET.fromstring(raw).iter() if name(e) == 'Placemark'):
        if group and group != next((c.text for c in mark if name(c) == 'name'), None):
            continue
        for line in (e for e in mark.iter() if name(e) == 'LineString'):
            out.append([(float(p.split(',')[1]), float(p.split(',')[0]), None) for c in line if name(c) == 'coordinates' for p in (c.text or '').split()])
    return out


def read_html(raw, group):
    """Returns the lines of one group out of a web map: leaflet's addPolylines (saved from R), or a "tracks" list with a country."""
    text, out = raw.decode('utf-8', 'replace'), []
    for m in re.finditer(r'<script type="application/json"[^>]*>(.*?)</script>', text, re.S):
        for call in json.loads(m[1]).get('x', {}).get('calls', []):
            a = call['args']
            if call['method'] == 'addPolylines' and a[2] == group:
                stack = list(a[0])
                while stack:
                    q = stack.pop(0)
                    if isinstance(q, dict):
                        out.append([(y, x, None) for y, x in zip(q['lat'], q['lng'])])
                    else:
                        stack[:0] = q
    for m in re.finditer(r'"tracks":\s*(?=\[)', text):
        for t in json.JSONDecoder().raw_decode(text, m.end())[0]:
            if t['country'] == group:
                out.append([(p[1], p[0], None) for p in t['coords']])
    if not out:
        raise ValueError(f'geen lijnen in groep {group!r}')
    return out


def stamp(t):
    try:
        d = datetime.fromisoformat(t.strip().replace('Z', '+00:00'))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
    except (AttributeError, ValueError):
        return None


def read_fit(path):
    import fitdecode  # only needed for .fit files: pip install fitdecode
    pts, half = [], 180 / 2 ** 31
    with fitdecode.FitReader(str(path), check_crc=fitdecode.CrcCheck.DISABLED, error_handling=fitdecode.ErrorHandling.IGNORE) as r:
        frames = iter(r)
        while True:
            try:
                f = next(frames)
            except StopIteration:
                break
            except fitdecode.FitError as e:  # a recording that was cut off: keep what came before
                print(f'let op, {path.name} is beschadigd, {len(pts)} punten gelezen: {e}', file=sys.stderr)
                break
            if isinstance(f, fitdecode.FitDataMessage) and f.name == 'record':
                a, b = (f.get_value(k, fallback=None) for k in ('position_lat', 'position_long'))
                t = f.get_value('timestamp', fallback=None)
                if a is not None and b is not None:
                    pts.append((a * half, b * half, t.timestamp() if isinstance(t, datetime) else None))
    return [pts]


def clean(pts, gap):
    """Drops impossible points and splits where the recording stopped for more than gap km."""
    parts, cur = [], []
    for i, p in enumerate(pts):
        if not (-90 <= p[0] <= 90 and -180 <= p[1] <= 180) or (abs(p[0]) < 1e-6 and abs(p[1]) < 1e-6):
            continue
        if cur:
            d = km(cur[-1], p)
            if gap < 100 and d > 1 and i + 1 < len(pts) and km(cur[-1], pts[i + 1]) < d / 3 and km(p, pts[i + 1]) > d / 2:
                continue  # a single point far off the line
            if d > gap:
                parts.append(cur)
                cur = []
        cur.append(p)
    parts.append(cur)
    return [p for p in parts if len(p) > 1]


def read(job):
    path, vehicle, gap, group = job
    path = Path(path)
    kind = path.suffix.lower()
    segs = read_fit(path) if kind == '.fit' else read_html(path.read_bytes(), group) if kind == '.html' else read_kml(path.read_bytes(), group) if kind == '.kml' else (read_geojson if kind == '.geojson' else read_gpx)(path.read_bytes())
    return [(vehicle, p) for s in segs for p in clean(s, gap)]


def cell(p):
    return tuple((math.floor(v / CELL) + .5) * CELL for v in p[:2])


def hide(parts, places):
    """Cuts out everything near the given places, wherever the journey passes them."""
    centres, out = [cell(p) for p in places], []
    for vehicle, pts in parts:
        cur = []
        for p in pts:
            if any(km(p, c) < HIDE_KM for c in centres):
                if len(cur) > 1:
                    out.append((vehicle, cur))
                cur = []
            else:
                cur.append(p)
        if len(cur) > 1:
            out.append((vehicle, cur))
    # a long step between two points can still cross the hidden circle: split it there
    done = []
    for vehicle, pts in out:
        cur = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            if any(cross(a, b, c) < HIDE_KM for c in centres):
                if len(cur) > 1:
                    done.append((vehicle, cur))
                cur = []
            cur.append(b)
        if len(cur) > 1:
            done.append((vehicle, cur))
    return done


def cross(a, b, c):
    """Distance in km from c to the straight piece a-b."""
    k = math.cos(math.radians(c[0]))
    ax, ay, bx, by = (a[1] - c[1]) * k, a[0] - c[0], (b[1] - c[1]) * k, b[0] - c[0]
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0
    return math.hypot(ax + t * dx, ay + t * dy) * 111.2


def simplify(pts, metres=SIMPLE_M):
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        far, at = metres / 1000, None
        for i in range(a + 1, b):
            d = cross(pts[a], pts[b], pts[i])
            if d > far:
                far, at = d, i
        if at:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def join(parts):
    """Strings pieces of the same vehicle together when the next one starts where the last one stopped."""
    out = []
    for vehicle, pts in parts:
        if out and out[-1][0] == vehicle and km(out[-1][1][-1], pts[0]) < 1:
            out[-1][1].extend(pts)
        else:
            out.append((vehicle, list(pts)))
    return out


def encode(pts):
    s, y, x = [], 0, 0
    for p in pts:
        a, b = round(p[0] * 1e4), round(p[1] * 1e4)
        for v in (a - y, b - x):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32:
                s.append(chr((32 | v & 31) + 63))
                v >>= 5
            s.append(chr(v + 63))
        y, x = a, b
    return ''.join(s)


def fetch(j, raw):
    """Gets the listed files out of a git repository, at a fixed commit, downloads the ones with a url, or expects them in raw/reizen/<id>/."""
    if not re.fullmatch(r'[a-z0-9-]+', j['id']):
        sys.exit(f"ongeldige id: {j['id']}")
    base = raw / j['id']
    base.mkdir(parents=True, exist_ok=True)
    files = []
    for n, s in enumerate(j['sporen']):
        f = base / f"{n:03d}{Path(s['pad']).suffix.lower()}" if j.get('git') else base / s['pad']
        if s.get('vervoer') not in VEHICLES:
            sys.exit(f"{j['id']}: onbekend vervoer {s.get('vervoer')!r}")
        if not f.resolve().is_relative_to(base.resolve()):
            sys.exit(f"{j['id']}: pad buiten de map: {s['pad']}")
        files.append((f, s))
    if j.get('git') and not all(f.exists() for f, _ in files):
        if not j['git'].startswith('https://') or not re.fullmatch(r'[0-9a-f]{40}', j.get('commit', '')):
            sys.exit(f"{j['id']}: git vraagt een https-adres en een volledige commit")
        repo = base / 'repo.git'
        git = lambda *a: subprocess.run(['git', '--git-dir', str(repo), *a], check=True, capture_output=True).stdout
        if not repo.exists():
            subprocess.run(['git', 'init', '-q', '--bare', str(repo)], check=True)
        git('fetch', '-q', '--depth', '1', '--filter=blob:none', j['git'], j['commit'])
        git('config', 'remote.origin.url', j['git'])
        git('config', 'remote.origin.promisor', 'true')
        for f, s in files:
            f.write_bytes(git('show', f"{j['commit']}:{s['pad']}"))
    for f, s in files:
        if not f.exists() and s.get('url', '').startswith('https://'):
            with urlopen(s['url'], timeout=60) as q:
                f.write_bytes(q.read())
        if not f.exists():
            sys.exit(f"{j['id']}: zet het bestand in {f}")
    return [(str(f), s['vervoer'], s.get('gat_km', j.get('gat_km', 5)), s.get('groep')) for f, s in files]


def build(j, raw, pool):
    parts = [p for q in pool.map(read, fetch(j, raw), chunksize=4) for p in q]
    if j.get('op_tijd'):
        parts.sort(key=lambda p: p[1][0][2] or 0)
    if not parts:
        sys.exit(f"{j['id']}: geen bruikbare punten")
    first, last = parts[0][1][0], parts[-1][1][-1]
    ends = [] if j.get('heel') and j['licentie'] == PERMISSION else [first, last]  # heel: the ends are a border or a hotel, nobody's home
    kept = join(hide(parts, [*ends, *j.get('verberg', [])]))
    legs, dist = [], {}
    for vehicle, pts in kept:
        m = sum(km(a, b) for a, b in zip(pts, pts[1:])) * 1000
        if m < 500:
            continue
        dist[vehicle] = dist.get(vehicle, 0) + m
        legs.append([vehicle, round(m), encode(simplify(pts))])
    out = {k: j[k] for k in ('id', 'titel', 'maker', 'website', 'bron', 'licentie', 'jaar')}
    out |= {'licentieUrl': LICENCES.get(j['licentie']) or (j['bewijs'] if j['licentie'] == 'MIT' else None), 'km': round(dist.get('fiets', 0) / 1000), 'delen': legs}
    if j.get('voorbehoud'):  # the site says all rights reserved: the map says so too
        out['voorbehoud'] = True
    if not ends:
        out['heel'] = True
    return out, {k: round(v / 1000) for k, v in dist.items()}


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--bronnen', type=Path, default=ROOT / 'reizen/bronnen.json')
    a.add_argument('--raw', type=Path, default=ROOT / 'raw/reizen')
    a.add_argument('--out', type=Path, default=ROOT / 'site/reizen.json')
    a.add_argument('--controle', type=Path, metavar='LIJST', help='meet de reizen in LIJST en schrijf niets')
    a.add_argument('--extra', type=Path, metavar='LIJST', help='ook deze publiek gedeelde reizen zonder licentie')
    o = a.parse_args()
    js = json.loads((o.controle or o.bronnen).read_text())
    extra = json.loads(o.extra.read_text()) if o.extra else []
    if len({j['id'] for j in js + extra}) != len(js + extra):
        sys.exit('twee reizen hebben dezelfde id')
    if not o.controle:
        bad = [f"{j.get('id')}: {why}" for q, e in ((js, False), (extra, True)) for j in q if (why := check(j, e))]
        if bad:
            sys.exit('Niets geschreven.\n' + '\n'.join(bad))
    done = []
    with ProcessPoolExecutor() as pool:
        for j in js + extra:
            r, dist = build(j, o.raw, pool)
            done.append(r)
            print(f"{j['id']}: {dist} km, {len(r['delen'])} stukken, {len(json.dumps(r)) // 1024} kB")
    if not o.controle:
        o.out.write_text(json.dumps({'gemaakt': date.today().isoformat(), 'reizen': done}, ensure_ascii=False, separators=(',', ':')))
        print('geschreven:', o.out)


if __name__ == '__main__':
    main()
