import { S, commit, on, addItem, itemName, uniqueName, quiet, FOLDERS } from './store.js';
import { h, put, btn, icon, menu, ask, confirm, toast, dialog, select } from './ui.js';
import { uid, mkCanvas, fmtTime, Sc, rectOf, union } from './util.js';
import { cell } from './raster.js';
import { pending, waiting, image, mediaUrl, peaks, actx, audioBuffer, settle } from './media.js';
import { schedule } from './sequence.js';
import { renderScene, createScene } from './scene.js';
import { objectBox, isSmart } from './rig.js';
import { fitMat } from './scene.js';

export const nav = {}; // filled in by app.js: tab, openScene, openDrawing
export let dnd = null; // what is being dragged inside the app: {items:[ids]} or {make:'panel'}
export const setDnd = v => { dnd = v; document.body.classList.toggle('dragging', !!v); };
export const TYPE_ICON = { drawing: 'image', scene: 'clapperboard', smart: 'smart', audio: 'audio-lines', image: 'image', video: 'film' };

const packBox = s => { let u = null; for (const l of s.layers.filter(isSmart)) { const r = rectOf(objectBox(s, l, 0), 0, 0, 1, 1); u = union(u, r); } return u ? { x: u.x, y: u.y, w: Math.max(1, u.x2 - u.x), h: Math.max(1, u.y2 - u.y) } : { x: 0, y: 0, w: s.w, h: s.h }; };
const thumbs = new WeakMap(); let unfinished = false;
/** Small preview canvas for a library item. */
export function thumb(it, w = 104, hh = 62) {
  const src = it.type === 'scene' ? S.p.scenes[it.id] : it.type === 'drawing' ? S.p.drawings[it.id] : it; if (!src) return h('div.th');
  const k = w + 'x' + hh; let m = thumbs.get(src); if (!m) thumbs.set(src, m = {}); if (m[k]) { const c = m[k].cloneNode(); c.getContext('2d').drawImage(m[k], 0, 0); return c; }
  const c = mkCanvas(w * 2, hh * 2), g = c.getContext('2d'); c.className = 'th'; c.style.width = w + 'px'; c.style.height = hh + 'px'; const W = c.width, H = c.height; let done = true;
  if (it.type === 'drawing') { const f = fitMat(src.w, src.h, W, H); g.setTransform(...f); if (src.bg) { g.fillStyle = src.bg; g.fillRect(0, 0, src.w, src.h); } const r = cell(src.objs, src.w, src.h); g.beginPath(); g.rect(0, 0, src.w, src.h); g.clip(); g.imageSmoothingQuality = 'high'; if (r) g.drawImage(r.c, r.x, r.y); done = !src.objs.some(o => o.t === 'i' && !image(o.asset)); }
  else if (it.type === 'smart') { const s = { w: it.w, h: it.h, ow: it.w, oh: it.h, fps: 12, len: 1, bg: null, cam: { on: false, keys: [] }, layers: it.layers }, b = packBox(s), k = Math.min((W - 8) / b.w, (H - 8) / b.h); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); renderScene(g, s, 0, { base: [k, 0, 0, k, W / 2 - (b.x + b.w / 2) * k, H / 2 - (b.y + b.h / 2) * k], bg: false }); done = !pending.size; }
  else if (it.type === 'scene') { renderScene(g, src, 0, { base: fitMat(src.ow, src.oh, W, H), cam: true }); done = !pending.size; }
  else if (it.type === 'image') { const b = image(it.id); if (b) { const f = fitMat(b.width, b.height, W, H); g.setTransform(...f); g.drawImage(b, 0, 0); } else done = false; }
  else if (it.type === 'audio') { const p = peaks(it.id); if (p) { g.fillStyle = '#2f6b27'; const n = 60; for (let i = 0; i < n; i++) { let v = 0; for (let j = Math.floor(i / n * p.length); j < (i + 1) / n * p.length; j += 3) v = Math.max(v, p[j] || 0); const q = Math.max(2, v * H * .8); g.fillRect(i * W / n + 1, (H - q) / 2, W / n - 2, q); } } else done = false; }
  else if (it.type === 'video' && waiting.has(it.file)) done = false; else if (it.type === 'video') { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = mediaUrl(it.file); v.onloadeddata = () => { v.currentTime = Math.min(.5, it.dur / 4); }; v.onseeked = () => { const f = fitMat(it.w, it.h, W, H); g.setTransform(...f); g.drawImage(v, 0, 0, it.w, it.h); m[k] = c; v.onseeked = v.onloadeddata = null; v.removeAttribute('src'); v.load(); }; return c; }
  if (done) m[k] = c; else unfinished = true; return c;
}
let playing = null;
export function stopPreview() { if (playing) { playing.nodes.forEach(n => { try { n.stop(); } catch { } }); playing.cb?.(false); playing = null; } }
export async function previewAudio(id, cb) {
  const same = playing?.id === id; stopPreview(); if (same) return; const me = playing = { id, nodes: [], cb }; cb?.(true); await actx().resume(); audioBuffer(id); await settle(); if (playing !== me) return; const b = audioBuffer(id); if (!b) { stopPreview(); return toast('This audio could not be played.', 'err'); }
  me.nodes = schedule(actx(), [{ asset: id, at: 0, off: 0, dur: b.duration, rate: 1, gain: () => 1 }], 0, actx().currentTime + .03); if (me.nodes[0]) me.nodes[0].onended = () => { if (playing === me) stopPreview(); };
}
export async function importPaths(paths, folder) {
  const ids = []; for (const f of paths) { try { const it = await window.native.importFile(f); it.name = uniqueName(it.name, Object.values(S.p.lib.items).map(itemName)); commit('Import ' + it.name, d => addItem(d, it, folder)); ids.push(it.id); } catch (e) { if (e.message !== 'Cancelled') toast(e.message, 'err'); } }
  if (ids.length) toast(ids.length === 1 ? `Added ${itemName(S.p.lib.items[ids[0]])} to the library` : `Added ${ids.length} files to the library`); return ids;
}
export const importDialog = async (kind, folder) => importPaths(await window.native.importDialog(kind), folder);
/** Library ids for whatever was dropped, importing files from Windows if needed. */
export async function droppedItems(e) { if (dnd?.items) return dnd.items; const fs = [...(e.dataTransfer?.files || [])].map(f => window.native.pathFor(f)).filter(Boolean); return fs.length ? importPaths(fs) : []; }
export const acceptsDrop = e => !!dnd || [...(e.dataTransfer?.types || [])].includes('Files');

