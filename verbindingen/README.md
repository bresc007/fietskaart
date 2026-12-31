# Verbindingen

Veel fietsroutes op de kaart hangen niet aan elkaar vast. Waar het kan, leggen we er zelf een verbinding tussen over gewone wegen. Dat zijn **geen bewegwijzerde routes** maar onze eigen keuze, en niemand van ons reed ze na. Klopt er een niet, of weet je een mooiere? Meld het via een [issue](https://github.com/bresc007/fietskaart/issues).

## Hoe we een weg kiezen

Snelwegen en autowegen doen niet mee, tenzij er een bewegwijzerde fietsroute over loopt (bijvoorbeeld een brug), en dan hoogstens 3 km. Ook wegen die voor fietsers verboden zijn, vallen af. Uit de rest kiest de zoeker de weg met de beste score op 100:

| Factor | Punten | Wat we meten |
|---|---|---|
| Rust | 30 | soort weg, snelheidslimiet, fietspad of autovrij pad |
| Uitzicht | 25 | water, bos en natuur, beschermd gebied, hoogteverschil rondom, uitkijkpunten; aftrek voor bebouwing, industrie en een snelweg vlakbij |
| Door fietsers gebruikt | 20 | nationale, regionale en lokale fietsroutes, fietspaden en wegen die officieel voor fietsers bedoeld zijn, fietsreizen op deze kaart, openbare gps-sporen met fietssnelheid |
| Wegdek | 10 | verhard, grind, onverhard |
| Weinig omweg | 10 | lengte tegenover de rechte lijn |
| Klimmen | 5 | steilste stuk en hoogtemeters per kilometer |

Een korte verbinding (tot 3 km) moet vooral rustig zijn: vanaf 52 punten. Een langere moet minstens 60 punten halen, een redelijk uitzicht hebben en een teken dat fietsers er al rijden. Is een weg van 3 tot 10 km rustig en mooi, maar vonden we geen teken van fietsers, dan leggen we hem toch (`exporteer.py --zonder-bewijs 10`) en staat dat er op de kaart bij. Een veerboot mag, tot 15 km; dat staat er dan bij. Haalt geen weg dat, dan blijft de rechte stippellijn staan. In landen waarvoor het reisadvies negatief is, leggen we geen verbindingen.

**Heatmaps.** De heatmap van Strava gebruiken we niet: de voorwaarden van Strava verbieden het om ze automatisch te bekijken of er gegevens uit te halen, ook als controle. In de plaats gebruiken we de openbare gps-sporen die mensen zelf aan OpenStreetMap gaven: het [archief van april 2013](https://planet.openstreetmap.org/gps/) en, voor een kleine steekproef, de API. Uit het archief maken we een eigen, open heatmap: welke vakjes van zo'n 50 meter een fietser kruiste. Een spoor met het label auto, trein of wandelen telt niet mee. Een spoor met een fietslabel telt helemaal, een spoor zonder label met fietssnelheid voor de helft, tenzij er twee waren. Op gelabelde sporen herkent die snelheidsregel 84% van de fietsers en neemt ze 14% van de auto's en 18% van de wandelaars ten onrechte mee. Het archief is oud: een weg zonder spoor kan nu best druk befietst zijn. We bewaren geen namen, tijden of losse sporen.

## Bestanden

- `lijnen.json`: de verbindingen, met score per factor en de reden. `pipeline/build.mjs` leest ze vanzelf (niet met `--zonder-verbindingen`).
- `afgekeurd.json`: sprongen die we na controle niet leggen.

## Een nieuwe reeks maken

    pip install numpy scipy shapely pyarrow pillow osmium
    export WERK=/tmp/werk
    python3 verbindingen/voorbereiden.py --release <Overture-versie> --planet <planet-bestand>
    # zet ook plaatsen.tsv (GeoNames: naam, land, breedte, lengte, inwoners) in $WERK
    python3 verbindingen/netwerk.py <map met een afgewerkte build en reizen.json>
    python3 verbindingen/zoek.py $WERK/jobs.json $WERK/uit
    python3 verbindingen/kies.py $WERK/uit 300
    python3 verbindingen/exporteer.py --batch 150

De open heatmap maak je een keer, uit het archief van 21 GB (ongeveer een halfuur). Zonder die bestanden vraagt `kies.py` hoogstens het opgegeven aantal stukjes op bij de API:

    curl -O https://planet.openstreetmap.org/gps/gpx-planet-2013-04-09.tar.xz
    cc -O3 -D_GNU_SOURCE -pthread -o sporen verbindingen/sporen.c -lm
    xz -dc gpx-planet-2013-04-09.tar.xz | python3 verbindingen/sporen_tags.py tags.bin
    xz -dc gpx-planet-2013-04-09.tar.xz | ./sporen vakken.bin tags.bin
    python3 verbindingen/sporen_vakken.py vakken.bin

Regionale routes staan in een eigen net, met eigen gaten:

    python3 verbindingen/regio.py <map met een afgewerkte build en reizen.json> 1   # stukken vanaf 1 km
    NETWERK=netwerk-regio python3 verbindingen/zoek.py $WERK/jobs-regio.json $WERK/uit-regio
    NETWERK=netwerk-regio python3 verbindingen/kies.py $WERK/uit-regio 0 keuze-regio.json
    python3 verbindingen/exporteer.py --keuze keuze-regio.json --batch 2000

Een volgende ronde begint weer bij een nieuwe build, want elke verbinding verandert welke gaten er overblijven. Voor gaten die dan nog open zijn, kun je in het bestand met gaten per gat extra velden zetten: `breed` (1: zoek ook apart naar de rustigste, mooiste en meest befietste weg, en naar elk ander stuk van het net; 2: met nog meer voorkeur voor befietste wegen), `veer` (kleine veerboten mogen), `rand` (zoek ruimer rond het gat, in meter).

De lijnen komen uit [Overture Maps](https://docs.overturemaps.org/attribution/) (wegen uit OpenStreetMap) en vallen onder de [ODbL](https://opendatacommons.org/licenses/odbl/). Hoogtes: [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
