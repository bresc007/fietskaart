"""Makes site/mooi.json, the layer "Mooie routes per land": the hand-picked routes of mooi/routes.json with
their line from OpenStreetMap. Needs lines.json from pipeline/fetch_named.py.
  python3 pipeline/mooi.py --lines raw/lines.json
"""
import argparse, json
p = argparse.ArgumentParser(); p.add_argument('--lines', default='raw/lines.json'); p.add_argument('--out', default='site/mooi.json'); a = p.parse_args()
REGIO = dict(x.split('=') for x in '''US-AK=Alaska|US-AL=Alabama|US-AR=Arkansas|US-AZ=Arizona|US-CA=Californië|US-CO=Colorado|US-CT=Connecticut|US-DC=Washington D.C.|US-DE=Delaware|US-FL=Florida|US-GA=Georgia|US-HI=Hawaï|US-IA=Iowa|US-ID=Idaho|US-IL=Illinois|US-IN=Indiana|US-KS=Kansas|US-KY=Kentucky|US-LA=Louisiana|US-MA=Massachusetts|US-MD=Maryland|US-ME=Maine|US-MI=Michigan|US-MN=Minnesota|US-MO=Missouri|US-MS=Mississippi|US-MT=Montana|US-NC=North Carolina|US-ND=North Dakota|US-NE=Nebraska|US-NH=New Hampshire|US-NJ=New Jersey|US-NM=New Mexico|US-NV=Nevada|US-NY=New York|US-OH=Ohio|US-OK=Oklahoma|US-OR=Oregon|US-PA=Pennsylvania|US-PR=Puerto Rico|US-RI=Rhode Island|US-SC=South Carolina|US-SD=South Dakota|US-TN=Tennessee|US-TX=Texas|US-UT=Utah|US-VA=Virginia|US-VT=Vermont|US-WA=Washington|US-WI=Wisconsin|US-WV=West Virginia|US-WY=Wyoming|CA-AB=Alberta|CA-BC=Brits-Columbia|CA-MB=Manitoba|CA-NB=New Brunswick|CA-NL=Newfoundland en Labrador|CA-NS=Nova Scotia|CA-NT=Northwest Territories|CA-NU=Nunavut|CA-ON=Ontario|CA-PE=Prins Edwardeiland|CA-QC=Quebec|CA-SK=Saskatchewan|CA-YT=Yukon|AU-ACT=Canberra|AU-NSW=New South Wales|AU-NT=Northern Territory|AU-QLD=Queensland|AU-SA=South Australia|AU-TAS=Tasmanië|AU-VIC=Victoria|AU-WA=West-Australië|GB-ENG=Engeland|GB-NIR=Noord-Ierland|GB-SCT=Schotland|GB-WLS=Wales|RU-AL=Republiek Altaj|RU-ALT=Kraj Altaj|RU-BA=Basjkirostan|RU-BU=Boerjatië|RU-IRK=Irkoetsk|RU-KAM=Kamtsjatka|RU-KDA=Krasnodar|RU-KGD=Kaliningrad|RU-KR=Karelië|RU-LEN=Leningrad|RU-MOS=Moskou|RU-SAM=Samara|RU-SPE=Sint-Petersburg|RU-SVE=Sverdlovsk'''.split('|'))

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
for e in json.load(open('mooi/routes.json')):
    for r in e['routes']:
        have = [str(i) for i in r['osm'] if str(i) in lines]; long = sum(lines[i]['km'] for i in have)
        q = {k: r[k] for k in ('naam', 'naam_lokaal', 'km', 'soort', 'ondergrond', 'van_naar', 'waarom', 'let_op', 'website', 'gpx') if r.get(k)}
        q['land'] = e['land']; q['web'] = q.pop('website', None) or next(iter(r.get('bronnen') or []), None)
        if e['regio']: q['regio'] = REGIO[e['regio']]
        if have:
            q['osm'] = [int(i) for i in have]
            if r.get('km') and long < .7 * r['km']: q['deel'] = 1  # only part of the route is in OpenStreetMap
            for i in have: used[i] = [encode(l) for l in lines[i]['lines']]
        routes.append(q)
with open(a.out, 'w') as h: json.dump({'routes': routes, 'lijnen': used}, h, ensure_ascii=False, separators=(',', ':'))
print(len(routes), 'routes,', sum('osm' in r for r in routes), 'with a line,', len({r['land'] for r in routes}), 'countries')
