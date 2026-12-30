// Smart rigs: bones inside one drawing. Works out how strongly each bone holds each part of the drawing, where the
// bones are on a frame, and paints the bent drawing. No interface code in here.
//
// layer.rig = { bones: [...], soft, smooth, detail }. Bones are shared by every copy of the object.
// A pose is kept in the layer's keyframes as b: { boneId: { r, l, w, x, y } } (turn, length, width, shift).
import { mul, pt, clamp, union, mkCanvas, ID } from './util.js';
import { cell, crispCell, objBox, limits } from './raster.js';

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

// ---------- weights
const meshes = new WeakMap();
/** The grid laid over a drawing, with how much each bone holds every point. */
export function meshOf(rig, objs, W, H) {
  let m = meshes.get(objs); if (m && m.rig === rig && m.W === W) return m; const r = cell(objs, W, H); if (!r || !rig.bones.length) return null;
  const n = clamp(Math.round(rig.detail ?? 40), 8, 120), step = Math.max(2, Math.max(r.w, r.h) / n), nx = Math.ceil(r.w / step) + 2, ny = Math.ceil(r.h / step) + 2, x0 = r.x - step / 2 - 1, y0 = r.y - step / 2 - 1, vw = nx + 1, nv = vw * (ny + 1), used = new Uint8Array(nx * ny), on = new Uint8Array(nv);
  const d = r.c.getContext('2d').getImageData(0, 0, r.w, r.h).data; for (let y = 0; y < r.h; y++) { const cy = Math.floor((r.y + y + .5 - y0) / step); for (let x = 0; x < r.w; x++) if (d[(y * r.w + x) * 4 + 3]) used[cy * nx + Math.floor((r.x + x + .5 - x0) / step)] = 1; }
  const grown = used.slice(); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!used[j * nx + i]) grown[j * nx + i] = (i && used[j * nx + i - 1]) || (i < nx - 1 && used[j * nx + i + 1]) || (j && used[(j - 1) * nx + i]) || (j < ny - 1 && used[(j + 1) * nx + i]) ? 1 : 0; // one more ring, so soft edges are never cut
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (grown[j * nx + i]) for (const v of [j * vw + i, j * vw + i + 1, (j + 1) * vw + i, (j + 1) * vw + i + 1]) on[v] = 1;
  const B = ordered(rig).map(b => ({ ...BONE, ...b })), nb = B.length, soft = Math.max(1, rig.soft ?? 40), w = new Float32Array(nv * nb), lw = new Float64Array(nb);
  for (let v = 0; v < nv; v++) {
    if (!on[v]) continue; const x = x0 + (v % vw) * step, y = y0 + Math.floor(v / vw) * step; let best = -Infinity; for (let k = 0; k < nb; k++) { const b = B[k]; if (b.weight <= 0) { lw[k] = -Infinity; continue; } const dx = b.x2 - b.x, dy = b.y2 - b.y, t = clamp(((x - b.x) * dx + (y - b.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), q = Math.max(0, Math.hypot(x - b.x - dx * t, y - b.y - dy * t) - b.size) / soft; lw[k] = Math.log(b.weight) - q * q; if (lw[k] > best) best = lw[k]; }
    if (best === -Infinity) { w[v * nb] = 1; continue; } let sum = 0; for (let k = 0; k < nb; k++) sum += lw[k] = Math.exp(lw[k] - best); for (let k = 0; k < nb; k++) w[v * nb + k] = lw[k] / sum;
  }
  let cur = w; for (let it = 0; it < (rig.smooth ?? 1); it++) { const nxt = new Float32Array(cur.length); for (let v = 0; v < nv; v++) { if (!on[v]) continue; const i = v % vw, ns = [i && v - 1, i < nx && v + 1, v - vw, v + vw].filter((q, z) => (z < 2 ? q !== 0 && q !== false : q >= 0 && q < nv) && on[q]); for (let k = 0; k < nb; k++) { let s = cur[v * nb + k] * 2; for (const q of ns) s += cur[q * nb + k]; nxt[v * nb + k] = s / (2 + ns.length); } } cur = nxt; }
  const cells = []; for (let c = 0; c < nx * ny; c++) if (grown[c]) { const v = Math.floor(c / nx) * vw + c % nx; let z = 0; for (let k = 0; k < nb; k++) z += cur[v * nb + k] * B[k].front; cells.push([v, z]); } if (B.some(b => b.front)) cells.sort((a, b) => a[1] - b[1]);
  m = { rig, W, step, nx, ny, x0, y0, vw, nv, on, nb, w: cur, ids: B.map(b => b.id), cells: cells.map(c => c[0]), box: { x: r.x, y: r.y, w: r.w, h: r.h } }; meshes.set(objs, m); return m;
}
/** Every grid point after bending, in the drawing's own space. Turns are blended as turns, so bent joints keep their thickness. */
export function bend(m, P) {
  const out = new Float64Array(m.nv * 2), L = m.ids.map(id => { const o = P.get(id), c = Math.cos(o.rot / 2), s = Math.sin(o.rot / 2), [, , , , tx, ty] = o.R; return { A: { ...o.A }, c, s, qx: tx * c + ty * s, qy: ty * c - tx * s }; });
  for (let v = 0; v < m.nv; v++) {
    if (!m.on[v]) continue; const x = m.x0 + (v % m.vw) * m.step, y = m.y0 + Math.floor(v / m.vw) * m.step; let sx = 0, sy = 0, c = 0, s = 0, qx = 0, qy = 0;
    for (let k = 0; k < m.nb; k++) { const w = m.w[v * m.nb + k]; if (w < 1e-5) continue; const o = L[k]; along(o.A, x, y); sx += w * o.A.ox; sy += w * o.A.oy; c += w * o.c; s += w * o.s; qx += w * o.qx; qy += w * o.qy; }
    const n = Math.hypot(c, s) || 1; c /= n; s /= n; qx /= n; qy /= n; const C = c * c - s * s, D = 2 * c * s; out[v * 2] = C * sx - D * sy + qx * c - qy * s; out[v * 2 + 1] = D * sx + C * sy + qx * s + qy * c;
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
/** Paint the bent grid through M into a canvas covering only the part that shows. lim is the largest area to paint. */
function paint(m, pts, src, M, lim) {
  const X = new Float64Array(m.nv), Y = new Float64Array(m.nv); let u = null; for (let v = 0; v < m.nv; v++) if (m.on[v]) { const x = pts[v * 2], y = pts[v * 2 + 1], a = X[v] = M[0] * x + M[2] * y + M[4], b = Y[v] = M[1] * x + M[3] * y + M[5]; if (!u) u = { x: a, y: b, x2: a, y2: b }; else { if (a < u.x) u.x = a; if (a > u.x2) u.x2 = a; if (b < u.y) u.y = b; if (b > u.y2) u.y2 = b; } }
  if (!u) return null; const ox = Math.max(lim.x, Math.floor(u.x)), oy = Math.max(lim.y, Math.floor(u.y)), w = Math.min(lim.x2, Math.ceil(u.x2)) - ox, h = Math.min(lim.y2, Math.ceil(u.y2)) - oy; if (w < 1 || h < 1) return null;
  const c = mkCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), D = new Uint32Array(im.data.buffer), T = src.d, tw = src.w, th = src.h, { vw, step } = m, k = src.s, gx = (m.x0 - src.ox) * k - .5, gy = (m.y0 - src.oy) * k - .5, st = step * k;
  const tri = (a, b, e) => {
    // corners from top to bottom; every edge is worked out the same way for both triangles that share it, so there are no gaps
    let t; if (Y[b] < Y[a] || (Y[b] === Y[a] && X[b] < X[a])) t = a, a = b, b = t; if (Y[e] < Y[a] || (Y[e] === Y[a] && X[e] < X[a])) t = a, a = e, e = t; if (Y[e] < Y[b] || (Y[e] === Y[b] && X[e] < X[b])) t = b, b = e, e = t;
    const xa = X[a] - ox, ya = Y[a] - oy, xb = X[b] - ox, yb = Y[b] - oy, xe = X[e] - ox, ye = Y[e] - oy, det = (xb - xa) * (ye - ya) - (xe - xa) * (yb - ya); if (Math.abs(det) < 1e-9) return;
    const ua = gx + (a % vw) * st, va = gy + Math.floor(a / vw) * st, ub = gx + (b % vw) * st - ua, vb = gy + Math.floor(b / vw) * st - va, ue = gx + (e % vw) * st - ua, ve = gy + Math.floor(e / vw) * st - va;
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
  for (const v of m.cells) { tri(v, v + 1, v + vw); tri(v + 1, v + vw + 1, v + vw); }
  const d = im.data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a && a < 255) { d[i] = Math.min(255, d[i] * 255 / a); d[i + 1] = Math.min(255, d[i + 1] * 255 / a); d[i + 2] = Math.min(255, d[i + 2] * 255 / a); } } g.putImageData(im, 0, 0); return { c, x: ox, y: oy, w, h, wait: src.wait };
}
const done = new WeakMap(), sig = v => Math.round(v * 1e4); // finished pictures for each drawing, so frames that don't change are only painted once
function kept(objs, rig, key, make) { let e = done.get(objs); if (!e || e.rig !== rig) done.set(objs, e = { rig, m: new Map(), px: 0 }); const hit = e.m.get(key); if (hit !== undefined) { e.m.delete(key); e.m.set(key, hit); return hit; } const r = make(); if (r?.wait) return r; e.m.set(key, r); e.px += r ? r.w * r.h : 0; for (const [k, q] of e.m) { if (e.px <= 12e6 || k === key) break; e.m.delete(k); e.px -= q ? q.w * q.h : 0; } return r; }
/** The bent drawing as layer content, or null when every bone is at rest and the drawing can be shown as it is. */
export function rigged(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at); if (still(P)) return null; const m = meshOf(l.rig, objs, W, H); if (!m) return null; const id = [...P.values()].flatMap(o => [...o.G, o.b.ends].map(sig)).join(); let pts; const at1 = () => pts ||= bend(m, P);
  const one = () => kept(objs, l.rig, id, () => paint(m, at1(), sourceAt(objs, m, 1, W, H), ID, limits(W, H))) || { c: mkCanvas(1, 1), x: 0, y: 0, w: 1, h: 1 };
  return { get c() { return one().c; }, get x() { return one().x; }, get y() { return one().y; }, get w() { return one().w; }, get h() { return one().h; },
    /** The same picture painted straight at output size, so it is as sharp as an unbent drawing. */
    warp: (M, cw, ch) => kept(objs, l.rig, id + '|' + M.map(sig).join() + '|' + cw + 'x' + ch, () => { const k = Math.max(Math.hypot(M[0], M[1]), Math.hypot(M[2], M[3])), big = 3200 / Math.max(m.box.w, m.box.h), s = Math.min(big, 2 ** (Math.ceil(Math.log2(Math.max(.1, k)) * 2) / 2)), src = sourceAt(objs, m, s, W, H); return src && paint(m, at1(), src, M, { x: 0, y: 0, x2: cw, y2: ch }); }) };
}
/** Area the drawing covers after bending. */
export function riggedBox(l, objs, f, at, W, H) {
  if (!isRig(l) || !l.rig.bones.length || !objs?.length) return null; const P = solvePose(l.rig, f, at), m = !still(P) && meshOf(l.rig, objs, W, H); if (!m) return null; const p = bend(m, P), pad = m.step; let u = null; for (const v of m.cells) for (const q of [v, v + 1, v + m.vw, v + m.vw + 1]) u = union(u, { x: p[q * 2], y: p[q * 2 + 1], x2: p[q * 2], y2: p[q * 2 + 1] }); return u && u.x2 - u.x > pad * 4 && u.y2 - u.y > pad * 4 ? { x: u.x + pad, y: u.y + pad, x2: u.x2 - pad, y2: u.y2 - pad } : u;
}
export const softFor = objs => { let u = null; for (const o of objs) u = union(u, objBox(o)); return u ? clamp(Math.round(Math.max(u.x2 - u.x, u.y2 - u.y) * .06), 6, 120) : 40; };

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
