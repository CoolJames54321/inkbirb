// Smart objects, parenting and layer folders. No interface code in here.
import { mul, inv, pt, ID, union, clamp, mkCanvas } from './util.js';
import { layerTf, layerMat, layerById, matToTf, smartDraw, layerContent, shown, TF } from './scene.js';
import { objBox } from './raster.js';
import { boxOf } from './transform.js';
import { riggedBox } from './bones.js';

let probe = null;
export const isSmart = l => l?.type === 'smart';
export const parentMat = (s, l, f) => { const p = layerById(s, l.parent); return p ? layerMat(p, f, s) : ID; };
export const kidsOf = (s, id) => s.layers.filter(l => l.parent === id);
export function ancestors(s, l) { const out = []; let p = layerById(s, l.parent); while (p && !out.includes(p) && p !== l) { out.push(p); p = layerById(s, p.parent); } return out; }
export function subtree(s, id) { const out = [layerById(s, id)].filter(Boolean); for (let i = 0; i < out.length; i++) for (const k of kidsOf(s, out[i].id)) if (!out.includes(k)) out.push(k); return out; }
/** Everything connected to a layer, through parents and children. */
export const rigOf = (s, l) => subtree(s, (ancestors(s, l).pop() || l).id);
export const anchorOf = (s, l) => [l.ax ?? s.w / 2, l.ay ?? s.h / 2];
export const anchorAt = (s, l, f) => pt(layerMat(l, f, s), ...anchorOf(s, l));
/** Area covered by the drawing a smart object shows, in its own space. */
export function boundsOf(s, l, f) { let u = riggedBox(l, smartDraw(l, f)?.objs, f, x => layerTf(l, x), s.w, s.h); if (u) return u; for (const o of smartDraw(l, f)?.objs || []) u = union(u, objBox(o)); if (u && u.x2 - u.x > .5) return u; const [x, y] = anchorOf(s, l); return { x: x - 40, y: y - 40, x2: x + 40, y2: y + 40 }; }
export const objectBox = (s, l, f) => mul(layerMat(l, f, s), boxOf(boundsOf(s, l, f)));
/** The smart object under a canvas point: drawn pixels first, then the smallest box, so outlines can be clicked inside. */
export function objectAt(s, f, x, y, ok = () => true, tol = 2) {
  const ls = s.layers.filter(l => isSmart(l) && shown(s, l) && ok(l)); let best = null, area = Infinity;
  for (const l of ls) { const r = layerContent(s, l, f); if (!r) continue; const [a, b] = pt(inv(layerMat(l, f, s)), x, y), k = Math.min(7, Math.ceil(tol)), x0 = clamp(Math.floor(a - r.x) - k, 0, r.w), y0 = clamp(Math.floor(b - r.y) - k, 0, r.h), w = clamp(Math.floor(a - r.x) + k + 1, 0, r.w) - x0, h = clamp(Math.floor(b - r.y) + k + 1, 0, r.h) - y0; if (w < 1 || h < 1) continue; probe ||= mkCanvas(16, 16).getContext('2d', { willReadFrequently: true }); probe.clearRect(0, 0, 16, 16); probe.drawImage(r.c, x0, y0, Math.min(w, 16), Math.min(h, 16), 0, 0, Math.min(w, 16), Math.min(h, 16)); const d = probe.getImageData(0, 0, 16, 16).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) return l; }
  for (const l of ls) { const B = objectBox(s, l, f), [u, v] = pt(inv(B), x, y), A = Math.abs(B[0] * B[3] - B[1] * B[2]); if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && A < area) { best = l; area = A; } } return best;
}

