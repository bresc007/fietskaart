# Fietsreizen van anderen

Lange fietsreizen die mensen zelf reden en publiek deelden, als eigen laag op de kaart. De laag telt niet mee in het bereik en staat los van de OpenStreetMap-routes, in een eigen bestand (`site/reizen.json`).

Een track die je kunt downloaden, mag je daarom nog niet hergebruiken. Alleen reizen met een open licentie of met toestemming van de maker komen in `bronnen.json`.

## Een reis toevoegen

1. Zoek de licentie op de site van de maker. Goed zijn `CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `ODbL-1.0` en `MIT` (als de maker de hele repository zo vrijgeeft). Staat er niets, iets tegenstrijdigs, of een variant met NC (niet-commercieel) of ND (geen bewerkingen), vraag de maker dan om toestemming en vul `toestemming` in.
2. Voeg de reis toe aan `bronnen.json`.
3. Meet ze eerst: `python3 pipeline/reizen.py --controle mijn-lijst.json` schrijft niets.
4. Maak het kaartbestand: `python3 pipeline/reizen.py`. Klopt de licentie van één reis niet, dan wordt er niets geschreven.
5. Kijk op de kaart of er geen privéplek zichtbaar is.

| Veld | Betekenis |
| --- | --- |
| `id`, `titel`, `maker`, `jaar` | wat de bezoeker ziet; `id` in kleine letters en streepjes |
| `website`, `bron` | site of blog van de maker, en de pagina waar de GPX staat; de kaart linkt naar allebei |
| `licentie`, `bewijs`, `gecontroleerd` | licentie, waar ze te lezen is (of wanneer en hoe de maker toestemming gaf) en de datum van controle |
| `sporen` | bestanden in volgorde van de reis, elk met `pad` en `vervoer` (`fiets`, `auto`, `bus`, `trein`, `boot`, `vliegtuig`, `te voet`, of `schets` voor een ruwe lijn van de maker) |
| `git`, `commit` | haal de bestanden uit een git-repository, op een vaste commit; zonder deze velden staan ze in `raw/reizen/<id>/` |
| `op_tijd` | `true` sorteert de stukken op tijdstip |
| `gat_km` | een sprong groter dan dit breekt de lijn (standaard 5) |
| `verberg` | extra plekken `[breedte, lengte]` om weg te laten |

Deze map is publiek. Zet in `verberg` dus geen exact adres, maar een punt op een paar kilometer afstand: alles binnen ongeveer 2 km van zo'n punt verdwijnt zeker.

Voor `.fit`-bestanden is `pip install fitdecode` nodig.

Biedt de maker een bestand buiten git aan, zet dan bij het spoor `url` (https) en in `pad` een bestandsnaam. Een `.kml`, zoals uit Google My Maps, mag ook.

Staat de lijn alleen in een webkaart (`.html`), geef dan bij het spoor ook `groep` op: de naam van de laag in een leaflet-kaart uit R, of het land in een lijst `tracks`. Neem alleen de groep die gefietst is.

## Reizen zonder licentie

Voor de proefversie kunnen ook reizen mee die de maker zelf publiek deelde, maar zonder licentie. Ze horen niet in deze repository, want de licenties hier zouden ten onrechte zeggen dat iedereen ze mag hergebruiken. Zet ze in een eigen lijst met `licentie` op `geen` en geef die mee:

    python3 pipeline/reizen.py --extra pad/naar/lijst.json

Gaf de maker toestemming voor de kaart, maar niet voor deze openbare repository? Zet de reis dan ook in die lijst, met `licentie` op `toestemming`. Met `heel: true` blijven begin en einde staan: alleen doen als daar niemand woont.

Bij een reis zonder licentie zegt de kaart dat er nog geen toestemming gevraagd is. Verbiedt de maker hergebruik, neem de reis dan niet op.

## Een reis verwijderen

Haal de reis uit de lijst, voer de import opnieuw uit en publiceer `site/reizen.json`.

## Wat de import weglaat

- Alles rond het begin en het einde van de reis, ook als de reis daar later nog eens langskomt. De cirkel van 6 km ligt op een raster, zodat de rand het adres niet verraadt.
- Tijdstippen, hoogtes, hartslag en namen van tracks.
- Details kleiner dan 60 meter.

Een track toont wat iemand ooit reed. Hij zegt niet of een weg of grens nu open of veilig is. Dat staat ook op de kaart.

## In het bereik van de slider

    node --max-old-space-size=12000 pipeline/build.mjs --mode bike --in raw --out site --reizen site/reizen.json

Met `--reizen` tellen de stukken mee die minstens 50 km ver van elke bewegwijzerde route liggen. Ze komen als soort 5 (track) of als
soort 3 met een routenummer (schets) in `net.json`, en de reis zelf staat in `routes.json`. Rechte sprongen blijven alleen over waar
niets anders is. Zonder `--reizen` is alles zoals vroeger. Bevat `reizen.json` reizen zonder licentie, dan zitten die tracks ook in
`net.json` en `places.json`: zet die bestanden dan niet in git en niet in een release. Een reis weghalen betekent dus ook de kaart opnieuw bouwen.
