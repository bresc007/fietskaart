"""Makes site/bronnen.json and site/verhalen.json, the lists behind the tab "Blog" (site/blog.html): every source link we know, from
mooi/routes.json (routes and open data), officieel/bronnen.json (official routes on the map) and pipeline/boten.json (boats). pipeline/mooi.py runs this too.
Run it by hand after a change in boten.json. The journeys are not in here: the page reads reizen.json itself.
  python3 pipeline/bronnen.py
"""
import argparse, json, os
from urllib.parse import urlparse
REGIO = dict(x.split('=') for x in '''US-AK=Alaska|US-AL=Alabama|US-AR=Arkansas|US-AZ=Arizona|US-CA=Californië|US-CO=Colorado|US-CT=Connecticut|US-DC=Washington D.C.|US-DE=Delaware|US-FL=Florida|US-GA=Georgia|US-HI=Hawaï|US-IA=Iowa|US-ID=Idaho|US-IL=Illinois|US-IN=Indiana|US-KS=Kansas|US-KY=Kentucky|US-LA=Louisiana|US-MA=Massachusetts|US-MD=Maryland|US-ME=Maine|US-MI=Michigan|US-MN=Minnesota|US-MO=Missouri|US-MS=Mississippi|US-MT=Montana|US-NC=North Carolina|US-ND=North Dakota|US-NE=Nebraska|US-NH=New Hampshire|US-NJ=New Jersey|US-NM=New Mexico|US-NV=Nevada|US-NY=New York|US-OH=Ohio|US-OK=Oklahoma|US-OR=Oregon|US-PA=Pennsylvania|US-PR=Puerto Rico|US-RI=Rhode Island|US-SC=South Carolina|US-SD=South Dakota|US-TN=Tennessee|US-TX=Texas|US-UT=Utah|US-VA=Virginia|US-VT=Vermont|US-WA=Washington|US-WI=Wisconsin|US-WV=West Virginia|US-WY=Wyoming|CA-AB=Alberta|CA-BC=Brits-Columbia|CA-MB=Manitoba|CA-NB=New Brunswick|CA-NL=Newfoundland en Labrador|CA-NS=Nova Scotia|CA-NT=Northwest Territories|CA-NU=Nunavut|CA-ON=Ontario|CA-PE=Prins Edwardeiland|CA-QC=Quebec|CA-SK=Saskatchewan|CA-YT=Yukon|AU-ACT=Canberra|AU-NSW=New South Wales|AU-NT=Northern Territory|AU-QLD=Queensland|AU-SA=South Australia|AU-TAS=Tasmanië|AU-VIC=Victoria|AU-WA=West-Australië|GB-ENG=Engeland|GB-NIR=Noord-Ierland|GB-SCT=Schotland|GB-WLS=Wales|RU-AL=Republiek Altaj|RU-ALT=Kraj Altaj|RU-BA=Basjkirostan|RU-BU=Boerjatië|RU-IRK=Irkoetsk|RU-KAM=Kamtsjatka|RU-KDA=Krasnodar|RU-KGD=Kaliningrad|RU-KR=Karelië|RU-LEN=Leningrad|RU-MOS=Moskou|RU-SAM=Samara|RU-SPE=Sint-Petersburg|RU-SVE=Sverdlovsk'''.split('|'))

# Sites that are a blog or a magazine, by host name. They get their own category; add a line for a new one.
BLOGS = dict(x.split('=') for x in '''backpackadventures.org=Backpack Adventures|bike-magazin.de=BIKE Magazin|bikehikesafari.com=Bike Hike Safari|bikepacking.com=Bikepacking.com|bikeportland.org=BikePortland|bikeridingtales.squarespace.com=Bike Riding Tales|blog.komoot.de=Komoot-blog (Duits)|blog.komoot.fr=Komoot-blog (Frans)|blog.komoot.nl=Komoot-blog (Nederlands)|cyclingabout.com=CyclingAbout|roadtoframe.com=Road to Frame|cyclingmagazine.ca=Canadian Cycling Magazine|cycleblaze.com=CycleBlaze|cyclingnews.com=Cyclingnews|cyclingweekly.com=Cycling Weekly|cycloscope.net=Cycloscope|davestravelpages.com=Dave\'s Travel Pages|explorersweb.com=ExplorersWeb|freewheelingfrance.com=Freewheeling France|georgethecyclist.blogspot.com=George the Cyclist|halfwayanywhere.com=Halfway Anywhere|jessieonajourney.com=Jessie on a Journey|journalofnomads.com=Journal of Nomads|kamranonbike.com=Kamran On Bike|koreabybike.com=Korea by Bike|madornomad.com=Mad or Nomad|matadornetwork.com=Matador Network|momentummag.com=Momentum Mag|montanus.squarespace.com=Montanus|outdoor-magazin.com=outdoor Magazin|planetdoug.life=Planet Doug|ratanddragon.com=Rat and Dragon|ridethisbike.com=Ride This Bike|road.cc=road.cc|the-bikepacker.blogspot.com=The Bikepacker|theradavist.com=The Radavist|tomsbiketrip.com=Tom\'s Bike Trip|travellingtwo.com=TravellingTwo|treelinereview.com=Treeline Review|truckertravels.wordpress.com=Trucker Travels|wanderlusters.com=Wanderlusters|whirled-away.com=Whirled Away'''.split('|'))

