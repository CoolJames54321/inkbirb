// Smart rigs: points and bones inside one drawing. Works out which part of the drawing each bone holds, where the
// bones are on a frame, and paints the bent drawing. No interface code in here.
//
// A bone joins two points. A point that is not connected to anything is a bone without length: it holds the drawing where it is, or pulls it along.
// layer.rig = { bones: [...], bend }. Bones are shared by every copy of the object. bend is how round the joints are.
// A pose is kept in the layer's keyframes as b: { boneId: { r, l, w, x, y } } (turn, length, width, shift).
import { mul, pt, clamp, union, mkCanvas, ID } from './util.js';
import { cell, crispCell, rasterObj, limits } from './raster.js';
import { cover, skin, bendSkin } from './skin.js';

export const BONE = { weight: 1, size: 0, turn: 1, follow: 0, volume: 0, ends: 0, limit: false, min: -90, max: 90, lag: 0, sway: 0, every: 24, shift: 0, front: 0, pull: 2 };
export const REST = { r: 0, l: 1, w: 1, x: 0, y: 0 };
export const isRig = l => l?.type === 'smart' && !!l.rig;
export const boneOf = (rig, id) => rig.bones.find(b => b.id === id) || null;
export const rootOf = rig => rig.bones.find(b => !b.parent) || rig.bones[0] || null;
export const kids = (rig, id) => rig.bones.filter(b => b.parent === id);
export const boneLen = b => Math.hypot(b.x2 - b.x, b.y2 - b.y);
export const isPoint = b => boneLen(b) < .5;
export const angleOf = b => Math.atan2(b.y2 - b.y, b.x2 - b.x);
export const poseBone = (tf, id) => ({ ...REST, ...tf?.b?.[id] });
/** Bones from the root outwards, so a parent always comes before what hangs from it. */
export function ordered(rig) { const out = rig.bones.filter(b => !boneOf(rig, b.parent)); for (let i = 0; i < out.length; i++) for (const k of kids(rig, out[i].id)) if (!out.includes(k)) out.push(k); return out; }
export function under(rig, id) { const out = [boneOf(rig, id)].filter(Boolean); for (let i = 0; i < out.length; i++) for (const k of kids(rig, out[i].id)) if (!out.includes(k)) out.push(k); return out; }

