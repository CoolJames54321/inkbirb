import { S, on, load, blankProject, undo, redo, canUndo, canRedo, dirty, refresh, quiet, saveSettings } from './store.js';
import { h, put, btn, icon, menu, dialog, toast, splitter, typing, modalOpen, closeMenu } from './ui.js';
import { nav, importPaths, libraryPanel, importDialog, dnd, droppedItems, acceptsDrop, stopPreview } from './library.js';
import { storyboardTab, openEditor, playReel, closeEditor } from './storyboard.js';
import { animationTab, enter, animState } from './animation.js';
import { videoTab } from './video.js';
import { createScene } from './scene.js';
import { exportDialog, exportSeq, exporting } from './exporter.js';
import { reelSeq, sceneSeq } from './sequence.js';
import { resetMedia } from './media.js';
import { resetRaster } from './raster.js';

const N = window.native, $ = id => document.getElementById(id), tabs = {}, TABS = [['board', 'Storyboard', 'layout-dashboard'], ['anim', 'Animation', 'pencil-ruler'], ['video', 'Video', 'film']];
function showTab(id) {
  if (S.tab !== id) tabs[S.tab]?.hide?.(); document.querySelector('.pop')?.remove(); closeMenu(); stopPreview(); S.tab = id; const t = tabs[id]; $('left').replaceChildren(...(t.left ? [t.left] : [])); $('left').hidden = !t.left; $('center').replaceChildren(t.center); $('ctx').replaceChildren(t.side); document.body.dataset.tab = id;
  $('tabs').replaceChildren(...TABS.map(([k, l, ic]) => h('button.tab' + (k === id ? '.on' : ''), { role: 'tab', 'aria-selected': String(k === id), onclick: () => showTab(k), title: `${l} (Ctrl+${TABS.findIndex(x => x[0] === k) + 1})` }, icon(ic, 16), l))); t.show();
}
nav.tab = showTab; nav.openScene = id => { quiet(d => { d.activeScene = id; }); showTab('anim'); enter(id); }; nav.openDrawing = id => { showTab('board'); openEditor(id, S.p.board.items.find(i => i.asset === id)?.id); };

const freshProject = () => { load(blankProject()); createScene(); load(S.p); };
const files = () => Object.values(S.p.lib.items).flatMap(i => [i.file, i.audio]).filter(Boolean);
async function save(as) {
  let path = S.path; if (!path || as) { path = await N.saveDialog(S.name, 'project'); if (!path) return false; }
  const rev = S.rev; try { const r = await N.save(JSON.stringify(S.p), files(), path); S.path = r.path; S.name = r.name; S.savedRev = rev; title(); toast('Project saved'); return true; } catch (e) { toast('The project could not be saved: ' + e.message, 'err'); return false; }
}
async function okToLeave() { if (!dirty()) return true; const r = await dialog('Save your changes?', b => { put(b, h('p', null, `“${S.name}” has changes that are not saved.`)); return () => 'save'; }, { ok: 'Save', cancel: 'Cancel', extra: { label: 'Don’t save', value: 'drop' } }); return r === 'save' ? save() : r === 'drop'; }
function reset() { closeEditor(); resetMedia(); resetRaster(); }
function read(json) { const p = JSON.parse(json), b = blankProject(); if ((p.v || 1) > b.v) throw new Error('This project was made with a newer version of Inkreel.'); return { ...b, ...p, reel: { ...b.reel, ...p.reel }, video: { ...b.video, ...p.video }, lib: { ...b.lib, ...p.lib }, board: { ...b.board, ...p.board } }; }
async function openFile(path) { if (!await okToLeave()) return; path ||= await N.openDialog(); if (!path) return; try { const r = await N.open(path), p = read(r.json); reset(); load(p, r); } catch (e) { toast('This project could not be opened: ' + e.message, 'err'); } }
async function newProject() { if (!await okToLeave()) return; await N.newSession(); reset(); freshProject(); showTab('board'); }
let closing = false; async function close() { if (closing) return; closing = true; if (exporting) { toast('Cancel the export before closing.'); closing = false; return; } if (await okToLeave()) await N.close(); closing = false; }
const doUndo = f => { const e = f(); if (e) { if (e.tab !== S.tab && tabs[e.tab]) showTab(e.tab); } };
function title() { const n = $('pname'); n.textContent = S.name; n.title = S.path || 'Not saved yet'; $('dirty').hidden = !dirty(); $('undo').disabled = !canUndo(); $('redo').disabled = !canRedo(); document.title = S.name + ' - Inkreel'; }
const SHORT = [['Everywhere', [['Ctrl+1, 2, 3', 'Switch tabs'], ['Ctrl+S', 'Save'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Space', 'Play, or hold and drag to pan the canvas'], ['Scroll', 'Zoom the canvas or board'], ['Ctrl+scroll', 'Zoom a timeline']]], ['Drawing', [['P, B, E', 'Pixel pen, fade brush, eraser'], ['G, I, V', 'Fill, color picker, select and transform'], ['L, R, O', 'Line, rectangle, ellipse'], ['[ and ]', 'Smaller or larger brush'], ['X', 'Swap colors'], ['Alt+click', 'Pick a color with any drawing tool'], ['Shift', 'Straight strokes, equal sides, keep proportions, snap rotation'], ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup strokes'], ['M', 'Mirror the view']]], ['Animation', [['Left, Right', 'Previous or next frame'], ['F7 / F6', 'New blank drawing / duplicate drawing'], ['F5 / Shift+F5', 'Hold longer / shorter'], ['N', 'Onion skin on or off'], ['Up, Down', 'Change layer']]], ['Video', [['S', 'Split at playhead'], ['C / V', 'Cut tool / select tool'], ['M', 'Marker'], ['Shift+Del', 'Delete and close the gap'], ['Alt+drag', 'Copy a clip']]]];
const shortcuts = () => dialog('Keyboard shortcuts', b => put(b, h('div.keys', null, SHORT.map(([n, l]) => h('section', null, h('h4', null, n), l.map(([k, d]) => h('div', null, h('kbd', null, k), h('span', null, d)))))) ), { width: 720, ok: '', cancel: 'Close' });
const fileMenu = e => menu(e.currentTarget, [{ label: 'New project', key: 'Ctrl+N', on: newProject }, { label: 'Open project', key: 'Ctrl+O', on: () => openFile() }, { label: 'Save', key: 'Ctrl+S', on: () => save() }, { label: 'Save as', key: 'Ctrl+Shift+S', on: () => save(true) }, '-', { label: 'Import files', key: 'Ctrl+I', icon: 'import', on: () => importDialog() }, { label: 'Export MP4', key: 'Ctrl+E', icon: 'film', on: () => exportDialog(S.tab === 'anim' ? 'scene' : S.tab === 'board' ? 'board' : 'video') }, '-', { label: 'Keyboard shortcuts', key: 'F1', on: shortcuts }], { width: 230 });

