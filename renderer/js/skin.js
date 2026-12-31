// Bends a drawing as one piece of rubber. The drawing is covered with small squares; each part far from a joint stays stiff,
// and around the joints the squares turn and stretch as little as they can. Nothing is ever cut, so nothing can come apart.
const find = (u, i) => { while (u[i] !== i) i = u[i] = u[u[i]]; return i; };

/** Cover a shape with squares of h pixels. solid: which pixels are part of it, ink: pixels with any color. Two parts in one square that don't
    touch get a square each, so an arm next to a body can move away from it. */
export function cover({ w, h: H, solid, ink }, h) {
  const nx = Math.ceil(w / h), ny = Math.ceil(H / h), lab = new Int32Array(w * H), parts = [null], many = new Map(), stack = [], cellOf = (x, y) => Math.floor(y / h) * nx + Math.floor(x / h);
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const x0 = Math.ceil(cx * h), x1 = Math.min(w, Math.ceil((cx + 1) * h)), y0 = Math.ceil(cy * h), y1 = Math.min(H, Math.ceil((cy + 1) * h)); let n = 0, faint = false;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x; if (!solid[i]) { if (ink[i]) faint = true; continue; } if (lab[i]) continue; const id = parts.length; parts.push([cx, cy, true]); n++; lab[i] = id; stack.push(i); while (stack.length) { const j = stack.pop(), a = j % w, b = (j / w) | 0; for (let v = Math.max(y0, b - 1); v <= Math.min(y1 - 1, b + 1); v++) for (let u = Math.max(x0, a - 1); u <= Math.min(x1 - 1, a + 1); u++) { const k = v * w + u; if (solid[k] && !lab[k]) { lab[k] = id; stack.push(k); } } } }
    if (n > 1) many.set(cy * nx + cx, n); if (!n && faint) { const id = parts.length; parts.push([cx, cy, false]); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink[y * w + x]) lab[y * w + x] = id; }
  }
  // corners of squares that touch become one
  const uf = Int32Array.from({ length: parts.length * 4 }, (_, i) => i), join = (a, b) => { a = find(uf, a); b = find(uf, b); if (a !== b) uf[Math.max(a, b)] = Math.min(a, b); }, tied = new Uint8Array(parts.length), link = (p, q) => {
    const A = parts[p], B = parts[q]; for (const [s, o] of [[p, A], [q, B]]) if (!o[2]) { if (tied[s]) return; tied[s] = 1; } for (let c = 0; c < 4; c++) { const x = A[0] + (c & 1) - B[0], y = A[1] + (c >> 1) - B[1]; if (x >= 0 && x <= 1 && y >= 0 && y <= 1) join(p * 4 + c, q * 4 + y * 2 + x); }
  }, seen = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const p = lab[y * w + x]; if (!p) continue; for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) { const u = x + dx, v = y + dy; if (u < 0 || u >= w || v >= H) continue; const q = lab[v * w + u]; if (!q || q === p) continue; const key = Math.min(p, q) * parts.length + Math.max(p, q); if (seen.has(key) || cellOf(x, y) === cellOf(u, v)) continue; seen.add(key); link(p, q); } }
  // faint edge pixels in a shared square go with the nearest part
  for (const c of many.keys()) { const cx = c % nx, cy = (c / nx) | 0, x0 = Math.ceil(cx * h), x1 = Math.min(w, Math.ceil((cx + 1) * h)), y0 = Math.ceil(cy * h), y1 = Math.min(H, Math.ceil((cy + 1) * h)); for (let go = true; go;) { go = false; const add = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x; if (lab[i]) continue; const q = (x > x0 && lab[i - 1]) || (x < x1 - 1 && lab[i + 1]) || (y > y0 && lab[i - w]) || (y < y1 - 1 && lab[i + w]); if (q) add.push([i, q]); } for (const [i, q] of add) { lab[i] = q; go = true; } } }
  const at = new Map(), X = [], Y = [], cells = [], only = []; for (let p = 1; p < parts.length; p++) { const [cx, cy] = parts[p]; cells.push([0, 1, 2, 3].map(c => { const r = find(uf, p * 4 + c); let v = at.get(r); if (v === undefined) { at.set(r, v = X.length); X.push((cx + (c & 1)) * h); Y.push((cy + (c >> 1)) * h); } return v; })); only.push(many.has(cy * nx + cx) ? p : 0); }
  return { X, Y, cells, only, lab: parts.length < 65536 ? Uint16Array.from(lab) : lab, w };
}

