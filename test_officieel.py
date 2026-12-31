"""Checks the cutting of official routes on made-up lines: what lies along a known route goes, the rest stays; the list is complete."""
import json, sys
from pathlib import Path
import numpy as np
root = Path(__file__).parent; sys.path.insert(0, str(root / 'pipeline'))
import officieel as z

line = lambda y0, x0, y1, x1, n=200: np.c_[np.linspace(y0, y1, n), np.linspace(x0, x1, n)]
km = lambda p: z.dense(p)[2].sum() / 1000
def known(*lines): return z.Known(np.unique(np.concatenate([z.key(*z.cells(*z.dense(l)[:2])) for l in lines])))
road = line(51, 3, 51, 3.2)                                                      # about 14 km
assert z.new_parts(road + [.0004, 0], known(road)) == []                          # 45 m beside it: the same road
assert abs(km(np.vstack(z.new_parts(road + [.01, 0], known(road)))) - km(road)) < .1   # 1.1 km beside it: new
half = z.new_parts(line(51, 3, 51, 3.4, 400), known(road)); assert len(half) == 1 and abs(km(half[0]) - 14) < .5
cross = z.new_parts(line(50.95, 3.1, 51.05, 3.1), known(road)); assert len(cross) == 1  # a crossing does not cut the line in two
k = known(road); k.add(*z.dense(road + [.01, 0])[:2]); assert z.new_parts(road + [.01, 0], k) == []   # not twice within one run
assert len(z.joined([road[:100], road[99:]])) == 1
B = json.load(open(root / 'officieel/bronnen.json')); assert len({b['id'] for b in B}) == len(B)
for b in B:
    assert b['bron'].startswith('https://') and b['net'] in ('hoofd', 'streek', 'gepland', 'ruig') and '{dag}' in b['vermelding'], b['id']
    assert b.get('uit') or b['licentie_url'].startswith('https://'), b['id'] + ' has no licence link'
print('officieel ok')
