# Fietsreizen van anderen

Lange fietsreizen die mensen zelf reden en publiek deelden, als eigen laag op de kaart. De laag telt niet mee in het bereik en staat los van de OpenStreetMap-routes, in een eigen bestand (`site/reizen.json`).

Een track die je kunt downloaden, mag je daarom nog niet hergebruiken. Alleen reizen met een open licentie of met toestemming van de maker komen in `bronnen.json`.

## Een reis toevoegen

1. Zoek de licentie op de site van de maker. Goed zijn `CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0` en `ODbL-1.0`. Staat er niets, iets tegenstrijdigs, of een variant met NC (niet-commercieel) of ND (geen bewerkingen), vraag de maker dan om toestemming en vul `toestemming` in.
2. Voeg de reis toe aan `bronnen.json`.
3. Meet ze eerst: `python3 pipeline/reizen.py --controle mijn-lijst.json` schrijft niets.
4. Maak het kaartbestand: `python3 pipeline/reizen.py`. Eén reis zonder geldige licentie en er wordt niets geschreven.
5. Kijk op de kaart of er geen privéplek zichtbaar is.

| Veld | Betekenis |
| --- | --- |
| `id`, `titel`, `maker`, `jaar` | wat de bezoeker ziet; `id` in kleine letters en streepjes |
| `website`, `bron` | site of blog van de maker, en de pagina waar de GPX staat; de kaart linkt naar allebei |
| `licentie`, `bewijs`, `gecontroleerd` | licentie, waar ze te lezen is (of wanneer en hoe de maker toestemming gaf) en de datum van controle |
| `sporen` | bestanden in volgorde van de reis, elk met `pad` en `vervoer` (`fiets`, `auto`, `bus`, `trein`, `boot`, `vliegtuig`, `te voet`) |
| `git`, `commit` | haal de bestanden uit een git-repository, op een vaste commit; zonder deze velden staan ze in `raw/reizen/<id>/` |
| `op_tijd` | `true` sorteert de stukken op tijdstip |
| `gat_km` | een sprong groter dan dit breekt de lijn (standaard 5) |
| `verberg` | extra plekken `[breedte, lengte]` om weg te laten |

Deze map is publiek. Zet in `verberg` dus geen exact adres, maar een punt op een paar kilometer afstand: alles binnen ongeveer 2 km van zo'n punt verdwijnt zeker.

Voor `.fit`-bestanden is `pip install fitdecode` nodig.

## Wat de import weglaat

- Alles rond het begin en het einde van de reis, ook als de reis daar later nog eens langskomt. De cirkel van 6 km ligt op een raster, zodat de rand het adres niet verraadt.
- Tijdstippen, hoogtes, hartslag en namen van tracks.
- Details kleiner dan 60 meter.

Een track toont wat iemand ooit reed. Hij zegt niet of een weg of grens nu open of veilig is. Dat staat ook op de kaart.
