import { S, commit, on } from './store.js';
import { h, btn, drag, menu, num } from './ui.js';
import { hex2rgb, rgb2hex, rgb2hsv, hsv2rgb, clamp, mkCanvas } from './util.js';

const saved = (() => { try { return JSON.parse(localStorage.getItem('tools')) || {}; } catch { return {}; } })();
export const tools = {
  tool: 'pixel', color: '#000000', prev: '#ffffff', recent: [], ...saved,
  set: { pixel: { size: 4, op: 100, smooth: 30 }, brush: { size: 28, fade: 50, op: 100, smooth: 30 }, eraser: { size: 28, fade: 0, hard: true, op: 100, smooth: 10 }, fill: { tol: 40, gap: 0, all: true }, shape: { size: 4, solid: false, soft: false }, select: { mode: 'area' }, ...(saved.set || {}) }
};
tools.tool = 'pixel';
const subs = new Set(); let hsv = rgb2hsv(...hex2rgb(tools.color));
export const onTools = f => { subs.add(f); return () => subs.delete(f); };
export function setTools(o, why = 'tool') { Object.assign(tools, o); try { localStorage.setItem('tools', JSON.stringify({ color: tools.color, prev: tools.prev, recent: tools.recent, set: tools.set })); } catch { } for (const f of [...subs]) f(why); }
export const setOpt = (tool, o) => { tools.set[tool] = { ...tools.set[tool], ...o }; setTools({}, 'opt'); };
export function setColor(hex, keep) { if (!keep) hsv = rgb2hsv(...hex2rgb(hex)); setTools({ color: hex }, 'color'); }
export const usedColor = c => { if (tools.recent[0] !== c) setTools({ recent: [c, ...tools.recent.filter(x => x !== c)].slice(0, 12) }, 'recent'); };

