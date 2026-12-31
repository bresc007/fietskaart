"""Turns the chosen connections (kies.py) into verbindingen/lijnen.json, which pipeline/build.mjs reads.
  WERK=/tmp/werk python3 verbindingen/exporteer.py [--batch 150]
Connections that are already in the file stay as they are, unless --opnieuw is given."""
import argparse, datetime, json, os, numpy as np, shapely
from shapely import STRtree
HIER = os.path.dirname(os.path.abspath(__file__)); WERK = os.environ.get('WERK', '/tmp/werk')

# No connections of our own where the travel advice is negative (as on 31 December 2026; look again now and then).
AFGERADEN = {'Afghanistan', 'Belarus', 'Burkina Faso', 'Central African Rep.', 'Chad', 'Eritrea', 'Ethiopia', 'Haiti', 'Iran', 'Iraq', 'Libya', 'Mali', 'Niger', 'North Korea', 'Palestine', 'Russia', 'S. Sudan', 'Somalia', 'Somaliland', 'Sudan', 'Syria', 'Ukraine', 'Venezuela', 'Yemen'}
druk = lambda g: sum(g['cls'].get(c, 0) for c in ('secondary', 'primary', 'trunk')) / (sum(g['cls'].values()) or 1)

def twijfel(g):
    """Quiet and beautiful, only a sign of cyclists is missing. Left out, unless --zonder-bewijs gives a longest length in km."""
    d, km = g['delen'], g['km']
    return km > 3 and d['fietsers'] < .15 and d['rust'] >= .7 and d['uitzicht'] >= .45 and druk(g) <= .25 and g['score'] >= 56 and (km <= 10 or d['omweg'] >= .15) and not g['cls'].get('ferry', 0) > 15000

def goed(g):
    """Short links only have to be quiet; a longer one must also be beautiful and known to cyclists."""
    d, km = g['delen'], g['km']
    if d['rust'] < .55 or druk(g) > .35 or g['cls'].get('ferry', 0) > 15000: return False
    if km <= 3: return g['score'] >= 52
    return g['score'] >= 60 and d['uitzicht'] >= .35 and d['fietsers'] >= .15 and (km <= 10 or d['omweg'] >= .15)

def waarom(g):
    """Why this road, in Dutch, from the measured shares of its length."""
    k = g['cls']; tot = sum(k.values()) or 1; pad = sum(k.get(c, 0) for c in ('cycleway', 'path', 'track', 'footway', 'pedestrian')) / tot; busy = druk(g); z = []
    z.append('Grotendeels over paden zonder autoverkeer' if pad >= .6 else 'Over rustige wegen' if busy < .1 else f'Vooral over rustige wegen, met {max(5, round(20 * busy) * 5)}% iets drukkere weg')
    zicht = [w for v, w in ((g['water'], 'langs water'), (g['nat'], 'door bos en natuur'), (g['prot'] if g['nat'] < .3 else 0, 'door een park of beschermd gebied'), (g['relief'], 'met zicht op heuvels of bergen'), (g['vine'] if g['nat'] < .3 else 0, 'tussen velden')) if v >= .3]
    if k.get('ferry', 0) > .6 * tot: z, zicht = ['Vooral een overtocht met een veerboot'], []
    if zicht: z[0] += ', ' + ' en '.join(zicht[:2])
    if g['route'] >= .15: z.append(f"{round(20 * g['route']) * 5}% ligt op een bewegwijzerde fietsroute")
    if g['ridden'] >= .15: z.append('Wereldfietsers op deze kaart reden hier ook')
    if g.get('des', 0) >= .3: z.append(f"{round(20 * g['des']) * 5}% is weg die officieel voor fietsers bedoeld is")
    if g['gps'] and g['gps'][0] >= .15: z.append(f"Openbare gps-sporen met fietssnelheid op {min(100, round(20 * g['gps'][0]) * 5)}%")
    if k.get('ferry'): z.append(f"Met een veerboot over {max(.1, round(k['ferry'] / 1000, 1)):.1f} km".replace('.', ',') + ': kijk na of ze vaart en of je fiets mee mag')
    if g['km'] > 3 and g['delen']['fietsers'] < .15: z.append('We vonden nog geen teken dat fietsers hier al rijden')
    if g['up'] >= 150: z.append(f"{round(g['up'], -1)} hoogtemeters")
    return '. '.join(z) + '.'

