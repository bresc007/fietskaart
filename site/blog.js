// SPDX-License-Identifier: AGPL-3.0-only
// The tab "Blog": stories and websites per country, and every source behind the map. Reads verhalen.json and bronnen.json (pipeline/bronnen.py) and reizen.json,
// so a new route, boat or journey shows up here without a change in this file.
{
const $ = id => document.getElementById(id), nf = new Intl.NumberFormat('nl-BE'), names = new Intl.DisplayNames(['nl'], { type: 'region' });
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const site = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const link = (text, u) => /^https?:\/\//.test(u || '') ? el('a', { textContent: text, href: u, target: '_blank', rel: 'noopener' }) : null; // the data comes from outside: only ever link to a web page
const land = c => { if (c === 'EUROPA') return 'Europa'; try { return names.of(c); } catch { return c; } }, plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const row = (title, sub, links, more = '') => ({ title, sub, links: links.filter(l => l?.[1]), find: plain([title, sub, more, ...links.map(l => l?.[1])].filter(Boolean).join(' ')) });

const BASE = [
  ['OpenStreetMap', 'Alle bewegwijzerde routes, knooppunten en veren. © OpenStreetMap contributors, licentie ODbL.', 'https://www.openstreetmap.org/copyright'],
  ['Overture Maps Foundation', 'De wegen waarover we de lijn van bekende tochten zonder bewegwijzering legden. © OpenStreetMap contributors, Overture Maps Foundation, licentie ODbL.', 'https://docs.overturemaps.org/attribution/'],
  ['GeoNames', 'Plaatsnamen om op te zoeken. Licentie CC BY.', 'https://www.geonames.org'],
  ['Natural Earth', 'Landsgrenzen en kusten. Publiek domein.', 'https://www.naturalearthdata.com'],
  ['Terrain Tiles', 'Hoogtes en reliëf in "Teken je rit", uit meerdere open hoogtebestanden.', 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md'],
  ['searoute', 'Berekende de vaarlijnen van de boten. Licentie Apache 2.0.', 'https://github.com/genthalili/searoute-py'],
  ['BRouter', 'Open routeplanner waarin je een rit verder uitwerkt.', 'https://brouter.de/brouter-web/'],
  ['Overpass', 'Het lettertype van deze site, via Google Fonts.', 'https://fonts.google.com/specimen/Overpass'],
  ['stations.toekom.st', 'De treinkaart die het idee gaf voor "Hoe ver raak ik?".', 'https://stations.toekom.st/map'],
  ['Broncode van de fietskaart', 'Vrij te gebruiken onder de AGPL 3.0.', 'https://github.com/bresc007/fietskaart'],
];
const KIND = { verhaal: 'Reisverhaal', artikel: 'Artikel', club: 'Club of vereniging', toerisme: 'Toerisme', forum: 'Forum of reislog', website: 'Website' };
const CATS = [
  { id: 'verhalen', name: 'Verhalen per land', about: 'Reisverhalen, artikels, clubs en websites over fietsen, uit de hele wereld. Kies een land of zoek een streek.', group: true },
  { id: 'blogs', name: 'Blogs en magazines', about: 'Artikels en reisverhalen over routes op de kaart.' },
  { id: 'reizen', name: 'Fietsreizen', about: 'Lange reizen die mensen zelf reden en waarvan ze de track deelden.' },
  { id: 'routes', name: 'Routes per land', about: 'De site van elke route en waar we ze vonden. Kies een land.', group: true },
  { id: 'officieel', name: 'Officiële routes', about: 'Routes van overheden en EuroVelo die nog niet in OpenStreetMap stonden en die we toevoegden. We namen alleen de ontbrekende stukken over en knoopten ze vast aan de andere routes.', group: true },
  { id: 'boten', name: 'Boten', about: 'Veren en schepen die je over zee brengen. Vraag altijd zelf na of ze varen en of je fiets mee mag.' },
  { id: 'data', name: 'Open data', about: 'Officiële bestanden over fietsroutes die we vonden, per land. Wat we eruit gebruiken, staat bij "Officiële routes"; de rest staat niet op de kaart.', group: true },
  { id: 'basis', name: 'Kaart en software', about: 'Waar de kaart zelf op steunt.', rows: BASE.map(([n, t, u]) => row(n, t, [[site(u), u]])) },
];
const by = Object.fromEntries(CATS.map(c => [c.id, c]));
const byLand = (a, b) => a.land.localeCompare(b.land, 'nl') || a.title.localeCompare(b.title, 'nl');

const tongues = new Intl.DisplayNames(['nl'], { type: 'language' }), tongue = c => { try { return tongues.of(c); } catch { return c; } };
function stories(d) { // a story through several countries stands with each of them
  by.verhalen.rows = d.flatMap(s => s.land.map(c => ({ ...row(s.titel, [KIND[s.soort], s.gebied, tongue(s.taal), s.jaar].filter(Boolean).join(' · '), [[s.site, s.url]], [land(c), site(s.url), s.over].join(' ')), land: land(c), kind: s.soort, text: s.over, warn: s.waarschuwing }))).sort(byLand);
}
function fill(d) {
  by.blogs.rows = d.blogs.map(b => row(b.naam, null, b.stukken.map(s => [s.over.map(o => o.over + (o.land ? ` (${land(o.land)})` : '')).join(', '), s.url]), b.site + ' ' + b.stukken.flatMap(s => s.over.map(o => o.over + ' ' + (o.land ? land(o.land) : ''))).join(' ')));
  by.routes.rows = d.routes.map(r => ({ ...row(r.naam, [r.regio, r.km && `${nf.format(Math.round(r.km))} km`].filter(Boolean).join(' · '), [...r.links.map(u => [site(u), u]), r.osm && ['OpenStreetMap', 'https://www.openstreetmap.org/relation/' + r.osm]], land(r.land)), land: land(r.land) })).sort(byLand);
  by.boten.rows = d.boten.map(b => row(`${b.van} - ${b.naar}`, `${b.door}. ${b.fiets === 'ja' ? 'Fiets kan mee volgens de bron' : 'Vraag na of je fiets mee mag'}.`, [[site(b.bron), b.bron]]));
  by.officieel.rows = (d.officieel || []).map(o => ({ ...row(o.naam, `${o.uitgever}. ${o.vermelding}`, [[site(o.url), o.url], ['Licentie: ' + o.licentie, o.licentieUrl]], land(o.land)), land: land(o.land) })).sort(byLand);
  by.data.rows = d.data.map(o => ({ ...row(o.naam, 'Licentie: ' + (o.licentie || 'niet gevonden'), [[site(o.url), o.url]], land(o.land)), land: land(o.land) })).sort(byLand);
}
const journeys = d => { by.reizen.rows = d.reizen.map(r => row(r.titel, `${r.maker}, ${r.jaar}, ${nf.format(r.km)} km. ` + (r.voorbehoud ? 'De maker biedt de track zelf aan, maar behoudt alle rechten. We hebben nog geen toestemming gekregen.' : r.licentie === 'geen' ? 'Zelf online gezet zonder licentie. We hebben nog geen toestemming gevraagd.' : r.licentie === 'toestemming' ? 'Met toestemming van de maker.' : `Licentie: ${r.licentie}.`), [['Site van de maker', r.website], r.bron !== r.website && ['Waar de track staat', r.bron], r.licentieUrl && ['Licentie', r.licentieUrl]])); };

const item = r => el('li', {}, el('h3', { textContent: r.title }), r.sub && el('small', { textContent: r.sub }), r.text && el('p', { textContent: r.text }), r.warn && el('p', { textContent: 'Let op: ' + r.warn }), el('div', { className: 'links' }, ...r.links.map(([t, u]) => link(t, u))));
function list(c, rows, open) {
  if (!c.group) return [el('ul', {}, ...rows.map(item))];
  const m = new Map(); for (const r of rows) m.set(r.land, [...m.get(r.land) || [], r]);
  return [...m].map(([n, rs]) => { const d = el('details', { open }, el('summary', {}, n + ' ', el('span', { textContent: rs.length }))), fillIn = () => { if (d.open && d.children.length < 2) d.append(el('ul', {}, ...rs.map(item))); }; d.ontoggle = fillIn; fillIn(); return d; });
}
function show() {
  const words = plain($('q').value).split(/\s+/).filter(Boolean), now = by[location.hash.slice(1)] || by.verhalen;
  $('cats').replaceChildren(...CATS.filter(c => c.rows).map(c => { const a = el('a', { href: '#' + c.id }, c.name + ' ', el('span', { textContent: nf.format(c.rows.length) })); if (c === now && !words.length) a.setAttribute('aria-current', 'true'); a.onclick = () => { $('q').value = ''; if (c === now) show(); }; return a; }));
  const pick = !words.length && now.group && now.rows, lands = pick ? [...new Set(now.rows.map(r => r.land))] : [], kinds = pick && now === by.verhalen;
  $('pick').hidden = !pick; $('soort').hidden = !kinds;
  if (pick) { const v = $('land').value; $('land').replaceChildren(new Option('Alle landen', ''), ...lands.map(l => new Option(l))); $('land').value = lands.includes(v) ? v : ''; }
  let n = 0; const out = [];
  for (const c of words.length ? CATS : [now]) {
    let rows = (c.rows || []).filter(r => words.every(w => r.find.includes(w)));
    if (c === by.blogs && words.length) rows = rows.map(r => { const hit = r.links.filter(([t]) => words.every(w => plain(t).includes(w))); return hit.length ? { ...r, links: hit } : r; }); // only the articles that match, not all of a big magazine
    if (pick && $('land').value) rows = rows.filter(r => r.land === $('land').value);
    if (kinds && $('soort').value) rows = rows.filter(r => r.kind === $('soort').value);
    n += rows.length; if (!rows.length) continue;
    out.push(el('h2', { textContent: c.name }), el('p', { className: 'soft', textContent: c.about }), ...list(c, rows, words.length > 0 && rows.length < 60 || pick && !!$('land').value));
  }
  $('out').replaceChildren(...out);
  $('note').hidden = !words.length && !failed && n > 0; $('note').textContent = failed ? 'Een deel van de bronnen laadt niet. Probeer het later opnieuw.' : n ? `${nf.format(n)} ${n === 1 ? 'bron' : 'bronnen'} gevonden` : words.length ? 'Niets gevonden. Probeer een ander woord.' : 'Niets van deze soort voor dit land.';
}
let failed = false;
const load = (f, use) => fetch(f).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(use).catch(e => { console.error(f, e); failed = true; });
$('soort').append(new Option('Alle soorten', ''), ...Object.entries(KIND).map(([k, t]) => new Option(t, k)));
Promise.all([load('verhalen.json', stories), load('bronnen.json', fill), load('reizen.json', journeys)]).then(() => { show(); $('q').oninput = $('land').onchange = $('soort').onchange = show; addEventListener('hashchange', show); });
}
