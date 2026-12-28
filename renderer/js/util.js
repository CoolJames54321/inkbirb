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
  if (e === 'custom' && cv) { const k = cv.join(); if (!bezCache.has(k)) bezCache.set(k, bez(...cv)); return bezCache.get(k)(t); }
  return (EASES[e] || EASES.linear)[1](t);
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
