// Turns stored strokes into pixels. Every stroke, fill and image stays an object so it can be
// selected later; rasters below are caches only.
import { ID, mul, inv, pt, rectOf, union, mkCanvas, hex2rgb, clamp } from './util.js';
import { image } from './media.js';

export class Mask {
  constructor(x, y, w, h) { this.x = Math.floor(x); this.y = Math.floor(y); this.w = Math.max(1, Math.ceil(w)); this.h = Math.max(1, Math.ceil(h)); this.data = new Uint8Array(this.w * this.h); }
  /** Write blended paint into data for the area [x, y, x2, y2]. */
  fold([x, y, x2, y2]) { for (let r = y; r < y2; r++) for (let i = r * this.w + x, e = r * this.w + x2; i < e; i++) this.data[i] = fold(this, i); }
}
const tips = new Map();
function hardTip(size, a, b, c, d) {
  const k = [size, a, b, c, d].map(v => Math.round(v * 100)).join(); let t = tips.get(k); if (t) return t;
  const det = a * d - b * c || 1e-6, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  const eff = size * Math.sqrt(Math.abs(det)), even = Math.round(eff) % 2 === 0, o = even ? .5 : 0;
  const R = Math.ceil(size / 2 * Math.max(Math.hypot(a, c), Math.hypot(b, d), Math.hypot(a, b), Math.hypot(c, d))) + 1, r2 = (size / 2) ** 2;
  const rows = [];
  for (let y = -R; y <= R; y++) {
    let x0 = null, x1 = 0;
    for (let x = -R; x <= R; x++) { const px = x + o, py = y + o, u = ia * px + ic * py, v = ib * px + id * py; if (u * u + v * v <= r2) { if (x0 === null) x0 = x; x1 = x; } }
    if (x0 !== null) rows.push([y, x0, x1 + 1]);
  }
  if (!rows.length) rows.push([0, 0, 1]);
  t = { rows, even }; tips.set(k, t); if (tips.size > 200) tips.delete(tips.keys().next().value);
  return t;
}
/** Hard pixel pen: every touched pixel is fully on. pts are already in target space. */
export function hardStroke(mask, pts, size, m = ID, from = 0) {
  const tip = hardTip(size, m[0], m[1], m[2], m[3]), q = tip.even ? Math.round : Math.floor;
  const { w, h, data } = mask, ox = mask.x, oy = mask.y;
  const stamp = (cx, cy) => {
    for (const [dy, a, b] of tip.rows) { const y = cy + dy - oy; if (y < 0 || y >= h) continue; const x0 = Math.max(0, cx + a - ox), x1 = Math.min(w, cx + b - ox); if (x1 > x0) data.fill(255, y * w + x0, y * w + x1); }
  };
  let px = q(pts[from]), py = q(pts[from + 1]); stamp(px, py);
  for (let i = from + 2; i < pts.length; i += 2) {
    const nx = q(pts[i]), ny = q(pts[i + 1]); const dx = Math.abs(nx - px), dy = Math.abs(ny - py), sx = px < nx ? 1 : -1, sy = py < ny ? 1 : -1; let err = dx - dy;
    while (px !== nx || py !== ny) { const e2 = 2 * err; if (e2 > -dy) { err -= dy; px += sx; } if (e2 < dx) { err += dx; py += sy; } stamp(px, py); }
  }
}
// ---- fade brush
const kernels = new Map(), TAU = 5.5, LUTN = 2048, FILL = new Uint8Array(LUTN + 1); for (let i = 0; i <= LUTN; i++) FILL[i] = Math.round(255 * (1 - Math.exp(-i / LUTN * 8)));
const falloff = (d, inner, outer) => { const t = clamp((d - inner) / (outer - inner), 0, 1); return 1 - t * t * (3 - 2 * t); };
/** Radial paint density which, summed along a straight line, reproduces the brush profile (numeric Abel inverse). */
function density(inner, outer, N = 160) {
  const T = new Float64Array(N), k = new Float64Array(N + 1), h = outer / N, r = i => i * h;
  for (let j = 0; j < N; j++) T[j] = -Math.log(1 - Math.min(1 - Math.exp(-TAU), falloff(r(j) + h * .5, inner, outer)));
  for (let j = N - 1; j >= 0; j--) { const y = r(j) + h * .5, y2 = y * y, L = i => Math.sqrt(Math.max(0, r(i) ** 2 - y2)); let sum = 0; for (let i = j + 1; i < N; i++) sum += k[i] * (L(i + 1) - L(i)); k[j] = Math.max(0, (T[j] / 2 - sum) / L(j + 1)); }
  return d => { const x = clamp(d / h - .5, 0, N), a = Math.floor(x); return k[a] + ((k[a + 1] || 0) - k[a]) * (x - a); };
}
function softTip(radius, fade) {
  const id = radius.toFixed(2) + '/' + fade.toFixed(3); let t = kernels.get(id); if (t) return t;
  const inner = Math.max(0, Math.min(radius * (1 - fade), radius - .5)), outer = Math.max(radius, inner + 1), blend = fade > .02 && radius > 1.5;
  t = { R: Math.ceil(outer) + 1, outer, inner, blend, step: Math.max(.5, Math.min(radius * .1, Math.sqrt(radius * .5))), q: radius < 16 ? 8 : radius < 60 ? 4 : 2, dens: blend ? density(Math.min(inner, radius * .75), outer) : null, subs: new Map() };
  kernels.set(id, t); if (kernels.size > 12) kernels.delete(kernels.keys().next().value); return t;
}
function tipAt(t, fx, fy) { // the tip sampled at one sub-pixel offset
  const id = fy * t.q + fx; let s = t.subs.get(id); if (s) return s; const { R, outer } = t, n = 2 * R + 1, a = new Uint8Array(n * n), d = t.blend ? new Float32Array(n * n) : null, span = new Int16Array(n * 2), ox = (fx + .5) / t.q - .5, oy = (fy + .5) / t.q - .5;
  for (let y = 0; y < n; y++) { let x0 = n, x1 = 0; for (let x = 0; x < n; x++) { const e = Math.hypot(x - R - ox, y - R - oy); if (e >= outer) continue; if (x < x0) x0 = x; x1 = x + 1; a[y * n + x] = Math.round(255 * falloff(e, t.inner, outer)); if (d) d[y * n + x] = t.dens(e) * t.step * LUTN / 8; } span[y * 2] = x0; span[y * 2 + 1] = x1; }
  s = { n, a, d, span }; t.subs.set(id, s); return s;
}
/** Lays paint along a path. Overlapping passes add up smoothly instead of leaving ridges, and cost depends on
    distance travelled in brush widths, not on how many mouse events arrive. */