/** Prepare a mesh for bending. hold[v]: how firmly corner v follows its bone, bone[v]: which bone, nb: how many bones. */
export function skin(mesh, hold, bone, nb) {
  const { X, Y, cells } = mesh, n = X.length, wide = Math.max(...X) - Math.min(...X) < Math.max(...Y) - Math.min(...Y), order = Array.from(X, (_, i) => i).sort(wide ? (a, b) => Y[a] - Y[b] || X[a] - X[b] : (a, b) => X[a] - X[b] || Y[a] - Y[b]), pos = new Int32Array(n); order.forEach((v, i) => { pos[v] = i; });
  const E = new Map(), put = (a, b, w) => { const i = Math.max(pos[a], pos[b]), j = Math.min(pos[a], pos[b]); if (i !== j) E.set(i * n + j, (E.get(i * n + j) || 0) + w); }; for (const [a, b, c, d] of cells) { put(a, b, .5); put(c, d, .5); put(a, c, .5); put(b, d, .5); put(a, d, .5); put(b, c, .5); }
  const m = E.size, I = new Int32Array(m), J = new Int32Array(m), K = new Float64Array(m), dx = new Float64Array(m), dy = new Float64Array(m), diag = new Float64Array(n), first = Int32Array.from({ length: n }, (_, i) => i), c = new Float64Array(n); let e = 0; for (const [key, w] of E) { const i = Math.floor(key / n), j = key % n; I[e] = i; J[e] = j; K[e] = w; dx[e] = X[order[i]] - X[order[j]]; dy[e] = Y[order[i]] - Y[order[j]]; diag[i] += w; diag[j] += w; if (j < first[i]) first[i] = j; e++; }
  { const uf = Int32Array.from({ length: n }, (_, i) => i); for (let k = 0; k < m; k++) uf[find(uf, I[k])] = find(uf, J[k]); const held = new Float64Array(n); for (let i = 0; i < n; i++) held[find(uf, i)] += hold[order[i]]; for (let i = 0; i < n; i++) c[i] = held[find(uf, i)] > .5 ? hold[order[i]] * 4 : 1; } // a loose bit that no bone holds firmly just rides along
  // factor the system once; each pose then only needs quick substitutions
  const start = new Int32Array(n + 1); for (let i = 0; i < n; i++) start[i + 1] = start[i] + i - first[i] + 1; const L = new Float64Array(start[n]), at = (i, j) => start[i] + j - first[i]; for (let k = 0; k < m; k++) L[at(I[k], J[k])] -= K[k]; for (let i = 0; i < n; i++) L[at(i, i)] += diag[i] + c[i];
  for (let i = 0; i < n; i++) { const si = start[i] - first[i]; for (let j = first[i]; j < i; j++) { const sj = start[j] - first[j]; let s = L[si + j]; for (let k = Math.max(first[i], first[j]); k < j; k++) s -= L[si + k] * L[sj + k]; L[si + j] = s / L[sj + j]; } let s = L[si + i]; for (let k = first[i]; k < i; k++) s -= L[si + k] * L[si + k]; L[si + i] = Math.sqrt(Math.max(s, 1e-9)); }
  const solve = b => { for (let i = 0; i < n; i++) { const s = start[i] - first[i]; let v = b[i]; for (let k = first[i]; k < i; k++) v -= L[s + k] * b[k]; b[i] = v / L[s + i]; } for (let i = n - 1; i >= 0; i--) { const s = start[i] - first[i], v = b[i] /= L[s + i]; for (let k = first[i]; k < i; k++) b[k] -= L[s + k] * v; } return b; };
  const share = []; for (let k = 0; k < nb; k++) { const b = new Float64Array(n); let any = false; for (let i = 0; i < n; i++) if (bone[order[i]] === k && c[i]) { b[i] = c[i]; any = true; } share.push(any ? solve(b) : null); } // how much each corner turns with each bone
  return { n, m, I, J, K, dx, dy, c, order, bone, share, solve };
}
/** Where every corner goes. turn[k]: angle of bone k, size[k]: its stretch as [a, b, d], goal(k, v): where bone k puts corner v. */
export function bendSkin(s, turn, size, goal, rounds = 4) {
  const { n, m, I, J, K, dx, dy, c, order, bone, share, solve } = s, C = new Float64Array(n), S = new Float64Array(n), a = new Float64Array(n), b = new Float64Array(n), d = new Float64Array(n), gx = new Float64Array(n), gy = new Float64Array(n);
  for (let i = 0; i < n; i++) { let t = 0, sum = 0; for (let k = 0; k < share.length; k++) { const w = share[k]?.[i]; if (!w) continue; sum += w; t += w * turn[k]; a[i] += w * size[k][0]; b[i] += w * size[k][1]; d[i] += w * size[k][2]; } t /= sum || 1; a[i] /= sum || 1; b[i] /= sum || 1; d[i] /= sum || 1; C[i] = Math.cos(t); S[i] = Math.sin(t); if (c[i]) { const p = goal(bone[order[i]], order[i]); gx[i] = p[0] * c[i]; gy[i] = p[1] * c[i]; } }
  let x, y; for (let r = 0; r <= rounds; r++) {
    if (r) { const p = new Float64Array(n), q = new Float64Array(n); for (let k = 0; k < m; k++) { const i = I[k], j = J[k], w = K[k], ex = x[i] - x[j], ey = y[i] - y[j]; for (const v of [i, j]) { const u = a[v] * dx[k] + b[v] * dy[k], z = b[v] * dx[k] + d[v] * dy[k]; p[v] += w * (u * ex + z * ey); q[v] += w * (u * ey - z * ex); } } for (let i = 0; i < n; i++) { const l = Math.hypot(p[i], q[i]); if (l > 1e-9) { C[i] = p[i] / l; S[i] = q[i] / l; } } }
    x = gx.slice(); y = gy.slice(); for (let k = 0; k < m; k++) { const i = I[k], j = J[k], w = K[k] / 2; let ex = 0, ey = 0; for (let v = i, z = 0; z < 2; v = j, z++) { const u = a[v] * dx[k] + b[v] * dy[k], h = b[v] * dx[k] + d[v] * dy[k]; ex += C[v] * u - S[v] * h; ey += S[v] * u + C[v] * h; } x[i] += w * ex; y[i] += w * ey; x[j] -= w * ex; y[j] -= w * ey; } solve(x); solve(y);
  }
  const out = new Float64Array(n * 2); for (let i = 0; i < n; i++) { out[order[i] * 2] = x[i]; out[order[i] * 2 + 1] = y[i]; } return out;
}
