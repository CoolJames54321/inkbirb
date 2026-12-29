import { produce, setAutoFreeze } from '../vendor/immer.mjs';
import { uid } from './util.js';
setAutoFreeze(false);

export const FOLDERS = [['f-drawing', 'Drawings', 'drawing'], ['f-scene', 'Scenes', 'scene'], ['f-audio', 'Audio', 'audio'], ['f-mix', 'Audio Clips', 'mix'], ['f-image', 'Images', 'image'], ['f-video', 'Videos', 'video']];
export const PALETTE = ['#000000', '#3d3a3f', '#7d7a80', '#c4c1c6', '#ffffff', '#5b2a1d', '#a3542f', '#e08e55', '#f5c79b', '#fbe6cf', '#8c1c2b', '#d8323c', '#f2726b', '#f7a531', '#ffd84a', '#1f5b3a', '#3f9b4b', '#97cf5a', '#1b3a73', '#2f77c9', '#74bdf0', '#4b2a75', '#8b55c4', '#e58ac0'];
export function blankProject() {
  return {
    v: 1, scenes: {}, drawings: {}, mixes: {}, activeMix: null, activeScene: null,
    lib: { folders: FOLDERS.map(([id, name, auto]) => ({ id, name, parent: null, auto })), items: {} },
    board: { items: [], flow: 1 },
    reel: { w: 1920, h: 1080, fps: 24, def: 2, captions: true, notes: false, bg: '#ffffff', music: null, musicVol: .6 },
    video: {
      w: 1920, h: 1080, fps: 24, bg: '#000000',
      tracks: [{ id: 'v3', type: 'v', name: 'Text' }, { id: 'v2', type: 'v', name: 'Video 2' }, { id: 'v1', type: 'v', name: 'Video 1' }, { id: 'a1', type: 'a', name: 'Audio 1' }, { id: 'a2', type: 'a', name: 'Audio 2' }],
      clips: [], markers: []
    },
    palette: [...PALETTE]
  };
}
const subs = new Set();
export const S = { p: blankProject(), rev: 0, savedRev: 0, path: null, name: 'Untitled', tab: 'board', settings: {} };
let past = [], future = [];
const emit = why => { for (const f of [...subs]) f(why); };
export const on = f => { subs.add(f); return () => subs.delete(f); };

/** Apply an undoable edit. Edits sharing a `merge` key collapse into one undo step. */
export function commit(label, fn, { merge = null } = {}) {
  const next = produce(S.p, d => { fn(d); });
  if (next === S.p) return false;
  const top = past[past.length - 1];
  if (merge && top && top.merge === merge && !future.length) { /* keep the earlier snapshot */ }
  else { past.push({ p: S.p, label, merge, tab: S.tab }); if (past.length > 250) past.shift(); }
  future = []; S.p = next; S.rev++; emit('edit');
  return true;
}
export const endMerge = () => { const t = past[past.length - 1]; if (t) t.merge = null; };
/** Change saved with the project but not part of undo (view state, current scene). */
export function quiet(fn) { S.p = produce(S.p, d => { fn(d); }); emit('edit'); }
export function undo() { const e = past.pop(); if (!e) return null; future.push({ ...e, p: S.p }); swap(e.p); return e; }
export function redo() { const e = future.pop(); if (!e) return null; past.push({ ...e, p: S.p, merge: null }); swap(e.p); return e; }
function swap(p) { const a = S.p.activeScene, m = S.p.activeMix; if (p.scenes[a] && p.activeScene !== a) p = { ...p, activeScene: a }; if (p.mixes[m] && p.activeMix !== m) p = { ...p, activeMix: m }; S.p = p; S.rev++; emit('history'); }
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;
export function load(p, { path = null, name = 'Untitled', dirty = false } = {}) {
  S.p = p; past = []; future = []; S.rev++; S.savedRev = dirty ? -1 : S.rev; S.path = path; S.name = name; emit('load');
}
export const refresh = why => emit(why);
export const dirty = () => S.rev !== S.savedRev;

export const folderFor = (d, type) => (d.lib.folders.find(f => f.auto === type) || {}).id || null;
export function addItem(d, item, folder) { d.lib.items[item.id] = { folder: folder ?? folderFor(d, item.type), added: Date.now(), ...item }; }
export function uniqueName(base, names) { if (!names.includes(base)) return base; const stem = base.replace(/ \d+$/, ''); let i = 2; while (names.includes(`${stem} ${i}`)) i++; return `${stem} ${i}`; }
export const sceneNames = () => Object.values(S.p.scenes).map(s => s.name);
export function newDrawing(d, name, w = 1280, h = 720) {
  const id = uid('d');
  d.drawings[id] = { id, name: uniqueName(name, Object.values(d.drawings).map(x => x.name)), w, h, bg: '#ffffff', objs: [] };
  addItem(d, { id, type: 'drawing' });
  return id;
}
export const itemName = it => !it ? 'Missing item' : it.type === 'scene' ? S.p.scenes[it.id]?.name : it.type === 'drawing' ? S.p.drawings[it.id]?.name : it.name;
export function saveSettings() { return window.native.settings(JSON.parse(JSON.stringify(S.settings))); }