export class SoftStroke {
  constructor(mask, radius, fade, buf) { this.m = mask; this.t = softTip(radius, fade); this.sum = this.t.blend ? buf || new Float32Array(mask.w * mask.h) : null; this.left = 0; this.box = null; }
  stamp(x, y) {
    const t = this.t, m = this.m, ix = Math.floor(x), iy = Math.floor(y), s = tipAt(t, Math.min(t.q - 1, Math.floor((x - ix) * t.q)), Math.min(t.q - 1, Math.floor((y - iy) * t.q))), n = s.n, X = ix - t.R - m.x, Y = iy - t.R - m.y, { w, h, data } = m, sum = this.sum, a = s.a, d = s.d;
    for (let r = Math.max(0, -Y), e = Math.min(n, h - Y); r < e; r++) { const x0 = Math.max(s.span[r * 2], -X), x1 = Math.min(s.span[r * 2 + 1], w - X); let i = (Y + r) * w + X + x0, k = r * n + x0; if (d) for (const z = r * n + x1; k < z; k++, i++) { if (a[k] > data[i]) data[i] = a[k]; sum[i] += d[k]; } else for (const z = r * n + x1; k < z; k++, i++) if (a[k] > data[i]) data[i] = a[k]; }
    const b = this.box, q = [Math.max(0, X), Math.max(0, Y), Math.min(w, X + n), Math.min(h, Y + n)]; if (q[2] <= q[0] || q[3] <= q[1]) return; if (!b) this.box = q; else { if (q[0] < b[0]) b[0] = q[0]; if (q[1] < b[1]) b[1] = q[1]; if (q[2] > b[2]) b[2] = q[2]; if (q[3] > b[3]) b[3] = q[3]; }
  }
  to(x, y) {
    if (this.px === undefined) { this.px = x; this.py = y; this.stamp(x, y); return; } const dx = x - this.px, dy = y - this.py, L = Math.hypot(dx, dy), st = this.t.step; if (!L) return;
    let d = st - this.left; for (; d <= L; d += st) this.stamp(this.px + dx * d / L, this.py + dy * d / L); this.left = L - (d - st); this.px = x; this.py = y;
  }
  /** Changed area since the last call, as [x, y, w, h]. */
  take() { const b = this.box; this.box = null; return b && [b[0], b[1], b[2] - b[0], b[3] - b[1]]; }
}
export function softStroke(mask, pts, radius, fade) {
  const s = new SoftStroke(mask, radius, fade); for (let i = 0; i < pts.length; i += 2) s.to(pts[i], pts[i + 1]); s.stamp(pts[pts.length - 2], pts[pts.length - 1]); mask.sum = s.sum; return s;
}
/** Fold blended paint into the mask's own opacity for one area. */
const fold = (m, i) => { const t = m.sum[i]; return t ? Math.max(m.data[i], FILL[t >= LUTN ? LUTN : t | 0]) : m.data[i]; };
export function paintMask(ctx, mask, color, r) { // r = dirty rect in mask pixels
  const x = r ? r[0] : 0, y = r ? r[1] : 0, w = r ? r[2] : mask.w, h = r ? r[3] : mask.h; if (w <= 0 || h <= 0) return;
  const im = new ImageData(w, h), u = new Uint32Array(im.data.buffer), [cr, cg, cb] = hex2rgb(color), rgb = cr | cg << 8 | cb << 16;
  for (let j = 0; j < h; j++) { let i = (y + j) * mask.w + x, o = j * w; for (let k = 0; k < w; k++, i++, o++) { const a = mask.sum ? fold(mask, i) : mask.data[i]; if (a) u[o] = rgb | a << 24; } }
  ctx.putImageData(im, x, y);
}
const mapPts = (m, p) => { const o = new Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = m[0] * p[i] + m[2] * p[i + 1] + m[4]; o[i + 1] = m[1] * p[i] + m[3] * p[i + 1] + m[5]; } return o; };
const ptsBox = p => { let x = 1e9, y = 1e9, x2 = -1e9, y2 = -1e9; for (let i = 0; i < p.length; i += 2) { const a = p[i], b = p[i + 1]; if (a < x) x = a; if (a > x2) x2 = a; if (b < y) y = b; if (b > y2) y2 = b; } return { x, y, x2, y2 }; };