export function usage(ids, p = S.p) {
  const has = x => ids.has(x); let n = 0; n += p.board.items.filter(i => has(i.asset) || (i.audio || []).some(a => has(a.asset))).length; n += p.video.clips.filter(c => has(c.asset)).length; if (has(p.reel.music)) n++; for (const m of Object.values(p.mixes)) n += m.clips.filter(c => has(c.asset)).length;
  for (const s of Object.values(p.scenes)) for (const l of s.layers) { if (has(l.asset)) n++; for (const c of l.cells) for (const o of c.objs || []) if (o.t === 'i' && has(o.asset)) n++; for (const c of l.draws || []) for (const o of c.objs) if (o.t === 'i' && has(o.asset)) n++; } for (const d of Object.values(p.drawings)) for (const o of d.objs) if (o.t === 'i' && has(o.asset)) n++; return n;
}
export async function deleteItems(list) {
  const ids = new Set(list), n = usage(ids), one = list.length === 1 ? `“${itemName(S.p.lib.items[list[0]])}”` : `${list.length} items`;
  if (!await confirm(`Delete ${one}?`, n ? `Used in ${n} place${n > 1 ? 's' : ''} in this project. Those will be removed too. You can undo this.` : 'You can undo this.')) return false; stopPreview();
  commit('Delete ' + one, d => {
    for (const id of ids) { delete d.lib.items[id]; delete d.scenes[id]; delete d.drawings[id]; }
    d.board.items = d.board.items.filter(i => !ids.has(i.asset)); const have = new Set(d.board.items.map(i => i.id)); d.board.items = d.board.items.filter(i => i.type !== 'arrow' || (have.has(i.from) && have.has(i.to))); for (const i of d.board.items) if (i.audio) i.audio = i.audio.filter(a => !ids.has(a.asset)); d.video.clips = d.video.clips.filter(c => !ids.has(c.asset)); if (ids.has(d.reel.music)) d.reel.music = null; for (const m of Object.values(d.mixes)) m.clips = m.clips.filter(c => !ids.has(c.asset));
    for (const s of Object.values(d.scenes)) { s.layers = s.layers.filter(l => !ids.has(l.asset)); for (const l of s.layers) for (const c of [...l.cells, ...(l.draws || [])]) if (c.objs?.some(o => ids.has(o.asset))) c.objs = c.objs.filter(o => !ids.has(o.asset)); } for (const x of Object.values(d.drawings)) if (x.objs.some(o => ids.has(o.asset))) x.objs = x.objs.filter(o => !ids.has(o.asset));
    if (!d.scenes[d.activeScene]) d.activeScene = Object.keys(d.scenes)[0] || null;
  }); return true;
}
export async function renameItem(id) { const it = S.p.lib.items[id], n = await ask('Rename', itemName(it), 'Rename'); if (n) commit('Rename', d => { const t = it.type === 'scene' ? d.scenes[id] : it.type === 'drawing' ? d.drawings[id] : d.lib.items[id]; t.name = n; if (d.mixes[t.mix]) d.mixes[t.mix].name = n; }); }
export function duplicateItem(id) {
  const it = S.p.lib.items[id], nid = uid(it.type[0]); commit('Duplicate ' + itemName(it), d => { const k = it.type === 'scene' ? 'scenes' : 'drawings', src = S.p[k][id], c = JSON.parse(JSON.stringify(src)); c.id = nid; c.name = uniqueName(src.name, Object.values(S.p[k]).map(x => x.name)); if (k === 'scenes') { const m = new Map(c.layers.map(l => [l.id, uid('l')])); for (const l of c.layers) { l.id = m.get(l.id); if (l.parent) l.parent = m.get(l.parent) || null; if (l.folder) l.folder = m.get(l.folder) || null; } } d[k][nid] = c; addItem(d, { id: nid, type: it.type }, it.folder); }); return nid;
}
export function openItem(id, el) { const it = S.p.lib.items[id]; if (!it) return; if (it.type === 'smart') nav.placeObject(id); else if (it.type === 'scene') nav.openScene(id); else if (it.type === 'drawing') nav.openDrawing(id); else if (it.type === 'audio' && S.p.mixes[it.mix]) nav.openMix(it.mix); else if (it.type === 'audio') previewAudio(id, el && (v => el.classList.toggle('playing', v))); else viewMedia(it); }
const viewMedia = it => dialog(it.name, b => { put(b, it.type === 'video' ? h('video.view', { src: mediaUrl(it.file), controls: true, autoplay: true }) : h('img.view', { src: mediaUrl(it.file), alt: it.name })); }, { width: 760, ok: '', cancel: 'Close' });