export const near = (r, to) => r + Math.round((to - r) / (2 * Math.PI)) * 2 * Math.PI, pose = t => ({ ...Object.fromEntries(Object.keys(TF).map(k => [k, t[k] ?? TF[k]])), ...(t.b && { b: t.b }) });
/** Position, scale and rotation inside a parent that put a layer at world matrix W. */
export const toLocal = (s, l, W, PW) => { const [ax, ay] = anchorOf(s, l); return matToTf(mul(inv(PW), W), ax * 2, ay * 2); };
/** Set part of a pose at frame f. With key, a keyframe is always made; otherwise only when the layer already has some. */
export function setPose(l, f, tf, key, typed) {
  if (!l.keys.length && !key) { l.tf = { ...TF, ...l.tf, ...tf }; return; } const now = pose(layerTf(l, f)), prev = l.keys.filter(k => k.f < f).pop(), next = l.keys.find(k => k.f > f); let k = l.keys.find(k => k.f === f);
  if (!k) { k = { f, ...now, e: prev?.e === 'hold' ? 'hold' : 'linear' }; if (next?.turn && prev && Math.abs(now.r - prev.r) > Math.PI) k.turn = true; l.keys.push(k); l.keys.sort((a, b) => a.f - b.f); }
  Object.assign(k, tf); if (tf.r === undefined) return; const old = now.r;
  if (typed) { if (prev && Math.abs(k.r - prev.r) > Math.PI + 1e-6) k.turn = true; else delete k.turn; return; } // a typed angle is used as it is, so 360 is a full turn
  k.r = near(k.r, prev ? prev.r : next && !next.turn ? next.r : old); delete k.turn; if (next && !next.turn && Math.abs(next.r - old) <= Math.PI + 1e-6) { const add = near(next.r, k.r) - next.r; if (add) for (const q of l.keys) if (q.f > f) q.r += add; }
}
/** Move the anchor without moving the drawing on any keyframe. */
export function moveAnchor(l, ax, ay, ox = l.ax, oy = l.ay) { const fix = t => { const c = Math.cos(t.r), q = Math.sin(t.r), dx = ax - ox, dy = ay - oy; t.x += -dx + c * t.sx * dx - q * t.sy * dy; t.y += -dy + q * t.sx * dx + c * t.sy * dy; }; l.tf = { ...TF, ...l.tf }; fix(l.tf); l.keys = l.keys.map(k => { const n = { ...k }; fix(n); return n; }); l.ax = ax; l.ay = ay; }
/** Attach layer id to another (or to nothing) without anything moving. s is the scene before the change, l the layer being changed. */
export function attach(s, l, to, cur) {
  const o = layerById(s, l.id), p = layerById(s, to), fs = o.keys.length ? o.keys.map(k => k.f) : [cur]; let r0 = null, was = null;
  const at = f => { const t = toLocal(s, o, layerMat(o, f, s), p ? layerMat(p, f, s) : ID), old = layerTf(o, f).r; t.r = r0 === null ? near(t.r, old) : near(t.r, r0 + old - was); r0 = t.r; was = old; return t; };
  if (o.keys.length) l.keys = o.keys.map((k, i) => ({ ...k, ...at(fs[i]) })); else l.tf = { ...TF, ...o.tf, ...at(cur) }; l.parent = p ? p.id : null;
}
export const canAttach = (s, id, to) => id !== to && !!layerById(s, to) && !['audio', 'folder', 'video'].includes(layerById(s, to).type) && !subtree(s, id).some(l => l.id === to);

