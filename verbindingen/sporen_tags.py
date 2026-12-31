"""Reads metadata.xml from the OpenStreetMap GPS archive and writes one byte per track number: 1 tagged as cycling, 2 tagged as car, train, bus or on foot, 0 unknown.
  xz -dc gpx-planet-2013-04-09.tar.xz | python3 verbindingen/sporen_tags.py tags.bin"""
import sys, re, tarfile
FIETS = re.compile(r'\b(bike|biking|bicycle|cycling|cycle|fahrrad|rad|radtour|velo|vélo|fiets|fietsen|fietstocht|mtb|bici|rower|kolo|cykel|cykling)\b', re.I)
ANDER = re.compile(r'\b(car|auto|driving|voiture|bus|train|tram|bahn|zug|motorway|autobahn|coche|motorbike|motorcycle|motorrad|walk|walking|foot|hike|hiking|wandern|wandeling|running|ski|boat|flight|plane)\b', re.I)
if __name__ == '__main__':
    t = bytearray(3000000)
    T = tarfile.open(fileobj=sys.stdin.buffer, mode="r|")
    for m in T:
        if not m.name.endswith('metadata.xml'): break
        for g in re.finditer(r'filename="[^"]*?(\d+)\.gpx"(?:/>|>(.*?)</gpxFile>)', T.extractfile(m).read().decode('utf8', 'replace'), re.S):
            s = ' '.join(re.findall('<tag>(.*?)</tag>', g[2] or '')); a, b = bool(FIETS.search(s)), bool(ANDER.search(s))
            if a != b: t[int(g[1])] = 1 if a else 2
    open(sys.argv[1], 'wb').write(t); print(t.count(1), 'cycling,', t.count(2), 'other')
