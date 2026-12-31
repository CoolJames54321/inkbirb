// Smart rigs: bones inside one drawing. Works out how strongly each bone holds each part of the drawing, where the
// bones are on a frame, and paints the bent drawing. No interface code in here.
//
// layer.rig = { bones: [...], bend }. Bones are shared by every copy of the object. bend is how round the joints are.
// A pose is kept in the layer's keyframes as b: { boneId: { r, l, w, x, y } } (turn, length, width, shift).
import { mul, inv, pt, clamp, union, mkCanvas, ID } from './util.js';
import { cell, crispCell, rasterObj, limits } from './raster.js';

export const BONE = { weight: 1, size: 0, turn: 1, follow: 0, volume: 0, ends: 0, limit: false, min: -90, max: 90, lag: 0, sway: 0, every: 24, shift: 0, front: 0, pull: 2 };
export const REST = { r: 0, l: 1, w: 1, x: 0, y: 0 };
export const isRig = l => l?.type === 'smart' && !!l.rig;
export const boneOf = (rig, id) => rig.bones.find(b => b.id === id) || null;
export const rootOf = rig => rig.bones.find(b => !b.parent) || rig.bones[0] || null;
export const kids = (rig, id) => rig.bones.filter(b => b.parent === id);
export const boneLen = b => Math.hypot(b.x2 - b.x, b.y2 - b.y);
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
  G = { C, W, step, nx, ny, x0, y0, n, cover, solid, cost, box: { x: r.x, y: r.y, w: r.w, h: r.h } }; const edge = []; for (let i = 0; i < n; i++) if (!solid[i]) edge.push([i, 0]); G.thick = spread({ ...G, cost: new Float32Array(n).fill(1) }, edge); G.near = new Int32Array(n); { const from = []; for (let i = 0; i < n; i++) if (solid[i]) from.push([i, 0]); spread({ ...G, cost: new Float32Array(n).fill(1) }, from, Infinity, G.near); } G.at = (x, y) => clamp(Math.floor((y - y0) / step), 0, ny - 1) * nx + clamp(Math.floor((x - x0) / step), 0, nx - 1); G.px = i => x0 + (i % nx + .5) * step; G.py = i => y0 + (((i / nx) | 0) + .5) * step; grids.set(objs, G); return G;
}
const median = l => { const a = [...l].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; }, segDist = (b, x, y) => { const dx = b.x2 - b.x, dy = b.y2 - b.y, t = clamp(((x - b.x) * dx + (y - b.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - b.x - dx * t, y - b.y - dy * t); };
const inside = (G, b) => { const l = [], n = Math.max(2, Math.ceil(boneLen(b) / G.step)); for (let i = 0; i <= n; i++) l.push(G.thick[G.at(b.x + (b.x2 - b.x) * i / n, b.y + (b.y2 - b.y) * i / n)]); return l; };

/** The direction halfway between a bone and the next one on its limb. */
const middle = (p, b) => { const t = Math.hypot(p.x2 - b.x, p.y2 - b.y) < 2 ? angleOf(p) : angleOf(b), a = angleOf(b); return Math.atan2(Math.sin(t) + Math.sin(a), Math.cos(t) + Math.cos(a)); };
const meshes = new WeakMap();
/** The pixels of a drawing, and which of them are inside its outline. */
function solidPixels(all) {
  const w = all.w, h = all.h, d = all.c.getContext('2d').getImageData(0, 0, w, h).data, full = new Uint8Array(w * h).fill(1), q = [], see = i => { if (full[i] && d[i * 4 + 3] <= 100) { full[i] = 0; q.push(i); } }; for (let x = 0; x < w; x++) { see(x); see((h - 1) * w + x); } for (let y = 0; y < h; y++) { see(y * w); see(y * w + w - 1); }
  while (q.length) { const i = q.pop(), x = i % w; if (x) see(i - 1); if (x < w - 1) see(i + 1); if (i >= w) see(i - w); if (i < w * (h - 1)) see(i + w); } return { x: all.x, y: all.y, w, h, d, full }; // d: colors, full: 1 for ink and everything it closes in
}
/** How a limb sits on what it hangs from: how wide it is there, how far from the joint it leaves the body, its outline and its color.
    Null when the joint is not on the drawing. */
function socket(C, b, thick, lean) {
  // u and v are how far the limb reaches to either side of its bone, t is how far along the bone
  const a = lean ?? angleOf(b), c = Math.cos(a), s = Math.sin(a), at = (t, q) => { const x = Math.floor(b.x + c * t - s * q - C.x), y = Math.floor(b.y + s * t + c * q - C.y); return x < 0 || y < 0 || x >= C.w || y >= C.h ? -1 : (y * C.w + x) * 4; }, on = (t, q) => { const i = at(t, q); return i >= 0 && C.full[i >> 2] > 0; }, rgb = (t, q) => { const i = at(t, q); return i < 0 || C.d[i + 3] <= 100 ? [-400, -400, -400] : [C.d[i], C.d[i + 1], C.d[i + 2]]; }, off = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
  if (!on(0, 0)) return null; const most = thick * 4, reach = Math.min(boneLen(b) + thick, thick * 2.6), rows = []; let least = Infinity, neck = false, grows = Infinity; for (let t = 0; t <= reach; t += Math.max(1, thick / 24)) { let u = 0, v = 0; while (u < most && on(t, -u - 1)) u++; while (v < most && on(t, v + 1)) v++; if (u + v > least * 1.35 + 3) { neck = true; grows = t; break; } least = Math.min(least, u + v); rows.push([t, u, v]); } // stop where a short neck widens into a head
 
  const low = l => [...l].sort((x, y) => x - y)[neck ? 0 : Math.floor(l.length * .25)], base = low(rows.map(q => (q[1] + q[2]) / 2)); if (base < 1) return null; const wide = k => rows.findIndex(q => (q[1] + q[2]) / 2 <= k), loose = Math.max(0, wide(base * 1.05 + 1)), tight = wide(base * 1.01 + .5), i = tight >= loose && rows[tight][0] - rows[loose][0] < base * .5 ? tight : loose, [t0, u, v] = rows[i], r = (u + v) / 2, mid = clamp((v - u) / 2, -r * .5, r * .5), side = (n, w) => { let j = i; while (j > 0 && rows[j - 1][n] <= w * 1.08 + 1) j--; return rows[j][0]; }, tu = side(1, u), tv = side(2, v); // each side of the limb can leave the body at a different place
  if (lean === undefined) { // follow the limb itself where it starts, which can point a little away from its bone
    const next = rows.reduce((m, q) => Math.abs(q[0] - t0 - r) < Math.abs(m[0] - t0 - r) ? q : m), turn = next[0] - t0 > r * .4 ? Math.atan2((next[2] - next[1] - v + u) / 2, next[0] - t0) : 0; if (Math.abs(turn) > .03 && Math.abs(turn) < .7) { const q = socket(C, b, thick, a + turn); if (q && Math.abs(q.r - r) < r * .3) return q; }
  }
  const edge = rgb(t0, v - Math.min(3, r * .3)), fill = rgb(0, 0); const bulb = grows < r * 2 + 4, inkAt = (t, k) => { let q = 0, n = 0; while (q < most && on(t, k * (q + 1))) q++; while (n < r && off(rgb(t, k * (q - n - 1)), edge) < 90) n++; return n || Infinity; }; let line = Math.min(...[0, .25, .5].flatMap(q => [inkAt(t0 + (bulb ? -q : q) * r, 1), inkAt(t0 + (bulb ? -q : q) * r, -1)])); if (line === Infinity) line = 0; // the thinnest nearby, since a slanted outline measures too thick
  if (line > r * .7) line = r; // drawn as a single line
  // when the body's own outline runs across the top of the limb, the limb comes out from behind the body
  const own = rgb(t0 + r * .8, mid); let tuck = false; if (line >= r) tuck = t0 > 1 && off(fill, edge) > 90; else for (let t = 0, n = 0; t <= t0 + r * .5 && !tuck; t++) { n = off(rgb(t, 0), edge) < 90 ? n + 1 : 0; tuck = n > line * .5 && off(fill, edge) > 90; }
  if (bulb && t0 < 2) { // the head starts where the neck begins to widen, which can be a little before the joint
    const half = t => { let p = 0, q = 0; while (p < most && on(t, -p - 1)) p++; while (q < most && on(t, q + 1)) q++; return [p, q]; }, list = []; for (let t = 0; t > -r * 1.2; t--) { const [p, q] = half(t); if (p + q > r * 2 * 1.3) break; list.push([t, p, q]); } const least = Math.min(...list.map(q => q[1] + q[2])), z = list.find(q => q[1] + q[2] <= least * 1.02 + 1); if (z) return { c, s, t0: z[0], tu: z[0], tv: z[0], mid: clamp((z[2] - z[1]) / 2, -r * .5, r * .5), r: (z[1] + z[2]) / 2 + .5, line: line >= r ? (z[1] + z[2]) / 2 + .5 : line, edge, tuck: false, fill, hollow: fill[0] < 0, bulb };
  }
  return { c, s, t0, tu, tv, mid, r: r + .5, line: line >= r ? r + .5 : line, edge, tuck, fill: tuck ? own : fill, hollow: (tuck ? own : fill)[0] < 0, bulb }; // bulb: it widens right away, like a head on a neck or a boot on a leg
}
/** How the bones hold a drawing. Where a limb hangs from a body it turns as a solid piece on a round joint, like a paper puppet, so it can turn any amount.
    Along a limb, at elbows and knees, the drawing bends as one skin. A limb that was drawn as its own strokes keeps its place in the stacking order. */
export function meshOf(rig, objs, W, H) {
  let M = meshes.get(objs); if (M && M.rig === rig && M.W === W) return M; const G = gridOf(objs, W, H); if (!G || !rig.bones.length) return null;
  const B = ordered(rig).map(b => ({ ...BONE, ...b })), nb = B.length, at = new Map(B.map((b, k) => [b.id, k])), par = B.map(b => b.parent ? at.get(b.parent) ?? -1 : -1), sons = B.map((_, k) => par.filter(p => p === k).length), limb = B.map((_, k) => { let i = k; while (par[i] > 0 && sons[par[i]] === 1) i = par[i]; return par[i] < 0 ? 0 : i; }), isUnder = (k, a) => { for (; k >= 0; k = par[k]) if (k === a) return true; return false; };
  // how thick each limb is, and which bone each cell belongs to
  const R = B.map((_, k) => median(B.flatMap((b, i) => limb[i] === limb[k] ? inside(G, b) : [])) || G.step), dist = B.map(b => { const from = [], n = Math.ceil(boneLen(b) / G.step) * 2 + 1; for (let i = 0; i <= n; i++) { const c = G.at(b.x + (b.x2 - b.x) * i / n, b.y + (b.y2 - b.y) * i / n), cx = c % G.nx, cy = (c / G.nx) | 0; for (let v = Math.max(0, cy - 1); v <= Math.min(G.ny - 1, cy + 1); v++) for (let u = Math.max(0, cx - 1); u <= Math.min(G.nx - 1, cx + 1); u++) { const j = v * G.nx + u; from.push([j, segDist(b, G.px(j), G.py(j))]); } } return spread(G, from); });
  const { C } = G, ball = B.map((b, k) => { if (par[k] < 0) return null; const q = socket(C, b, Math.min(R[k], G.thick[G.at(b.x, b.y)] * 1.5 + G.step)); return q && (sons[par[k]] > 1 || R[k] < R[par[k]] * .8 || q.bulb) ? q : null; });
  // a limb is all that is left on its side when the drawing is cut across where the limb comes out of the body
  const cuts = B.map((b, k) => {
    const q = ball[k]; if (!q) return null; const wall = i => { const dx = G.px(i) - b.x, dy = G.py(i) - b.y, t = dx * q.c + dy * q.s, z = dy * q.c - dx * q.s - q.mid; if (Math.abs(z) > q.r + G.step * 1.6) return false; const from = q.tu + (q.tv - q.tu) * clamp((z + q.r) / (2 * q.r), 0, 1); return t < from && t > from - G.step * 1.5; }, on = new Uint8Array(G.n), Q = [], see = i => { if (G.solid[i] && !on[i] && !wall(i)) { on[i] = 1; Q.push(i); } }; B.forEach((e, j) => { if (isUnder(j, k)) for (let t = j === k ? q.t0 + G.step * .5 : 0, len = boneLen(e); t <= len; t += G.step / 2) see(G.at(e.x + (e.x2 - e.x) * t / len, e.y + (e.y2 - e.y) * t / len)); });
    while (Q.length) { const i = Q.pop(); see(i - 1); see(i + 1); see(i - G.nx); see(i + G.nx); } for (const e of [B[par[k]], B[0]]) if (on[G.at((e.x + e.x2) / 2, (e.y + e.y2) / 2)] && !isUnder(at.get(e.id), k)) return null; return on; // null: it touches the body somewhere else too
  });
  const own = new Uint8Array(G.n); for (let i = 0; i < G.n; i++) { let best = Infinity; for (let k = 0; k < nb; k++) { if (B[k].weight <= 0) continue; let fits = true; for (let j = 0; j < nb && fits; j++) if (cuts[j] && !!cuts[j][i] !== isUnder(k, j)) fits = false; const v = Math.max(0, dist[k][i] - B[k].size) / B[k].weight - R[k] + (fits ? 0 : 1e6); if (v < best - 1e-9) { best = v; own[i] = k; } } }
  for (let i = 0; i < G.n; i++) if (!G.solid[i]) own[i] = own[G.near[i]]; // what lies just outside the figure moves with its edge
  // around each joint the drawing bends; everywhere else it stays stiff
  const joints = B.map((b, k) => { if (par[k] < 0) return null; const p = B[par[k]], thick = Math.min(Math.max(G.thick[G.at(b.x, b.y)], R[k] * .6), R[k] * 1.4), half = Math.max(1.2 * G.step, Math.min(thick * (b.bend ?? rig.bend ?? 1), boneLen(b) * .48, par[par[k]] >= 0 || par[k] ? boneLen(p) * .48 : Infinity)); return { k, half, reach: thick * 1.7 + half, x: b.x, y: b.y }; });
  const held = B.map((_, k) => Uint8Array.from(own, o => isUnder(o, k) ? 1 : 0));
  const cut = new Set(), part = joints.map(J => {
    if (!J || ball[J.k]) return null; const k = J.k, p = par[k], in_ = held[k], seam = [], far = []; for (let i = 0; i < G.n; i++) { const x = i % G.nx; for (const j of [x < G.nx - 1 && i + 1, i + G.nx < G.n && i + G.nx]) if (j && in_[i] !== in_[j]) (Math.hypot((G.px(i) + G.px(j)) / 2 - J.x, (G.py(i) + G.py(j)) / 2 - J.y) < J.reach ? seam : far).push([i, j]); }
    if (seam.length) for (const [i, j] of far) cut.add(i * 2 + (j === i + 1 ? 0 : 1)); // two parts that only touch, like an arm against a body, are not joined there
    const g = new Float32Array(G.n);
    if (limb[p] === limb[k] && p) { // an elbow or knee: bend evenly along the limb
      const m = middle(B[p], B[k]), c = Math.cos(m), s = Math.sin(m), d = spread(G, [[G.at(J.x, J.y), 0]], J.reach * 1.5); for (let i = 0; i < G.n; i++) { const t = (G.px(i) - J.x) * c + (G.py(i) - J.y) * s, q = limb[own[i]] === limb[k] && d[G.near[i]] < J.reach * 1.5; g[i] = q ? clamp(.5 + t / (2 * J.half), 0, 1) : in_[i]; } return g;
    }
    const d = spread(G, (seam.length ? seam : far).flatMap(([i, j]) => [[i, G.step / 2], [j, G.step / 2]]), J.half + 3 * G.step); for (let i = 0; i < G.n; i++) g[i] = clamp(.5 + (in_[i] ? 1 : -1) * Math.min(d[i], 1e6) / (2 * J.half), 0, 1);
    for (let n = 0; n < 3; n++) { const o = g.slice(); for (let i = G.nx; i < G.n - G.nx; i++) if (G.solid[i] && d[i] < 1e6) { let v = 0, c = 0; for (const j of [i, i - 1, i + 1, i - G.nx, i + G.nx]) if (G.solid[j] && d[j] < 1e6) { v += o[j]; c++; } g[i] = v / c; } } for (let i = 0; i < G.n; i++) if (!G.solid[i]) g[i] = g[G.near[i]]; return g;
  });
  // which strokes were drawn for one limb only
  const flat = own.map(k => limb[k]), room = new Map(), marks = objs.map(o => { const r = rasterObj(o, W, H), seen = new Map(), cells = new Set(); if (!r || r.wait) return null; const d = r.c.getContext('2d').getImageData(0, 0, r.w, r.h).data, s = Math.max(1, Math.floor(G.step / 3)); for (let y = 0; y < r.h; y += s) for (let x = 0; x < r.w; x += s) if (d[(y * r.w + x) * 4 + 3] > 40) { const i = G.at(r.x + x, r.y + y), l = flat[i]; seen.set(l, (seen.get(l) || 0) + 1); cells.add(i); } let n = 0, top = 0, most = 0; for (const [l, v] of seen) { n += v; if (v > most) { most = v; top = l; } } return { top: n && most / n > .85 ? top : 0, half: n && top && most / n > .4 && most / n <= .85 ? top : 0, cells }; });
  for (let i = 0; i < G.n; i++) if (G.solid[i] && flat[i]) room.set(flat[i], (room.get(flat[i]) || 0) + 1); const apart = new Set(); for (const [l, n] of room) { if (marks.some(m => m?.half === l)) continue; const u = new Set(); let whole = false; marks.forEach((m, i) => { if (m?.top === l) for (const c of m.cells) u.add(c); else if (m && [...m.cells].filter(c => flat[c] === l).length > n * .5 && objs[i].t !== 'e') whole = true; }); const extra = new Set(); marks.forEach(m => { if (m && m.top !== l) for (const c of m.cells) if (flat[c] === l && !u.has(c)) extra.add(c); }); if (extra.size > Math.max(2, n * .04)) continue; // part of the limb belongs to a stroke it shares
    if (u.size > n * .5 || (whole && u.size > n * .35)) apart.add(l); }
  let runs; for (;;) { runs = []; objs.forEach((o, i) => { const l = marks[i] && apart.has(marks[i].top) ? marks[i].top : 0, last = runs[runs.length - 1]; if (last && last.l === l) last.objs.push(o); else runs.push({ l, objs: [o] }); }); const mixed = [...apart].filter(l => runs.filter(r => r.l === l).length > 1); if (!mixed.length) break; for (const l of mixed) apart.delete(l); } // strokes mixed with the rest, like lines over separate colors, stay together as one picture
  if (runs.length === 1) runs[0].objs = objs;
  // every piece is solid at its joint: the body, each limb on a round joint, and limbs with strokes of their own
  const piece = []; B.forEach((_, k) => { piece[k] = k && (ball[k] || apart.has(k)) ? k : k ? piece[Math.max(0, par[k])] : 0; }); const loose = q => B.map((_, k) => k).filter(k => k && piece[k] === k && !apart.has(k) && piece[Math.max(0, par[k])] === q), front = l => l ? B[l].front || (ball[l]?.tuck && !apart.has(l) ? -1 : 0) : 0, list = [];
  // a short, wide part with a head on it bends as one smooth tube between the body and the head
  const tube = B.map((b, k) => { const q = ball[k], c = piece.findIndex((x, i) => x === i && par[i] === k), e = ball[c]; if (!q || apart.has(k) || c < 0 || sons[k] !== 1 || !e?.bulb || apart.has(c) || q.tuck || q.line >= q.r) return null; const at = (z, o) => [z.x + o.c * o.t0 - o.s * o.mid, z.y + o.s * o.t0 + o.c * o.mid], p0 = at(b, q), p1 = at(B[c], e), len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); return len > 2 && len < q.r * 3.2 ? { up: par[k], c, x: p0[0], y: p0[1], ca: (p1[0] - p0[0]) / len, sa: (p1[1] - p0[1]) / len, len } : null; }), solid = c => tube[c] || tube[par[c]]; tube.forEach((t, k) => { if (t) { ball[k].tube = true; ball[t.c].onTube = true; } });
  const pin = (c, ring) => ({ ball: { k: c, up: par[c], x: B[c].x, y: B[c].y, ...ball[c] }, ring }), tips = c => ({ ...pin(c), ends: true }) // round line ends where the outline of a limb stops on the body
   , above = (cs, src) => { for (const c of cs) if (front(c) >= 0) { if (!solid(c)) list.push(pin(c)); emit(c, src); } }, below = (cs, src) => { for (const c of cs) if (!ball[c].tuck && !solid(c)) list.push(pin(c, true)); for (const c of cs) if (front(c) < 0) { if (ball[c].tuck) list.push(pin(c)); emit(c, src); } };
  const emit = (q, src) => { const cs = loose(q); below(cs, src); list.push({ q, objs: src, less: cs }); if (!apart.has(q) && !solid(q) && front(q) >= 0) list.push(tips(q)); above(cs, src); };
  const sorted = runs.map((r, i) => [r, front(r.l), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(r => r[0]), body = sorted.filter(r => !r.l), rest = body.length > 1 ? body.flatMap(r => r.objs) : body[0]?.objs; let first = true;
  for (const x of sorted) { if (x.l) { emit(x.l, x.objs); continue; } const cs = loose(0); if (first) below(cs, rest); first = false; list.push({ q: 0, objs: x.objs, less: cs }); if (x === body[body.length - 1]) above(cs, rest); }
  const rank = new Float32Array(nb); let n = 0; (function walk(k) { const ks = B.map((_, i) => i).filter(i => par[i] === k); for (const i of ks) if (B[i].front < 0) walk(i); if (k >= 0) rank[k] = n++; for (const i of ks) if (B[i].front >= 0) walk(i); })(-1);
  const groups = list.map(e => {
    if (e.ball) return e; const l = e.q, mask = (l && !apart.has(l)) || e.less.length ? maskFor(G, held, B, ball, l && !apart.has(l) ? l : 0, e.less) : null, c = pixels(e, 1, W, H, mask); if (!c) return null; const on = new Uint8Array(G.n), d = c.d; for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (d[y * c.w + x]) on[G.at(c.ox + x, c.oy + y)] = 1; const more = on.slice(); for (let i = 0; i < G.n; i++) if (!on[i]) { const x = i % G.nx; if ((x && on[i - 1]) || (x < G.nx - 1 && on[i + 1]) || on[i - G.nx] || on[i + G.nx]) more[i] = 1; }
    if (tube[l]) { // a neck gets a fine mesh that follows it, with rows exactly where the body and the head begin
      const q = tube[l], R1 = ball[l].r * 1.6 + 2, rows = [-R1, -4, 0], n = Math.max(4, Math.ceil(q.len / 2)), X = [], Y = [], cells = [], cols = 12; for (let i = 1; i <= n; i++) rows.push(q.len * i / n); rows.push(q.len + 4, q.len + R1); for (const t of rows) for (let j = 0; j <= cols; j++) { const v = (j / cols * 2 - 1) * R1; X.push(q.x + q.ca * t - q.sa * v); Y.push(q.y + q.sa * t + q.ca * v); } for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j; cells.push([a, a + cols + 1, a + 1, a + cols + 2]); }
      const w = new Float32Array(X.length * nb); for (let v = 0; v < X.length; v++) w[v * nb + l] = 1; return { objs: e.objs, mask, tube: q, X: Float64Array.from(X), Y: Float64Array.from(Y), w, S: B.map((_, k) => X.map(() => k === l ? 1 : 0)), cells, limb: l };
    }
    // share of each bone in every cell, from the root outwards
    const sub = B.map((_, k) => new Float32Array(G.n).fill(k === l ? 1 : 0)); for (let k = 1; k < nb; k++) { if (k === l || piece[k] !== l) continue; const p = par[k] < 0 ? 0 : par[k]; for (let i = 0; i < G.n; i++) sub[k][i] = sub[p][i] * (part[k]?.[i] ?? 0); }
    const X = [], Y = [], S = B.map(() => []), idx = new Map(), cells = [], add = (i, vx, vy) => { // a corner takes the average of the cells it touches, except across a cut
      const cx = i % G.nx, cy = (i / G.nx) | 0, a = [[vx - 1, vy - 1], [vx, vy - 1], [vx - 1, vy], [vx, vy]].filter(([x, y]) => x >= 0 && y >= 0 && x < G.nx && y < G.ny).map(([x, y]) => y * G.nx + x), joined = cut.size ? a.filter(j => { if (j === i) return true; const jx = j % G.nx, jy = (j / G.nx) | 0, step = (p, q) => !cut.has(Math.min(p, q) * 2 + (Math.abs(p - q) === 1 ? 0 : 1)); if (jx === cx || jy === cy) return step(i, j); const u = cy * G.nx + jx, v = jy * G.nx + cx; return (step(i, u) && step(u, j)) || (step(i, v) && step(v, j)); }) : a, key = vy * (G.nx + 1) + vx + (joined.length === a.length ? '' : '|' + joined.join()); let q = idx.get(key); if (q !== undefined) return q; q = X.length; idx.set(key, q); X.push(G.x0 + vx * G.step); Y.push(G.y0 + vy * G.step); for (let k = 0; k < nb; k++) { let s = 0; for (const j of joined) s += sub[k][j]; S[k].push(s / joined.length); } return q; };
    for (let i = 0; i < G.n; i++) if (more[i]) { const x = i % G.nx, y = (i / G.nx) | 0; cells.push([add(i, x, y), add(i, x + 1, y), add(i, x, y + 1), add(i, x + 1, y + 1)]); }
    const N = X.length, w = new Float32Array(N * nb); for (let v = 0; v < N; v++) { let sum = 0; for (let k = 0; k < nb; k++) { let s = S[k][v]; for (let i = 1; i < nb; i++) if (par[i] === k || (par[i] < 0 && !k)) s -= S[i][v]; w[v * nb + k] = Math.max(0, s); sum += w[v * nb + k]; } for (let k = 0; k < nb; k++) w[v * nb + k] /= sum || 1; if (!sum) w[v * nb + l] = 1; }
    const z = cells.map(q => { let best = 0, top = 0; for (let k = 0; k < nb; k++) { const s = w[q[0] * nb + k] + w[q[1] * nb + k] + w[q[2] * nb + k] + w[q[3] * nb + k]; if (s > best) { best = s; top = k; } } return rank[top]; }), order = cells.map((_, i) => i).sort((a, b) => z[a] - z[b]); return { objs: e.objs, mask, tube: tube[l], X: Float64Array.from(X), Y: Float64Array.from(Y), w, S, cells: order.map(i => cells[i]), limb: l };
  }).filter(Boolean);
  M = { rig, W, step: G.step, nb, bones: B, ids: B.map(b => b.id), par, joints, groups, R }; if (!marks.includes(null)) meshes.set(objs, M); return M;
}
/** Which part of a drawing belongs to one piece: its own cells, cut straight at its joint, without the limbs that hang from it.
    Gives a function that fills in how much of each pixel belongs to it, for a picture of w x h starting at ox, oy and enlarged s times. */
function maskFor(G, held, B, ball, piece, less) {
  const small = k => { const c = mkCanvas(G.nx, G.ny), g = c.getContext('2d'), im = g.createImageData(G.nx, G.ny); for (let i = 0; i < G.n; i++) im.data[i * 4 + 3] = held[k][i] * 255; g.putImageData(im, 0, 0); return c; }, maps = new Map([piece, ...less].filter(k => k).map(k => [k, small(k)]));
  /** Coverage of one limb from start (measured along its bone from the joint) outwards. */
  const limb = (k, whole, s, ox, oy, w, h) => {
    const c = mkCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.drawImage(maps.get(k), (G.x0 - ox) * s, (G.y0 - oy) * s, G.nx * G.step * s, G.ny * G.step * s); const d = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h), sharp = G.step * s, b = B[k], q = ball[k], r = q.r; for (let i = 0; i < out.length; i++) { const a = d[i * 4 + 3]; out[i] = a === 0 ? 0 : a === 255 ? 1 : clamp((a / 255 - .5) * sharp + .5, 0, 1); }
    const R = r * 3.2 + q.t0, x0 = Math.max(0, Math.floor((b.x - R - ox) * s)), x1 = Math.min(w, Math.ceil((b.x + R - ox) * s)), y0 = Math.max(0, Math.floor((b.y - R - oy) * s)), y1 = Math.min(h, Math.ceil((b.y + R - oy) * s)); // around the joint it is cut to the width of the limb
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const dx = (x + .5) / s + ox - b.x, dy = (y + .5) / s + oy - b.y, t = dx * q.c + dy * q.s, z = dy * q.c - dx * q.s - q.mid, v = Math.abs(z), i = y * w + x; if (t < -r * 2 || t > q.t0 + r * .6 || v > r * 2.4) continue; const from = q.tu + (q.tv - q.tu) * clamp((z + r) / (2 * r), 0, 1), start = whole ? q.tuck ? from - 1 : q.tube || q.onTube ? from - 1.5 : Math.min(0, from) : q.onTube ? from + 1.5 : from, band = clamp((r + (whole ? 1 : 3) - v) * s + .5, 0, 1) * clamp((t - start) * s + .5, 0, 1); out[i] = t > from ? Math.max(band, out[i]) : band; }
    return out;
  };
  return (s, ox, oy, w, h) => { const out = piece ? limb(piece, true, s, ox, oy, w, h) : new Float32Array(w * h).fill(1); for (const k of less) { const l = limb(k, false, s, ox, oy, w, h); for (let i = 0; i < out.length; i++) out[i] *= 1 - l[i]; } return out; };
}
/** Bend a neck: its lower end moves with the body, its upper end with the head, and it follows a smooth curve in between. */
function curved(M, g, P) {
  const q = g.tube, a = P.get(M.ids[q.up]), b = P.get(M.ids[q.c]), base = Math.atan2(q.sa, q.ca), p0 = carry(a, q.x, q.y), p1 = carry(b, q.x + q.ca * q.len, q.y + q.sa * q.len), d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), turn = Math.abs(Math.atan2(Math.sin(b.rot - a.rot), Math.cos(b.rot - a.rot))), m = d * Math.min(1.8, turn < .01 ? 1 : 2 * Math.tan(turn / 4) / Math.sin(turn / 2)), t0 = [Math.cos(base + a.rot) * m, Math.sin(base + a.rot) * m], t1 = [Math.cos(base + b.rot) * m, Math.sin(base + b.rot) * m], out = new Float64Array(g.X.length * 2);
  for (let i = 0; i < g.X.length; i++) {
    const x = g.X[i], y = g.Y[i], u = ((x - q.x) * q.ca + (y - q.y) * q.sa) / q.len; let r; if (u <= 0) r = carry(a, x, y); else if (u >= 1) r = carry(b, x, y); else {
      const v = ((y - q.y) * q.ca - (x - q.x) * q.sa) * (a.w + (b.w - a.w) * u), u2 = u * u, u3 = u2 * u, h = [2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, 3 * u2 - 2 * u3, u3 - u2], k = [6 * u2 - 6 * u, 3 * u2 - 4 * u + 1, 6 * u - 6 * u2, 3 * u2 - 2 * u], at = (w, j) => w[0] * p0[j] + w[1] * t0[j] + w[2] * p1[j] + w[3] * t1[j], dx = at(k, 0), dy = at(k, 1), n = Math.hypot(dx, dy) || 1; r = [at(h, 0) - dy / n * v, at(h, 1) + dx / n * v];
    } out[i * 2] = r[0]; out[i * 2 + 1] = r[1];
  } return out;
}
/** Where every corner of a group ends up, in the drawing's own space. */
export function bend(M, g, P) {
  if (g.tube) return curved(M, g, P);
  const N = g.X.length, out = new Float64Array(N * 2), nb = M.nb, turn = []; const L = M.ids.map((id, k) => { const o = P.get(id), up = M.par[k] < 0 ? 0 : turn[M.par[k]], rot = turn[k] = up + Math.atan2(Math.sin(o.rot - up), Math.cos(o.rot - up)), c = Math.cos(rot / 2), s = Math.sin(rot / 2), // the short way round, however often it was turned
    [, , , , tx, ty] = o.R; return { A: { ...o.A }, c, s, qx: tx * c + ty * s, qy: ty * c - tx * s, rot }; });
  // At a joint the middle line of the limb follows a curve instead of a corner, so the limb stays as thick as it was drawn.
  const J = M.joints.filter(j => j && Math.abs(L[j.k].rot - L[M.par[j.k]].rot) > 1e-4).map(j => { const p = M.bones[M.par[j.k]], b = M.bones[j.k], a = L[M.par[j.k]].rot, d = clamp(L[j.k].rot - a, -3.05, 3.05), m = middle(p, b); return { S: g.S[j.k], h: j.half, d, r: j.half / Math.tan(d / 2), c: Math.cos(m + a), s: Math.sin(m + a) }; });
  for (let v = 0; v < N; v++) {
    const x = g.X[v], y = g.Y[v]; let sx = 0, sy = 0, c = 0, s = 0, qx = 0, qy = 0;
    for (let k = 0; k < nb; k++) { const w = g.w[v * nb + k]; if (w < 1e-5) continue; const o = L[k]; along(o.A, x, y); sx += w * o.A.ox; sy += w * o.A.oy; c += w * o.c; s += w * o.s; qx += w * o.qx; qy += w * o.qy; }
    const n = Math.hypot(c, s) || 1; c /= n; s /= n; qx /= n; qy /= n; const C = c * c - s * s, D = 2 * c * s; let ox = C * sx - D * sy + qx * c - qy * s, oy = D * sx + C * sy + qx * s + qy * c;
    for (const j of J) { const q = j.S[v]; if (q <= 0 || q >= 1) continue; const a = q * j.d, l = -j.h + 2 * j.h * q, u = -j.h + j.r * Math.sin(a) - l * Math.cos(a), w = j.r * (1 - Math.cos(a)) - l * Math.sin(a); ox += j.c * u - j.s * w; oy += j.s * u + j.c * w; }
    out[v * 2] = ox; out[v * 2 + 1] = oy;
  }
  return out;
}

