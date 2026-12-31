// SPDX-License-Identifier: AGPL-3.0-only
// Shared by all tabs: the feedback panel, and a link that hands a ride to an open source route planner.
{
const REPO = 'https://github.com/bresc007/fietskaart', PLANNER = 'https://brouter.de/brouter-web/';
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// points: [longitude, latitude] in riding order. The hash format is the one BRouter-Web reads: https://github.com/nrenner/brouter-web
window.Delen = {
  planner(points) {
    const q = points.map(([x, y]) => [((x + 540) % 360 - 180).toFixed(5), y.toFixed(5)].join(',')).filter((p, i, a) => p !== a[i - 1]), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), z = Math.max(3, Math.min(14, Math.floor(Math.log2(360 / Math.max(x1 - x0, (y1 - y0) * 1.8, .01)))));
    return `${PLANNER}#map=${z}/${((y0 + y1) / 2).toFixed(4)}/${((x0 + x1) / 2).toFixed(4)}/standard&lonlats=${q.join(';')}`;
  },
};
document.head.append(el('style', { textContent: `
nav #fb{margin-left:auto;border:0;background:none;padding:9px 10px 6px;color:var(--soft);text-decoration:underline;text-underline-offset:3px;font:inherit;cursor:pointer}
@media(max-width:720px){nav #fb{font-size:15px}}
@media(max-width:430px){nav{gap:0!important;padding:0 2px!important}nav a,nav #fb{font-size:14px!important;padding-left:6px!important;padding-right:6px!important;white-space:nowrap}}
#fbd{width:min(440px,calc(100% - 24px));border:1px solid var(--line);background:var(--panel);color:var(--ink);padding:16px}
#fbd::backdrop{background:rgb(0 0 0/.45)}#fbd h2{font-size:22px;line-height:1.1;margin:0 40px 6px 0}#fbd p{margin:0 0 10px;font-size:15px}
#fbd textarea{display:block;width:100%;height:120px;resize:vertical;border:1px solid var(--soft);background:var(--bg);color:inherit;font:inherit;padding:8px 10px;margin-bottom:10px}
#fbd div{display:flex;flex-wrap:wrap;gap:8px}#fbd div button{flex:1 1 150px;min-height:44px;padding:8px 14px;border:1px solid var(--path);background:none;color:var(--path);font:inherit;font-weight:600;cursor:pointer}
#fbd div button:first-child{background:var(--path);color:var(--bg)}#fbd .x{position:absolute;top:4px;right:4px;width:44px;height:44px;border:0;background:none;color:inherit;font-size:24px;cursor:pointer}
a.plan{display:inline-block;padding:11px 0;color:var(--path);font-size:15px}` }));
const text = el('textarea', { id: 'fbt', maxLength: 1500, placeholder: 'Wat vind je goed, wat mis je, wat klopt er niet?' }); text.setAttribute('aria-label', 'Je feedback');
const copy = el('button', { type: 'button', textContent: 'Kopieer' }), post = el('button', { type: 'button', textContent: 'Zet op GitHub' }), shut = el('button', { type: 'button', className: 'x', textContent: '×' }); shut.setAttribute('aria-label', 'Sluiten');
const note = el('p', {}); note.setAttribute('aria-live', 'polite');
const box = el('dialog', { id: 'fbd' }, shut, el('h2', { textContent: 'Wat vind je ervan?' }), el('p', { textContent: 'Dit is een open project van Dinsdag XYZ, Brecht Soenen. Feedback en ideeën zijn welkom.' }), text, note, el('div', {}, copy, post)); box.setAttribute('aria-label', 'Feedback');
const HELP = 'Kopieer je tekst en stuur die naar wie je de kaart doorgaf. Heb je een GitHub-account, dan kun je hem daar openbaar plaatsen.';
document.body.append(box);
copy.onclick = async () => { if (!text.value.trim()) return text.focus(); try { await navigator.clipboard.writeText(text.value); } catch { text.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} if (!ok) { note.textContent = 'Kopiëren lukt niet vanzelf. De tekst is geselecteerd, kopieer hem zelf.'; return; } } note.textContent = 'Gekopieerd. Plak hem in een bericht aan wie je de kaart doorgaf.'; };
post.onclick = () => { const a = el('a', { href: `${REPO}/issues/new?title=${encodeURIComponent('Feedback: ' + document.title)}&body=${encodeURIComponent(text.value)}`, target: '_blank', rel: 'noopener' }); box.append(a); a.click(); a.remove(); };
shut.onclick = () => box.close(); box.addEventListener('click', e => { if (e.target === box) box.close(); });
const open = el('button', { id: 'fb', type: 'button', textContent: 'Feedback' }); open.onclick = () => { note.textContent = HELP; box.showModal(); }; document.querySelector('nav').append(open);
}