// ---------- bending: a chain of joints follows its last point
/** Which parents bend when l is dragged, from the top down. Stops at parts that hold several others, like a body. */
export function bendChain(s, l, max = 2) { const out = []; for (const p of ancestors(s, l)) { if (out.length >= max || p.pin === true || (p.pin !== false && kidsOf(s, p.id).length > 1)) break; out.unshift(p); } return out; }
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
export function solve(J, target, side = 0) {
  const n = J.length - 1, L = J.slice(1).map((p, i) => len(J[i], p)), reach = L.reduce((a, b) => a + b, 0), d = len(J[0], target), out = J.map(p => [...p]); if (n < 1) return out;
  if (n === 2) {
    const [a, b] = L, D = clamp(d, Math.abs(a - b) + 1e-3, a + b - 1e-3), base = d < 1e-6 ? ang(J[0], J[2]) : ang(J[0], target), c = (J[2][0] - J[0][0]) * (J[1][1] - J[0][1]) - (J[2][1] - J[0][1]) * (J[1][0] - J[0][0]), sg = side || (Math.abs(c) < 1e-3 * a * b ? 1 : Math.sign(c)), A = Math.acos(clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1)) * sg;
    out[1] = [J[0][0] + Math.cos(base + A) * a, J[0][1] + Math.sin(base + A) * a]; out[2] = [J[0][0] + Math.cos(base) * D, J[0][1] + Math.sin(base) * D]; return out;
  }
  if (n === 1 || d >= reach) { const a = ang(J[0], target); let x = J[0]; for (let i = 0; i < n; i++) { x = [x[0] + Math.cos(a) * L[i], x[1] + Math.sin(a) * L[i]]; out[i + 1] = x; } return out; }
  if (n > 2 && Math.max(...J.map(p => Math.abs((J[n][0] - J[0][0]) * (p[1] - J[0][1]) - (J[n][1] - J[0][1]) * (p[0] - J[0][0])))) < 1) for (let i = 1; i < n; i++) out[i][0] += i % 2, out[i][1] += .5; // a perfectly straight chain needs a nudge to start bending
  const pull = (a, b, l) => { const k = l / (len(a, b) || 1e-6); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
  for (let it = 0; it < 40; it++) { out[n] = [...target]; for (let i = n - 1; i >= 0; i--) out[i] = pull(out[i + 1], out[i], L[i]); out[0] = [...J[0]]; for (let i = 1; i <= n; i++) out[i] = pull(out[i - 1], out[i], L[i - 1]); if (len(out[n], target) < .05) break; } return out;
}
/** Start bending: returns a function from target point to [id, rotation] pairs. The dragged part keeps its own angle. */
export function bender(s, l, f, chain) {
  const J = [...chain, l].map(x => anchorAt(s, x, f)); if (J.slice(1).some((p, i) => len(J[i], p) < 1.5)) return null; const old = chain.map((_, i) => ang(J[i], J[i + 1])), prev = chain.map(() => 0), all = [...chain, l], r0 = all.map(x => layerTf(x, f).r), sg = all.map(x => { const m = parentMat(s, x, f); return m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1; });
  const run = (target, side) => { const N = solve(J, target, side), D = old.map((a, i) => prev[i] = near(ang(N[i], N[i + 1]) - a, prev[i])); return all.map((x, i) => [x.id, r0[i] + sg[i] * ((D[i] ?? 0) - (i ? D[i - 1] : 0))]); }; run.J = J; return run;
}
/** The same reach with the middle joint on the other side. */
export function flipBend(s, l, f, chain) { const b = chain.length === 2 && bender(s, l, f, chain); if (!b) return null; const J = b.J, c = (J[2][0] - J[0][0]) * (J[1][1] - J[0][1]) - (J[2][1] - J[0][1]) * (J[1][0] - J[0][0]); return b(J[2], c > 0 ? -1 : 1); }

// ---------- folders: a folder is a row in the layer list, and its layers come right after it
export function tidyFolders(sc) { const F = new Set(sc.layers.filter(l => l.type === 'folder').map(l => l.id)); for (const l of sc.layers) if (l.folder && (!F.has(l.folder) || l.type === 'folder')) l.folder = null; const out = sc.layers.flatMap(l => l.folder ? [] : l.type === 'folder' ? [l, ...sc.layers.filter(k => k.folder === l.id)] : [l]); if (out.some((l, i) => l !== sc.layers[i])) sc.layers = out; }
/** Move layers next to, or into, another row. where: 'before' | 'after' | 'in' */
export function moveLayers(sc, ids, to, where) {
  const set = new Set(ids); for (const l of sc.layers) if (l.folder && set.has(l.folder)) set.add(l.id); if (set.has(to)) return; const t = sc.layers.find(l => l.id === to), mv = sc.layers.filter(l => set.has(l.id)), rest = sc.layers.filter(l => !set.has(l.id)); let i = rest.indexOf(t), into = where === 'in' ? t.id : t.folder || null; if (where === 'after' && t.type === 'folder') { if (t.open && mv.every(l => l.type !== 'folder')) into = t.id; else i += rest.filter(l => l.folder === t.id).length; }
  if (mv.some(l => l.type === 'folder') && into) return; for (const l of mv) if (!l.folder || !set.has(l.folder)) l.folder = into; rest.splice(where === 'before' ? i : i + 1, 0, ...mv); sc.layers = rest; tidyFolders(sc);
}
