import { icons } from './icons.js';
import { clamp, round } from './util.js';
export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'); const el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' ');
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'style' && typeof v === 'object') { for (const [a, b] of Object.entries(v)) if (a.startsWith('--')) el.style.setProperty(a, b); else el.style[a] = b; }
    else if (k === 'class') el.className = (el.className + ' ' + v).trim();
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
const add = (el, kids) => { for (const k of kids) { if (k === null || k === undefined || k === false) continue; if (Array.isArray(k)) add(el, k); else el.append(k); } };
export const put = (el, ...kids) => add(el, kids);
export const icon = (n, size = 16) => { const s = h('span.ic'); s.innerHTML = icons[n] || ''; s.firstChild?.setAttribute('width', size); s.firstChild?.setAttribute('height', size); return s; };
export const btn = (ic, title, onClick, o = {}) => h('button.b' + (o.on ? '.on' : '') + (o.cls ? '.' + o.cls : ''), { type: 'button', title: title + (o.key ? ` (${o.key})` : ''), 'aria-label': title, 'aria-pressed': o.on === undefined ? null : String(!!o.on), disabled: !!o.disabled, ...(o.press ? { onpointerdown: e => { if (!e.button) onClick(e); }, onkeydown: e => { if (e.key === 'Enter') onClick(e); } } : { onclick: onClick }) }, ic && icon(ic, o.size), o.text && h('span', null, o.text));

/** Drag helper: calls move/end with the pointer event until release. */
export function drag(e, move, end) {
  const t = e.currentTarget || e.target, id = e.pointerId; try { t.setPointerCapture(id); } catch { }
  const mv = ev => { if (ev.pointerId === id) move(ev); };
  const up = ev => { if (ev.pointerId !== id) return; window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); try { t.releasePointerCapture(id); } catch { } end?.(ev); };
  window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
}

