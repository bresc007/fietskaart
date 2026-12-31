# Fietskaart

Kies een punt op een bewegwijzerde fietsroute (EuroVelo, LF en nationale routes wereldwijd) en zie hoe ver je raakt, in hoeveel tijd en waar je overnacht.

> **Status:** eerste versie, met echte routes uit OpenStreetMap.

Dit is een open project van Dinsdag XYZ, Brecht Soenen. Feedback en ideeën zijn welkom, via de knop Feedback op de kaart of als [issue](https://github.com/bresc007/fietskaart/issues).

## Opbouwen

    npm install
    pip install osmium
    python3 pipeline/fetch_planet.py --mode bike --world --both --out raw   # routes en knooppunten in één keer, streamt ongeveer 95 GB
    node --max-old-space-size=12000 pipeline/build.mjs --mode bike --in raw --out site
    node test.cjs

`fetch_planet.py` leest het wekelijkse wereldbestand van OpenStreetMap in stukken van de officiële kopie op AWS. Het bewaart alleen de routes, dus je hebt weinig schijfruimte nodig, en je kunt het onderbreken en hervatten (`planet-work/`).

Twee alternatieven: `pipeline/fetch_geofabrik.py` werkt land per land (ongeveer 33 GB, of enkele landen met `--only netherlands,belgium`). `pipeline/fetch.mjs` haalt dezelfde routes via Overpass. Dat is handig voor een klein gebied (`--bbox`), niet voor commercieel gebruik of heel Europa.

Zonder `--world` blijft het bij Europa. Zonder `--both` krijg je alleen de routes, met `--junctions` alleen de knooppuntnetwerken. `build.mjs` neemt standaard alle Europese landen met knooppunten in OpenStreetMap (of enkele, met `--junctions Belgium,Netherlands`) en schrijft ze naar `knoop-*.json`, die de kaart pas laadt als je in die streek bent. Met `--both` komen ook de regionale routes mee, in een eigen bestand. `build.mjs` zet die per vak van 5 bij 5 graden in `streek/`, met een lijst in `streken.json`. De kaart laadt alleen de vakken binnen 300 km van je vertrekpunt en laat die meetellen. Andere vakken tekent ze pas als je inzoomt. `--mode hike` doet hetzelfde voor GR-routes en andere wandelroutes (nog niet uitgeprobeerd).

## Data per land, automatisch

De workflow [Fietsdata per land](.github/workflows/fietsdata.yml) kijkt elke dag of OpenStreetMap een nieuw wereldbestand heeft. Zo ja, dan haalt hij de routes en knooppunten van alle landen op en zet hij ze als [release](https://github.com/bresc007/fietskaart/releases) klaar:

- `BE-routes.json.gz` en `BE-knooppunten.json.gz`: de data van één land, ook door `build.mjs` te lezen als `planet.json.gz` en `planet-junctions.json.gz`
- `overzicht.md` en `overzicht.json`: wat elk land heeft, eerst Europa, dan de buurlanden, dan verder weg
- `kaart.tar.gz`: de bestanden voor `site/`
- `planet.json.gz` en `planet-junctions.json.gz`: alles samen

Verliest een land meer dan 10% van zijn kilometers of knooppunten, dan wordt het een pre-release en komt er een issue. De vorige goede data blijft dan de nieuwste release. Zelf draaien: `node pipeline/landen.mjs --in raw --out landen --previous overzicht.json`.

De workflow publiceert de kaart zelf niet; dat gebeurt wekelijks, na een controle. GitHub zet geplande workflows uit als er 60 dagen niets in de repo verandert. Een klik op "Enable workflow" zet hem weer aan.

Alleen netwerken met `network=rcn` en `network:type=node_network` tellen als knooppunten. Een paar lokale netwerken, zoals dat van de stad Gent, staan als `lcn` in OpenStreetMap en ontbreken dus.

## Teken je rit

`site/teken.html` is een tweede tab: kies een vertrekpunt en een afstand, teken een hoogteprofiel en krijg de drie ritten over het knooppuntennetwerk die er het best op lijken. Het werkt overal in Europa waar OpenStreetMap een knooppuntennetwerk kent.

    pip install osmium numpy scipy pillow
    python3 pipeline/fetch_planet.py --mode bike --junctions --out raw      # de netwerken
    python3 pipeline/oneway.py --raw raw/planet-junctions.json.gz --key planet/pbf/2026/planet-261221.osm.pbf   # eenrichtingsstraten, zelfde wereldbestand
    node pipeline/plaatsen.mjs
    python3 pipeline/relief.py --raw raw/planet-junctions.json.gz --oneway raw/oneway.json --out site/teken   # kaartvakken met wegen, hoogtes en relief
    node test-match.cjs                                        # tekent bestaande ritten en zoekt ze terug
    node shot-teken.cjs /tmp                                   # schermafdrukken, vraagt Playwright en site/land.json

De pagina laadt alleen de kaartvakken rond het vertrekpunt. De zoekmethode staat in `site/match.js`. De hoogtes komen uit [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). De bestanden in `site/teken/` bevatten OpenStreetMap-data en vallen onder de ODbL; alleen het vak voor de test staat in deze repository.

Grenzen: hoogtes zijn afgevlakt over zo'n 20 meter, dus korte steile stukken en bruggen kloppen niet precies. De zoekmethode bekijkt niet elke mogelijke rit. Kasseien en verkeer tellen niet mee.

## Fietsreizen van anderen

Lange reizen die mensen zelf reden en onder een open licentie deelden, als aparte laag met een link naar de maker en de bron. `python3 pipeline/reizen.py` maakt `site/reizen.json` uit [reizen/bronnen.json](reizen/bronnen.json). Hoe je een reis toevoegt en wanneer dat mag, staat in [reizen/README.md](reizen/README.md).

## Verbindingen

Waar twee routes los van elkaar liggen, tekent `build.mjs` een rechte stippellijn. In `verbindingen/lijnen.json` staan wegen die we er zelf voor kozen: rustig, mooi en liefst al door fietsers gebruikt, zonder snelwegen. Hoe we kiezen, met welke factoren en hoe je een nieuwe reeks maakt, staat in [verbindingen/README.md](verbindingen/README.md).

## Blog

`mooi/verhalen.json` is een lijst van reisverhalen, artikels, clubs en websites over fietsen per land, met een eigen korte beschrijving en een link naar de maker. Een link toevoegen kan met een pull request: open de pagina zelf eerst, schrijf je eigen zin en neem geen tekst of foto's over. `wegen` noemt gewone wegen die iemand volgens het verhaal fietste. `python3 pipeline/bronnen.py` maakt er `site/verhalen.json` van.

`site/blog.html` toont alle bronnen en links per categorie. De lijst komt uit `site/bronnen.json`, dat `python3 pipeline/bronnen.py` maakt uit `mooi/routes.json`, `officieel/bronnen.json` en `pipeline/boten.json`; `pipeline/mooi.py` doet dat vanzelf mee. Publiceer `bronnen.json` dus samen met `mooi.json`. De fietsreizen leest de pagina rechtstreeks uit `reizen.json`. Welke sites als blog of magazine tellen, staat in `BLOGS` in `pipeline/bronnen.py`. Links in `mooi/dode-links.json` gaven op 31 december 2026 een 404 of 410 en blijven weg.

## Bestanden

- `pipeline/`: routes ophalen en omzetten naar een netwerk (`net.json`, `routes.json`, `places.json`, `land.json`, `meta.json`)
- `site/engine.js`: bereikberekening, zonder scherm, getest door `test.cjs`
- `site/app.js`, `site/index.html`: de kaart

Elke route verwijst door naar haar bron: haar eigen website, of anders haar pagina op OpenStreetMap.

De kaart biedt `window.Kaart` aan voor extra lagen, zoals `site/reizen.js`.

## Grenzen van deze POC

- Afstand telt langs de routes zelf. Gaten tot 500 m worden overbrugd. Losse stukken en continenten hangen vast met een rechte sprong in vogelvlucht (stippellijn), die meetelt in de afstand en uit te zetten is.
- Boten over zee staan in `pipeline/boten.json`: haven, vaartijd in uren, maatschappij, bron, de dag waarop de bron is nagekeken en of een fiets mee mag (`ja`) of dat je dat moet navragen (`vraag`). Een boot toevoegen is een regel toevoegen; `lijn` is de vaarweg als `[breedte, lengte]`. Vliegtuigen staan er niet in. Waar geen boot is gevonden, zoals tussen Europa en Zuid-Amerika, blijft de rechte sprong. Een boot met `"enkel": true` telt alleen van `van` naar `naar`; terug blijft er een rechte sprong. Over de Stille Oceaan en van Australië naar Azië staan twee losse afvaarten van 2028: haal die weg als ze voorbij zijn. De vaarwegen zijn eenmalig berekend met [searoute](https://github.com/genthalili/searoute-py) (Apache-2.0) en zijn een schets.
- Tijd is afstand gedeeld door snelheid: geen hoogtemeters of pauzes. Een boot telt mee als vaartijd: een uur varen is een uur van je fietsdag, een dag op zee is een reisdag. Een overzet zonder bekende vaartijd rekent met 30 km per uur.
- Eenrichtingsstukken op de weg worden in beide richtingen gebruikt.

## Roadmap

- Hoogteprofiel per route
- Zelf een hoogteprofiel en een afstand of tijd tekenen, en de passende route zoeken
- GR-routes

## Licentie

De code valt onder de [GNU AGPL, versie 3](LICENSE). Je mag ze gratis gebruiken, ook commercieel, onder één belangrijke voorwaarde: wie een aangepaste versie verspreidt of als website aanbiedt, maakt de broncode daarvan ook beschikbaar onder de AGPL. De copyrightvermelding in [NOTICE](NOTICE) blijft staan.

Wil je de code gebruiken zonder je eigen code open te zetten? Dan is een aparte betaalde licentie mogelijk. Vraag ernaar via een [issue](https://github.com/bresc007/fietskaart/issues).

De gegevensbestanden die de pipeline maakt (`net.json`, `routes.json`, `places.json`) vallen daar niet onder. Routes: © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/). Officiële routes: elke bron heeft een eigen licentie en vermelding, zie `officieel/bronnen.json`. Plaatsen: GeoNames, CC BY. Landsgrenzen: Natural Earth, publiek domein. Fietsreizen (`reizen.json`): elke reis heeft een eigen maker en licentie, vermeld op de kaart en in `reizen/bronnen.json`.

## Officiële routes

`officieel/bronnen.json` lijst routebestanden van overheden en EuroVelo op, met licentie en vermelding. `pipeline/officieel.py` haalt ze op, houdt alleen de stukken over die niet binnen zo'n 100 tot 200 meter van een bekende route liggen, en knoopt die vast aan de dichtste OpenStreetMap-punten. Draai het na het ophalen van de wereldbestanden en voor `build.mjs`:

    pip install numpy scipy geopandas orjson
    python3 pipeline/officieel.py --in raw --out raw --cache officieel-cache

Ook `npm test` heeft `numpy` en `shapely` nodig (`shapely` komt mee met `geopandas`). Het script geeft `raw/planet-officieel.json.gz` en `raw/planet-regional-officieel.json.gz`, die `build.mjs` vanzelf meeneemt, `raw/planet-gepland.json.gz` met geplande of nog niet bewegwijzerde routes (`"net": "gepland"`, met `state=proposed`), en `raw/officieel.json` met het aantal kilometer per bron. Ruige wegen zonder bewegwijzering, zoals de F-wegen van IJsland, komen in `raw/planet-ruig.json.gz` (`"net": "ruig"`, met `rough=yes`). Hun lijnen staan in `officieel/ruig.json`; `pipeline/ruig_ijsland.py` maakt die van IJsland opnieuw. Met `--vers` haalt het alles opnieuw op; pas dan ook `opgehaald` aan in de lijst. Een bron met `uit` doet niet mee, met de reden erbij.

## Mooie routes per land

`mooi/routes.json` is een met zorg gekozen lijst van goede fietsroutes per land, en per staat of regio voor grote landen. Elke route verwijst naar haar eigen site. De teksten zijn op 31 december 2026 nagelezen bij de bron. Waar dat niet lukte, staat bij `gezien` "zoekresultaat" en zegt de kaart dat de beschrijving niet bij de bron is nagekeken. Een verbetering of aanvulling via een issue of pull request is welkom. `osm` zijn de relaties in OpenStreetMap die de lijn leveren. Zo maak je de laag opnieuw:

    python3 pipeline/fetch_named.py --out raw/lines.json
    python3 pipeline/mooi.py --lines raw/lines.json

Tochten met `"lijn": true` zijn bekend, maar niet bewegwijzerd en zonder open track. Hun lijn staat in `mooi/lijnen.json`: we legden ze zelf over gewone wegen uit [Overture Maps](https://docs.overturemaps.org/attribution/) (ODbL, gemaakt uit OpenStreetMap), tussen de plaatsen die de bron noemt. Het echte verloop kan dus afwijken. `build.mjs` laat ze meetellen in het bereik, zoals de fietsreizen (uit te zetten met `--zonder-tochten`). Waar het reisadvies negatief is (`"reisadvies": "afgeraden"`) staat er geen lijn. `gezien` zegt of we de pagina van de bron zelf lazen of alleen het zoekresultaat.

Twee lagen staan apart, zodat iemand ze kan uitzetten: `planet-gepland.json.gz` (geplande routes, niveau 64) en `planet-ruig.json.gz` (ruige wegen, niveau 128) worden `gepland.json` en `ruig.json`. De andere bestanden weten niets van die lagen. Losse stukken krijgen in hun eigen bestand één sprong naar het net.

`regio.json` houdt plaatsen met dezelfde naam uit elkaar in het zoekveld: de staat in de VS, en elders de regio als een naam in één land vaker voorkomt. `build.mjs` maakt het bestand mee; voor een bestaande build: `node pipeline/regio.mjs <map>`. Regionamen: GeoNames, CC BY 4.0.

De kaart opent op een willekeurige plek. De landen die ze overslaat, staan in `AWAY` in `site/app.js`; `test.cjs` vergelijkt die lijst met de reisadviezen in `mooi/routes.json`.

Voor je een nieuwe build online zet: `node test-ver.mjs <map>`. Die kijkt of je met 40.000 km nog de wereld rond raakt, vanuit Gent, Denver, Taipei en Sydney, en of er geen boten of reizen in `streek/` zitten.