/** Hue ring with a saturation/brightness square inside. */
export function wheel(size, get, set) {
  const R = size / 2, r1 = R - 2, r0 = R - 17, q = Math.floor(r0 * .7) * 2 - 6, o = R - q / 2, dpr = Math.max(1, devicePixelRatio), c = mkCanvas(size * dpr, size * dpr); c.className = 'wheel'; c.style.width = c.style.height = size + 'px';
  const ring = mkCanvas(size * dpr, size * dpr), rg = ring.getContext('2d'); rg.scale(dpr, dpr); const cg = rg.createConicGradient(0, R, R); for (let i = 0; i <= 12; i++) cg.addColorStop(i / 12, `hsl(${i * 30} 100% 50%)`); rg.strokeStyle = cg; rg.lineWidth = r1 - r0; rg.beginPath(); rg.arc(R, R, (r0 + r1) / 2, 0, 7); rg.stroke();
  const draw = () => {
    const [hu, s, v] = get(), g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(ring, 0, 0); g.scale(dpr, dpr);
    g.fillStyle = `hsl(${hu} 100% 50%)`; g.fillRect(o, o, q, q); let l = g.createLinearGradient(o, 0, o + q, 0); l.addColorStop(0, '#fff'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(o, o, q, q); l = g.createLinearGradient(0, o, 0, o + q); l.addColorStop(0, 'rgba(0,0,0,0)'); l.addColorStop(1, '#000'); g.fillStyle = l; g.fillRect(o, o, q, q);
    const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke(); g.lineWidth = 1.7; g.strokeStyle = '#fff'; g.stroke(); };
    const a = hu * Math.PI / 180, m = (r0 + r1) / 2; dot(R + Math.cos(a) * m, R + Math.sin(a) * m, 6); dot(o + s * q, o + (1 - v) * q, 5);
  };
  c.onpointerdown = e => {
    const b = c.getBoundingClientRect(), at = ev => [ev.clientX - b.left, ev.clientY - b.top], [x0, y0] = at(e), inRing = Math.hypot(x0 - R, y0 - R) > r0 - 2;
    const mv = ev => { const [x, y] = at(ev), [hu, s, v] = get(); if (inRing) set([(Math.atan2(y - R, x - R) * 180 / Math.PI + 360) % 360, s, v]); else set([hu, clamp((x - o) / q, 0, 1), 1 - clamp((y - o) / q, 0, 1)]); draw(); }; mv(e); drag(e, mv);
  };
  c.draw = draw; draw(); return c;
}
export function colorPanel() {
  const set = v => { hsv = v; setColor(rgb2hex(...hsv2rgb(...v)), true); }, w = wheel(176, () => hsv, set), hexIn = h('input.in.hex', { 'aria-label': 'Hex color', maxlength: '7', spellcheck: 'false' });
  hexIn.onchange = () => { let v = hexIn.value.trim().replace(/^#?/, '#').toLowerCase(); if (/^#[0-9a-f]{3}$/.test(v)) v = '#' + [...v.slice(1)].map(x => x + x).join(''); if (/^#[0-9a-f]{6}$/.test(v)) setColor(v); paint(); }; hexIn.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') hexIn.blur(); };
  const now = h('button.cnow', { title: 'Current color', type: 'button' }), prev = h('button.cprev', { title: 'Swap with the other color (X)', type: 'button', onclick: swapColors });
  const f = ['H', 'S', 'V'].map((n, i) => num({ label: n, min: 0, max: i ? 100 : 360, value: 0, slider: false, width: 34, on: v => { const c = [...hsv]; c[i] = i ? v / 100 : v; set(c); w.draw(); } }));
  const rec = h('div.sws'), pal = h('div.sws');
  const sw = (c, i) => h('button.sw' + (c === tools.color ? '.on' : ''), { type: 'button', style: { background: c }, title: c, 'aria-label': c, onclick: () => setColor(c), oncontextmenu: i === undefined ? null : e => { e.preventDefault(); menu(e, [{ label: 'Remove from palette', icon: 'trash-2', on: () => commit('Remove swatch', d => { d.palette.splice(i, 1); }) }, { label: 'Replace with current color', on: () => commit('Replace swatch', d => { d.palette[i] = tools.color; }) }]); } });
  const paint = () => { hexIn.value = tools.color; now.style.background = tools.color; prev.style.background = tools.prev; f[0].set(hsv[0]); f[1].set(hsv[1] * 100); f[2].set(hsv[2] * 100); w.draw(); rec.replaceChildren(...tools.recent.map(c => sw(c))); pal.replaceChildren(...S.p.palette.map(sw), btn('plus', 'Add current color to palette', () => commit('Add swatch', d => { if (!d.palette.includes(tools.color)) d.palette.push(tools.color); }), { cls: 'swadd', size: 12 })); };
  onTools(y => { if (y === 'color' || y === 'recent') paint(); }); let lastPal; on(() => { if (S.p.palette !== lastPal) { lastPal = S.p.palette; paint(); } }); paint();
  return h('div.cpanel', null, h('div.cw', null, w, h('div.cside', null, h('div.cpair', null, prev, now), hexIn, h('div.hsv', null, f))), h('div.swl', null, 'Recent'), rec, h('div.swl', null, 'Palette'), pal);
}
export const swapColors = () => { const c = tools.color; setTools({ prev: c }); setColor(prevOf(c)); };
let other = tools.prev; const prevOf = c => { const o = other; other = c; return o; };
/** Small color input that opens the native-free wheel in a popover. */
export function colorField(value, onInput, { end, allowNone } = {}) {
  const b = h('button.cf', { type: 'button', title: value || 'None', 'aria-label': 'Choose color', style: { background: value || 'transparent' } }); if (!value) b.classList.add('none');
  b.onclick = e => {
    e.preventDefault(); document.querySelector('.pop')?.remove(); let v = rgb2hsv(...hex2rgb(value && value[0] === '#' ? value : '#ffffff')); const inp = h('input.in.hex', { value: value || '', 'aria-label': 'Hex color', maxlength: '7' });
    const put = c => { value = c; b.style.background = c || 'transparent'; b.classList.toggle('none', !c); inp.value = c || ''; onInput(c); }, w = wheel(160, () => v, x => { v = x; put(rgb2hex(...hsv2rgb(...x))); });
    inp.onkeydown = ev => ev.stopPropagation(); inp.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(inp.value)) { v = rgb2hsv(...hex2rgb(inp.value)); put(inp.value.toLowerCase()); w.draw(); } };
    const p = h('div.pop', null, w, h('div.poprow', null, inp, allowNone && h('button.tb', { type: 'button', onclick: () => { put(null); close(); } }, 'None')), h('div.sws', null, S.p.palette.map(c => h('button.sw', { type: 'button', style: { background: c }, title: c, onclick: () => { v = rgb2hsv(...hex2rgb(c)); put(c); w.draw(); } }))));
    (b.closest('dialog') || document.body).append(p); const r = b.getBoundingClientRect(); p.style.left = clamp(r.right - p.offsetWidth, 6, innerWidth - p.offsetWidth - 6) + 'px'; p.style.top = clamp(r.bottom + 6, 6, innerHeight - p.offsetHeight - 6) + 'px';
    const close = () => { p.remove(); window.removeEventListener('pointerdown', out, true); end?.(); }, out = ev => { if (!p.contains(ev.target)) close(); }; setTimeout(() => window.addEventListener('pointerdown', out, true));
  };
  return b;
}
