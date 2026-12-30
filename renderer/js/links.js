// Keeps every copy of a smart object the same: in all scenes and in the library. Poses are not shared.
import { produce } from '../vendor/immer.mjs';
import { layerTf, layerMat, layerById, smartDraw, TF } from './scene.js';
import { isSmart, moveAnchor, subtree, toLocal } from './rig.js';
import { ID } from './util.js';

/** Copies of one object share this id. */
export const linkOf = l => l.link || l.id;
const copyOf = o => JSON.parse(JSON.stringify(o));
/** One object as a still pose for the library. With all, everything attached to it is saved too. */
export function packItem(s, l, f, id, all) {
  const ls = s.layers.filter(x => all ? isSmart(x) && subtree(s, l.id).includes(x) : x.id === l.id), ids = new Set(ls.map(x => x.id));
  return { id, type: 'smart', ...(all ? { rig: true } : {}), name: l.name, src: l.id, w: s.w, h: s.h, layers: ls.map(x => { const t = { ...TF, ...layerTf(x, f) }, tf = Object.fromEntries(Object.keys(TF).map(k => [k, t[k]])), out = !ids.has(x.parent) && layerById(s, x.parent); if (t.b) tf.b = copyOf(t.b); return { ...copyOf(x), keys: [], tf: out ? { ...tf, ...toLocal(s, x, layerMat(x, f, s), ID) } : tf, cells: [{ f: 0, d: smartDraw(x, f)?.id || x.draws[0].id }], folder: null, parent: ids.has(x.parent) ? x.parent : null, vis: true, lock: false }; }) };
}
/** Carry changes to smart objects from one version of the project to every other copy. a: before, b: after. */
export function syncObjects(a, b) {
  if (a.scenes === b.scenes) return b; const ch = new Map(), scenes = Object.values(b.scenes).filter(s => a.scenes[s.id] && a.scenes[s.id].layers !== s.layers); if (!scenes.length) return b;
  for (const s of scenes) { const old = new Map(a.scenes[s.id].layers.map(l => [l.id, l])); for (const l of s.layers) { const o = isSmart(l) && old.get(l.id); if (o && o !== l && linkOf(o) === linkOf(l) && (o.draws !== l.draws || o.rig !== l.rig || o.ax !== l.ax || o.ay !== l.ay || o.name !== l.name)) ch.set(linkOf(l), [o, l]); } }
  if (!ch.size) return b;
  return produce(b, d => {
    const put = x => { const c = isSmart(x) && ch.get(linkOf(x)); if (!c) return; const [o, l] = c; if (o.draws !== l.draws) { x.draws = l.draws; for (const q of x.cells) if (!l.draws.some(z => z.id === q.d)) q.d = l.draws[0].id; } if (o.rig !== l.rig) { if (l.rig) x.rig = l.rig; else delete x.rig; } if ((o.ax !== l.ax || o.ay !== l.ay) && (x.ax !== l.ax || x.ay !== l.ay)) moveAnchor(x, l.ax, l.ay); };
    for (const s of Object.values(b.scenes)) if (s.layers.some(l => isSmart(l) && ch.has(linkOf(l)) && ch.get(linkOf(l))[1] !== l)) d.scenes[s.id].layers.forEach((x, i) => { const c = isSmart(x) && ch.get(linkOf(x)); if (c && c[1] !== s.layers[i]) put(x); });
    for (const it of Object.values(b.lib.items)) if (it.type === 'smart' && it.layers.some(l => ch.has(linkOf(l)))) { const x = d.lib.items[it.id]; for (const l of x.layers) { put(l); const c = ch.get(linkOf(l)); if (c && c[0].name !== c[1].name && l.name === c[0].name) { l.name = c[1].name; if (l.id === it.src && x.name === c[0].name) x.name = c[1].name; } } }
  });
}
