// Good routes per country, picked by hand from many sources (mooi/routes.json): their own layer, not part of the reach calculation.
// The data is fetched once the map can be used. Without mooi.json the page works as if this file wasn't there.
(() => {
  const nf = new Intl.NumberFormat('nl-BE'), land = new Intl.DisplayNames(['nl'], { type: 'region' }), el = (tag, text, more) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, more);
  let all = [], lines = {}, on = false, open = null, box = null, card = null, tick, pick, list, note;
  const css = `:root{--mooi:light-dark(#14181c,#fff);--mooirand:light-dark(#fff,#14181c)}#mooi label{display:flex;gap:7px;align-items:center;min-height:40px;font-size:15px}#mooi input{width:19px;height:19px;accent-color:var(--mooi);outline-color:var(--mooirand)}#mooi select{width:100%;min-height:44px;font-size:16px}#mooi button{display:block;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:none;color:inherit;min-height:44px;padding:6px 0;font-size:15px}#mooi p{margin:6px 0;font-size:15px}#mooi div{max-height:32vh;overflow:auto}
#mooiekaart{position:fixed;right:12px;bottom:34px;width:min(350px,calc(100% - 24px));max-height:46%;overflow:auto;background:var(--panel);border:1px solid var(--line);border-top:4px solid var(--mooi);padding:12px 14px;font-size:15px}#mooiekaart h2{font-size:22px;line-height:1.1;margin:0 40px 4px 0}#mooiekaart p{margin:6px 0}#mooiekaart a{color:var(--path);display:inline-block;padding:8px 14px 8px 0}#mooiekaart button{position:absolute;top:4px;right:4px;width:44px;height:44px;border:0;background:none;color:inherit;font-size:24px}@media(max-width:720px){#mooiekaart{bottom:48px;left:12px;right:12px;width:auto;max-height:40%}}`;
  const decode = s => { const o = []; let i = 0, y = 0, x = 0; const n = () => { let r = 0, b, k = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += n(); x += n(); o.push(Engine.mx(x / 1e4), Engine.my(y / 1e4)); } return o; };
  const link = (text, u) => /^https?:\/\//.test(u || '') ? el('a', text, { href: u, target: '_blank', rel: 'noopener' }) : null; // the data comes from outside: only ever link to a web page
  const bounds = ps => { const b = [1, 1, 0, 0]; for (const p of ps) for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); } return b; };
  const ids = r => r.osm ? r.osm.map(String) : r.lijn ? [r.lijn] : [], of = r => ids(r).flatMap(i => lines[i].ps); // a line from OpenStreetMap, or one of our own
  function start() {
    const nets = document.querySelectorAll('#opts .nets'); if (!window.Kaart || !nets.length) return;
    box = el('div', '', { id: 'mooi' }); [...nets].at(-1).after(box); document.head.append(el('style', css)); document.getElementById('reizen')?.addEventListener('click', () => { if (open) { close(); Kaart.redraw(); } }); Kaart.layers.push({ draw, find, close });
    tick = el('input', '', { type: 'checkbox', id: 'n-mooi' }); const label = el('label'); label.append(tick, 'Mooie routes per land tonen');
    pick = el('select', '', { hidden: true, onchange: choose }); pick.setAttribute('aria-label', 'Kies een land'); list = el('div'); note = el('p', '', { hidden: true });
    tick.onchange = async () => { on = tick.checked; Kaart.keep('mooi', on); if (on && !all.length) await load(); pick.hidden = list.hidden = !(on && all.length); Kaart.legend('mooi', on); if (!on) { note.hidden = true; close(); } Kaart.redraw(); };
    box.append(label, note, pick, list); Kaart.ready.then(() => { if (Kaart.wants('mooi')) { tick.checked = true; tick.onchange(); } });
  }
  async function load() {
    note.hidden = false; note.textContent = 'Routes laden…';
    try {
      const r = await fetch('mooi.json'); if (!r.ok) throw Error(r.status); const d = await r.json();
      for (const [i, l] of Object.entries(d.lijnen)) { const ps = l.map(decode); lines[i] = { ps, b: bounds(ps) }; }
      all = d.routes; const n = {}; for (const r of all) n[r.land] = (n[r.land] || 0) + 1;
      pick.append(el('option', 'Kies een land', { value: '' })); for (const c of Object.keys(n).sort((a, b) => land.of(a).localeCompare(land.of(b), 'nl'))) pick.append(el('option', `${land.of(c)} (${n[c]})`, { value: c })); note.hidden = true;
    } catch (e) { console.error('mooi.json', e); note.textContent = 'De routes laden niet. Probeer het later opnieuw.'; tick.checked = on = false; }
  }
  const zoom = ps => { if (ps.length) Kaart.frame?.(bounds(ps)); };
  function choose() {
    close(); const rs = all.filter(r => r.land === pick.value).sort((a, b) => (a.regio || '').localeCompare(b.regio || '', 'nl'));
    list.replaceChildren(...rs.map(r => el('button', (r.regio ? r.regio + ': ' : '') + r.naam + (r.km ? `, ${nf.format(Math.round(r.km))} km` : '') + (ids(r).length ? '' : ' (nog geen lijn)'), { type: 'button', onclick: () => { show(r); zoom(of(r)); Kaart.redraw(); } }))); Kaart.redraw();
  }
  const KIND = { bewegwijzerd: 'Bewegwijzerde route', spoorwegpad: 'Pad op een oude spoorlijn', bikepacking: 'Bikepackingroute', klassieker: 'Bekende fietstocht, niet bewegwijzerd' };
  function show(r) {
    open = r; for (const [id, shut] of [['trip', '#shut'], ['reis', '#reis button']]) { const c = document.getElementById(id); if (c && !c.hidden) document.querySelector(shut).click(); } // one card at a time
    card ||= document.body.appendChild(el('section', '', { id: 'mooiekaart' })); card.hidden = false;
    const shut = el('button', '×', { type: 'button', onclick: () => { close(); Kaart.redraw(); } }); shut.setAttribute('aria-label', 'Sluiten');
    const p = t => t && el('p', t), links = el('p'); for (const a of [link('Naar de route', r.web), r.gpx !== r.web && link('GPX', r.gpx), r.osm && link('In OpenStreetMap', 'https://www.openstreetmap.org/relation/' + r.osm[0])]) if (a) links.append(a);
    card.replaceChildren(...[shut, el('h2', r.naam), r.naam_lokaal && r.naam_lokaal !== r.naam && p(r.naam_lokaal), p([land.of(r.land) + (r.regio ? `, ${r.regio}` : ''), r.km && `${nf.format(Math.round(r.km))} km`, KIND[r.soort], r.ondergrond].filter(Boolean).join(' · ')), p(r.van_naar), p(r.waarom), r.let_op && p('Let op: ' + r.let_op), r.reisadvies && p(r.reisadvies === 'afgeraden' ? 'Het reisadvies voor dit gebied is negatief. Daarom staat er geen lijn.' : 'Voor een deel van dit gebied is het reisadvies negatief. Lees het voor je vertrekt.'),
      p(r.lijn ? (r.soort === 'bewegwijzerd' ? '' : 'Niet bewegwijzerd. ') + 'We tekenden de lijn zelf over gewone wegen tussen de plaatsen uit de bron, dus het echte verloop kan afwijken.' : r.reisadvies === 'afgeraden' ? '' : !r.osm ? 'Deze route heeft nog geen lijn. Op de site van de route vind je meer.' : r.deel ? 'De lijn toont maar een deel van de route: de rest staat nog niet in OpenStreetMap.' : ''), r.ongelezen && p('Deze beschrijving is niet bij de bron nagekeken.' + (r.web ? ' Lees de site van de route voor je vertrekt.' : '')), links].filter(Boolean));
  }
  function close() { open = null; if (card) card.hidden = true; }
  function trace(cx, p, { sx, sy }) { let X = 0, Y = 0; for (let i = 0; i < p.length; i += 2) { const x = sx(p[i]), y = sy(p[i + 1]); if (!i || Math.abs(p[i] - p[i - 2]) > .5) cx.moveTo(x, y); else if (Math.abs(x - X) + Math.abs(y - Y) > 1.5 || i === p.length - 2) cx.lineTo(x, y); else continue; X = x; Y = y; } }
  const seen = (b, m) => m.sx(b[2]) > 0 && m.sx(b[0]) < m.W && m.sy(b[3]) > 0 && m.sy(b[1]) < m.H;
  function draw(cx, map, over) {
    if (!on || over && !open) return; const lw = Math.max(1.2, Math.min(4, 1.7 + Math.log2(map.k / 9000) * .4)), st = getComputedStyle(tick), ink = st.accentColor, edge = st.getPropertyValue('outline-color'); cx.save(); cx.lineJoin = 'round';
    const top = new Set(open ? ids(open) : []), vis = Object.entries(lines).filter(([, l]) => seen(l.b, map));
    for (const wide of over ? [true] : [false]) { cx.beginPath(); for (const [i, l] of vis) if (top.has(i) === wide) for (const p of l.ps) trace(cx, p, map); const w = lw * (wide ? 2.2 : 1); cx.strokeStyle = edge; cx.lineWidth = w + 2.5; cx.stroke(); cx.strokeStyle = ink; cx.lineWidth = w; cx.stroke(); } // dark ink with a light edge
    cx.restore();
  }
  function find(x, y, map) { // the route under a tap
    let hit = null, best = 10; if (on) for (const [i, l] of Object.entries(lines)) if (seen(l.b, map)) for (const p of l.ps) for (let k = 2; k < p.length; k += 2) {
      if (Math.abs(p[k] - p[k - 2]) > .5) continue; const a = map.sx(p[k - 2]) - x, b = map.sy(p[k - 1]) - y, c = map.sx(p[k]) - x - a, d = map.sy(p[k + 1]) - y - b, t = Math.max(0, Math.min(1, -(a * c + b * d) / (c * c + d * d || 1))), q = Math.hypot(a + t * c, b + t * d); if (q < best) { best = q; hit = i; } }
    const r = hit && (all.find(r => r.land === pick.value && ids(r).includes(hit)) || all.find(r => ids(r).includes(hit))); return r && { label: 'Mooie route: ' + r.naam, show: () => { show(r); Kaart.redraw(); } };
  }
  start();
})();
