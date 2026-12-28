// The move / scale / rotate box shared by strokes, layers, the camera and video clips.
// B maps the unit square to the target's space; V maps that space to the screen.
import { mul, inv, pt, T, Rot, Sc, chain, clamp } from './util.js';
const HANDLES = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]];
export const boxOf = r => [Math.max(1, r.x2 - r.x), 0, 0, Math.max(1, r.y2 - r.y), r.x, r.y];
export function hitBox(B, V, x, y) {
  const M = mul(V, B);
  for (const [hx, hy] of [...HANDLES].sort((a, b) => (b[0] % 1 === 0 && b[1] % 1 === 0) - (a[0] % 1 === 0 && a[1] % 1 === 0))) { const [px, py] = pt(M, hx, hy); if (Math.abs(px - x) <= 7 && Math.abs(py - y) <= 7) return { type: 'scale', hx, hy, cursor: cursorFor(M, hx, hy) }; }
  const [u, v] = pt(inv(M), x, y);
  if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return { type: 'move', cursor: 'move' };
  for (const [hx, hy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const [px, py] = pt(M, hx, hy); if (Math.hypot(px - x, py - y) < 30) return { type: 'rotate', cursor: ROT }; }
  return null;
}
const ROT = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="5"><path d="M20 12a8 8 0 1 1-2.3-5.6L20 8.500"/><path d="M20 3.500v5h-5"/></g><g stroke="#111" stroke-width="2"><path d="M20 12a8 8 0 1 1-2.300-5.600L20 8.500"/><path d="M20 3.500v5h-5"/></g></svg>')}") 12 12, grab`;
function cursorFor(M, hx, hy) { const [cx, cy] = pt(M, .5, .5), [x, y] = pt(M, hx, hy), a = ((Math.atan2(y - cy, x - cx) * 180 / Math.PI) + 180) % 180; return a < 22.5 || a > 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize'; }
/** New box after dragging handle `hit` from s to p (both in target space). */
export function dragBox(B0, hit, s, p, { shift, alt, uniform } = {}) {
  if (hit.type === 'move') { let dx = p[0] - s[0], dy = p[1] - s[1]; if (shift) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; if (hit.snap) { dx = Math.round(dx); dy = Math.round(dy); } return mul(T(dx, dy), B0); }
  if (hit.type === 'rotate') { const [cx, cy] = pt(B0, .5, .5); let a = Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(s[1] - cy, s[0] - cx); if (shift) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; return chain(T(cx, cy), Rot(a), T(-cx, -cy), B0); }
  const I = inv(B0), u0 = pt(I, ...s), u = pt(I, ...p), { hx, hy } = hit, ax = alt || uniform === 'center' ? .5 : 1 - hx, ay = alt || uniform === 'center' ? .5 : 1 - hy;
  let sx = hx === .5 ? 1 : (hx + u[0] - u0[0] - ax) / (hx - ax), sy = hy === .5 ? 1 : (hy + u[1] - u0[1] - ay) / (hy - ay);
  if ((shift || uniform) && hx !== .5 && hy !== .5) { const k = Math.max(Math.abs(sx), Math.abs(sy)); sx = k * Math.sign(sx || 1); sy = k * Math.sign(sy || 1); }
  else if (uniform) { const k = Math.abs(hx === .5 ? sy : sx); sx = sy = k; }
  const lim = (v, len) => Math.abs(v) * len < 1 ? Math.sign(v || 1) / Math.max(1, len) : v;
  sx = lim(sx, Math.hypot(B0[0], B0[1])); sy = lim(sy, Math.hypot(B0[2], B0[3]));
  const px = hx === .5 && !uniform ? 0 : ax, py = hy === .5 && !uniform ? 0 : ay;
  return chain(B0, T(px, py), Sc(sx, sy), T(-px, -py));
}
export function drawBox(g, B, V, color = '#4fb3ea', { handles = true } = {}) {
  const M = mul(V, B), c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(p => pt(M, ...p));
  g.save(); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.35)'; g.beginPath(); c.forEach(p => g.lineTo(...p)); g.closePath(); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = color; g.stroke();
  if (handles) for (const h of HANDLES) { const [x, y] = pt(M, ...h); g.fillStyle = '#fff'; g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath(); g.rect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9); g.fill(); g.stroke(); }
  g.restore();
}
/** Split a matrix into position, scale and rotation (ignores skew). */
export function decompose(m) { const r = Math.atan2(m[1], m[0]), sx = Math.hypot(m[0], m[1]) || 1e-6, sy = (m[0] * m[3] - m[1] * m[2]) / sx; return { x: m[4], y: m[5], sx, sy, r }; }