// ---------- painting
const sources = new WeakMap();
/** Pixels of the unbent drawing at scale s, with color already multiplied by opacity so edges blend cleanly. */
function sourceAt(objs, m, s, W, H) {
  let c = sources.get(objs); if (c && c.s === s) return c; const B = m.box, plain = s === 1 ? cell(objs, W, H) : crispCell(objs, [s, 0, 0, s, -B.x * s, -B.y * s], Math.ceil(B.w * s), Math.ceil(B.h * s)); if (!plain) return null;
  const w = plain.w, h = plain.h, d = plain.c.getContext('2d').getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a && a < 255) { d[i] = d[i] * a / 255; d[i + 1] = d[i + 1] * a / 255; d[i + 2] = d[i + 2] * a / 255; } else if (!a) d[i] = d[i + 1] = d[i + 2] = 0; }
  c = { s, w, h, ox: s === 1 ? plain.x : B.x + plain.x / s, oy: s === 1 ? plain.y : B.y + plain.y / s, d: new Uint32Array(d.buffer), wait: plain.wait }; if (!plain.wait) sources.set(objs, c); return c;
}
const masked = new WeakMap();
/** The pixels of one piece at scale s, cropped to what it covers. */
function pixels(g, s, W, H, mask = g.mask) {
  const box = cell(g.objs, W, H), c = box && sourceAt(g.objs, { box }, s, W, H); if (!c || !mask) return c; let e = masked.get(g); if (e && e.of === c) return e; const m = mask(s, c.ox, c.oy, c.w, c.h); let x0 = c.w, y0 = c.h, x1 = -1, y1 = -1; for (let y = 0, i = 0; y < c.h; y++) for (let x = 0; x < c.w; x++, i++) if (m[i] && c.d[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Uint32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * c.w + x + x0, k = m[i], p = c.d[i]; d[y * w + x] = k >= 1 ? p : k <= 0 ? 0 : (p & 255) * k | (p >>> 8 & 255) * k << 8 | (p >>> 16 & 255) * k << 16 | (p >>> 24) * k << 24; }
  e = { s, w, h, ox: c.ox + x0 / s, oy: c.oy + y0 / s, d, wait: c.wait, of: c }; if (!c.wait) masked.set(g, e); return e;
}
/** The round joints of one entry as [x, y, radius, color], in the drawing's own space. */
function discs(M, e, P) { // a limb from behind the body gets a line from its joint to where it comes out: [..., x2, y2]
  const b = e.ball, up = P.get(M.ids[b.up]), me = P.get(M.ids[b.k]), put = (o, t, q) => carry(o, b.x + b.c * t - b.s * q, b.y + b.s * t + b.c * q), k = Math.max(.02, Math.abs(me.w)), hue = c => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0, out = [], fills = [], inner = b.r - b.line, one = (p, r, z) => { if (e.ring) out.push([...p, r * z, hue(b.edge)]); if (b.line < b.r) fills.push([...p, Math.max(0, r - b.line) * z, hue(b.fill)]); else if (!e.ring) out.push([...p, r * z, hue(b.fill)]); }; if (b.hollow) { // nothing to fill in: close the outline on the side that opens up
    const rel = Math.atan2(Math.sin(me.rot - up.rot), Math.cos(me.rot - up.rot)), from = Math.atan2(b.s, b.c) + up.rot - Math.sign(rel) * Math.PI / 2, m = put(me, 0, b.mid), n = Math.ceil(Math.abs(rel) * 8); if (!e.ring || !b.line || b.line >= b.r) return e.ring && b.line >= b.r ? [[...m, b.r, hue(b.edge)]] : out; for (let i = 0; i < n; i++) { const [p, q] = [i, i + 1].map(j => from + rel * j / n).map(z => [m[0] + Math.cos(z) * (b.r - b.line / 2), m[1] + Math.sin(z) * (b.r - b.line / 2)]); out.push([...p, b.line / 2, hue(b.edge), ...q]); } return out;
  }
  if (b.tuck) { const p = put(me, 0, b.mid), q = put(me, b.t0 + 1, b.mid); out.push([...p, (b.r - 1.5) * k, hue(b.edge), ...q]); if (inner > 0) out.push([...p, inner * k, hue(b.fill), ...q]); return out; }
  if (e.ring && b.t0 > b.r * .3 && inner > 0) one(put(up, b.t0 - b.r * .75, b.mid), b.r * 1.25, 1); one(put(me, 0, b.mid), b.r - .8, k); if (e.ends && b.line < b.r) return [[b.tu, -1], [b.tv, 1]].map(([t, q]) => [...put(me, t, b.mid + q * (b.r - b.line / 2 - .5)), b.line / 2 * k, hue(b.edge)]); return [...out, ...fills];
}
/** Paint bent groups through T into a canvas covering only the part that shows. list: [group, corners, source]. lim is the largest area to paint. */
function paint(list, T0, lim) {
  let u = null; const see = (a, b, e = 0) => { if (!u) u = { x: a - e, y: b - e, x2: a + e, y2: b + e }; else { if (a - e < u.x) u.x = a - e; if (a + e > u.x2) u.x2 = a + e; if (b - e < u.y) u.y = b - e; if (b + e > u.y2) u.y2 = b + e; } }, zoom = Math.sqrt(Math.abs(T0[0] * T0[3] - T0[1] * T0[2])); const at = list.map(([g, pts]) => { if (g.ball) { for (const q of pts) for (const p of [q, ...(q.length > 4 ? [q.slice(4)] : [])]) see(...pt(T0, p[0], p[1]), q[2] * Math.max(Math.hypot(T0[0], T0[1]), Math.hypot(T0[2], T0[3])) + 1); return null; } const X = new Float64Array(g.X.length), Y = new Float64Array(g.X.length); for (let v = 0; v < X.length; v++) { const x = pts[v * 2], y = pts[v * 2 + 1], a = X[v] = T0[0] * x + T0[2] * y + T0[4], b = Y[v] = T0[1] * x + T0[3] * y + T0[5]; see(a, b); } return [X, Y]; });
  if (!u) return null; const ox = Math.max(lim.x, Math.floor(u.x)), oy = Math.max(lim.y, Math.floor(u.y)), w = Math.min(lim.x2, Math.ceil(u.x2)) - ox, h = Math.min(lim.y2, Math.ceil(u.y2)) - oy; if (w < 1 || h < 1) return null;
  const c = mkCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), D = new Uint32Array(im.data.buffer), flip = T0[0] * T0[3] - T0[1] * T0[2] < 0 ? -1 : 1;
  const back0 = inv(T0), disc = ([x, y, r, hue, x2 = x, y2 = y]) => { if (r <= 0) return; const [ax, ay] = pt(T0, x, y), [bx, by] = pt(T0, x2, y2), cx = (ax + bx) / 2, cy = (ay + by) / 2, seg = { x, y, x2, y2 }, e = Math.hypot(ax - bx, ay - by) / 2 + r * Math.max(Math.hypot(T0[0], T0[1]), Math.hypot(T0[2], T0[3])) + 1, B = hue >>> 16 & 255, G = hue >>> 8 & 255, R = hue & 255; for (let j = Math.max(0, Math.floor(cy - e) - oy); j < Math.min(h, Math.ceil(cy + e) - oy); j++) for (let i = Math.max(0, Math.floor(cx - e) - ox); i < Math.min(w, Math.ceil(cx + e) - ox); i++) { const [p, q] = pt(back0, i + ox + .5, j + oy + .5), a = clamp((r - segDist(seg, p, q)) * zoom + .5, 0, 1); if (!a) continue; const z = j * w + i, o = D[z], n = 1 - a; D[z] = (R * a + (o & 255) * n + .5) | (G * a + (o >>> 8 & 255) * n + .5) << 8 | (B * a + (o >>> 16 & 255) * n + .5) << 16 | (255 * a + (o >>> 24) * n + .5) << 24; } };
  list.forEach(([m, dots, src], n) => {
    if (m.ball) return dots.forEach(disc); const [X, Y] = at[n], T = src.d, tw = src.w, th = src.h, k = src.s, U0 = v => (m.X[v] - src.ox) * k - .5, V0 = v => (m.Y[v] - src.oy) * k - .5;
    const tri = (a, b, e, back) => {
      const turn = ((X[b] - X[a]) * (Y[e] - Y[a]) - (X[e] - X[a]) * (Y[b] - Y[a])) * flip; if (back !== turn < 0) return; // pieces folded over inside a sharp bend go underneath
      // corners from top to bottom; every edge is worked out the same way for both triangles that share it, so there are no gaps
      let t; if (Y[b] < Y[a] || (Y[b] === Y[a] && X[b] < X[a])) t = a, a = b, b = t; if (Y[e] < Y[a] || (Y[e] === Y[a] && X[e] < X[a])) t = a, a = e, e = t; if (Y[e] < Y[b] || (Y[e] === Y[b] && X[e] < X[b])) t = b, b = e, e = t;
      const xa = X[a] - ox, ya = Y[a] - oy, xb = X[b] - ox, yb = Y[b] - oy, xe = X[e] - ox, ye = Y[e] - oy, det = (xb - xa) * (ye - ya) - (xe - xa) * (yb - ya); if (Math.abs(det) < 1e-9) return;
      const ua = U0(a), va = V0(a), ub = U0(b) - ua, vb = V0(b) - va, ue = U0(e) - ua, ve = V0(e) - va;
      const ux = (ub * (ye - ya) - ue * (yb - ya)) / det, uy = (ue * (xb - xa) - ub * (xe - xa)) / det, vx = (vb * (ye - ya) - ve * (yb - ya)) / det, vy = (ve * (xb - xa) - vb * (xe - xa)) / det, y0 = Math.max(0, Math.ceil(ya - .5)), y1 = Math.min(h, Math.ceil(ye - .5));
      for (let y = y0; y < y1; y++) {
        const cy = y + .5, p = xa + (xe - xa) * (cy - ya) / (ye - ya), q = cy < yb ? xa + (xb - xa) * (cy - ya) / (yb - ya) : xb + (xe - xb) * (cy - yb) / (ye - yb), x0 = Math.max(0, Math.ceil(Math.min(p, q) - .5)), x1 = Math.min(w, Math.ceil(Math.max(p, q) - .5)); let U = ua + (x0 + .5 - xa) * ux + (cy - ya) * uy, V = va + (x0 + .5 - xa) * vx + (cy - ya) * vy;
        for (let i = y * w + x0, z = y * w + x1; i < z; i++, U += ux, V += vx) {
          const iu = Math.floor(U), iv = Math.floor(V); if (iu < -1 || iv < -1 || iu >= tw || iv >= th) continue; const r = iu >= 0, l = iu + 1 < tw, o = iv * tw + iu, p00 = r && iv >= 0 ? T[o] : 0, p10 = l && iv >= 0 ? T[o + 1] : 0, p01 = r && iv + 1 < th ? T[o + tw] : 0, p11 = l && iv + 1 < th ? T[o + tw + 1] : 0; let R, G, B, A;
          if (p00 === p10 && p00 === p01 && p00 === p11) { if (!p00) continue; if (p00 >>> 24 === 255) { D[i] = p00; continue; } R = p00 & 255; G = p00 >>> 8 & 255; B = p00 >>> 16 & 255; A = p00 >>> 24; }
          else { const fu = U - iu, fv = V - iv, a1 = (1 - fu) * (1 - fv), a2 = fu * (1 - fv), a3 = (1 - fu) * fv, a4 = fu * fv; A = (p00 >>> 24) * a1 + (p10 >>> 24) * a2 + (p01 >>> 24) * a3 + (p11 >>> 24) * a4; if (A < .5) continue; R = (p00 & 255) * a1 + (p10 & 255) * a2 + (p01 & 255) * a3 + (p11 & 255) * a4; G = (p00 >>> 8 & 255) * a1 + (p10 >>> 8 & 255) * a2 + (p01 >>> 8 & 255) * a3 + (p11 >>> 8 & 255) * a4; B = (p00 >>> 16 & 255) * a1 + (p10 >>> 16 & 255) * a2 + (p01 >>> 16 & 255) * a3 + (p11 >>> 16 & 255) * a4; }
          const under = D[i]; if (under && A < 254.5) { const n = 1 - A / 255; R += (under & 255) * n; G += (under >>> 8 & 255) * n; B += (under >>> 16 & 255) * n; A += (under >>> 24) * n; } D[i] = (R + .5) | (G + .5) << 8 | (B + .5) << 16 | Math.min(255, A + .5) << 24;
        }
      }
    };
    for (const back of [true, false]) for (const [a, b, e, f] of m.cells) { tri(a, b, e, back); tri(b, f, e, back); }
  });
  const d = im.data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a && a < 255) { d[i] = Math.min(255, d[i] * 255 / a); d[i + 1] = Math.min(255, d[i + 1] * 255 / a); d[i + 2] = Math.min(255, d[i + 2] * 255 / a); } } g.putImageData(im, 0, 0); return { c, x: ox, y: oy, w, h, wait: list.some(l => l[2]?.wait) };
}
const done = new WeakMap(), sig = v => Math.round(v * 1e4); // finished pictures for each drawing, so frames that don't change are only painted once
function kept(objs, rig, key, make) { let e = done.get(objs); if (!e || e.rig !== rig) done.set(objs, e = { rig, m: new Map(), px: 0 }); const hit = e.m.get(key); if (hit !== undefined) { e.m.delete(key); e.m.set(key, hit); return hit; } const r = make(); if (r?.wait) return r; e.m.set(key, r); e.px += r ? r.w * r.h : 0; for (const [k, q] of e.m) { if (e.px <= 12e6 || k === key) break; e.m.delete(k); e.px -= q ? q.w * q.h : 0; } return r; }
/** The bent drawing as layer content, or null when every bone is at rest and the drawing can be shown as it is. */
export function rigged(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at); if (still(P)) return null; const M = meshOf(l.rig, objs, W, H); if (!M) return null; const id = [...P.values()].flatMap(o => [...o.G, o.b.ends].map(sig)).join(); let pts; const make = (s, T, lim) => { pts ||= M.groups.map(g => g.ball ? discs(M, g, P) : bend(M, g, P)); const list = M.groups.map((g, i) => [g, pts[i], g.ball ? null : pixels(g, s, W, H)]).filter(x => x[0].ball || x[2]); return list.length ? paint(list, T, lim) : null; };
  const one = () => kept(objs, l.rig, id, () => make(1, ID, limits(W, H))) || { c: mkCanvas(1, 1), x: 0, y: 0, w: 1, h: 1 };
  return { get c() { return one().c; }, get x() { return one().x; }, get y() { return one().y; }, get w() { return one().w; }, get h() { return one().h; },
    /** The same picture painted straight at output size, so it is as sharp as an unbent drawing. */
    warp: (T, cw, ch) => kept(objs, l.rig, id + '|' + T.map(sig).join() + '|' + cw + 'x' + ch, () => { const k = Math.max(Math.hypot(T[0], T[1]), Math.hypot(T[2], T[3])), b = gridOf(objs, W, H).box, big = 3200 / Math.max(b.w, b.h); return make(Math.min(big, 2 ** (Math.ceil(Math.log2(Math.max(.1, k)) * 2) / 2)), T, { x: 0, y: 0, x2: cw, y2: ch }); }) };
}
/** Area the drawing covers after bending. */
export function riggedBox(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at), M = !still(P) && meshOf(l.rig, objs, W, H); if (!M) return null; let u = null; for (const g of M.groups) { if (g.ball) continue; const p = bend(M, g, P); for (let i = 0; i < p.length; i += 2) u = union(u, { x: p[i], y: p[i + 1], x2: p[i], y2: p[i + 1] }); } const e = M.step; return u && u.x2 - u.x > e * 4 && u.y2 - u.y > e * 4 ? { x: u.x + e, y: u.y + e, x2: u.x2 - e, y2: u.y2 - e } : u;
}
/** The bone that holds the drawing at a point, for grabbing the drawing itself instead of a bone. */
export function boneAt(M, P, x, y) { let best = null, v = Infinity; M.bones.forEach((b, k) => { const o = P.get(b.id), d = segDist({ x: o.head[0], y: o.head[1], x2: o.tail[0], y2: o.tail[1] }, x, y) / Math.max(M.R[k], 1); if (d < v) { v = d; best = b.id; } }); return best; }