/** Poses halfway between two keyframes. */
export function mixPose(a, b, t) {
  if (a === b || (!a && !b)) return a; const out = {}; for (const id of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { const p = { ...REST, ...a?.[id] }, q = { ...REST, ...b?.[id] }, o = out[id] = {}; for (const k in REST) o[k] = p[k] + (q[k] - p[k]) * t; } return out;
}
/** Where every bone is. at(f) gives the layer's pose on a frame, which delayed bones read from earlier frames. */
export function solvePose(rig, f, at) {
  const out = new Map(), now = at(f);
  for (const b0 of ordered(rig)) {
    const b = { ...BONE, ...b0 }, p = poseBone(now, b.id), up = out.get(b.parent); let r = b.lag ? poseBone(at(Math.max(0, f - b.lag)), b.id).r : p.r; if (b.limit) r = clamp(r, b.min * Math.PI / 180, b.max * Math.PI / 180); if (b.sway) r += b.sway * Math.PI / 180 * Math.sin(2 * Math.PI * (f / Math.max(1, b.every) + b.shift / 100));
    const l = p.l * (up ? 1 + (up.l - 1) * b.follow : 1), w = p.w * (up ? 1 + (up.w - 1) * b.follow : 1) * Math.pow(Math.max(.02, Math.abs(l)), -b.volume), pr = up?.rot || 0, rot = pr * b.turn + r, h = up ? carry(up, b.x, b.y) : [b.x, b.y], c = Math.cos(pr), q = Math.sin(pr); h[0] += c * p.x - q * p.y; h[1] += q * p.x + c * p.y;
    const a = angleOf(b), ca = Math.cos(a), sa = Math.sin(a), S0 = ca * ca * l + sa * sa * w, S1 = ca * sa * (l - w), S3 = sa * sa * l + ca * ca * w, S = [S0, S1, S1, S3, b.x - S0 * b.x - S1 * b.y, b.y - S1 * b.x - S3 * b.y], cr = Math.cos(rot), sr = Math.sin(rot), R = [cr, sr, -sr, cr, h[0] - cr * b.x + sr * b.y, h[1] - sr * b.x - cr * b.y], G = mul(R, S);
    out.set(b.id, { b, p, l, w, rot, A: { x: b.x, y: b.y, ca, sa, l, w, len: boneLen(b), ends: b.ends, ox: 0, oy: 0 }, up: pr, S, R, G, head: h, tail: pt(G, b.x2, b.y2) });
  }
  return out;
}
/** Stretch a point along one bone. What lies past either end of the bone keeps its shape unless the bone's ends stretch too. */
function along(o, x, y) { const dx = x - o.x, dy = y - o.y, u = dx * o.ca + dy * o.sa, v = (dy * o.ca - dx * o.sa) * o.w, k = 1 + (o.l - 1) * o.ends, z = u < 0 ? u * k : u > o.len ? o.len * o.l + (u - o.len) * k : u * o.l; o.ox = o.x + z * o.ca - v * o.sa; o.oy = o.y + z * o.sa + v * o.ca; }
const carry = (o, x, y) => { along(o.A, x, y); return pt(o.R, o.A.ox, o.A.oy); };
const still = P => { for (const o of P.values()) for (let i = 0; i < 6; i++) if (Math.abs(o.G[i] - ID[i]) > 1e-6) return false; return true; };

// ---------- reading the drawing
/** Shortest ways across the drawing from some starting cells. Going through empty space costs more, so parts that only sit close together stay apart. */
function spread(G, from, max = Infinity, src) {
  const D = new Float64Array(G.n).fill(Infinity), H = [], up = (i, d) => { let k = H.length; H.push([d, i]); while (k) { const p = (k - 1) >> 1; if (H[p][0] <= H[k][0]) break; const t = H[p]; H[p] = H[k]; H[k] = t; k = p; } };
  for (const [i, d] of from) if (d < D[i]) { D[i] = d; if (src) src[i] = i; up(i, d); }
  while (H.length) {
    const [d, i] = H[0], e = H.pop(); if (H.length) { H[0] = e; let k = 0; for (;;) { let q = 2 * k + 1; if (q >= H.length) break; if (q + 1 < H.length && H[q + 1][0] < H[q][0]) q++; if (H[k][0] <= H[q][0]) break; const t = H[q]; H[q] = H[k]; H[k] = t; k = q; } }
    if (d > D[i] || d > max) continue; const x = i % G.nx, y = (i / G.nx) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const u = x + dx, v = y + dy; if (u < 0 || v < 0 || u >= G.nx || v >= G.ny) continue; const j = v * G.nx + u, q = d + (dx && dy ? 1.4142 : 1) * G.step * (G.cost[i] + G.cost[j]) / 2; if (q < D[j]) { D[j] = q; if (src) src[j] = src[i]; up(j, q); } }
  }
  return D;
}
const grids = new WeakMap();
/** A coarse map of a drawing: which cells are part of the figure, holes included, and how far each is from the edge. */
export function gridOf(objs, W, H) {
  let G = grids.get(objs); if (G && G.W === W) return G; const r = cell(objs, W, H); if (!r) return null; const C = solidPixels(r); let ink = 0; for (let i = 0; i < C.full.length; i += 4) ink += C.full[i]; const step = Math.max(2, Math.max(r.w, r.h) / (ink / (C.full.length / 4) < .16 ? 130 : 72)), nx = Math.ceil(r.w / step) + 4, ny = Math.ceil(r.h / step) + 4, x0 = r.x - 2 * step, y0 = r.y - 2 * step, n = nx * ny, cover = new Float32Array(n), area = step * step;
  for (let y = 0; y < r.h; y++) { const cy = Math.floor((r.y + y + .5 - y0) / step) * nx; for (let x = 0; x < r.w; x++) if (C.full[y * r.w + x]) cover[cy + Math.floor((r.x + x + .5 - x0) / step)]++; }
  const out = new Uint8Array(n), q = [0]; out[0] = 1; while (q.length) { const i = q.pop(), x = i % nx; for (const j of [x && i - 1, x < nx - 1 && i + 1, i - nx, i + nx]) if (j !== false && j > 0 && j < n && !out[j] && !cover[j]) { out[j] = 1; q.push(j); } }
  let solid = new Uint8Array(n), any = 0; for (let i = 0; i < n; i++) if (cover[i] / area > .35 || (!cover[i] && !out[i])) { solid[i] = 1; any++; } if (any < 12) solid = Uint8Array.from(cover, v => v ? 1 : 0); const cost = Float32Array.from(solid, (v, i) => v ? 1 : cover[i] ? 1.6 : 3.5);
  G = { W, step, nx, ny, x0, y0, n, cover, solid, cost, box: { x: r.x, y: r.y, w: r.w, h: r.h } }; const edge = []; for (let i = 0; i < n; i++) if (!solid[i]) edge.push([i, 0]); G.thick = spread({ ...G, cost: new Float32Array(n).fill(1) }, edge); G.near = new Int32Array(n); { const from = []; for (let i = 0; i < n; i++) if (solid[i]) from.push([i, 0]); spread({ ...G, cost: new Float32Array(n).fill(1) }, from, Infinity, G.near); } G.at = (x, y) => clamp(Math.floor((y - y0) / step), 0, ny - 1) * nx + clamp(Math.floor((x - x0) / step), 0, nx - 1); G.px = i => x0 + (i % nx + .5) * step; G.py = i => y0 + (((i / nx) | 0) + .5) * step; grids.set(objs, G); return G;
}
const segDist = (b, x, y) => { const dx = b.x2 - b.x, dy = b.y2 - b.y, t = clamp(((x - b.x) * dx + (y - b.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - b.x - dx * t, y - b.y - dy * t); };
const inside = (G, b) => { const l = [], n = Math.max(2, Math.ceil(boneLen(b) / G.step)); for (let i = 0; i <= n; i++) l.push(G.thick[G.at(b.x + (b.x2 - b.x) * i / n, b.y + (b.y2 - b.y) * i / n)]); return l; };

const meshes = new WeakMap();
/** The pixels of a drawing, and which of them are inside its outline. */
function solidPixels(all) {
  const w = all.w, h = all.h, d = all.c.getContext('2d').getImageData(0, 0, w, h).data, full = new Uint8Array(w * h).fill(1), q = [], see = i => { if (full[i] && d[i * 4 + 3] <= 100) { full[i] = 0; q.push(i); } }; for (let x = 0; x < w; x++) { see(x); see((h - 1) * w + x); } for (let y = 0; y < h; y++) { see(y * w); see(y * w + w - 1); }
  while (q.length) { const i = q.pop(), x = i % w; if (x) see(i - 1); if (x < w - 1) see(i + 1); if (i >= w) see(i - w); if (i < w * (h - 1)) see(i + w); } return { x: all.x, y: all.y, w, h, d, full }; // d: colors, full: 1 for ink and everything it closes in
}
/** Which pixels are part of the figure. An empty area inside an outline is, when a bone runs through it, even if the outline has gaps.
    One that no bone runs through, like the space between an arm and a hip, is not. */
function figure(C, bones) {
  const { w, h, d, full } = C, n = w * h, out = new Uint8Array(n), spots = []; let ink = 0, all = 0; for (let i = 0; i < n; i++) { if (d[i * 4 + 3] > 100) { out[i] = 1; ink++; } if (full[i]) all++; }
  for (const b of bones) { const c = Math.max(1, Math.ceil(boneLen(b) / 3)); for (let i = 0; i <= c; i++) { const x = Math.floor(b.x + (b.x2 - b.x) * i / c - C.x), y = Math.floor(b.y + (b.y2 - b.y) * i / c - C.y); if (x >= 0 && y >= 0 && x < w && y < h) spots.push(y * w + x); } }
  const pour = (from, ok) => { const Q = [from], got = []; out[from] = 1; while (Q.length) { const i = Q.pop(), x = i % w; got.push(i); for (const j of [x && i - 1, x < w - 1 && i + 1, i - w, i + w]) if (j !== false && j >= 0 && j < n && !out[j] && ok(j)) { out[j] = 1; Q.push(j); } } return got; }; let any = false, gaps = null;
  for (const i of spots) if (!out[i] && full[i]) { pour(i, j => full[j]); any = true; }
  const open = spots.filter(i => !out[i] && !full[i]); if (open.length > 4) { // close gaps in the outline and see whether the bone is inside then
    const grow = (a, r) => { const t = new Uint8Array(n), o = new Uint8Array(n); for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (a[y * w + x]) last = x; if (x - last <= r) t[y * w + x] = 1; } last = 1e9; for (let x = w - 1; x >= 0; x--) { if (a[y * w + x]) last = x; if (last - x <= r) t[y * w + x] = 1; } } for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { if (t[y * w + x]) last = y; if (y - last <= r) o[y * w + x] = 1; } last = 1e9; for (let y = h - 1; y >= 0; y--) { if (t[y * w + x]) last = y; if (last - y <= r) o[y * w + x] = 1; } } return o; };
    for (const k of [.012, .03, .06]) { const r = Math.max(3, Math.round(Math.max(w, h) * k)), wall = grow(out, r), air = new Uint8Array(n), Q = [], see = i => { if (!air[i] && !wall[i]) { air[i] = 1; Q.push(i); } }; for (let x = 0; x < w; x++) { see(x); see((h - 1) * w + x); } for (let y = 0; y < h; y++) { see(y * w); see(y * w + w - 1); } while (Q.length) { const i = Q.pop(), x = i % w; if (x) see(i - 1); if (x < w - 1) see(i + 1); if (i >= w) see(i - w); if (i < n - w) see(i + w); }
      gaps = grow(air, r + 1); for (const i of open) if (!out[i] && !wall[i] && !air[i]) { pour(i, j => !gaps[j]); any = true; } }
  }
  if (!any && ink < all * .35) return full; return out;
}
/** Whether a bone without a parent swings around its first point, like an arm added to a drawing. Otherwise it is the body that carries the rest. */
export const swings = (rig, b) => !b.parent && !isPoint(b) && kids(rig, b.id).every(k => Math.hypot(k.x - b.x2, k.y - b.y2) < 2);
/** A bone like that, with nothing else at its first point, leaves the rest of the drawing where it is. */
const alone = (rig, b) => swings(rig, b) && !rig.bones.some(q => q !== b && (Math.hypot(q.x - b.x, q.y - b.y) < 2 || Math.hypot(q.x2 - b.x, q.y2 - b.y) < 2)), ALONE = 1.6;
const toTip = (b, x, y) => ((x - b.x) * (b.x2 - b.x) + (y - b.y) * (b.y2 - b.y)) / (boneLen(b) ** 2 || 1);