let openMenu = null;
export const closeMenu = () => { if (openMenu) { openMenu.remove(); openMenu = null; } };
/** items: [{label, icon, key, on, danger, disabled, checked, items}] or '-' */
export function menu(at, items, { width } = {}) {
  closeMenu();
  const m = h('div.menu', { role: 'menu', style: { minWidth: (width || 190) + 'px' } });
  for (const it of items) {
    if (!it) continue; if (it === '-') { m.append(h('hr')); continue; } if (it.head) { m.append(h('div.menu-h', null, it.head)); continue; }
    m.append(h('button.mi' + (it.danger ? '.danger' : ''), { role: 'menuitem', type: 'button', disabled: !!it.disabled, onclick: () => { closeMenu(); it.on?.(); } }, h('span.mi-i', null, it.checked ? icon('check', 14) : it.icon ? icon(it.icon, 14) : ''), h('span.mi-l', null, it.label), it.key && h('kbd', null, it.key)));
  }
  document.body.append(m); openMenu = m;
  let x, y; if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.left; y = r.bottom + 4; if (y + m.offsetHeight > innerHeight - 6) y = r.top - m.offsetHeight - 4; } else { x = at.clientX; y = at.clientY; }
  m.style.left = clamp(x, 6, Math.max(6, innerWidth - m.offsetWidth - 6)) + 'px'; m.style.top = clamp(y, 6, Math.max(6, innerHeight - m.offsetHeight - 6)) + 'px';
  m.querySelector('.mi:not(:disabled)')?.focus({ preventScroll: true });
}
window.addEventListener('pointerdown', e => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
window.addEventListener('keydown', e => {
  if (!openMenu) return; const f = [...openMenu.querySelectorAll('.mi:not(:disabled)')], i = f.indexOf(document.activeElement);
  if (e.key === 'Escape') closeMenu(); else if (e.key === 'ArrowDown') f[(i + 1) % f.length]?.focus(); else if (e.key === 'ArrowUp') f[(i - 1 + f.length) % f.length]?.focus(); else return;
  e.preventDefault(); e.stopPropagation();
}, true);

/** Modal dialog. Resolves with the value given to done(), or null when dismissed. */
export function dialog(title, build, { width = 420, ok = 'OK', cancel = 'Cancel', danger, extra } = {}) {
  return new Promise(res => {
    let val = null; const done = v => { val = v; d.close(); };
    const body = h('div.dlg-b'), d = h('dialog.dlg', { style: { width: width + 'px' } });
    const get = build(body, done);
    const f = h('form', { onsubmit: e => { e.preventDefault(); const v = get ? get() : true; if (v !== undefined) done(v); } }, h('div.dlg-t', { onpointerdown: e => { if (e.target.closest('button')) return; const r = d.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; d.style.margin = '0'; d.style.left = r.left + 'px'; d.style.top = r.top + 'px'; drag(e, ev => { d.style.left = ev.clientX - x + 'px'; d.style.top = clamp(ev.clientY - y, 0, innerHeight - 30) + 'px'; }); } }, h('h2', null, title), h('button', { type: 'button', title: 'Close', onclick: () => d.close() }, icon('x', 12))), body,
      (ok || cancel) && h('div.dlg-f', null, extra && h('button.tb', { type: 'button', onclick: () => done(extra.value) }, extra.label), h('span.sp'), ok && h('button.tb.pri' + (danger ? '.danger' : ''), { type: 'submit' }, ok), cancel && h('button.tb', { type: 'button', onclick: () => d.close() }, cancel)));
    d.append(f); d.addEventListener('close', () => { d.remove(); res(val); }); d.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(d); d.showModal(); (d.querySelector('[data-focus]') || d.querySelector('.pri'))?.focus(); d.querySelector('input[data-focus]')?.select?.();
  });
}
export const ask = (title, value = '', ok = 'OK') => dialog(title, b => { const i = h('input.in', { value, 'data-focus': true, 'aria-label': title, maxlength: '120' }); b.append(i); return () => i.value.trim() || undefined; }, { width: 360, ok });
export const confirm = (title, text, ok = 'Delete', danger = true) => dialog(title, b => { b.append(h('p', null, text)); return () => true; }, { width: 400, ok, danger });
/** The status bar replaces pop-up messages. Hints describe the current tool, messages replace them briefly. */
let hintText = '', hintIcon = 'mouse-pointer-2', msgTo; const stat = (t, ic, bold) => { const e = document.getElementById('hint'); if (e) { e.replaceChildren(icon(ic, 18), h('span.tn' + (bold ? '.msg' : ''), null, t)); } };
export const setHint = (t, ic) => { hintText = t; if (ic) hintIcon = ic; if (!msgTo) stat(t, hintIcon); };
export function toast(text, kind = '') { clearTimeout(msgTo); if (kind === 'err') messageBox('Inkreel', text); stat(text, kind === 'err' ? 'warn' : 'check', true); msgTo = setTimeout(() => { msgTo = null; stat(hintText, hintIcon); }, 5000); }
export const messageBox = (title, text) => dialog(title, b => { b.append(h('div.mbox', null, icon('warn', 34), h('p', null, text))); return () => true; }, { width: 400, cancel: '' });
window.addEventListener('pointerover', e => { const t = e.target.closest?.('[title]'); if (msgTo) return; if (t && t.title.length > 3 && !t.closest('.stage')) stat(t.title, hintIcon); else stat(hintText, hintIcon); });
export const group = (title, ...kids) => h('fieldset.gb', null, title && h('legend', null, title), ...kids);

export const row = (label, ...c) => h('label.row', null, h('span.row-l', null, label), ...c);
export const select = (opts, value, on, title) => h('select.in', { title, 'aria-label': title, onchange: e => on(e.target.value) }, Object.entries(opts).map(([v, l]) => h('option', { value: v, selected: v === String(value) }, l)));
export const check = (label, value, on) => h('label.chk', null, h('input', { type: 'checkbox', checked: !!value, onchange: e => on(e.target.checked) }), h('span', null, label));
/** Number field with optional slider. curve>1 gives finer control at the low end. */
export function num({ label, value, min = -1e5, max = 1e5, step = 1, unit = '', slider = true, curve = 1, on, end, width, extra }) {
  const dp = step < 1 ? (step < .1 ? 2 : 1) : 0, span = max - min;
  const i = h('input.nu', { type: 'text', inputmode: 'decimal', value: round(value, dp), 'aria-label': label, style: width ? { width: width + 'px' } : null });
  const s = slider && h('input.sl', { type: 'range', min: 0, max: 1000, value: 1000 * ((clamp(value, min, max) - min) / span) ** (1 / curve), 'aria-label': label, tabIndex: -1 });
  const paint = () => s && s.style.setProperty('--p', s.value / 10 + '%'); paint();
  const spin = d => { const x = h('button', { type: 'button', tabIndex: -1, 'aria-label': (d > 0 ? 'Increase ' : 'Decrease ') + (label || 'value') }); x.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); if (e.button) return; const go = () => put(cur + d * step * (e.shiftKey ? 10 : 1)); go(); let n = 0; const t = setInterval(() => { if (++n > 6) go(); }, 50); const up = () => { clearInterval(t); window.removeEventListener('pointerup', up, true); end?.(cur); }; window.addEventListener('pointerup', up, true); }; return x; };
  const el = h('div.num' + (slider ? '' : '.ns'), null, label && h('span.num-l', { title: slider ? null : 'Drag to change' }, label), s, h('span.num-v', null, i, unit && h('em', null, unit), h('span.spin', null, spin(1), spin(-1))), extra);
  let cur = value;
  const put = (v, from) => { v = clamp(Math.round(v / step) * step, min, max); if (v === cur && from !== 'set') return; cur = v; if (from !== 'i') i.value = round(v, dp); if (from !== 's' && s) { s.value = 1000 * ((v - min) / span) ** (1 / curve); } paint(); if (from !== 'set') on?.(round(v, 3)); };
  if (s) { s.oninput = () => put(min + span * (s.value / 1000) ** curve, 's'); s.onchange = () => { end?.(cur); s.blur(); }; }
  i.onchange = () => { const v = parseFloat(i.value); if (!isNaN(v)) put(v); i.value = round(cur, dp); end?.(cur); };
  i.onfocus = () => i.select();
  i.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') i.blur(); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); put(cur + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); end?.(cur); } e.stopPropagation(); };
  const l = el.querySelector('.num-l');
  if (l && !slider) l.onpointerdown = e => { const x = e.clientX, v0 = cur; drag(e, ev => put(v0 + (ev.clientX - x) * step), () => end?.(cur)); };
  el.set = v => { if (document.activeElement !== i) put(v, 'set'); };
  return el;
}
/** Let the user drag a divider to resize a CSS variable. */
export function splitter(el, name, { min, max, dir = 'x', inv = false, names = [name] }) {
  const root = document.documentElement.style, nm = () => typeof name === 'function' ? name() : name;
  for (const n of names) try { const v = localStorage.getItem('ui.' + n); if (v) root.setProperty('--' + n, clamp(+v, min, max) + 'px'); } catch { }
  el.onpointerdown = e => { const n = nm(), s = dir === 'x' ? e.clientX : e.clientY, v0 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--' + n)); drag(e, ev => { const d = ((dir === 'x' ? ev.clientX : ev.clientY) - s) * (inv ? -1 : 1), v = clamp(v0 + d, min, max); root.setProperty('--' + n, v + 'px'); try { localStorage.setItem('ui.' + n, v); } catch { } }); };
}
export const typing = () => { const a = document.activeElement; return a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !['range', 'checkbox', 'button', 'radio'].includes(a.type))); };
export const modalOpen = () => !!document.querySelector('dialog[open]');
