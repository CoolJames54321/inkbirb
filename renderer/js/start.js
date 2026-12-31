// The screen Inkbirb opens with: start a new project or go back to a recent one.
import { S } from './store.js';
import { h, menu, toast } from './ui.js';
import { C, cloud, onCollab, join } from './collab.js';
import { thumb } from './library.js';
const N = window.native; let el = null, list = [], act = null, since = 0;
export const startOpen = () => !!el;
export function hideStart() { el?.remove(); el = null; document.body.classList.remove('starting'); }
const when = t => { const d = new Date(t), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), ago = Math.round((day(n) - day(d)) / 864e5); return ago < 1 ? 'Today, ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'long', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) }); };
/** Whether a recent project can be opened right now, and what to say if not. */
function status(r) {
  if (!r.sid) return r.missing ? { say: 'File not found' } : { ok: true, say: when(r.time) }; const c = C.cloud; if (!c.configured) return { say: 'Currently offline' }; if (!c.ready) return { say: 'Checking...' }; if (!c.user) return { sign: true, say: 'Sign in to open' };
  const p = c.shared.find(x => x.sid === r.sid); if (C.sid === r.sid && C.status) return { say: C.status }; if (p) return p.live ? { ok: true, live: true, say: 'Online now' } : { say: 'Currently offline' }; return !c.online ? { say: performance.now() - since < 6000 ? 'Checking...' : 'No internet connection' } : { say: performance.now() - since < 6000 ? 'Checking...' : 'No longer shared with you' };
}
const open = r => { const s = status(r); if (s.sign) return cloud('signIn').then(() => { if (!C.cloud.user) toast('Finish signing in with Google in your browser.'); }).catch(e => toast(e.message, 'err')); if (s.ok) return r.sid ? join(r.sid) : act.open(r.path); };
function item(r) {
  const s = status(r), b = h('button.rc' + (s.live ? '.live' : ''), { type: 'button', disabled: !s.ok && !s.sign, title: r.path || null, onclick: () => open(r) }, r.pic ? h('img', { src: r.pic, alt: '' }) : h('i.nopic'), h('span.rn', null, h('span.tn', null, r.name), r.sid && h('small', null, `Shared by ${r.owner}`)), h('span.rs', null, s.say)), row = h('div', { role: 'listitem' }, b);
  row.oncontextmenu = e => { e.preventDefault(); menu(e, [!r.sid && !r.missing && { label: 'Show in folder', on: () => N.showFile(r.path) }, { label: 'Remove from this list', on: async () => { await N.recentRemove(r.key); list = list.filter(x => x !== r); draw(); } }]); }; return row;
}
function draw() {
  if (!el) return; const at = el.querySelector('.rcl')?.scrollTop || 0, f = [...el.querySelectorAll('button')].indexOf(document.activeElement);
  el.replaceChildren(h('div.stc', null, h('div.sth', null, h('img', { src: 'icon.png', alt: '', width: 44, height: 44 }), h('b', null, 'Inkbirb')), h('button.rc.big', { type: 'button', onclick: act.fresh }, 'New...'), h('button.rc.big', { type: 'button', onclick: () => act.open() }, 'Open...'), list.length > 0 && h('h2', { id: 'rch' }, 'Recents'), list.length > 0 && h('div.rcl', { role: 'list', 'aria-labelledby': 'rch' }, list.map(item))));
  const l = el.querySelector('.rcl'); if (l) l.scrollTop = at; if (f >= 0) el.querySelectorAll('button')[f]?.focus();
}
export async function showStart(o) { act = o; since = performance.now(); try { list = await N.recents(); } catch (e) { console.warn(e); list = []; } hideStart(); el = h('div', { id: 'start' }); document.body.append(el); document.body.classList.add('starting'); draw(); setTimeout(draw, 6100); }
/** Remember a small picture of the open project for this screen. */
export function keepPicture(key) {
  const s = Object.values(S.p.scenes).find(s => s.layers.some(l => l.cells?.some(c => c.objs?.length) || l.draws?.some(d => d.objs.length) || l.type === 'video')), d = Object.values(S.p.drawings).find(d => d.objs.length), it = s ? { id: s.id, type: 'scene' } : d && { id: d.id, type: 'drawing' }; if (!it) return;
  try { const c = thumb(it, 80, 45); if (!c.getContext) return; const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); N.recentPicture(key, o.toDataURL('image/jpeg', .75)); } catch (e) { console.warn(e); }
}
onCollab(draw); window.addEventListener('paste', e => { if (el) e.stopImmediatePropagation(); }, true);