window.addEventListener('keydown', e => {
  if (e.defaultPrevented) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if (modalOpen()) return;
  if (c && ['s', 'o', 'n', 'i', 'e'].includes(k)) { e.preventDefault(); if (k === 's') save(e.shiftKey); if (k === 'o') openFile(); if (k === 'n') newProject(); if (k === 'i') importDialog(); if (k === 'e') exportDialog(S.tab === 'anim' ? 'scene' : S.tab === 'board' ? 'board' : 'video'); return; } if (k === 'f1') { e.preventDefault(); return shortcuts(); } if (c && ['1', '2', '3'].includes(k) && !e.altKey) { e.preventDefault(); return showTab(TABS[k - 1][0]); }
  if (typing()) return; if (c && k === 'z') { e.preventDefault(); return doUndo(e.shiftKey ? redo : undo); } if (c && k === 'y') { e.preventDefault(); return doUndo(redo); } if (k === 'enter' && document.activeElement?.tagName === 'BUTTON') return; if (tabs[S.tab]?.key(e)) { e.preventDefault(); if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur(); }
});
window.addEventListener('keyup', e => tabs[S.tab]?.keyup?.(e)); window.addEventListener('blur', () => tabs[S.tab]?.keyup?.({ key: ' ' }));
window.addEventListener('dragover', e => { e.preventDefault(); if (!acceptsDrop(e)) e.dataTransfer.dropEffect = 'none'; }); window.addEventListener('drop', e => { e.preventDefault(); if (!dnd) { const f = [...e.dataTransfer.files].map(x => N.pathFor(x)).find(x => x.toLowerCase().endsWith('.inkreel')); f ? openFile(f) : droppedItems(e); } }); // files dropped anywhere else go to the library

const jobs = new Map(); N.onJob(j => { if (j.done) jobs.delete(j.id); else jobs.set(j.id, j); $('jobs').replaceChildren(...[...jobs.values()].map(j => h('div.job', null, h('span.tn', null, j.label), h('div.prog', null, h('i', { style: { width: Math.min(100, (j.p || 0) * 100) + '%' } })), btn('x', 'Cancel', () => N.cancelJob(j.id), { size: 13 })))); });
N.onClose(close); N.onOpenFile(f => openFile(f)); on(title);
let autoRev = 0; setInterval(async () => { if (dirty() && S.rev !== autoRev && !exporting) { const r = S.rev; try { await N.autosave(JSON.stringify(S.p), { name: S.name, path: S.path }); autoRev = r; } catch (e) { console.warn(e); } } }, 20000);

(async () => {
  const boot = await N.boot(); S.settings = boot.settings || {}; load(blankProject());
  $('filebtn').onclick = fileMenu; $('undo').onclick = () => doUndo(undo); $('redo').onclick = () => doUndo(redo); $('undo').append(icon('undo-2')); $('redo').append(icon('redo-2'));
  tabs.board = storyboardTab(); tabs.anim = animationTab(); tabs.video = videoTab(); $('lib').append(libraryPanel()); splitter($('sx'), 'side', { min: 230, max: 520, inv: true }); splitter($('sy'), 'libh', { min: 140, max: 620, dir: 'y', inv: true }); freshProject(); showTab('board');
  if (boot.open) await openFile(boot.open); else if (boot.recover) { const r = await dialog('Recover unsaved work?', b => { put(b, h('p', null, `Inkreel closed before “${boot.recover.name}” was saved. A backup from ${new Date(boot.recover.time).toLocaleString()} is available.`)); return () => 'yes'; }, { ok: 'Recover', cancel: 'Decide later', extra: { label: 'Delete backup', value: 'no' } }); if (r === 'yes') try { const x = await N.recover(boot.recover.id), p = read(x.json); reset(); load(p, { path: x.path, name: x.name, dirty: true }); showTab('board'); } catch (e) { toast('The backup could not be read: ' + e.message, 'err'); } else if (r === 'no') N.discardRecovery(); }
  document.body.classList.add('ready');
})();
window.__app = { S, showTab, openFile, save, read, importPaths, exportSeq, reelSeq, sceneSeq, animState, resetRaster }; // used by automated tests
