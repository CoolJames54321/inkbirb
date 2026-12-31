// Bending a chain of joints so that its last point reaches a target. No other parts of the app are needed here.
import { clamp } from './util.js';
/** The angle to, plus or minus full turns, that is closest to r. */
export const near = (r, to) => r + Math.round((to - r) / (2 * Math.PI)) * 2 * Math.PI;
export const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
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
