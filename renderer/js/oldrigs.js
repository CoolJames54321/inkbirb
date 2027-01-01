// Rigs were removed in 1.12. Projects that still have them get every pose as a normal drawing.
import { S, load, addItem } from './store.js';
import { h } from './ui.js';
import { uid, ID, hex2rgb, ease } from './util.js';
import { layerTf, smartDraw, newLayer, TF } from './scene.js';
import { near } from './objects.js';
import { imageSize } from './media.js';
import { rigged, mixPose } from './bones.js';

const old = l => l.type === 'smart' && !!l.rig, all = p => [...Object.values(p.scenes), ...Object.values(p.lib.items).filter(i => i.type === 'smart')], breathe = () => new Promise(r => setTimeout(r));
/** The bones' pose at frame f. */
function poseAt(l, f) { const k = l.keys; if (!k?.length) return l.tf?.b; if (f <= k[0].f) return k[0].b; if (f >= k[k.length - 1].f) return k[k.length - 1].b; let i = 0; while (i < k.length - 2 && k[i + 1].f <= f) i++; const a = k[i], b = k[i + 1]; return mixPose(a.b, b.b, ease(a.e, (f - a.f) / (b.f - a.f), a.cv)); }
const at = l => f => ({ ...layerTf(l, f), b: poseAt(l, f) });
/** Pixels as one fill for each color the drawing uses. */
function fills(r, colors) {
  const { w, h: hh } = r, d = r.c.getContext('2d').getImageData(0, 0, w, hh).data, own = new Int16Array(w * hh).fill(-1), C = colors.map(hex2rgb), box = colors.map(() => [w, hh, -1, -1]);
  for (let i = 0, j = 0; i < own.length; i++, j += 4) { if (d[j + 3] < 128) continue; let b = 0, v = 1e9; for (let k = 0; k < C.length && v; k++) { const e = Math.abs(C[k][0] - d[j]) + Math.abs(C[k][1] - d[j + 1]) + Math.abs(C[k][2] - d[j + 2]); if (e < v) { v = e; b = k; } } own[i] = b; const q = box[b], x = i % w, y = i / w | 0; if (x < q[0]) q[0] = x; if (y < q[1]) q[1] = y; if (x > q[2]) q[2] = x; if (y > q[3]) q[3] = y; }
  return colors.flatMap((color, k) => { const [x0, y0, x1, y1] = box[k]; if (x1 < 0) return []; const rle = []; let on = false, n = 0; for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) if ((own[i] === k) === on) n++; else { rle.push(n); on = !on; n = 1; } rle.push(n); return [{ id: uid('o'), t: 'f', x: r.x + x0, y: r.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, rle, color, m: [...ID], cuts: [], op: 1 }]; });
}
/** Soft strokes and pictures can't be told apart by color, so their poses are kept as pictures. */
async function picture(r, name, items) { const b = await new Promise(z => r.c.toBlob(z)), it = await window.native.pasteImage(new Uint8Array(await b.arrayBuffer()), 'png'); it.name = name; items.push(it); return [{ id: uid('o'), t: 'i', asset: it.id, w: r.w, h: r.h, m: [1, 0, 0, 1, r.x, r.y], cuts: [], op: 1 }]; }
const fresh = objs => objs.map(o => ({ ...o, id: uid('o') }));
/** The drawing l shows at frame f with its bones bent, and a text that is the same for the same pose. */
function bent(l, f, w, hh) { const d = smartDraw(l, f); if (!d) return null; const r = rigged(l, d.objs, f, at(l), w, hh); return { d, r, sig: d.id + (r ? '|' + r.id : '') }; }
async function objsOf(q, name, items) { if (!q.r) return fresh(q.d.objs); const r = { c: q.r.c, x: q.r.x, y: q.r.y, w: q.r.w, h: q.r.h }, flat = q.d.objs.every(o => (o.op ?? 1) === 1 && (o.t === 'f' || (o.t === 's' && o.hard))); return flat ? fills(r, [...new Set(q.d.objs.map(o => o.color))]) : picture(r, name, items); }
/** Movement of the whole rig, without the bones. Keyframes that no longer change anything go. */
function still(l) { const own = t => Object.fromEntries(Object.keys(TF).map(k => [k, t[k] ?? TF[k]])); l.tf = own(l.tf || TF); l.keys = (l.keys || []).map(({ b: _b, ...k }) => k); if (l.keys.length && l.keys.every(k => Object.keys(TF).every(z => Math.abs((k[z] ?? TF[z]) - (l.keys[0][z] ?? TF[z])) < 1e-6))) { l.tf = own(l.keys[0]); l.keys = []; } for (let i = 1; i < l.keys.length; i++) { const k = l.keys[i]; if (!k.turn) k.r = near(k.r, l.keys[i - 1].r); delete k.turn; } }

/** Replace the rigs in the open project. */
export async function convertRigs() {
  if (!all(S.p).some(s => s.layers.some(old))) return; const wait = h('div.wait', { role: 'status' }, h('p', null, 'Turning rigs into drawings...')); document.body.append(wait); const p = JSON.parse(JSON.stringify(S.p)), items = [];
  try {
    for (const s of all(p)) for (const l of s.layers) for (const d of l.draws || []) if (old(l)) for (const o of d.objs) if (o.t === 'i') await imageSize(o.asset);
    for (const s of Object.values(p.scenes)) {
      for (const [i, l] of s.layers.entries()) if (old(l)) {
        const cells = []; let was; for (let f = 0; f < s.len; f++) { const q = bent(l, f, s.w, s.h); if ((q?.sig ?? null) === was) continue; was = q?.sig ?? null; cells.push({ f, objs: q ? await objsOf(q, `${l.name} ${f + 1}`, items) : [] }); await breathe(); }
        still(l); s.layers[i] = newLayer(l.name, { ...l, type: 'draw', cells }); for (const k of ['draws', 'rig', 'link', 'pin']) delete s.layers[i][k];
      }
      const empty = s.layers.find(f => f.type === 'folder' && f.smart && !s.layers.some(l => l.folder === f.id && l.type === 'smart')); if (empty) { s.layers = s.layers.filter(l => l !== empty); for (const l of s.layers) if (l.folder === empty.id) l.folder = null; }
    }
    for (const it of Object.values(p.lib.items)) if (it.type === 'smart') for (const l of it.layers) if (old(l)) { for (const d of l.draws) d.objs = await objsOf({ d, r: rigged(l, d.objs, 0, at(l), it.w, it.h) }, l.name, items); still(l); delete l.rig; delete l.pin; l.link = uid('k'); await breathe(); }
    if (items.length) { const id = uid('f'); p.lib.folders.push({ id, name: 'Poses from rigs', parent: null }); for (const it of items) addItem(p, it, id); } const { path, name } = S; load(p, { path, name, dirty: true });
  } finally { wait.remove(); }
  return true;
}