/** A mesh over some strokes and which bone holds each part of it. use: the bones that may hold it. */
function layOut(objs, rig, B, R, use, W, H) {
  const r = cell(objs, W, H); if (!r) return null; const C = solidPixels(r), ink = new Uint8Array(C.w * C.h); for (let i = 0; i < ink.length; i++) ink[i] = C.d[i * 4 + 3] ? 1 : 0;
  const step = Math.max(2, Math.max(C.w, C.h) / 80), m = cover({ w: C.w, h: C.h, solid: figure(C, rig.bones), ink }, step), n = m.X.length, nb = B.length; for (let v = 0; v < n; v++) { m.X[v] += C.x; m.Y[v] += C.y; } Object.assign(m, { ox: C.x, oy: C.y, h: C.h, step });
  const near = Array.from({ length: n }, () => []); { const seen = new Set(); for (const q of m.cells) for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) { const i = Math.min(q[a], q[b]), j = Math.max(q[a], q[b]), key = i * n + j; if (i === j || seen.has(key)) continue; seen.add(key); const d = Math.hypot(m.X[i] - m.X[j], m.Y[i] - m.Y[j]); near[i].push([j, d]); near[j].push([i, d]); } }
  const { x: cx, y: cy, w: cw, h: ch } = C, lab = m.lab, G = { n, near }, partAt = (x, y) => { const u = Math.floor(x - cx), v = Math.floor(y - cy); for (let k = 0; k <= step * 1.5; k++) for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a += Math.abs(b) === k ? 1 : 2 * k || 1) { const p = u + a, q = v + b; if (p >= 0 && q >= 0 && p < cw && q < ch && lab[q * cw + p]) return lab[q * cw + p] - 1; } return -1; };
  const seeds = b => { const out = [], c = Math.max(1, Math.ceil(boneLen(b) / step * 2)); let on = 0; for (let i = 0; i <= c; i++) { const p = partAt(b.x + (b.x2 - b.x) * i / c, b.y + (b.y2 - b.y) * i / c); if (p >= 0) { on++; for (const v of m.cells[p]) out.push([v, segDist(b, m.X[v], m.Y[v])]); } } if (on < c * .6) for (let v = 0; v < n; v++) out.push([v, segDist(b, m.X[v], m.Y[v])]); return out; }; // a bone in the empty middle of an open outline, or beside the drawing, holds what is closest to it
  const S = B.map(() => new Int32Array(n)), start = k => { let q = 0, d = Infinity; for (let v = 0; v < n; v++) { const e = Math.hypot(m.X[v] - B[k].x, m.Y[v] - B[k].y); if (e < d) { d = e; q = v; } } return q; }, first = B.map((b, k) => { if (!b.beside) return null; const q = start(k); return [q, reach(G, [[q, 0]])]; }), moved = [], D = B.map((b, k) => use(k) && b.weight > 0 ? reach(G, seeds(b), S[k]) : null), own = new Int32Array(n).fill(-1); // nb: held by nothing, stays where it is
  for (let v = 0; v < n; v++) { let best = Infinity; for (let k = 0; k < nb; k++) { if (!D[k]) continue; const x = Math.max(0, D[k][v] - B[k].size) / B[k].weight - R[k]; if (x < best) { best = x; own[v] = k; } } if (best === Infinity) for (let k = 0; k < nb; k++) if (use(k)) { const x = segDist(B[k], m.X[v], m.Y[v]); if (x < best) { best = x; own[v] = k; } } const k = own[v]; if (!(k >= 0 && D[k] && D[k][v] < Infinity)) continue; const b = B[k], d = D[k][v];
    if (b.alone) { const t = toTip(b, m.X[S[k][v]], m.Y[S[k][v]]); if ((d > ALONE * R[k] && t < .15) || (d > 2.6 * R[k] && t < .9)) own[v] = nb; } // too far from the only bone around
    else if (b.beside) { const p = B.findIndex(q => q.id === b.parent), P = D[p]; const w = Math.max(R[k], 2 * step); if (P && d > w && P[v] + w * 1.2 < P[first[k][0]] + first[k][1][v]) { own[v] = p; moved.push([v, k]); } } // closer to the body than by way of the limb
  }
  if (moved.length) { const was = new Map(moved), seen = new Uint8Array(n); for (const [v0] of moved) { if (seen[v0]) continue; const p = own[v0], Q = [v0], all = [v0]; let home = false; seen[v0] = 1; while (Q.length) { const v = Q.pop(); if (!was.has(v)) { home = true; continue; } for (const [j] of near[v]) if (own[j] === p && !seen[j]) { if (was.has(j)) seen[j] = 1; Q.push(j); if (was.has(j)) all.push(j); } } if (!home) for (const v of all) own[v] = was.get(v); } } // parts cut off from the body by the limb, like the back of a head, stay with the limb
  return Object.assign(m, { G, D, own, partAt });
}
/** Shortest ways along the mesh from some corners. */
function reach({ n, near }, from, src) {
  const D = new Float64Array(n).fill(Infinity), H = [], up = (i, d) => { let k = H.length; H.push([d, i]); while (k) { const p = (k - 1) >> 1; if (H[p][0] <= H[k][0]) break; const t = H[p]; H[p] = H[k]; H[k] = t; k = p; } }; for (const [i, d] of from) if (d < D[i]) { D[i] = d; if (src) src[i] = i; up(i, d); }
  while (H.length) { const [d, i] = H[0], e = H.pop(); if (H.length) { H[0] = e; let k = 0; for (;;) { let q = 2 * k + 1; if (q >= H.length) break; if (q + 1 < H.length && H[q + 1][0] < H[q][0]) q++; if (H[k][0] <= H[q][0]) break; const t = H[q]; H[q] = H[k]; H[k] = t; k = q; } } if (d > D[i]) continue; for (const [j, l] of near[i]) if (d + l < D[j]) { D[j] = d + l; if (src) src[j] = src[i]; up(j, d + l); } }
  return D;
}
/** How the bones hold a drawing. It bends as one skin around its joints and stays stiff everywhere else. A limb drawn as its own strokes
    is a skin of its own, so it keeps its place in the stacking order. */