const boxes = new WeakMap();
export function objBox(o) { // bounds in layer space
  let b = boxes.get(o); if (b) return b;
  if (o.t === 's') { const q = ptsBox(o.pts), r = o.size / 2 + 1; b = rectOf(o.m, q.x - r, q.y - r, q.x2 - q.x + 2 * r, q.y2 - q.y + 2 * r); }
  else if (o.t === 'f') b = rectOf(o.m, o.x, o.y, o.w, o.h);
  else b = rectOf(o.m, 0, 0, o.w, o.h);
  for (const c of o.cuts || []) if (c.k === 'n') { const q = ptsBox(mapPts(mul(o.m, c.m), c.poly)); b = { x: Math.max(b.x, q.x), y: Math.max(b.y, q.y), x2: Math.min(b.x2, q.x2), y2: Math.min(b.y2, q.y2) }; }
  boxes.set(o, b); return b;
}
function strokeInto(ctx, x, y, w, h, s, m, color) { // draws stroke-like s {pts,size,hard,fade} with matrix m into ctx whose origin is (x,y)
  const conf = Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-3 * (m[0] ** 2 + m[1] ** 2 + 1e-9) && Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) < 1e-3 * Math.hypot(m[0], m[1]) + 1e-9;
  if (s.hard || conf) {
    const p = mapPts(m, s.pts), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), q = ptsBox(p), r = s.size / 2 * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) + 2;
    const x0 = Math.max(x, Math.floor(q.x - r)), y0 = Math.max(y, Math.floor(q.y - r)), x1 = Math.min(x + w, Math.ceil(q.x2 + r)), y1 = Math.min(y + h, Math.ceil(q.y2 + r)); if (x1 <= x0 || y1 <= y0) return;
    const mask = new Mask(x0, y0, x1 - x0, y1 - y0);
    if (s.hard) hardStroke(mask, p, s.size, m); else softStroke(mask, p, s.size / 2 * k, s.fade);
    if (ctx.globalCompositeOperation === 'source-over' && x0 === x && y0 === y) return paintMask(ctx, mask, color);
    const c = mkCanvas(mask.w, mask.h); paintMask(c.getContext('2d'), mask, color); ctx.drawImage(c, x0 - x, y0 - y);
  } else { // stretched soft stroke: rasterize unstretched, then transform
    const k = clamp(Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), .05, 4), q = ptsBox(s.pts), r = s.size / 2 + 2;
    const mask = new Mask((q.x - r) * k, (q.y - r) * k, (q.x2 - q.x + 2 * r) * k + 1, (q.y2 - q.y + 2 * r) * k + 1);
    softStroke(mask, s.pts.map(v => v * k), s.size / 2 * k, s.fade);
    const c = mkCanvas(mask.w, mask.h); paintMask(c.getContext('2d'), mask, color);
    ctx.save(); const n = mul([1, 0, 0, 1, -x, -y], mul(m, [1 / k, 0, 0, 1 / k, 0, 0])); ctx.setTransform(...n); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c, mask.x, mask.y); ctx.restore();
  }
}
const fills = new WeakMap();
function fillCanvas(o) {
  let e = fills.get(o.rle); if (e && e.color === o.color) return e.c;
  const c = mkCanvas(o.w, o.h), im = new ImageData(o.w, o.h), u = new Uint32Array(im.data.buffer), [r, g, b] = hex2rgb(o.color), v = (r | g << 8 | b << 16 | 255 << 24) >>> 0;
  let i = 0, on = 0; for (const n of o.rle) { if (on) u.fill(v, i, i + n); i += n; on ^= 1; }
  c.getContext('2d').putImageData(im, 0, 0); fills.set(o.rle, { c, color: o.color }); return c;
}
class Cache { // least-recently-used canvas cache measured in pixels
  constructor(max) { this.max = max; this.map = new Map(); this.n = 0; }
  get(k) { const v = this.map.get(k); if (v) { this.map.delete(k); this.map.set(k, v); } return v; }
  set(k, v) { this.del(k); this.map.set(k, v); this.n += v.w * v.h; for (const o of this.map.keys()) { if (this.n <= this.max || o === k) break; this.del(o); } }
  del(k) { const v = this.map.get(k); if (v) { this.map.delete(k); this.n -= v.w * v.h; } }
  clear() { this.map.clear(); this.n = 0; }
}
const objCache = new Cache(120e6), cellCache = new Cache(260e6);
export const resetRaster = () => { crispCache.clear(); objCache.clear(); cellCache.clear(); };
const limits = (w, h) => ({ x: -Math.round(w / 2), y: -Math.round(h / 2), x2: Math.round(w * 1.5), y2: Math.round(h * 1.5) });
const clip = (b, l) => { const x = Math.max(l.x, Math.floor(b.x)), y = Math.max(l.y, Math.floor(b.y)), x2 = Math.min(l.x2, Math.ceil(b.x2)), y2 = Math.min(l.y2, Math.ceil(b.y2)); return x2 > x && y2 > y ? { x, y, x2, y2 } : null; };

