// Tells places with the same name apart in the search field: writes regio.json with the state of every place in the United States, and
// the region of each place that shares its name with another one in its country. build.mjs does this by itself; for an existing build:
// node pipeline/regio.mjs <folder>. Region codes and names: GeoNames, CC BY 4.0 (regios.json, some names put into Dutch).
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const REGIONS = JSON.parse(fs.readFileSync(new URL('./regios.json', import.meta.url)));
// Other names people type for well-known cities, by the name in our own list.
const ALSO = { IT: 'Florence=Firenze,Rome=Roma,Venetië=Venezia,Milaan=Milano,Napels=Napoli,Turijn=Torino,Genua=Genova,Bologna=Bologne,Padova=Padua,Palermo=Palerme', BE: 'Gent=Ghent/Gand,Antwerpen=Antwerp/Anvers,Brugge=Bruges,Brussel=Bruxelles,Leuven=Louvain,Kortrijk=Courtrai,Oostende=Ostende,Mechelen=Malines,Ieper=Ypres', NL: 'Den Haag=The Hague/\'s-Gravenhage,\'s-Hertogenbosch=Den Bosch', DE: 'München=Munich,Keulen=Cologne/Koeln,Nürnberg=Neurenberg/Nuremberg,Aken=Aachen/Aix-la-Chapelle,Hannover=Hanover', AT: 'Wenen=Wien', CZ: 'Praag=Praha', DK: 'Kopenhagen=København/Kobenhavn,Århus=Aarhus', PL: 'Warschau=Warszawa,Krakau=Krakow', PT: 'Lissabon=Lisboa,Porto=Oporto', ES: 'Sevilla=Seville,Donostia / San Sebastián=San Sebastian', GR: 'Athene=Athina,Thessaloníki=Saloniki', RS: 'Belgrado=Beograd', HU: 'Boedapest=Budapest', CH: 'Bazel=Basel/Bâle,Genève=Genf,Zürich=Zurich,Luzern=Lucerne', RU: 'Moskou=Moskva,Saint Petersburg=Sint-Petersburg', FR: 'Rijsel=Lille,Duinkerke=Dunkirk,Nice=Nizza', TR: 'Istanbul=Istanboel', IN: 'Mumbai=Bombay,Kolkata=Calcutta', VN: 'Ho Chi Minh City=Saigon' };
export function regions(dir) {
  const read = f => JSON.parse(fs.readFileSync(path.join(dir, f))), has = f => fs.existsSync(path.join(dir, f)), codes = new Map(createRequire(import.meta.url)('all-the-cities').map(c => [+c.loc.coordinates[1].toFixed(4) + ',' + +c.loc.coordinates[0].toFixed(4) + ',' + c.country, c.adminCode]));
  const all = new Map(); for (const p of [...read('places.json'), ...(has('knoop-plaatsen.json') ? read('knoop-plaatsen.json') : []), ...(has('streken.json') ? read('streken.json').places : [])]) all.set(p[2] + ',' + p[3], p);
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), same = new Map(); for (const p of all.values()) { const k = p[1] + plain(p[0]); same.set(k, (same.get(k) || 0) + 1); }
  const names = [], index = new Map(), at = {}, also = {}; let shared = 0;
  for (const [key, p] of all) {
    const twice = same.get(p[1] + plain(p[0])) > 1, name = (twice || p[1] === 'US') && REGIONS[p[1]]?.[codes.get(key + ',' + p[1])]; shared += twice; if (name && name !== p[0]) { let i = index.get(name); if (i === undefined) { i = names.length; index.set(name, i); names.push(name); } at[key] = i; }
    const more = p[4] > 20000 && (ALSO[p[1]] || '').split(',').find(x => x.startsWith(p[0] + '=')); if (more) also[key] = more.split('=')[1].split('/');
  }
  fs.writeFileSync(path.join(dir, 'regio.json'), JSON.stringify({ namen: names, bij: at, ook: also })); return { places: all.size, shared, regions: Object.keys(at).length, also: Object.keys(also).length };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(regions(process.argv[2]));
