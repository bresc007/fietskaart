"""Checks the journey import on made-up tracks: licences, privacy, gaps, vehicles and the polyline."""
import json, subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent / 'pipeline'))
import reizen as z

J = dict(id='proef', titel='t', maker='m', website='https://a.be', bron='https://b.be', licentie='CC0-1.0', bewijs='b', gecontroleerd='2026-12-30', jaar=2020, sporen=[{'pad': 'a.gpx', 'vervoer': 'fiets'}, {'pad': 'b.gpx', 'vervoer': 'trein'}])
gpx = lambda pts: '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>' + ''.join(f'<trkpt lat="{a}" lon="{b}"><extensions><x:y/></extensions></trkpt>' for a, b in pts) + '</trkseg></trk></gpx>'
assert z.check(J) is None and z.check({**J, 'licentie': 'toestemming'}) is None
assert z.check({**J, 'licentie': 'geen'}, True) is None and z.check({**J, 'licentie': 'toestemming'}, True) is None and z.check(J, True) and z.check({**J, 'licentie': 'CC-BY-NC-4.0'}, True)
assert z.read_geojson(b'{"features":[{"geometry":{"type":"LineString","coordinates":[[4,50],[5,51]]}},{"geometry":null}]}') == [[(50, 4, None), (51, 5, None)]]
kml = b'<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>A</name><Point><coordinates>1,2</coordinates></Point></Placemark><Placemark><name>B</name><LineString><coordinates> 4,50,0 5,51,0 </coordinates></LineString></Placemark></kml>'
assert z.read_kml(kml) == z.read_kml(kml, 'B') == [[(50, 4, None), (51, 5, None)]] and z.read_kml(kml, 'A') == []
web = b'<script type="application/json" data-for="m">{"x":{"calls":[{"method":"addPolylines","args":[[[[{"lng":[4,5],"lat":[50,51]}]]],null,"Bus"]},{"method":"addPolylines","args":[[[[{"lng":[6,7],"lat":[52,53]}]]],null,"Biking"]}]}}</script>'
assert z.read_html(web, 'Biking') == [[(52, 6, None), (53, 7, None)]]
assert z.read_html(b'<script>const D={"tracks":[{"country":"KZ","coords":[[70,50],[71,51]]},{"country":"UZ","coords":[[60,40],[61,41]]}],"a":1}</script>', 'KZ') == [[(50, 70, None), (51, 71, None)]]
for bad in ({'licentie': 'CC-BY-NC-ND-4.0'}, {'licentie': 'geen'}, {'bewijs': ''}, {'website': 'javascript:alert(1)'}):
    assert z.check({**J, **bad}), bad
for evil in (b'<!DOCTYPE a><gpx/>', b'<!ENTITY a "b"><gpx/>'):
    try: z.read_gpx(evil)
    except ValueError: pass
    else: raise AssertionError(evil)
home, friend = (50.01, 4.01), (50.5, 4.01)
bike = [(50.01 + i * .005, 4.01) for i in range(201)]  # 111 km north from home, passing a friend
bike[150] = (10, 10)  # one impossible point
train = [(51.01, 4.01 + i * .05) for i in range(21)] + [(51.01, 8), (51.01, 8.3), (51.01, 8.5)]  # with a gap of 210 km
with tempfile.TemporaryDirectory() as t:
    t = Path(t); (t / 'raw/proef').mkdir(parents=True)
    for n, p in (('a', bike), ('b', train)): (t / f'raw/proef/{n}.gpx').write_text(gpx(p))
    def run(j):
        (t / 'l.json').write_text(json.dumps([j]))
        return subprocess.run([sys.executable, z.__file__, '--bronnen', t / 'l.json', '--raw', t / 'raw', '--out', t / 'o.json'], capture_output=True, text=True)
    r = run({**J, 'gat_km': 40, 'verberg': [friend]}); assert r.returncode == 0, r.stderr
    got = json.loads((t / 'o.json').read_text())['reizen'][0]
    for licence, whole in (('toestemming', True), ('CC0-1.0', False)):  # the ends only stay when the maker agreed
        r = run({**J, 'gat_km': 40, 'heel': True, 'licentie': licence}); assert r.returncode == 0, r.stderr
        q = json.loads((t / 'o.json').read_text())['reizen'][0]; assert q.get('heel', False) is whole and q['licentieUrl'] == (None if whole else z.LICENCES[licence]) and (q['km'] >= 110) is whole, q['km']
    (t / 'o.json').unlink(); r = run({**J, 'licentie': 'CC-BY-NC-4.0'}); assert r.returncode and 'toestemming' in r.stderr and not (t / 'o.json').exists()

def decode(s):
    out, i, y, x = [], 0, 0, 0
    def n():
        nonlocal i
        r = k = 0
        while True:
            b = ord(s[i]) - 63; i += 1; r |= (b & 31) << k; k += 5
            if b < 32: return ~(r >> 1) if r & 1 else r >> 1
    while i < len(s): y += n(); x += n(); out.append((y / 1e4, x / 1e4))
    return out
legs = [(v, m, decode(p)) for v, m, p in got['delen']]
assert [v for v, *_ in legs] == ['fiets', 'fiets', 'trein', 'trein'], legs
for place in (home, friend, (51.01, 8.5)):  # nothing left near these, also not between two points
    for *_, p in legs: assert all(z.cross(a, b, place) > 2 for a, b in zip(p, p[1:])), place
assert 82 < got['km'] < 111 and all(50 <= a <= 51.02 for *_, p in legs for a, _ in p)
assert 'licentieUrl' in got and 'verberg' not in json.dumps(got) and '50.5,' not in json.dumps(got)
print('reizen ok')