function applyCuts(g, o, b, cuts) {
  const { w, h } = b;
  for (const k of cuts) {
    const m = mul(o.m, k.m);
    if (k.k === 'e') { g.globalCompositeOperation = 'destination-out'; strokeInto(g, b.x, b.y, w, h, k, m, '#000000'); }
    else if (k.k === 'r') { g.globalCompositeOperation = 'destination-out'; g.setTransform(...mul([1, 0, 0, 1, -b.x, -b.y], m)); g.imageSmoothingEnabled = false; g.drawImage(fillCanvas({ w: k.w, h: k.h, rle: k.rle, color: '#000000' }), k.x, k.y); g.setTransform(1, 0, 0, 1, 0, 0); }
    else {
      g.globalCompositeOperation = k.k === 'x' ? 'destination-out' : 'destination-in';
      const p = mapPts(m, k.poly); g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i] - b.x, p[i + 1] - b.y); g.closePath(); g.fillStyle = '#000'; g.fill();
      if (o.hard || o.t === 'f') { const im = g.getImageData(0, 0, w, h), d = im.data; let ch = false; for (let i = 3; i < d.length; i += 4) if (d[i] && d[i] !== 255) { d[i] = d[i] > 127 ? 255 : 0; ch = true; } if (ch) g.putImageData(im, 0, 0); }
    }
    g.globalCompositeOperation = 'source-over';
  }
}
/** Reuse pixels that were already drawn live as the finished object's raster. */
export const primeObj = (o, r) => objCache.set(o, r);
const derived = new WeakMap();
/** Note that next is prev plus extra cuts, so its raster can be built from prev's. */
export const deriveCut = (prev, next) => derived.set(next, prev);
export function rasterObj(o, W, H) { // -> {c,x,y,w,h} or null; .wait when an image is still loading
  const hit = objCache.get(o); if (hit) return hit;
  const from = derived.get(o), old = from && objCache.get(from);
  if (old && !old.wait) {
    const c = mkCanvas(old.w, old.h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(old.c, 0, 0);
    applyCuts(g, o, old, o.cuts.slice((from.cuts || []).length)); const r = { ...old, c }; objCache.set(o, r); derived.delete(o); return r;
  }
  const r = paintObj(o, limits(W, H)); if (r && !r.wait) objCache.set(o, r); return r;
}
/** Pixels of one object inside lim. With crisp, enlarged pictures keep hard pixel edges. */
function paintObj(o, lim, crisp) {
  const b = clip(objBox(o), lim); if (!b) return null;
  const w = b.x2 - b.x, h = b.y2 - b.y, c = mkCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  if (o.t === 's') strokeInto(g, b.x, b.y, w, h, o, o.m, o.color);
  else {
    const src = o.t === 'f' ? fillCanvas(o) : image(o.asset);
    if (!src) return { c, x: b.x, y: b.y, w, h, wait: true };
    g.setTransform(...mul([1, 0, 0, 1, -b.x, -b.y], o.m)); g.imageSmoothingEnabled = o.t !== 'f' && !(crisp && enlarged(o.m)); g.imageSmoothingQuality = 'high';
    if (o.t === 'f') g.drawImage(src, o.x, o.y); else g.drawImage(src, 0, 0, o.w, o.h);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  applyCuts(g, o, { x: b.x, y: b.y, w, h }, o.cuts || []);
  return { c, x: b.x, y: b.y, w, h };
}
/** True when a matrix shows a picture at its own size or larger. */
export const enlarged = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) >= .999;
const crispCache = new Cache(160e6), listIds = new WeakMap(), cost = new WeakMap(); let listN = 0;
/** A drawing painted straight at the size and angle it is shown at, so strokes stay sharp at any zoom.
    m maps drawing space to output pixels. Returns undefined when it would be too slow to do during playback. */
export function crispCell(objs, m, W, H, playing) {
  if (!objs?.length) return null; let id = listIds.get(objs); if (!id) listIds.set(objs, id = ++listN); const key = id + '|' + m.map(v => Math.round(v * 1e4)).join() + '|' + W + 'x' + H, hit = crispCache.get(key); if (hit) return hit;
  if (playing && cost.get(objs) > 14) return undefined; const t = performance.now(), lim = { x: 0, y: 0, x2: W, y2: H }, list = []; let u = null, wait = false;
  for (const o of objs) { const q = { ...o, m: mul(m, o.m) }, r = paintObj(q, lim, true); if (!r) continue; wait ||= r.wait; list.push([r, o.op ?? 1]); u = union(u, { x: r.x, y: r.y, x2: r.x + r.w, y2: r.y + r.h }); }
  const out = { x: u?.x || 0, y: u?.y || 0, w: u ? u.x2 - u.x : 1, h: u ? u.y2 - u.y : 1, wait }; out.c = mkCanvas(out.w, out.h); const g = out.c.getContext('2d'); for (const [r, op] of list) { g.globalAlpha = op; g.drawImage(r.c, r.x - out.x, r.y - out.y); }
  cost.set(objs, performance.now() - t); if (!wait) crispCache.set(key, out); return out;
}
export function drawObjs(ctx, objs, W, H, ox = 0, oy = 0) {
  let wait = false;
  for (const o of objs) { const r = rasterObj(o, W, H); if (!r) continue; wait ||= r.wait; ctx.globalAlpha = o.op ?? 1; ctx.drawImage(r.c, r.x - ox, r.y - oy); }
  ctx.globalAlpha = 1; return !wait;
}
/** Flattened raster for one drawing, cached by its object list. */
export function cell(objs, W, H) {
  if (!objs || !objs.length) return null;
  const hit = cellCache.get(objs); if (hit) return hit;
  let u = null; for (const o of objs) u = union(u, objBox(o));
  const b = clip(u, limits(W, H)); if (!b) return null;
  const w = b.x2 - b.x, h = b.y2 - b.y, c = mkCanvas(w, h), r = { c, x: b.x, y: b.y, w, h, objs };
  if (drawObjs(c.getContext('2d'), objs, W, H, b.x, b.y)) cellCache.set(objs, r);
  return r;
}
/** After appending `added` to prev, build the new raster from the old one instead of from scratch. */
export function primeAppend(prev, next, W, H) {
  const old = prev.length ? cellCache.get(prev) : null; if (!old || next.length !== prev.length + 1) return;
  const o = next[next.length - 1], n = rasterObj(o, W, H); if (!n || n.wait) return;
  const x = Math.min(old.x, n.x), y = Math.min(old.y, n.y), w = Math.max(old.x + old.w, n.x + n.w) - x, h = Math.max(old.y + old.h, n.y + n.h) - y;
  const c = mkCanvas(w, h), g = c.getContext('2d'); g.drawImage(old.c, old.x - x, old.y - y); g.globalAlpha = o.op ?? 1; g.drawImage(n.c, n.x - x, n.y - y);
  cellCache.set(next, { c, x, y, w, h, objs: next });
}
const tints = new WeakMap();
export function tinted(r, color) { // onion-skin copy of a drawing, blended toward one color
  let e = tints.get(r.c); if (!e) tints.set(r.c, e = {}); if (e[color]) return e[color];
  const c = mkCanvas(r.w, r.h), g = c.getContext('2d'); g.drawImage(r.c, 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = .8; g.fillStyle = color; g.fillRect(0, 0, r.w, r.h);
  return e[color] = c;
}
export function objAt(objs, x, y, W, H, tol = 3) {
  for (let i = objs.length - 1; i >= 0; i--) {
    const b = objBox(objs[i]); if (x < b.x - tol || y < b.y - tol || x > b.x2 + tol || y > b.y2 + tol) continue;
    const r = rasterObj(objs[i], W, H); if (!r) continue;
    const d = r.c.getContext('2d').getImageData(Math.round(x - r.x - tol), Math.round(y - r.y - tol), 2 * tol + 1, 2 * tol + 1).data;
    for (let j = 3; j < d.length; j += 4) if (d[j] > 12) return objs[i];
  }
  return null;
}
export function isBlank(o, W, H) { const r = rasterObj(o, W, H); if (!r) return true; if (r.wait) return false; const d = r.c.getContext('2d').getImageData(0, 0, r.w, r.h).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 4) return false; return true; }

/** Flood fill. gap closes openings up to that many pixels; grow tucks the fill under line edges. */
export function flood(img, sx, sy, { tol = 40, gap = 0, grow = 2 } = {}) {
  const { width: w, height: h, data: d } = img, N = w * h, s = (sy * w + sx) * 4, A = d[s + 3], P = [d[s] * A / 255, d[s + 1] * A / 255, d[s + 2] * A / 255];
  let wall = new Uint8Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) { const a = d[j + 3], k = a / 255; if (Math.max(Math.abs(d[j] * k - P[0]), Math.abs(d[j + 1] * k - P[1]), Math.abs(d[j + 2] * k - P[2]), Math.abs(a - A)) > tol) wall[i] = 1; }
  const spread = (src, n, block) => { // grow src by n pixels, optionally not into block
    let edge = []; for (let i = 0; i < N; i++) if (src[i]) { const x = i % w; if ((x > 0 && !src[i - 1]) || (x < w - 1 && !src[i + 1]) || (i >= w && !src[i - w]) || (i < N - w && !src[i + w])) edge.push(i); }
    for (let k = 0; k < n; k++) { const nx = []; for (const i of edge) { const x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < N && !src[j] && !(block && block[j])) { src[j] = 1; nx.push(j); } } edge = nx; }
  };
  const run = block => {
    const out = new Uint8Array(N); if (block[sy * w + sx]) return null; const st = [sx, sy];
    while (st.length) {
      const y = st.pop(); let x = st.pop(), i = y * w + x; if (out[i] || block[i]) continue;
      while (x > 0 && !block[i - 1] && !out[i - 1]) { x--; i--; }
      let up = false, dn = false;
      for (; x < w && !block[i] && !out[i]; x++, i++) {
        out[i] = 1;
        if (y > 0) { const o = !block[i - w] && !out[i - w]; if (o && !up) st.push(x, y - 1); up = o; }
        if (y < h - 1) { const o = !block[i + w] && !out[i + w]; if (o && !dn) st.push(x, y + 1); dn = o; }
      }
    }
    return out;
  };
  let out = null; const g = Math.ceil(gap / 2);
  if (g) { const fat = wall.slice(); spread(fat, g); out = run(fat); if (out) spread(out, g, wall); }
  out ||= run(wall); if (!out) return null;
  if (grow) spread(out, grow);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (out[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return null;
  const rle = []; let on = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) if (out[i] === on) n++; else { rle.push(n); on ^= 1; n = 1; }
  rle.push(n);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, rle, area: out };
}
export { limits, mapPts, ptsBox, inv, pt };