def main():
    p = argparse.ArgumentParser(); p.add_argument('--batch', type=int, default=150); p.add_argument('--opnieuw', action='store_true'); p.add_argument('--keuze', default='keuze.json'); p.add_argument('--zonder-bewijs', type=float, default=0); a = p.parse_args(); f = os.path.join(HIER, 'lijnen.json')
    oud = json.load(open(f)) if os.path.exists(f) and not a.opnieuw else []; ids = {v['id'] for v in oud}; weg = set(json.load(open(os.path.join(HIER, 'afgekeurd.json')))) if os.path.exists(os.path.join(HIER, 'afgekeurd.json')) else set()
    atlas = json.load(open(os.path.join(WERK, 'landen.json'))); vorm = [shapely.from_geojson(json.dumps(x['geometry'])) for x in atlas]; boom = STRtree(vorm)
    def land(lon, lat): i = boom.nearest(shapely.Point(lon, lat)); return atlas[i]['naam']
    nieuw = []; dubbel = 0; vak = lambda x, y: (round(y * 1000), round(x * 1000 * np.cos(np.radians(round(y))))); bezet = set() # squares of about 110 m where a connection already lies
    def punten(l): # a point about every 50 m
        for (x0, y0), (x1, y1) in zip(l, l[1:]):
            n = int(111320 * np.hypot((x1 - x0) * np.cos(np.radians(y0)), y1 - y0) // 50) + 1
            for t in range(n): yield x0 + (x1 - x0) * t / n, y0 + (y1 - y0) * t / n
    for v in oud: bezet |= {vak(*p) for p in punten([(x, y) for y, x in v['lijn']])}
    for g in json.load(open(os.path.join(WERK, a.keuze))):
        if g['id'] in ids or g['id'] in weg or not (goed(g) or twijfel(g) and g['km'] <= a.zonder_bewijs): continue
        l = land(*g['line'][len(g['line']) // 2])
        if {l, *(land(*g['line'][int(len(g['line']) * t)]) for t in (0, .25, .75, .999))} & AFGERADEN: continue
        q = [vak(*p) for p in punten(g['line'])]
        if np.mean([c in bezet for c in q]) > .6: dubbel += 1; continue # another gap already took this road
        bezet |= set(q)
        k = np.cos(np.radians(g['line'][0][1])); s = shapely.simplify(shapely.LineString([(x * k, y) for x, y in g['line']]), 12 / 111320)
        nieuw.append({'id': g['id'], 'van': g['van'] or 'onderweg', 'naar': g['naar'] or 'onderweg', 'land': l, **({'regio': 1} if g.get('regio') else {}), 'km': g['km'], 'sprong': round(g['sprong'] / 1000, 1), 'score': round(g['score']), 'delen': g['delen'], 'waarom': waarom(g), 'gelegd': datetime.date.today().isoformat(), 'lijn': [[round(y, 5), round(x / k, 5)] for x, y in s.coords]})
        if len(nieuw) >= a.batch: break
    json.dump(oud + nieuw, open(f + '.tmp', 'w'), ensure_ascii=False, separators=(',', ':')); t = open(f + '.tmp').read().replace('},{"id"', '},\n{"id"'); open(f, 'w').write(t + '\n'); os.remove(f + '.tmp')
    print(dubbel, 'left out as double,', len(nieuw), 'new,', len(oud) + len(nieuw), 'in all,', round(sum(v['km'] for v in nieuw)), 'km new;', round(os.path.getsize(f) / 1e6, 2), 'MB')

if __name__ == '__main__': main()