export function libraryPanel() {
  const st = { q: '', view: 'grid', sort: 'added', open: new Set(FOLDERS.map(f => f[0])), sel: new Set(), last: null }; try { Object.assign(st, JSON.parse(localStorage.getItem('lib') || '{}'), { sel: new Set(), last: null, q: '' }); st.open = new Set(st.open); } catch { }
  const keep = () => { try { localStorage.setItem('lib', JSON.stringify({ view: st.view, sort: st.sort, open: [...st.open] })); } catch { } };
  const list = h('div.lib-l', { tabIndex: 0, 'aria-label': 'Library items' }), q = h('input.in', { placeholder: 'Search', type: 'search', 'aria-label': 'Search library' }); q.oninput = () => { st.q = q.value.toLowerCase(); draw(); }; q.onkeydown = e => e.stopPropagation();
  const viewB = h('span'), head = null;
  const el = h('section.lib', { 'aria-label': 'Library' }, head, h('div.lib-s', null, btn('import', 'Import files', () => importDialog(), { size: 18 }), btn('mic', 'Record audio', () => nav.record(), { size: 18, key: 'Ctrl+R' }), btn('folder-plus', 'New folder', () => newFolder(null), { size: 18 }), q, btn('arrow-up-down', 'Sort', e => menu(e.currentTarget, [['added', 'Newest first'], ['name', 'Name'], ['type', 'Type']].map(([k, l]) => ({ label: l, checked: st.sort === k, on: () => { st.sort = k; keep(); draw(); } })))), viewB), list);
  async function newFolder(parent) { const n = await ask('New folder', 'New folder', 'Create'); if (n) { const id = uid('f'); commit('New folder', d => { d.lib.folders.push({ id, name: n, parent }); }); st.open.add(id); if (parent) st.open.add(parent); keep(); draw(); } }
  const order = a => a.sort((x, y) => st.sort === 'name' ? itemName(x).localeCompare(itemName(y), undefined, { numeric: true }) : st.sort === 'type' ? x.type.localeCompare(y.type) || itemName(x).localeCompare(itemName(y)) : y.added - x.added);
  const flat = () => [...list.querySelectorAll('[data-id]')].map(x => x.dataset.id);
  function meta(it) { if (it.dur) return fmtTime(it.dur); if (it.type === 'scene') { const s = S.p.scenes[it.id]; return s ? fmtTime(s.len / s.fps) : ''; } return ''; }
  function tile(it) {
    const grid = st.view === 'grid', name = itemName(it) || '', t = h((grid ? 'div.tile' : 'div.lrow') + (st.sel.has(it.id) ? '.on' : ''), { draggable: true, data: { id: it.id, type: it.type }, title: name }, grid ? h('div.tw', null, thumb(it), h('span.tm', null, icon(TYPE_ICON[it.type], 11), meta(it))) : thumb(it, 34, 22), h('span.tn', null, name), !grid && h('span.lm', null, meta(it)));
    t.onclick = e => { if (e.shiftKey && st.last) { const f = flat(), a = f.indexOf(st.last), b = f.indexOf(it.id); st.sel = new Set(f.slice(Math.min(a, b), Math.max(a, b) + 1)); } else { if (e.ctrlKey) st.sel.has(it.id) ? st.sel.delete(it.id) : st.sel.add(it.id); else st.sel = new Set([it.id]); st.last = it.id; } nav.onPick?.(it.id); for (const x of list.querySelectorAll('[data-id]')) x.classList.toggle('on', st.sel.has(x.dataset.id)); };
    t.ondblclick = () => openItem(it.id, t); if (S.p.mixes[it.mix]) t.title = name + ': double-click to edit'; t.ondragstart = e => { if (!st.sel.has(it.id)) st.sel = new Set([it.id]); setDnd({ items: [...st.sel] }); e.dataTransfer.setData('text/plain', name); e.dataTransfer.effectAllowed = 'copyMove'; }; t.ondragend = () => setDnd(null);
    t.oncontextmenu = e => { e.preventDefault(); if (!st.sel.has(it.id)) { st.sel = new Set([it.id]); draw(); } const ids = [...st.sel], one = ids.length === 1; menu(e, [one && (it.type === 'audio' ? { label: 'Play', icon: 'play', on: () => previewAudio(it.id, v => t.classList.toggle('playing', v)) } : { label: 'Open', icon: 'external-link', on: () => openItem(it.id, t) }), one && (it.type === 'audio' || it.audio) && { label: S.p.mixes[it.mix] ? 'Edit in Audio tab' : it.type === 'audio' ? 'Edit in Audio tab' : 'Edit its sound in Audio tab', icon: 'audio-tab', on: () => nav.editAudio(it.id) }, one && { label: 'Rename', key: 'F2', on: () => renameItem(it.id) }, one && ['scene', 'drawing'].includes(it.type) && { label: 'Duplicate', icon: 'copy', on: () => duplicateItem(it.id) }, { label: 'Move to folder', icon: 'folder', on: () => moveTo(ids) }, '-', { label: 'Delete', icon: 'trash-2', key: 'Del', danger: true, on: async () => { if (await deleteItems(ids)) st.sel.clear(); } }]); };
    return t;
  }
  const paths = () => { const o = {}, f = S.p.lib.folders, walk = (p, pre) => f.filter(x => (x.parent || null) === p).forEach(x => { o[x.id] = pre + x.name; walk(x.id, pre + x.name + ' / '); }); walk(null, ''); return o; };
  async function moveTo(ids) { let to = S.p.lib.folders[0]?.id; const r = await dialog('Move to folder', b => { put(b, select(paths(), to, v => to = v, 'Folder')); return () => to; }, { width: 340, ok: 'Move' }); if (r) commit('Move items', d => { for (const i of ids) d.lib.items[i].folder = r; }); }
  function folder(f, depth) {
    const kids = S.p.lib.folders.filter(x => x.parent === f.id), items = order(Object.values(S.p.lib.items).filter(i => i.folder === f.id)), open = st.open.has(f.id);
    const hd = h('div.fold', { style: { paddingLeft: 6 + depth * 14 + 'px' }, draggable: true, tabIndex: 0, role: 'button', 'aria-expanded': String(open) }, icon(open ? 'chevron-down' : 'chevron-right', 13), icon(open ? 'folder-open' : 'folder', 14), h('span.tn', null, f.name), h('span.fc', null, items.length || ''));
    hd.onclick = () => { open ? st.open.delete(f.id) : st.open.add(f.id); keep(); draw(); }; hd.onkeydown = e => { if (e.key === 'Enter') hd.click(); };
    hd.ondragstart = e => { e.stopPropagation(); setDnd({ folder: f.id }); e.dataTransfer.setData('text/plain', f.name); }; hd.ondragend = () => setDnd(null);
    hd.oncontextmenu = e => { e.preventDefault(); menu(e, [{ label: 'New scene here', icon: 'clapperboard', on: () => { const id = createScene(); commit('Move items', d => { d.lib.items[id].folder = f.id; }); } }, { label: 'Import files here', icon: 'import', on: () => importDialog(null, f.id) }, { label: 'New folder inside', icon: 'folder-plus', on: () => newFolder(f.id) }, '-', { label: 'Rename', on: async () => { const n = await ask('Rename folder', f.name, 'Rename'); if (n) commit('Rename folder', d => { d.lib.folders.find(x => x.id === f.id).name = n; }); } }, { label: 'Move to top level', disabled: !f.parent, on: () => commit('Move folder', d => { d.lib.folders.find(x => x.id === f.id).parent = null; }) }, { label: 'Delete folder', icon: 'trash-2', danger: true, on: () => commit('Delete folder', d => { for (const i of Object.values(d.lib.items)) if (i.folder === f.id) i.folder = f.parent; for (const x of d.lib.folders) if (x.parent === f.id) x.parent = f.parent; d.lib.folders = d.lib.folders.filter(x => x.id !== f.id); }) }]); };
    const over = e => { if (!acceptsDrop(e) || dnd?.make) return; e.preventDefault(); e.stopPropagation(); hd.classList.add('drop'); }, out = () => hd.classList.remove('drop');
    hd.ondragover = over; hd.ondragleave = out; hd.ondrop = async e => { e.preventDefault(); e.stopPropagation(); out(); if (dnd?.folder) { let p = f.id; const by = Object.fromEntries(S.p.lib.folders.map(x => [x.id, x])); while (p) { if (p === dnd.folder) return; p = by[p]?.parent; } const m = dnd.folder; commit('Move folder', d => { d.lib.folders.find(x => x.id === m).parent = f.id; }); st.open.add(f.id); draw(); } else if (dnd?.items) { const ids = dnd.items; commit('Move items', d => { for (const i of ids) d.lib.items[i].folder = f.id; }); } else { const fs = [...e.dataTransfer.files].map(x => window.native.pathFor(x)); importPaths(fs, f.id); } };
    return [hd, open && kids.map(k => folder(k, depth + 1)), open && items.length > 0 && h(st.view === 'grid' ? 'div.tiles' : 'div.rows', { style: { paddingLeft: 8 + depth * 14 + 'px' } }, items.map(tile))];
  }
  let held = false; list.addEventListener('pointerdown', () => { held = true; const up = () => { held = false; window.removeEventListener('pointerup', up, true); window.removeEventListener('dragend', up, true); }; window.addEventListener('pointerup', up, true); window.addEventListener('dragend', up, true); }, true);
  /** Background redraws wait until the pointer is free so they never interrupt a drag. */
  const later = ms => { clearTimeout(to); to = setTimeout(() => held || dnd ? later(300) : draw(), ms); };
  function draw() { unfinished = false;
    viewB.replaceChildren(btn(st.view === 'grid' ? 'list' : 'layout-grid', st.view === 'grid' ? 'Show as list' : 'Show as grid', () => { st.view = st.view === 'grid' ? 'list' : 'grid'; keep(); draw(); })); const top = list.scrollTop, all = Object.values(S.p.lib.items); list.replaceChildren();
    if (st.q) { const r = order(all.filter(i => (itemName(i) || '').toLowerCase().includes(st.q))); list.append(r.length ? h(st.view === 'grid' ? 'div.tiles' : 'div.rows', null, r.map(tile)) : h('p.empty', null, 'Nothing matches that search.')); }
    else { for (const f of S.p.lib.folders.filter(f => !f.parent)) list.append(...folder(f, 0).flat(9).filter(Boolean)); const loose = order(all.filter(i => !S.p.lib.folders.some(f => f.id === i.folder))); if (loose.length) list.append(h(st.view === 'grid' ? 'div.tiles' : 'div.rows', null, loose.map(tile))); }
    if (!all.length) list.append(h('p.empty', null, 'Drop images, audio or video files here, or use Import.')); list.scrollTop = top;
  }
  list.onkeydown = async e => { if (e.key === 'Delete' && st.sel.size) { e.stopPropagation(); if (await deleteItems([...st.sel])) st.sel.clear(); } if (e.key === 'F2' && st.sel.size === 1) renameItem([...st.sel][0]); };
  el.ondragover = e => { if (acceptsDrop(e) && !dnd) { e.preventDefault(); el.classList.add('drop'); } }; el.ondragleave = () => el.classList.remove('drop'); el.ondrop = e => { el.classList.remove('drop'); if (!dnd) { e.preventDefault(); e.stopPropagation(); droppedItems(e); } };
  let to, sig; on(why => { const s = [S.p.lib, S.p.scenes, S.p.drawings]; if (why !== 'media' && sig && s.every((x, i) => x === sig[i])) return; const fast = !sig || s[0] !== sig[0]; sig = s; clearTimeout(to); if (why === 'media' && !unfinished) return; if (fast && why !== 'media') draw(); else later(400); }); draw(); return el;
}