// ---------- placing bones by itself
/** Work out a skeleton from the shape of the drawing: a root in the thickest part and a chain of bones along every limb. */
export function autoBones(objs, W, H, uid) {
  const G = gridOf(objs, W, H); if (!G) return []; const { nx, n, step } = G, size = Math.max(G.box.w, G.box.h), r2 = v => Math.round(v * 100) / 100;
  // keep the largest connected piece
  const id = new Int32Array(n), big = { n: 0, k: 0 }; let c = 0; for (let i = 0; i < n; i++) if (G.solid[i] && !id[i]) { c++; const q = [i]; id[i] = c; let m = 0; while (q.length) { const j = q.pop(); m++; for (const o of [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1]) if (G.solid[j + o] && !id[j + o]) { id[j + o] = c; q.push(j + o); } } if (m > big.n) { big.n = m; big.k = c; } } const on = Uint8Array.from(id, v => v === big.k && v ? 1 : 0);
  // thin it down to lines
  const ring = i => [on[i - nx], on[i - nx + 1], on[i + 1], on[i + nx + 1], on[i + nx], on[i + nx - 1], on[i - 1], on[i - nx - 1]]; for (let go = true; go;) { go = false; for (const pass of [0, 1]) { const del = []; for (let i = nx; i < n - nx; i++) { if (!on[i]) continue; const p = ring(i), b = p.reduce((a, v) => a + v, 0); if (b < 2 || b > 6) continue; let t = 0; for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) t++; if (t !== 1) continue; if (pass ? p[0] * p[2] * p[6] || p[0] * p[4] * p[6] : p[0] * p[2] * p[4] || p[2] * p[4] * p[6]) continue; del.push(i); } for (const i of del) on[i] = 0; if (del.length) go = true; } }
  let root = -1; for (let i = 0; i < n; i++) if (on[i] && (root < 0 || G.thick[i] > G.thick[root])) root = i; if (root < 0) return [];
  // every line end is the tip of a possible limb
  const walk = root => { const from = new Int32Array(n).fill(-1), len = new Float64Array(n), q = [root]; from[root] = root; for (let k = 0; k < q.length; k++) { const i = q[k]; for (const o of [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1]) { const j = i + o; if (on[j] && from[j] < 0) { from[j] = i; len[j] = len[i] + (Math.abs(o) === 1 || Math.abs(o) === nx ? 1 : 1.414) * step; q.push(j); } } } const inner = new Set(q.slice(1).map(j => from[j])); return { from, len, tips: q.filter(i => !inner.has(i)).sort((a, b) => len[b] - len[a]) }; };
  let T = walk(root); { const long = T.tips.filter(t => T.len[t] > size * .3), start = t => { let i = t; while (T.len[T.from[i]] > G.thick[root] * 1.2) i = T.from[i]; return i; }; // a big head on a thin body is not the middle: start halfway along instead
    if (long.length > 2 && new Set(long.map(start)).size === 1) { const U = walk(T.tips[0]), end = U.tips[0]; let i = end; while (U.len[i] > U.len[end] / 2) i = U.from[i]; root = i; T = walk(root); } }
  const { from, len, tips } = T, taken = new Map([[root, null]]), limbs = [];
  for (const t of tips) { const path = []; let i = t; while (!taken.has(i)) { path.unshift(i); i = from[i]; } if (!path.length) continue; const join = i, r0 = G.thick[join], tipT = median(path.slice(path.length >> 1).map(j => G.thick[j])), skip = path.reduce((n, j, k) => k < path.length * .7 && G.thick[j] > tipT * 1.5 ? k + 1 : n, 0), rest = path.slice(skip).filter(j => Math.hypot(G.px(j) - G.px(join), G.py(j) - G.py(join)) > r0 * .85), thick = median(rest.map(j => G.thick[j])) || step, reach = rest.length ? len[t] - len[rest[0]] + G.thick[t] * .7 : 0; if (rest.length < 2 || reach < size * .09 || reach < thick * 1.3) continue; const L = { join, on: taken.get(join), path: rest, thick, reach }; { const t = rest.map(j => G.thick[j]); let m = rest.length - 1; for (let i = rest.length - 1; i > rest.length * .3; i--) if (t[i] > t[m]) m = i; const low = Math.min(...t.slice(0, m + 1)) * 1.1; let a = m; while (a > 0 && t[a] > low) a--; const thin = median(t.slice(0, a)); if (a > 1 && t[m] > thin * 1.3 && t[m] - thin > step * 1.6) { L.path = rest.slice(0, m + 1); L.neck = a; L.thick = thin; } } // a head or a hand at the end gets a bone of its own
    limbs.push(L); for (const j of path) taken.set(j, L); if (limbs.length >= 9) break; }
  /** Where to put the joints of a limb: at its biggest bends, then halfway along what is still straight. */
  const split = (p, k, tol) => { const c = [0, p.length - 1], L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); while (c.length < k + 1) { let far = tol, at = 0; for (let n = 1; n < c.length; n++) { const a = p[c[n - 1]], e = p[c[n]], d = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1; for (let i = c[n - 1] + 1; i < c[n]; i++) { const v = Math.abs((e[0] - a[0]) * (p[i][1] - a[1]) - (e[1] - a[1]) * (p[i][0] - a[0])) / d; if (v > far && Math.min(L[i] - L[c[n - 1]], L[c[n]] - L[i]) > L[p.length - 1] * .17) { far = v; at = i; } } } if (!at) { let n = 1; for (let i = 2; i < c.length; i++) if (L[c[i]] - L[c[i - 1]] > L[c[n]] - L[c[n - 1]]) n = i; const mid = (L[c[n]] + L[c[n - 1]]) / 2; at = L.findIndex(v => v >= mid); if (c.includes(at)) break; } c.push(at); c.sort((a, b) => a - b); } return c.slice(1, -1); };
  const bones = [], P = i => [G.px(i), G.py(i)], add = (parent, a, b) => { const o = { id: uid('b'), name: `Bone ${bones.length + 1}`, parent, x: r2(a[0]), y: r2(a[1]), x2: r2(b[0]), y2: r2(b[1]) }; bones.push(o); return o; };
  const R = P(root), rr = G.thick[root], first = limbs.filter(l => !l.on); if (!limbs.length) { const b = G.box, wide = b.w > b.h, k = .38; add(null, wide ? [b.x + b.w * (.5 - k), R[1]] : [R[0], b.y + b.h * (.5 + k)], wide ? [b.x + b.w * (.5 + k), R[1]] : [R[0], b.y + b.h * (.5 - k)]); return bones; }
  // a plain limb without a body: one chain from end to end
  if (limbs.length <= 2 && limbs.every(l => l.thick > rr * .72)) { const line = limbs.length === 2 ? [...[...limbs[0].path].reverse(), root, ...limbs[1].path] : [root, ...limbs[0].path], ends = [line[0], line[line.length - 1]].map(P), total = limbs.reduce((a, l) => a + l.reach, 0) + rr, k = clamp(Math.round(total / (rr * 3.4)), 2, 5); if (ends[0][0] > ends[1][0] + step || (Math.abs(ends[0][0] - ends[1][0]) <= step && ends[0][1] < ends[1][1])) line.reverse(); const pts = line.map(P); let up = null, a = pts[0]; for (const i of [...split(pts, k, rr * .35), pts.length - 1]) { up = add(up, a, pts[i]).id; a = pts[i]; } return bones; }
  const up = first.reduce((a, l) => { const d = [G.px(l.path[0]) - R[0], G.py(l.path[0]) - R[1]]; return d[1] < a[1] ? d : a; }, [0, 0]), ua = up[1] < 0 ? Math.atan2(up[1], up[0]) : -Math.PI / 2, bl = Math.max(rr * .45, size * .04), body = add(null, [R[0] - Math.cos(ua) * bl, R[1] - Math.sin(ua) * bl], [R[0] + Math.cos(ua) * bl, R[1] + Math.sin(ua) * bl]);
  for (const l of limbs) { // bend each limb where it already bends most, or halfway
    const p = l.path.map(P), a = p[0], e = p[p.length - 1], z = p[Math.max(0, p.length - 4)], d = Math.hypot(e[0] - z[0], e[1] - z[1]) || 1, tip = [e[0] + (e[0] - z[0]) / d * G.thick[l.path[p.length - 1]] * .5, e[1] + (e[1] - z[1]) / d * G.thick[l.path[p.length - 1]] * .5], k = l.reach / l.thick; let stops = l.neck ? [...(l.reach > size * .45 ? split(p.slice(0, l.neck + 1), 2, l.thick * .3) : []), l.neck] : split(p, k < 3.2 ? 1 : k > 11 && l.reach > size * .5 ? 3 : 2, l.thick * .3); if (l.neck) { const r = G.thick[l.path[p.length - 1]] * .85, q = p[l.neck], d = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1; tip[0] = e[0] + (e[0] - q[0]) / d * r; tip[1] = e[1] + (e[1] - q[1]) / d * r; }
    { // the joint goes where the limb leaves the body, in the middle of the limb, so its outline runs into a round shoulder
      const n = l.neck ? tip : p[stops[0] ?? p.length - 1]; for (let i = 0; i < 3; i++) { const q = socket(G.C, { x: a[0], y: a[1], x2: n[0], y2: n[1] }, l.thick), far = Math.hypot(n[0] - a[0], n[1] - a[1]); if (!q || q.tuck || q.t0 > far * .8) break; a[0] += q.c * q.t0 - q.s * q.mid; a[1] += q.s * q.t0 + q.c * q.mid; if (q.t0 < 1 && Math.abs(q.mid) < 1) break; } }
    if (l.neck) { const n = p[l.neck], q = socket(G.C, { x: n[0], y: n[1], x2: tip[0], y2: tip[1] }, G.thick[l.path[l.neck]] * 1.5 + step); if (q?.bulb) { n[0] += q.c * q.t0 - q.s * q.mid; n[1] += q.s * q.t0 + q.c * q.mid; const ux = tip[0] - a[0], uy = tip[1] - a[1], gap = ((n[0] - a[0]) * ux + (n[1] - a[1]) * uy) / (Math.hypot(ux, uy) || 1); if (gap < q.r * .75) { stops = []; if (q.line < q.r) { a[0] = n[0]; a[1] = n[1]; } l.nod = true; } } } // the joint of a head goes right where it meets the neck; without a real neck there is only a head
    let par = body.id; if (l.on?.bones && l.on.path.includes(l.join)) { const j = P(l.join); par = l.on.bones.reduce((m, b) => segDist(b, ...j) < segDist(m, ...j) ? b : m).id; } l.bones = []; let s = a; for (const q of [...stops.map(i => p[i]), tip]) { const b = add(par, s, q); l.bones.push(b); par = b.id; s = q; }
    if (l.nod || (l.neck && l.bones.length === 2 && boneLen(l.bones[0]) < l.thick * 3.2)) for (const b of l.bones) Object.assign(b, { limit: true, min: -45, max: 45 }); // heads don't turn all the way around
  }
  return bones;
}