export function meshOf(rig, objs, W, H) {
  let M = meshes.get(objs); if (M && M.rig === rig && M.W === W) return M; const G = gridOf(objs, W, H); if (!G || !rig.bones.length) return null;
  const B = ordered(rig).map(b => ({ ...BONE, ...b, alone: alone(rig, b), beside: !!b.parent && [0, 1].every(i => { const p = boneOf(rig, b.parent); return !p || Math.hypot(b.x - (i ? p.x2 : p.x), b.y - (i ? p.y2 : p.y)) > 2; }) })), nb = B.length, at = new Map(B.map((b, k) => [b.id, k])), par = B.map(b => b.parent ? at.get(b.parent) ?? -1 : -1), sons = B.map((_, k) => par.filter(p => p === k).length), bodies = B.map((b, k) => par[k] < 0 && !swings(rig, b));
  const limb = B.map((_, k) => { let i = k; while (par[i] >= 0 && !bodies[par[i]] && sons[par[i]] === 1) i = par[i]; return bodies[i] ? -1 : i; }), limbOf = k => k >= nb ? -1 : limb[k], R = B.map((_, k) => { const l = B.flatMap((b, i) => i === k || (limb[k] >= 0 && limb[i] === limb[k]) ? inside(G, b) : []).filter(v => v > 0).sort((x, y) => x - y); return l[Math.floor(l.length * (par[k] < 0 || bodies[k] ? .5 : .3))] || G.step; }); // a limb is as thick as it is outside the body, even when its bone starts inside
  const all = layOut(objs, rig, B, R, () => true, W, H); if (!all) return null; const held = all.cells.map(q => { const k = q.map(v => all.own[v]); return k.find(x => k.filter(y => y === x).length > 1) ?? k[0]; });
  // which strokes were drawn for one limb only
  const limbs = [...new Set(limb)], long = new Map(limbs.map(l => [l, B.reduce((a, b, k) => a + (limb[k] === l ? boneLen(b) : 0), 0)])), along1 = pts => { // the limb a stroke runs along, if it clearly belongs to one
    if (limbs.length < 2 || !pts.length) return null; let best = null, v = Infinity, next = Infinity; for (const l of limbs) { const bs = B.filter((b, k) => limb[k] === l), d = pts.map(([x, y]) => bs.reduce((m, b) => Math.min(m, segDist(b, x, y)), Infinity)), mean = d.reduce((a, q) => a + q, 0) / d.length; if (mean < v) { next = v; v = mean; best = { l, d }; } else if (mean < next) next = mean; }
    return best.l >= 0 && v < next * .6 && v < long.get(best.l) * .3 && best.d.filter(q => q > 2.6 * v + all.step).length < pts.length * .05 ? best.l : null; };
  const flat = held.map(limbOf), room = new Map(), marks = objs.map(o => { const r = rasterObj(o, W, H), seen = new Map(), cells = new Set(), pts = []; if (!r || r.wait) return null; const d = r.c.getContext('2d').getImageData(0, 0, r.w, r.h).data, s = Math.max(1, Math.floor(all.step / 3)); for (let y = 0; y < r.h; y += s) for (let x = 0; x < r.w; x += s) if (d[(y * r.w + x) * 4 + 3] > 40) { const p = all.partAt(r.x + x, r.y + y); if (p < 0) continue; const l = flat[p]; seen.set(l, (seen.get(l) || 0) + 1); cells.add(p); pts.push([r.x + x, r.y + y]); } const one = along1(pts); let n = 0, top = -1, most = 0; for (const [l, v] of seen) { n += v; if (v > most) { most = v; top = l; } } const near = l => l >= 0 && pts.some(q => Math.hypot(q[0] - B[l].x, q[1] - B[l].y) < all.step * 1.5); if (one !== null) return { top: one, half: -1, cells, near: near(one) }; return { top: n && most / n > .85 ? top : -1, half: n && top >= 0 && most / n > .4 && most / n <= .85 ? top : -1, cells, near: near(top) }; });
  for (const l of flat) if (l >= 0) room.set(l, (room.get(l) || 0) + 1); const apart = new Set(), rest = flat.some(l => l < 0) || new Set(flat).size > 1; if (rest) for (const [l, n] of room) { if (marks.some(m => m?.half === l) || !marks.some(m => m?.top === l && m.near)) continue; const u = new Set(); let whole = false; marks.forEach((m, i) => { if (m?.top === l) for (const c of m.cells) u.add(c); else if (m && [...m.cells].filter(c => flat[c] === l).length > n * .5 && objs[i].t !== 'e') whole = true; }); const extra = new Set(); marks.forEach(m => { if (m && m.top !== l) for (const c of m.cells) if (flat[c] === l && !u.has(c)) extra.add(c); }); if (extra.size > Math.max(2, n * .04)) continue; // part of the limb belongs to a stroke it shares
    if (u.size > n * .5 || (whole && u.size > n * .35)) apart.add(l); }
  let runs; for (;;) { runs = []; objs.forEach((o, i) => { const l = marks[i] && apart.has(marks[i].top) ? marks[i].top : -1, last = runs[runs.length - 1]; if (last && last.l === l) last.objs.push(o); else runs.push({ l, objs: [o] }); }); const mixed = [...apart].filter(l => runs.filter(r => r.l === l).length > 1); if (!mixed.length) break; for (const l of mixed) apart.delete(l); } // strokes mixed with the rest, like lines over separate colors, stay together as one picture
  if (runs.length === 1) runs[0].objs = objs;
  const rank = new Float32Array(nb + 1); { let n = 0; (function walk(k) { const ks = B.map((_, i) => i).filter(i => par[i] === k); for (const i of ks) if (B[i].front < 0) walk(i); if (k >= 0) rank[k] = n++; else rank[nb] = n++; for (const i of ks) if (B[i].front >= 0) walk(i); })(-1); }
  const build = (m, use) => { // hold each part firmly, but less and less towards the places where one bone hands over to the next
    const { G, own, D, X, cells } = m, n = X.length, from = [], size = new Map(), src = new Int32Array(n), wide = k => k >= nb ? Infinity : R[k]; for (let i = 0; i < n; i++) for (const [j, d] of G.near[i]) if (own[i] !== own[j]) { from.push([i, d / 2]); size.set(i, Math.min(size.get(i) ?? Infinity, wide(own[i]), wide(own[j]))); }
    const d = reach(G, from, src), hold = new Float64Array(n), bend = rig.bend ?? 1; for (let v = 0; v < n; v++) { const k = own[v]; if (k < nb && k >= 0 && isPoint(B[k]) && D[k]) { hold[v] = D[k][v] < Math.max(m.step * 1.5, R[k] * .35) ? 1 : 0; continue; } const u = d[v] === Infinity ? 1 : clamp((d[v] / Math.max(size.get(src[v]), m.step * 1.5) - .1) / (.8 * bend), 0, 1); hold[v] = u * u * (3 - 2 * u); }
    const sk = skin(m, hold, own, nb + 1), w = new Float32Array(n * nb); for (let i = 0; i < n; i++) { let sum = 0; for (let k = 0; k <= nb; k++) sum += sk.share[k]?.[i] || 0; for (let k = 0; k < nb; k++) w[sk.order[i] * nb + k] = (sk.share[k]?.[i] || 0) / (sum || 1); }
    const z = cells.map(q => { let top = nb, most = 0; const seen = new Map(); for (const v of q) { const c = (seen.get(own[v]) || 0) + 1; seen.set(own[v], c); if (c > most) { most = c; top = own[v]; } } return rank[top] ?? 0; }), order = cells.map((_, i) => i).sort((a, b) => z[a] - z[b]); return { X: Float64Array.from(X), Y: Float64Array.from(m.Y), cells: order.map(i => cells[i]), only: order.map(i => m.only[i]), lab: m.lab, lw: m.w, lh: m.h, ox: m.ox, oy: m.oy, w, own, skin: sk, raw: cells, partAt: m.partAt, step: m.step };
  }, isUnder = (k, a) => { for (; k >= 0; k = par[k]) if (k === a) return true; return false; }, free = k => ![...apart].some(l => isUnder(k, l)), body = apart.size ? runs.filter(r => r.l < 0).flatMap(r => r.objs) : objs;
  const whole = body.length ? build(apart.size ? layOut(body, rig, B, R, free, W, H) || all : all) : null, front = l => l >= 0 ? B[l].front : 0, groups = runs.map((r, i) => [r, front(r.l), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([r]) => { if (r.l < 0) return whole && { objs: r.objs, m: whole }; const m = layOut(r.objs, rig, B.map(b => ({ ...b, alone: false, beside: false })), R, k => isUnder(k, r.l) && ![...apart].some(l => l !== r.l && isUnder(k, l) && isUnder(l, r.l)), W, H); return m && { objs: r.objs, l: r.l, m: build(m) }; }).filter(Boolean); for (const g of groups) if (g.l !== undefined) { // a limb drawn on its own hangs on the body, or on the limb it grows from
    const top = B.map((_, k) => k).filter(k => isUnder(k, g.l) && g.m.own.includes(k))[0] ?? g.l, b = B[top], up = groups.find(q => q.l !== undefined && q !== g && isUnder(par[g.l], q.l) && !groups.some(o => o.l !== undefined && o !== q && o !== g && isUnder(par[g.l], o.l) && isUnder(o.l, q.l)))?.m || whole, p = up ? up.partAt(b.x, b.y) : -1; if (p < 0 || par[top] < 0) continue; const q = up.raw[p], u = clamp((b.x - up.X[q[0]]) / up.step, 0, 1), v = clamp((b.y - up.Y[q[0]]) / up.step, 0, 1); g.m.hang = { m: up, q, w: [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], x: up.X[q[0]] + u * up.step, y: up.Y[q[0]] + v * up.step, k: top };
  }
  const list = groups.map(g => Object.assign(Object.create(g.m), { objs: g.objs, mesh: g.m }));
  M = { rig, W, step: all.step, nb, bones: B, ids: B.map(b => b.id), par, groups: list, R }; if (!marks.includes(null)) meshes.set(objs, M); return M;
}
/** Where every corner of a group ends up, in the drawing's own space. */
export function bend(M, g, P, memo = new Map()) {
  const m = g.mesh, had = memo.get(m); if (had) return had; const turn = []; M.ids.forEach((id, k) => { const o = P.get(id), up = M.par[k] < 0 ? 0 : turn[M.par[k]]; turn.push(up + Math.atan2(Math.sin(o.rot - up), Math.cos(o.rot - up))); }); turn.push(0); // the short way round, however often it was turned
  let dx = 0, dy = 0; if (m.hang) { const h = m.hang, p = bend(M, { mesh: h.m }, P, memo), z = carry(P.get(M.ids[h.k]), h.x, h.y); dx = -z[0]; dy = -z[1]; h.q.forEach((v, i) => { dx += p[v * 2] * h.w[i]; dy += p[v * 2 + 1] * h.w[i]; }); }
  const L = M.ids.map(id => P.get(id)), size = [...L.map(o => [o.S[0], o.S[1], o.S[3]]), [1, 0, 1]], out = bendSkin(m.skin, turn, size, (k, v) => k >= M.nb || k < 0 ? [m.X[v], m.Y[v]] : carry(L[k], m.X[v], m.Y[v]), M.bones.some(isPoint) ? 14 : 5); if (dx || dy) for (let i = 0; i < out.length; i += 2) { out[i] += dx; out[i + 1] += dy; } memo.set(m, out); return out;
}

// ---------- painting
const sources = new WeakMap();
/** Pixels of the unbent drawing at scale s, with color already multiplied by opacity so edges blend cleanly. */
function sourceAt(objs, m, s, W, H) {
  let c = sources.get(objs); if (c && c.s === s) return c; const B = m.box, plain = s === 1 ? cell(objs, W, H) : crispCell(objs, [s, 0, 0, s, -B.x * s, -B.y * s], Math.ceil(B.w * s), Math.ceil(B.h * s)); if (!plain) return null;
  const w = plain.w, h = plain.h, d = plain.c.getContext('2d').getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a && a < 255) { d[i] = d[i] * a / 255; d[i + 1] = d[i + 1] * a / 255; d[i + 2] = d[i + 2] * a / 255; } else if (!a) d[i] = d[i + 1] = d[i + 2] = 0; }
  c = { s, w, h, ox: s === 1 ? plain.x : B.x + plain.x / s, oy: s === 1 ? plain.y : B.y + plain.y / s, d: new Uint32Array(d.buffer), wait: plain.wait }; if (!plain.wait) sources.set(objs, c); return c;
}
/** Paint bent groups through T into a canvas covering only the part that shows. list: [group, corners, source]. lim is the largest area to paint. */
function paint(list, T0, lim) {
  let u = null; const see = (a, b, e = 0) => { if (!u) u = { x: a - e, y: b - e, x2: a + e, y2: b + e }; else { if (a - e < u.x) u.x = a - e; if (a + e > u.x2) u.x2 = a + e; if (b - e < u.y) u.y = b - e; if (b + e > u.y2) u.y2 = b + e; } }; const at = list.map(([g, pts]) => { const X = new Float64Array(g.X.length), Y = new Float64Array(g.X.length); for (let v = 0; v < X.length; v++) { const x = pts[v * 2], y = pts[v * 2 + 1], a = X[v] = T0[0] * x + T0[2] * y + T0[4], b = Y[v] = T0[1] * x + T0[3] * y + T0[5]; see(a, b); } return [X, Y]; });
  if (!u) return null; const ox = Math.max(lim.x, Math.floor(u.x)), oy = Math.max(lim.y, Math.floor(u.y)), w = Math.min(lim.x2, Math.ceil(u.x2)) - ox, h = Math.min(lim.y2, Math.ceil(u.y2)) - oy; if (w < 1 || h < 1) return null;
  const c = mkCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), D = new Uint32Array(im.data.buffer), flip = T0[0] * T0[3] - T0[1] * T0[2] < 0 ? -1 : 1;
  list.forEach(([m, , src], n) => {
    const lab = m.lab, lw = m.lw, lh = m.lh, lx = src.ox - m.ox, ly = src.oy - m.oy; const [X, Y] = at[n], T = src.d, tw = src.w, th = src.h, k = src.s, U0 = v => (m.X[v] - src.ox) * k - .5, V0 = v => (m.Y[v] - src.oy) * k - .5;
    const tri = (a, b, e, back, only) => {
      const turn = ((X[b] - X[a]) * (Y[e] - Y[a]) - (X[e] - X[a]) * (Y[b] - Y[a])) * flip; if (back !== turn < 0) return; // pieces folded over inside a sharp bend go underneath
      // corners from top to bottom; every edge is worked out the same way for both triangles that share it, so there are no gaps
      let t; if (Y[b] < Y[a] || (Y[b] === Y[a] && X[b] < X[a])) t = a, a = b, b = t; if (Y[e] < Y[a] || (Y[e] === Y[a] && X[e] < X[a])) t = a, a = e, e = t; if (Y[e] < Y[b] || (Y[e] === Y[b] && X[e] < X[b])) t = b, b = e, e = t;
      const xa = X[a] - ox, ya = Y[a] - oy, xb = X[b] - ox, yb = Y[b] - oy, xe = X[e] - ox, ye = Y[e] - oy, det = (xb - xa) * (ye - ya) - (xe - xa) * (yb - ya); if (Math.abs(det) < 1e-9) return;
      const ua = U0(a), va = V0(a), ub = U0(b) - ua, vb = V0(b) - va, ue = U0(e) - ua, ve = V0(e) - va;
      const ux = (ub * (ye - ya) - ue * (yb - ya)) / det, uy = (ue * (xb - xa) - ub * (xe - xa)) / det, vx = (vb * (ye - ya) - ve * (yb - ya)) / det, vy = (ve * (xb - xa) - vb * (xe - xa)) / det, y0 = Math.max(0, Math.ceil(ya - .5)), y1 = Math.min(h, Math.ceil(ye - .5));
      for (let y = y0; y < y1; y++) {
        const cy = y + .5, p = xa + (xe - xa) * (cy - ya) / (ye - ya), q = cy < yb ? xa + (xb - xa) * (cy - ya) / (yb - ya) : xb + (xe - xb) * (cy - yb) / (ye - yb), x0 = Math.max(0, Math.ceil(Math.min(p, q) - .5)), x1 = Math.min(w, Math.ceil(Math.max(p, q) - .5)); let U = ua + (x0 + .5 - xa) * ux + (cy - ya) * uy, V = va + (x0 + .5 - xa) * vx + (cy - ya) * vy;
        for (let i = y * w + x0, z = y * w + x1; i < z; i++, U += ux, V += vx) {
          const iu = Math.floor(U), iv = Math.floor(V); if (iu < -1 || iv < -1 || iu >= tw || iv >= th) continue; if (only) { const lu = Math.floor((U + .5) / k + lx), lv = Math.floor((V + .5) / k + ly); if (lu < 0 || lv < 0 || lu >= lw || lv >= lh || lab[lv * lw + lu] !== only) continue; } const r = iu >= 0, l = iu + 1 < tw, o = iv * tw + iu, p00 = r && iv >= 0 ? T[o] : 0, p10 = l && iv >= 0 ? T[o + 1] : 0, p01 = r && iv + 1 < th ? T[o + tw] : 0, p11 = l && iv + 1 < th ? T[o + tw + 1] : 0; let R, G, B, A;
          if (p00 === p10 && p00 === p01 && p00 === p11) { if (!p00) continue; if (p00 >>> 24 === 255) { D[i] = p00; continue; } R = p00 & 255; G = p00 >>> 8 & 255; B = p00 >>> 16 & 255; A = p00 >>> 24; }
          else { const fu = U - iu, fv = V - iv, a1 = (1 - fu) * (1 - fv), a2 = fu * (1 - fv), a3 = (1 - fu) * fv, a4 = fu * fv; A = (p00 >>> 24) * a1 + (p10 >>> 24) * a2 + (p01 >>> 24) * a3 + (p11 >>> 24) * a4; if (A < .5) continue; R = (p00 & 255) * a1 + (p10 & 255) * a2 + (p01 & 255) * a3 + (p11 & 255) * a4; G = (p00 >>> 8 & 255) * a1 + (p10 >>> 8 & 255) * a2 + (p01 >>> 8 & 255) * a3 + (p11 >>> 8 & 255) * a4; B = (p00 >>> 16 & 255) * a1 + (p10 >>> 16 & 255) * a2 + (p01 >>> 16 & 255) * a3 + (p11 >>> 16 & 255) * a4; }
          const under = D[i]; if (under && A < 254.5) { const n = 1 - A / 255; R += (under & 255) * n; G += (under >>> 8 & 255) * n; B += (under >>> 16 & 255) * n; A += (under >>> 24) * n; } D[i] = (R + .5) | (G + .5) << 8 | (B + .5) << 16 | Math.min(255, A + .5) << 24;
        }
      }
    };
    for (const back of [true, false]) m.cells.forEach(([a, b, e, f], i) => { tri(a, b, e, back, m.only[i]); tri(b, f, e, back, m.only[i]); });
  });
  const d = im.data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a && a < 255) { d[i] = Math.min(255, d[i] * 255 / a); d[i + 1] = Math.min(255, d[i + 1] * 255 / a); d[i + 2] = Math.min(255, d[i + 2] * 255 / a); } } g.putImageData(im, 0, 0); return { c, x: ox, y: oy, w, h, wait: list.some(l => l[2]?.wait) };
}
const done = new WeakMap(), sig = v => Math.round(v * 1e4); // finished pictures for each drawing, so frames that don't change are only painted once
function kept(objs, rig, key, make) { let e = done.get(objs); if (!e || e.rig !== rig) done.set(objs, e = { rig, m: new Map(), px: 0 }); const hit = e.m.get(key); if (hit !== undefined) { e.m.delete(key); e.m.set(key, hit); return hit; } const r = make(); if (r?.wait) return r; e.m.set(key, r); e.px += r ? r.w * r.h : 0; for (const [k, q] of e.m) { if (e.px <= 12e6 || k === key) break; e.m.delete(k); e.px -= q ? q.w * q.h : 0; } return r; }
/** The bent drawing as layer content, or null when every bone is at rest and the drawing can be shown as it is. */
export function rigged(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at); if (still(P)) return null; const M = meshOf(l.rig, objs, W, H); if (!M) return null; const id = [...P.values()].flatMap(o => [...o.G, o.b.ends].map(sig)).join(); let pts; const make = (s, T, lim) => { if (!pts) { const memo = new Map(); pts = M.groups.map(g => bend(M, g, P, memo)); } const list = M.groups.map((g, i) => [g, pts[i], sourceAt(g.objs, { box: cell(g.objs, W, H) || gridOf(objs, W, H).box }, s, W, H)]).filter(x => x[2]); return list.length ? paint(list, T, lim) : null; };
  const one = () => kept(objs, l.rig, id, () => make(1, ID, limits(W, H))) || { c: mkCanvas(1, 1), x: 0, y: 0, w: 1, h: 1 };
  return { get c() { return one().c; }, get x() { return one().x; }, get y() { return one().y; }, get w() { return one().w; }, get h() { return one().h; },
    /** The same picture painted straight at output size, so it is as sharp as an unbent drawing. */
    warp: (T, cw, ch) => kept(objs, l.rig, id + '|' + T.map(sig).join() + '|' + cw + 'x' + ch, () => { const k = Math.max(Math.hypot(T[0], T[1]), Math.hypot(T[2], T[3])), b = gridOf(objs, W, H).box, big = 3200 / Math.max(b.w, b.h); return make(Math.min(big, 2 ** (Math.ceil(Math.log2(Math.max(.1, k)) * 2) / 2)), T, { x: 0, y: 0, x2: cw, y2: ch }); }) };
}
/** Area the drawing covers after bending. */
export function riggedBox(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at), M = !still(P) && meshOf(l.rig, objs, W, H); if (!M) return null; let u = null; for (const g of M.groups) { const p = bend(M, g, P); for (let i = 0; i < p.length; i += 2) u = union(u, { x: p[i], y: p[i + 1], x2: p[i], y2: p[i + 1] }); } const e = M.step; return u && u.x2 - u.x > e * 4 && u.y2 - u.y > e * 4 ? { x: u.x + e, y: u.y + e, x2: u.x2 - e, y2: u.y2 - e } : u;
}
/** The bone that holds the drawing at a point, for grabbing the drawing itself instead of a bone. Null where nothing holds it. */
export function boneAt(M, P, x, y) {
  const memo = new Map(), side = (p, a, b) => (p[b * 2] - p[a * 2]) * (y - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (x - p[a * 2]), within = (p, a, b, c) => { const u = side(p, a, b), v = side(p, b, c), w = side(p, c, a); return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0); };
  for (const g of [...M.groups].reverse()) { const p = bend(M, g, P, memo); for (let i = g.cells.length - 1; i >= 0; i--) { const [a, b, c, d] = g.cells[i]; if (within(p, a, b, c) || within(p, b, d, c)) { const l = [a, b, c, d].map(v => g.own[v]), k = l.find(o => l.filter(q => q === o).length > 1) ?? l[0]; return k < 0 || k >= M.nb ? null : M.ids[k]; } } } return null;
}

