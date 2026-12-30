# Fietskaart

Kies een punt op een bewegwijzerde fietsroute in Europa (EuroVelo, LF, nationale routes) en zie hoe ver je raakt, in hoeveel tijd en waar je overnacht.

> **Status:** eerste versie. De kaart is tot nu toe alleen getest met een verzonnen netwerk, nog niet met echte routes.

## Opbouwen

    npm install
    pip install osmium
    python3 pipeline/fetch_geofabrik.py --mode bike --out raw     # ongeveer 33 GB aan downloads, land per land
    node --max-old-space-size=12000 pipeline/build.mjs --mode bike --in raw --out site
    node test.cjs

`pipeline/fetch.mjs` haalt dezelfde routes via Overpass. Dat is handig voor een klein gebied (`--bbox`), niet voor commercieel gebruik of heel Europa.
`--regional` neemt ook regionale routes mee. `--mode hike` doet hetzelfde voor GR-routes en andere wandelroutes (nog niet uitgeprobeerd).

## Teken je rit (proef in de Vlaamse Ardennen)

`site/teken.html` is een tweede tab: kies een vertrekpunt en een afstand, teken een hoogteprofiel en krijg de drie ritten over het knooppuntennetwerk die er het best op lijken.

    pip install numpy pillow
    python3 pipeline/relief.py && node pipeline/plaatsen.mjs   # netwerk, hoogtes en reliëfkaart
    node test-match.cjs                                        # tekent bestaande ritten en zoekt ze terug
    node shot-teken.cjs /tmp                                   # schermafdrukken, vraagt Playwright

De zoekmethode staat in `site/match.js`. Een ander gebied kan met `--bbox zuid,west,noord,oost`; de hoogtes komen uit [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). De bestanden `site/teken-wegen.json` en `site/teken-punten.json` bevatten OpenStreetMap-data en vallen onder de ODbL.

Grenzen: hoogtes zijn afgevlakt over zo'n 20 meter, dus korte steile stukken en bruggen kloppen niet precies. De zoekmethode bekijkt niet elke mogelijke rit. Kasseien en verkeer tellen niet mee.

## Bestanden

- `pipeline/`: routes ophalen en omzetten naar een netwerk (`net.json`, `routes.json`, `places.json`, `land.json`, `meta.json`)
- `site/engine.js`: bereikberekening, zonder scherm, getest door `test.cjs`
- `site/app.js`, `site/index.html`: de kaart

## Grenzen van deze POC

- Afstand telt alleen langs de routes zelf. Gaten tot 500 m worden overbrugd, grotere gaten breken een route.
- Tijd is afstand gedeeld door snelheid: geen hoogtemeters, pauzes of vaartijden.
- Eenrichtingsstukken worden in beide richtingen gebruikt.

## Roadmap

- Hoogteprofiel per route
- Zelf een hoogteprofiel en een afstand of tijd tekenen, en de passende route zoeken
- GR-routes

## Licentie

De code valt onder de [GNU AGPL, versie 3](LICENSE). Je mag ze gratis gebruiken, ook commercieel, onder één belangrijke voorwaarde: wie een aangepaste versie verspreidt of als website aanbiedt, maakt de broncode daarvan ook beschikbaar onder de AGPL. De copyrightvermelding in [NOTICE](NOTICE) blijft staan.

Wil je de code gebruiken zonder je eigen code open te zetten? Dan is een aparte betaalde licentie mogelijk. Vraag ernaar via een [issue](https://github.com/bresc007/fietskaart/issues).

De gegevensbestanden die de pipeline maakt (`net.json`, `routes.json`, `places.json`) vallen daar niet onder. Routes: © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/). Plaatsen: GeoNames, CC BY. Landsgrenzen: Natural Earth, publiek domein.
