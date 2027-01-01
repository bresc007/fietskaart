// Journeys that people rode and shared, as their own layer: not signposted routes, and not part of the reach calculation.
// Without reizen.json the page works as if this file wasn't there.
(() => {
  const nf = new Intl.NumberFormat('nl-BE'), el = (tag, text, more) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, more);
  let all = [], on = false, open = null, box = null, card = null;
  const css = `:root{--reis:light-dark(#6a3fb5,#c4a1ff)}#reizen label{display:flex;gap:7px;align-items:center;min-height:40px;font-size:15px}#reizen input{width:19px;height:19px;accent-color:var(--reis)}#reizen button{display:block;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:none;min-height:44px;padding:6px 0;font-size:15px}
#reis{position:fixed;right:12px;bottom:34px;width:min(350px,calc(100% - 24px));max-height:46%;overflow:auto;background:var(--panel);border:1px solid var(--line);border-top:4px solid var(--reis);padding:12px 14px;font-size:15px}#reis h2{font-size:22px;line-height:1.1;margin:0 40px 4px 0}#reis p{margin:6px 0}#reis a{color:var(--path);display:inline-block;padding:8px 14px 8px 0}#reis button{position:absolute;top:4px;right:4px;width:44px;height:44px;border:0;background:none;font-size:24px}@media(max-width:720px){#reis{bottom:48px;left:12px;right:12px;width:auto;max-height:40%}}`;
  const decode = s => { // the same polyline as net.json: latitude and longitude in steps of 1e-4 degrees
    const o = []; let i = 0, y = 0, x = 0; const n = () => { let r = 0, b, k = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { y += n(); x += n(); o.push(Engine.mx(x / 1e4), Engine.my(y / 1e4)); } return o;
  };
  const web = u => /^https?:\/\//.test(u || '') ? u : null; // the data comes from outside: only ever link to a web page
  const link = (text, u) => web(u) ? el('a', text, { href: u, target: '_blank', rel: 'noopener' }) : null;
  function start() {
    const nets = document.querySelectorAll('#opts .nets'); if (!window.Kaart || !nets.length) return;
    box = el('div', '', { id: 'reizen', hidden: true }); [...nets].at(-1).after(box); document.head.append(el('style', css)); Kaart.layers.push({ draw, find, close });
    Kaart.ready.then(() => fetch('reizen.json')).then(r => r.ok ? r.json() : null).then(d => {
      if (!d?.reizen?.length) return;
      all = d.reizen.map(r => { const b = [1, 1, 0, 0], lines = r.delen.map(([by, , line]) => { const p = decode(line); for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); } return { by, p }; }); return { ...r, lines, b }; });
      const tick = el('input', '', { type: 'checkbox', id: 'n-reis' }), label = el('label'), list = el('div', '', { hidden: !(on = Kaart.wants('reis')) }); tick.checked = on;
      label.append(tick, 'Fietsreizen van anderen tonen'); tick.onchange = () => { on = tick.checked; Kaart.keep('reis', on); Kaart.legend('reis', on); list.hidden = !on; if (!on) close(); Kaart.redraw(); };
      for (const r of all) list.append(el('button', `${r.titel}, ${nf.format(r.km)} km`, { type: 'button', onclick: () => { show(r); Kaart.frame?.(r.b); Kaart.redraw(); } }));
      box.replaceChildren(label, list); box.hidden = false; Kaart.legend('reis', on); Kaart.redraw();
    }).catch(e => console.error('reizen.json', e));
  }
  function show(r) {
    open = r; const trip = document.getElementById('trip'); if (trip && !trip.hidden) document.getElementById('shut').click(); // one card at a time
    card ||= document.body.appendChild(el('section', '', { id: 'reis' })); card.hidden = false;
    const shut = el('button', '×', { type: 'button', onclick: () => { close(); Kaart.redraw(); } }); shut.setAttribute('aria-label', 'Sluiten');
    const links = el('p'); for (const a of [link('Website van de maker', r.website), link('Bron van de GPX', r.bron), r.licentieUrl && link('Licentie: ' + r.licentie, r.licentieUrl)]) if (a) links.append(a);
    card.replaceChildren(shut, el('h2', r.titel), el('p', `Reis van ${r.maker} in ${r.jaar}, met ${nf.format(r.km)} km fietsspoor op deze kaart`), links);
    if (r.licentie === 'geen') card.append(el('p', r.voorbehoud ? 'De maker biedt deze track zelf aan, maar behoudt alle rechten. We hebben nog geen toestemming gekregen.' : 'De maker zette deze track zelf online, zonder licentie. We hebben nog geen toestemming gevraagd.'));
    if (r.licentie === 'toestemming') card.append(el('p', 'Deze track staat hier met toestemming van de maker.'));
    card.append(el('p', 'Dit is geen bewegwijzerde route. Kijk zelf na of wegen en grenzen nu open en veilig zijn. De lijn is vereenvoudigd' + (r.heel ? '.' : ', zonder begin en einde.') + (r.delen.some(d => d[0] !== 'fiets') ? ' Stippellijn: ander vervoer of een ruwe schets van de maker.' : '')), el('p'));
    card.lastChild.append(link('Jouw reis? Vraag om ze te verwijderen', 'https://github.com/bresc007/fietskaart/issues'));
  }
  function close() { open = null; if (card) card.hidden = true; }
  function trace(cx, p, { sx, sy }) { let X = 0, Y = 0; for (let i = 0; i < p.length; i += 2) { const x = sx(p[i]), y = sy(p[i + 1]); if (!i || Math.abs(p[i] - p[i - 2]) > .5) cx.moveTo(x, y); else if (Math.abs(x - X) + Math.abs(y - Y) > 1.5 || i === p.length - 2) cx.lineTo(x, y); else continue; X = x; Y = y; } }
  function draw(cx, map, top) {
    if (!on || top && !open) return; const lw = Math.max(1, Math.min(5, 1.7 + Math.log2(map.k / 9000) * .45)); cx.save(); cx.strokeStyle = getComputedStyle(box.querySelector('input')).accentColor;
    for (const r of top ? [open] : all) for (const dashed of [false, true]) { cx.setLineDash(dashed ? [2, 7] : []); cx.lineWidth = lw * (r === open ? 1.9 : 1.1); cx.beginPath(); for (const l of r.lines) if ((l.by !== 'fiets') === dashed) trace(cx, l.p, map); cx.stroke(); }
    cx.restore();
  }
  function find(x, y, map) { // the journey under a tap
    let hit = null, best = 10; if (on) for (const r of all) for (const { p } of r.lines) for (let i = 2; i < p.length; i += 2) {
      if (Math.abs(p[i] - p[i - 2]) > .5) continue; const a = map.sx(p[i - 2]) - x, b = map.sy(p[i - 1]) - y, c = map.sx(p[i]) - x - a, d = map.sy(p[i + 1]) - y - b, t = Math.max(0, Math.min(1, -(a * c + b * d) / (c * c + d * d || 1))), q = Math.hypot(a + t * c, b + t * d); if (q < best) { best = q; hit = r; } }
    return hit && { label: 'Fietsreis: ' + hit.titel, show: () => { show(hit); Kaart.redraw(); } };
  }
  start();
})();
