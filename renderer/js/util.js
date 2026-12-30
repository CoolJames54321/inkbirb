export const uid = (p = '') => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 8);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, n = 2) => { const k = 10 ** n; return Math.round(v * k) / k; };
export const DEG = Math.PI / 180;

// 2D matrices in canvas order [a,b,c,d,e,f]
export const ID = [1, 0, 0, 1, 0, 0];
export const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const chain = (...ms) => ms.reduce(mul);
export const inv = m => { const d = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const T = (x, y) => [1, 0, 0, 1, x, y];
export const Sc = (x, y = x) => [x, 0, 0, y, 0, 0];
export const Rot = r => { const c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
export const isId = m => m[0] === 1 && !m[1] && !m[2] && m[3] === 1 && !m[4] && !m[5];
export const rectOf = (m, x, y, w, h) => {
  const p = [pt(m, x, y), pt(m, x + w, y), pt(m, x, y + h), pt(m, x + w, y + h)];
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
};
export const union = (a, b) => !a ? b : !b ? a : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) };

const bez = (x1, y1, x2, y2) => t => {
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 20; i++) { const x = 3 * u * (1 - u) ** 2 * x1 + 3 * u * u * (1 - u) * x2 + u ** 3; if (Math.abs(x - t) < 1e-4) break; if (x < t) lo = u; else hi = u; u = (lo + hi) / 2; }
  return 3 * u * (1 - u) ** 2 * y1 + 3 * u * u * (1 - u) * y2 + u ** 3;
};
const bounce = t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; };
export const EASES = {
  linear: ['Linear', t => t], hold: ['Hold', t => t >= 1 ? 1 : 0],
  easeIn: ['Ease in', bez(.42, 0, 1, 1)], easeOut: ['Ease out', bez(0, 0, .58, 1)], easeInOut: ['Ease in and out', bez(.42, 0, .58, 1)],
  strongIn: ['Strong in', t => t ** 4], strongOut: ['Strong out', t => 1 - (1 - t) ** 4], strongInOut: ['Strong in and out', t => t < .5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2],
  anticipate: ['Anticipate', bez(.36, 0, .66, -.56)], overshoot: ['Overshoot', bez(.34, 1.56, .64, 1)],
  bounce: ['Bounce', bounce], elastic: ['Elastic', t => t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - .75) * 2 * Math.PI / 3) + 1],
  custom: ['Custom curve', t => t]
};
const bezCache = new Map();
export function ease(e, t, cv) {
  if (e === 'custom' && Array.isArray(cv?.[0])) return curveAt(cv, t);
  if (e === 'custom' && cv) { const k = cv.join(); if (!bezCache.has(k)) bezCache.set(k, bez(...cv)); return bezCache.get(k)(t); }
  return (EASES[e] || EASES.linear)[1](t);
}
/** Height of a curve drawn through points [[x, y, corner]]. It never overshoots a point, so the shape is what was drawn. */
const slopes = new WeakMap();
export function curveAt(p, t) {
  const n = p.length - 1; if (n < 1) return t; if (t <= 0) return p[0][1]; if (t >= 1) return p[n][1]; let S = slopes.get(p);
  if (!S) { const d = [], m = []; for (let i = 0; i < n; i++) d[i] = (p[i + 1][1] - p[i][1]) / Math.max(1e-4, p[i + 1][0] - p[i][0]); for (let i = 0; i <= n; i++) { if (!i || i === n) { const a = d[i ? n - 1 : 0], b = d[i ? n - 2 : 1], h0 = i ? p[n][0] - p[n - 1][0] : p[1][0] - p[0][0], h1 = n > 1 ? (i ? p[n - 1][0] - p[n - 2][0] : p[2][0] - p[1][0]) : 0; let v = n > 1 ? ((2 * h0 + h1) * a - h0 * b) / Math.max(1e-4, h0 + h1) : a; if (v * a <= 0) v = 0; else if (Math.abs(v) > 3 * Math.abs(a)) v = 3 * a; m[i] = [v, v]; } else if (p[i][2]) m[i] = [d[i - 1], d[i]]; else { const a = d[i - 1], b = d[i], v = a * b <= 0 ? 0 : 2 * a * b / (a + b); m[i] = [v, v]; } } slopes.set(p, S = m); }
  let i = 0; while (i < n - 1 && p[i + 1][0] <= t) i++; const [x0, y0] = p[i], [x1, y1] = p[i + 1], w = Math.max(1e-4, x1 - x0), u = (t - x0) / w, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * w * S[i][1] + (3 * u2 - 2 * u3) * y1 + (u3 - u2) * w * S[i + 1][0];
}
/** Points that draw nearly the same curve as a built-in easing, so any of them can be edited. */
export function easePoints(e, cv) {
  if (e === 'custom' && Array.isArray(cv?.[0])) return cv; if (e === 'linear' || e === 'hold' || !e) return [[0, 0], [1, 1]]; const F = t => ease(e, t, cv), sharp = e === 'bounce'; let p = [[0, 0], [1, 1]];
  if (sharp) p = [[0, 0], [1 / 2.75, 1, 1], [1.5 / 2.75, .75], [2 / 2.75, 1, 1], [2.25 / 2.75, .9375], [2.5 / 2.75, 1, 1], [1, 1]]; while (p.length < (e === 'elastic' ? 14 : 12)) { let worst = .012, at = 0; const q = p; for (let i = 1; i < 200; i++) { const x = i / 200, d = Math.abs(curveAt(q, x) - F(x)); if (d > worst && !q.some(z => Math.abs(z[0] - x) < .02)) { worst = d; at = x; } } if (!at) break; p = [...p, [at, F(at)]].sort((a, b) => a[0] - b[0]); } return p.map(([x, y, c]) => c ? [round(x, 3), round(y, 3), 1] : [round(x, 3), round(y, 3)]);
}
// keys: sorted [{t, v, e, cv}] where e is the easing used when leaving that key
export function keyVal(keys, t) {
  if (t <= keys[0].t) return keys[0].v;
  const n = keys.length;
  if (t >= keys[n - 1].t) return keys[n - 1].v;
  let i = 0; while (i < n - 2 && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1];
  return lerp(a.v, b.v, ease(a.e, (t - a.t) / (b.t - a.t), a.cv));
}
export function rand(seed) { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

export const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
export const fmtTime = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
export const timecode = (f, fps) => { const r = Math.round(fps), s = Math.floor(f / r); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(Math.floor(f % r)).padStart(2, '0')}`; };

export const hex2rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const rgb2hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, mx ? d / mx : 0, mx];
}
export function hsv2rgb(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)]; }
