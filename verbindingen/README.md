# Verbindingen

Veel fietsroutes op de kaart hangen niet aan elkaar vast. Waar het kan, leggen we er zelf een verbinding tussen over gewone wegen. Dat zijn **geen bewegwijzerde routes** maar onze eigen keuze, en niemand van ons reed ze na. Klopt er een niet, of weet je een mooiere? Meld het via een [issue](https://github.com/bresc007/fietskaart/issues).

## Hoe we een weg kiezen

Snelwegen en autowegen doen niet mee, tenzij er een bewegwijzerde fietsroute over loopt (bijvoorbeeld een brug), en dan hoogstens 3 km. Ook wegen die voor fietsers verboden zijn, vallen af. Uit de rest kiest de zoeker de weg met de beste score op 100:

| Factor | Punten | Wat we meten |
|---|---|---|
| Rust | 30 | soort weg, snelheidslimiet, fietspad of autovrij pad |
| Uitzicht | 25 | water, bos en natuur, beschermd gebied, hoogteverschil rondom, uitkijkpunten; aftrek voor bebouwing, industrie en een snelweg vlakbij |
| Door fietsers gebruikt | 20 | nationale, regionale en lokale fietsroutes, fietspaden, fietsreizen op deze kaart, openbare gps-sporen met fietssnelheid |
| Wegdek | 10 | verhard, grind, onverhard |
| Weinig omweg | 10 | lengte tegenover de rechte lijn |
| Klimmen | 5 | steilste stuk en hoogtemeters per kilometer |

Een korte verbinding (tot 3 km) moet vooral rustig zijn: vanaf 52 punten. Een langere moet minstens 60 punten halen, een redelijk uitzicht hebben en een teken dat fietsers er al rijden. Haalt geen weg dat, dan blijft de rechte stippellijn staan. In landen waarvoor het reisadvies negatief is, leggen we geen verbindingen.

**Heatmaps.** De heatmap van Strava gebruiken we niet: de voorwaarden van Strava verbieden het om er gegevens uit te halen. In de plaats gebruiken we de openbare gps-sporen die fietsers zelf aan OpenStreetMap gaven. We bewaren alleen welk deel van een weg zo'n spoor heeft, geen namen of losse sporen.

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

De lijnen komen uit [Overture Maps](https://docs.overturemaps.org/attribution/) (wegen uit OpenStreetMap) en vallen onder de [ODbL](https://opendatacommons.org/licenses/odbl/). Hoogtes: [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