// ---------- points and bones
const same = (a, x, y) => Math.hypot(a[0] - x, a[1] - y) < 1.5;
/** Every point of a rig: { x, y, from: bones that start there, to: bones that end there }. */
export function pointsOf(rig) {
  const out = [], see = (x, y) => { let p = out.find(q => same([q.x, q.y], x, y)); if (!p) out.push(p = { x, y, from: [], to: [] }); return p; }; for (const b of rig.bones) { see(b.x, b.y).from.push(b); if (!isPoint(b)) see(b.x2, b.y2).to.push(b); } return out;
}
const named = rig => { let n = 1; while (rig.bones.some(b => b.name === `Bone ${n}`)) n++; return `Bone ${n}`; }, lone = (rig, p) => p.to.length ? null : p.from.find(isPoint) || null;
export function addPoint(rig, x, y, id) { rig.bones.push({ id, name: named(rig), parent: null, x, y, x2: x, y2: y }); }
/** All bones that move together with a bone. */
function group(rig, b) { const out = new Set([b]); for (let go = true; go;) { go = false; for (const q of rig.bones) if (!out.has(q) && [...out].some(o => q.parent === o.id || o.parent === q.id || (!isPoint(q) && !isPoint(o) && [[q.x, q.y], [q.x2, q.y2]].some(e => same(e, o.x, o.y) || same(e, o.x2, o.y2))))) { out.add(q); go = true; } } return out; }
const joined = (rig, set) => [...set].every(b => !b.parent || !set.has(boneOf(rig, b.parent)) || same([b.x, b.y], boneOf(rig, b.parent).x2, boneOf(rig, b.parent).y2)); // older rigs have limbs that start beside the bone they hang from
/** Turn the bones of a group so that they all lead away from one point. */
function lead(rig, set, x, y) { const left = new Set([...set].filter(b => !isPoint(b))), Q = [[x, y, null]]; while (Q.length) { const [a, b, up] = Q.shift(); for (const o of [...left]) { const head = same([o.x, o.y], a, b); if (!head && !same([o.x2, o.y2], a, b)) continue; left.delete(o); if (!head) [o.x, o.y, o.x2, o.y2] = [o.x2, o.y2, o.x, o.y]; o.parent = up; Q.push([o.x2, o.y2, o.id]); } } }
/** Connect two points with a bone. False when they already are. thick(x, y): how thick the drawing is there; the thickest end of a new limb stays put. */
export function connect(rig, p, q, id, thick, keep) {
  const of = r => r.to[0] || r.from.find(b => !isPoint(b)) || null, a = of(p), b = of(q); if (p === q || (a && b && group(rig, a).has(b))) return false; const A = a && group(rig, a), Q = b && group(rig, b), gone = [lone(rig, p), lone(rig, q)].filter(Boolean), n = { ...BONE_OF(gone[1] || gone[0]), id, name: (gone[1] || gone[0])?.name || named(rig), parent: null, x: p.x, y: p.y, x2: q.x, y2: q.y };
  rig.bones = rig.bones.filter(o => !gone.includes(o)); let up = p.to[0]?.id || null; if (Q && joined(rig, Q)) lead(rig, Q, q.x, q.y); else if (Q && A && joined(rig, A)) { lead(rig, A, p.x, p.y); [n.x, n.y, n.x2, n.y2] = [q.x, q.y, p.x, p.y]; up = q.to[0]?.id || null; for (const o of A) if (!o.parent) o.parent = id; }
  n.parent = up; rig.bones.push(n); if (Q) for (const o of Q) if (o !== n && !o.parent && same([o.x, o.y], n.x2, n.y2)) o.parent = id;
  const all = group(rig, n); if (!keep && !rig.fixed && joined(rig, all)) { let best = null, v = -1; for (const o of pointsOf({ bones: [...all] })) { const t = thick(o.x, o.y) * (o.from.length + o.to.length > 2 ? 1.5 : 1); if (t > v * 1.02) { v = t; best = o; } } lead(rig, all, best.x, best.y); } return true;
}
const BONE_OF = b => { const o = { ...b }; for (const k of ['x', 'y', 'x2', 'y2', 'parent', 'id', 'name']) delete o[k]; return o; };
/** Move a point. Every bone that meets there comes along. */
export function movePoint(rig, x0, y0, x, y) { for (const b of rig.bones) { const h = same([b.x, b.y], x0, y0), t = same([b.x2, b.y2], x0, y0); if (h) { b.x = x; b.y = y; } if (t) { b.x2 = x; b.y2 = y; } } }
/** Remove a bone. Its points stay, unless drop says to remove the one there. */
export function dropBone(rig, id, uid, drop) {
  const b = boneOf(rig, id); if (!b) return; rig.bones = rig.bones.filter(o => o !== b); for (const k of rig.bones) if (k.parent === id) k.parent = same([k.x, k.y], b.x2, b.y2) ? null : b.parent; if (isPoint(b)) return; const left = pointsOf(rig); for (const [x, y] of [[b.x, b.y], [b.x2, b.y2]]) if (!(drop && same(drop, x, y)) && !left.some(p => same([p.x, p.y], x, y))) addPoint(rig, x, y, uid('b'));
}
export function dropPoint(rig, p, uid) { for (const b of [...p.from, ...p.to]) dropBone(rig, b.id, uid, [p.x, p.y]); }
/** Make a point the one its bones turn around. Returns a new rig without touching the old one, or null when nothing changes. */
export function reroot(rig, x, y) {
  const next = { ...rig, fixed: true, bones: rig.bones.map(b => ({ ...b })) }, p = pointsOf(next).find(q => same([q.x, q.y], x, y)), b = p && [...p.from, ...p.to].find(o => !isPoint(o)); if (!b) return null; const g = group(next, b); if (!joined(next, g) || (!p.to.length && p.from.every(o => !o.parent))) return null; lead(next, g, p.x, p.y); return next;
}
/** The pose that looks the same after reroot. */
export function reposed(rig, next, b) {
  const plain = r => ({ ...r, bones: r.bones.map(q => ({ ...q, lag: 0, sway: 0, limit: false })) }), A = solvePose(plain(rig), 0, () => ({ b })), out = {}, N = plain(next), rot = new Map();
  for (const q of ordered(N)) { const was = A.get(q.id), t = { ...BONE, ...q }.turn, p = poseBone({ b }, q.id); out[q.id] = { r: was.rot - (rot.get(q.parent) || 0) * t, l: p.l, w: p.w, x: q.parent ? 0 : p.x, y: q.parent ? 0 : p.y }; rot.set(q.id, was.rot); if (!q.parent) { const z = carry(was, q.x, q.y); out[q.id].x = z[0] - q.x; out[q.id].y = z[1] - q.y; } } return out;
}
