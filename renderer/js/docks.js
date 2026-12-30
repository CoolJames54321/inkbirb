// Dockable panels: every panel has a title bar and can be moved between sides, floated, closed and reopened.
import { h, icon, drag } from './ui.js';
import { clamp } from './util.js';
const reg = new Map(), subs = new Set(); let layouts = {}, name = null, state = {};
const KEY = 'docks1', colL = () => document.getElementById('left'), colR = () => document.getElementById('right');
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { } for (const f of subs) f(); };
export const onDocks = f => subs.add(f);
export function dock(id, title, body, { fill } = {}) {
  const tt = h('span.tn', null, title), el = h('section.dock' + (fill ? '.fill' : ''), { 'aria-label': title, data: { id } }, h('div.dt', { ondblclick: () => toggleFloat(id) }, tt, h('button', { title: 'Float or dock this panel', onclick: () => toggleFloat(id) }, icon('dock', 12)), h('button', { title: 'Close (reopen it from Panels in the toolbar)', onclick: () => setOpen(id, false) }, icon('x', 11))), h('div.db', null, body), h('i.dg'));
  el.querySelector('.dt').onpointerdown = e => { if (!e.target.closest('button') && !e.button) moveDock(e, id); }; el.querySelector('.dg').onpointerdown = e => { const r = el.getBoundingClientRect(); e.preventDefault(); drag(e, ev => { const f = state[name].float[id]; f.w = clamp(ev.clientX - r.left, 150, 900); f.h = clamp(ev.clientY - r.top, 60, 900); place(el, f); }, save); };
  el.addEventListener('pointerdown', () => { if (el.classList.contains('float')) for (const d of document.querySelectorAll('.dock.float')) d.style.zIndex = d === el ? 61 : 60; }, true);
  reg.set(id, { id, title, el, body, setTitle: t => { tt.textContent = t; } }); return reg.get(id);
}
export const getDock = id => reg.get(id);
const place = (el, f) => Object.assign(el.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h ? f.h + 'px' : '' });
export function setLayouts(l) { layouts = l; try { state = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { state = {}; } }
function st() { const d = layouts[name], s = state[name] ||= { left: [...d.left], right: [...d.right], float: {}, closed: [...(d.closed || [])], h: {}, v: 4 }; if (s.v === 3) { s.v = 4; if (name === 'anim') { for (const id of ['layer', 'onion']) delete s.h[id]; s.left = [...s.left.filter(i => i !== 'onion'), ...(s.left.includes('onion') ? ['onion'] : [])]; } } if (s.v === 2) { s.v = 4; if (name === 'anim' && d.left.every(id => s.left.includes(id))) { s.left = [...d.left, ...s.left.filter(id => !d.left.includes(id))]; for (const id of d.left) delete s.h[id]; } } if (s.v !== 4) { s.v = 4; s.left = [...d.left.filter(id => s.left.includes(id)), ...s.left.filter(id => !d.left.includes(id))]; for (const id of d.closed || []) if (!s.closed.includes(id)) s.closed.push(id); s.h = {}; } const all = [...d.left, ...d.right]; for (const id of all) if (![...s.left, ...s.right, ...Object.keys(s.float)].includes(id)) (d.left.includes(id) ? s.left : s.right).push(id); for (const c of ['left', 'right']) s[c] = s[c].filter(i => all.includes(i)); return s; }
export function showLayout(n) { name = n; render(); }
export function render() {
  const s = st(); for (const [c, el] of [['left', colL()], ['right', colR()]]) {
    const ids = s[c].filter(i => !s.closed.includes(i)), kids = []; ids.forEach((id, i) => { const d = reg.get(id).el; d.classList.remove('float'); d.style.cssText = ''; if (s.h[id] && i < ids.length - 1) { d.style.flex = `0 0 ${s.h[id]}px`; } kids.push(d); if (i < ids.length - 1) { const sp = h('div.split.y'); sp.onpointerdown = e => { const h0 = d.offsetHeight, y = e.clientY; drag(e, ev => { s.h[id] = Math.max(24, h0 + ev.clientY - y); d.style.flex = `0 0 ${s.h[id]}px`; }, save); }; kids.push(sp); } });
    el.replaceChildren(...kids); el.hidden = !ids.length; const sp = document.getElementById('s' + c); if (sp) sp.hidden = !ids.length;
  }
  document.querySelectorAll('body > .dock').forEach(d => d.remove()); for (const [id, f] of Object.entries(s.float)) if (!s.closed.includes(id) && reg.has(id)) { const d = reg.get(id).el; d.classList.add('float'); d.style.cssText = ''; f.x = clamp(f.x, 0, innerWidth - 60); f.y = clamp(f.y, 0, innerHeight - 30); place(d, f); document.body.append(d); }
}
export const dockList = () => { const s = st(), d = layouts[name]; return [...d.left, ...d.right].map(id => ({ id, title: reg.get(id).title, open: !s.closed.includes(id) })); };
export function setOpen(id, open) { const s = st(); s.closed = s.closed.filter(x => x !== id); if (!open) s.closed.push(id); render(); save(); }
export function resetDocks() { state = {}; render(); save(); }
function detach(s, id) { s.left = s.left.filter(x => x !== id); s.right = s.right.filter(x => x !== id); delete s.float[id]; }
function toggleFloat(id) { const s = st(), el = reg.get(id).el, r = el.getBoundingClientRect(); if (s.float[id]) { detach(s, id); (layouts[name].left.includes(id) ? s.left : s.right).push(id); } else { detach(s, id); s.float[id] = { x: Math.round(clamp(r.left + (r.left < innerWidth / 2 ? 230 : -260), 10, innerWidth - 260)), y: Math.round(r.top + 10), w: Math.round(r.width), h: Math.round(Math.max(r.height, 90)) }; } render(); save(); }
function moveDock(e, id) {
  const s = st(), el = reg.get(id).el, r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY, mark = h('div.dmark'); let on = false, target = null;
  drag(e, ev => {
    if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; if (!on) { on = true; const f = s.float[id] || { w: Math.round(r.width), h: Math.round(Math.max(r.height, 60)) }; detach(s, id); s.float[id] = f; } Object.assign(s.float[id], { x: ev.clientX - dx, y: ev.clientY - dy });
    if (!el.classList.contains('float')) render(); else place(el, s.float[id]); target = null; mark.remove();
    for (const [c, col] of [['left', colL()], ['right', colR()]]) { const b = col.getBoundingClientRect(), z = document.getElementById('main').getBoundingClientRect(), inside = col.hidden ? (c === 'left' ? ev.clientX < 40 : ev.clientX > innerWidth - 40) : ev.clientX >= b.left && ev.clientX <= b.right; if (!inside || ev.clientY < z.top) continue; const ds = [...col.querySelectorAll('.dock')]; let i = ds.findIndex(d => { const q = d.getBoundingClientRect(); return ev.clientY < q.top + q.height / 2; }); if (i < 0) i = ds.length; target = { c, before: ds[i]?.dataset.id }; const y = ds[i] ? ds[i].getBoundingClientRect().top : ds.length ? ds[ds.length - 1].getBoundingClientRect().bottom - 4 : z.top; Object.assign(mark.style, { left: (col.hidden ? (c === 'left' ? 0 : innerWidth - 40) : b.left) + 'px', width: (col.hidden ? 40 : b.width) + 'px', top: y + 'px' }); document.body.append(mark); }
  }, () => { mark.remove(); if (!on) return; if (target) { detach(s, id); const a = s[target.c], i = target.before ? a.indexOf(target.before) : a.length; a.splice(i < 0 ? a.length : i, 0, id); } render(); save(); });
}