def host(u): return urlparse(u).netloc.lower().removeprefix('www.')

def collect(lands, boats, dead=(), official=()):  # dead: links that answered 404 or 410 (mooi/dode-links.json), left out of the list
    routes, data, blogs = [], {}, {}
    def blog(u, about, land=None):
        if host(u) in BLOGS:
            about = {'over': about, **({'land': land} if land else {})}
            seen = blogs.setdefault(host(u), {}).setdefault(u, [])
            if about not in seen: seen.append(about)
    for e in lands:
        for r in e['routes']:
            links = []
            for u in [r.get('website'), *(r.get('bronnen') or []), r.get('gpx')]:  # the route's own site first
                if u and u.startswith(('https://', 'http://')) and u not in links and u not in dead: links.append(u)
            q = {'land': e['land'], 'naam': r['naam'], 'links': links}
            if e['regio']: q['regio'] = REGIO[e['regio']]
            if r.get('km'): q['km'] = r['km']
            if r.get('osm'): q['osm'] = r['osm'][0]
            routes.append(q)
            for u in links: blog(u, r['naam'], e['land'])
        for o in e['open_data']:  # one national dataset can stand with several states
            if o['url'].startswith(('https://', 'http://')) and o['url'] not in dead: data.setdefault(o['url'], {'land': e['land'], 'naam': o['naam'], 'url': o['url'], **({'licentie': o['licentie']} if o.get('licentie') else {})})
    for b in boats: blog(b['bron'], f"Boot {b['van']} - {b['naar']}")
    return {'routes': routes, 'data': list(data.values()),
            'officieel': [{'land': b['land'], 'naam': b['naam'], 'uitgever': b['uitgever'], 'url': b['bron'], 'licentie': b['licentie'], 'licentieUrl': b['licentie_url'], 'vermelding': b['vermelding'].format(dag=b['opgehaald'])} for b in official if not b.get('uit')],
            'boten': [{k: b[k] for k in ('van', 'naar', 'door', 'fiets', 'bron', 'nagekeken')} for b in boats],
            'blogs': [{'naam': BLOGS[h], 'site': h, 'stukken': [{'url': u, 'over': o} for u, o in p.items()]} for h, p in sorted(blogs.items(), key=lambda x: BLOGS[x[0]].lower())]}

def write(out='site/bronnen.json'):
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    d = collect(json.load(open(os.path.join(root, 'mooi/routes.json'))), json.load(open(os.path.join(root, 'pipeline/boten.json'))), json.load(open(os.path.join(root, 'mooi/dode-links.json'))), json.load(open(os.path.join(root, 'officieel/bronnen.json'))))
    with open(out, 'w') as h: json.dump(d, h, ensure_ascii=False, separators=(',', ':'))
    print(out, {k: len(v) for k, v in d.items()})
    # Stories, clubs and websites per country (mooi/verhalen.json) go to their own file, so the tab opens before they are in. The ridden roads are for us, not for the page.
    stories = [{k: v for k, v in s.items() if k != 'wegen'} for s in json.load(open(os.path.join(root, 'mooi/verhalen.json')))]
    out = os.path.join(os.path.dirname(out), 'verhalen.json')
    with open(out, 'w') as h: json.dump(stories, h, ensure_ascii=False, separators=(',', ':'))
    print(out, len(stories), 'stories')

if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--out', default='site/bronnen.json'); write(p.parse_args().out)
