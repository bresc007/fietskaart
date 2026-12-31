"""Makes site/mooi.json, the layer "Mooie routes per land": the hand-picked routes of mooi/routes.json with
their line from OpenStreetMap. Needs lines.json from pipeline/fetch_named.py.
  python3 pipeline/mooi.py --lines raw/lines.json
"""
import argparse, json, os
import bronnen
from bronnen import REGIO
p = argparse.ArgumentParser(); p.add_argument('--lines', default='raw/lines.json'); p.add_argument('--out', default='site/mooi.json'); a = p.parse_args()

def encode(line):  # the polyline of net.json: latitude and longitude in steps of 1e-4 degrees
    o, py, px = [], 0, 0
    for x, y in line:
        x, y = round(x * 1e4), round(y * 1e4)
        for v in (y - py, x - px):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32: o.append(chr((32 | v & 31) + 63)); v >>= 5
            o.append(chr(v + 63))
        py, px = y, x
    return ''.join(o)

lines, used, routes = json.load(open(a.lines)), {}, []
own = json.load(open('mooi/lijnen.json'))  # tours without signposts: a line of our own over ordinary roads, by land|naam
for e in json.load(open('mooi/routes.json')):
    for r in e['routes']:
        have = [str(i) for i in r['osm'] if str(i) in lines]; long = sum(lines[i]['km'] for i in have)
        q = {k: r[k] for k in ('naam', 'naam_lokaal', 'km', 'soort', 'ondergrond', 'van_naar', 'waarom', 'let_op', 'website', 'gpx', 'reisadvies') if r.get(k) and r[k] != 'ok'}
        if r.get('gezien') != 'pagina gelezen': q['ongelezen'] = 1  # the text rests on a search result; the page says so
        q['land'] = e['land']; q['web'] = q.pop('website', None) or next(iter(r.get('bronnen') or []), None)
        if e['regio']: q['regio'] = REGIO[e['regio']]
        if have:
            q['osm'] = [int(i) for i in have]
            if r.get('km') and long < .7 * r['km']: q['deel'] = 1  # only part of the route is in OpenStreetMap
            for i in have: used[i] = [encode(l) for l in lines[i]['lines']]
        elif r.get('lijn'):
            q['lijn'] = e['land'] + '|' + r['naam']; used[q['lijn']] = own[q['lijn']]
        routes.append(q)
with open(a.out, 'w') as h: json.dump({'routes': routes, 'lijnen': used}, h, ensure_ascii=False, separators=(',', ':'))
print(len(routes), 'routes,', sum('osm' in r or 'lijn' in r for r in routes), 'with a line,', len({r['land'] for r in routes}), 'countries')
bronnen.write(os.path.join(os.path.dirname(a.out), 'bronnen.json'))  # the tab "Blog" lists the same routes, so both files are made together