// ---------- changing bones
/** Move a joint. Everything joined there comes along. */
export function moveJoint(rig, id, end, x, y) {
  const b = boneOf(rig, id), ox = end ? b.x2 : b.x, oy = end ? b.y2 : b.y, near = (a, c) => Math.hypot(a - ox, c - oy) < 1.5, up = boneOf(rig, b.parent);
  for (const q of rig.bones) { if (q === b || (end ? q.parent === id : q.id === b.parent || (up && q.parent === up.id))) { if (near(q.x, q.y) && !(q === b && end)) { q.x = x; q.y = y; } if (near(q.x2, q.y2) && !(q === b && !end)) { q.x2 = x; q.y2 = y; } } }
}
/** Remove a bone. What hung from it goes to its parent. */
export function dropBone(rig, id) {
  const b = boneOf(rig, id), ks = kids(rig, id); if (!b) return; rig.bones.splice(rig.bones.indexOf(b), 1); const to = b.parent || ks[0]?.id || null; for (const k of ks) k.parent = k.id === to ? null : to;
}
/** Make another bone the root. Bones between it and the old root turn round. Returns the new rig without touching the old one. */
export function reroot(rig, id) {
  const path = []; for (let b = boneOf(rig, id); b && !path.includes(b); b = boneOf(rig, b.parent)) path.push(b); if (path.length < 2) return rig; const next = new Map(rig.bones.map(b => [b.id, { ...b }])); next.get(id).parent = null;
  for (let i = 1; i < path.length; i++) { const o = path[i], b = next.get(o.id), j = [path[i - 1].x, path[i - 1].y], far = Math.hypot(o.x - j[0], o.y - j[1]) >= Math.hypot(o.x2 - j[0], o.y2 - j[1]) ? [o.x, o.y] : [o.x2, o.y2]; Object.assign(b, { parent: path[i - 1].id, x: j[0], y: j[1], x2: far[0], y2: far[1] }); }
  return { ...rig, bones: rig.bones.map(b => next.get(b.id)) };
}
/** The pose that looks the same after reroot, and how far the drawing has to shift to stay where it was. */
export function reposed(rig, next, b) {
  const plain = r => ({ ...r, bones: r.bones.map(q => ({ ...q, lag: 0, sway: 0, limit: false })) }), A = solvePose(plain(rig), 0, () => ({ b })), out = {}; const N = plain(next), rot = new Map();
  for (const q of ordered(N)) { const w = A.get(q.id).rot, p = poseBone({ b }, q.id), t = { ...BONE, ...q }.turn; out[q.id] = { r: w - (rot.get(q.parent) || 0) * t, l: p.l, w: p.w, x: 0, y: 0 }; rot.set(q.id, w); }
  const root = rootOf(next), was = carry(A.get(root.id), root.x, root.y); return { b: out, dx: was[0] - root.x, dy: was[1] - root.y };
}
