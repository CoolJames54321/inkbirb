// Storyboard arrows: the preview order they describe, the audio they connect, and paths that go around other items.
import { uid } from './util.js';
export const PIC = ['panel', 'image', 'scene', 'video'];
/** What an arrow means: 'order' between boards, 'audio' between a sound and a board, otherwise a plain 'link'. */
export function arrowKind(a, get) { const f = get(a.from)?.type, t = get(a.to)?.type, p = PIC.includes(f), q = PIC.includes(t); return p && q ? 'order' : (p && t === 'audio') || (q && f === 'audio') ? 'audio' : 'link'; }
const memo = new WeakMap(), reading = (a, b) => Math.round(a.y / 120) - Math.round(b.y / 120) || a.x - b.x;
/** list: boards in preview order. loose: boards no arrow leads to or from. */
export function flowOrder(board) {
  let r = memo.get(board.items); if (r) return r; const by = new Map(board.items.map(i => [i.id, i])), next = new Map(), prev = new Map(), get = id => by.get(id);
  for (const a of board.items) if (a.type === 'arrow' && arrowKind(a, get) === 'order' && !next.has(a.from) && !prev.has(a.to)) { next.set(a.from, a.to); prev.set(a.to, a.from); }
  const pics = board.items.filter(i => PIC.includes(i.type)), list = [], seen = new Set(), walk = id => { while (id && !seen.has(id)) { seen.add(id); list.push(by.get(id)); id = next.get(id); } };
  for (const s of pics.filter(i => next.has(i.id) && !prev.has(i.id)).sort(reading)) walk(s.id); for (const s of pics.filter(i => next.has(i.id) && !seen.has(i.id)).sort(reading)) walk(s.id);
  let loose = pics.filter(i => !seen.has(i.id)).sort(reading); if (!list.length) { list.push(...loose.filter(i => i.type === 'panel')); loose = loose.filter(i => i.type !== 'panel'); } // with no arrows yet, panels play in reading order
  r = { list, loose, next, prev, linked: next.size > 0 }; memo.set(board.items, r); return r;
}
/** Connect two boards in a draft. Each board has one next and one previous, so older arrows in the way are replaced. */
export function linkOrder(d, from, to, id = uid('b')) {
  const items = d.board.items, by = new Map(items.map(i => [i.id, i])), get = x => by.get(x), order = items.filter(a => a.type === 'arrow' && a.id !== id && arrowKind(a, get) === 'order'), next = new Map(order.filter(a => a.from !== from && a.to !== to).map(a => [a.from, a.to]));
  for (let x = to, n = 0; x && n < 1e4; x = next.get(x), n++) if (x === from) return 'loop'; const drop = new Set(order.filter(a => a.from === from || a.to === to).map(a => a.id));
  d.board.items = items.filter(i => !drop.has(i.id) && i.id !== id); d.board.items.push({ id, type: 'arrow', from, to }); return drop.size ? 'moved' : 'new';
}
/** Remove items, joining the boards on either side so the order stays connected. */
export function removeItems(d, ids) {
  const { next, prev } = flowOrder({ items: JSON.parse(JSON.stringify(d.board.items)) }), pairs = []; for (const id of ids) if (prev.has(id) && !ids.has(prev.get(id))) { let n = next.get(id); while (n && ids.has(n)) n = next.get(n); if (n) pairs.push([prev.get(id), n]); }
  d.board.items = d.board.items.filter(i => !ids.has(i.id) && !ids.has(i.from) && !ids.has(i.to)); for (const [a, b] of pairs) linkOrder(d, a, b);
}
/** Every sound that plays with a board. Sounds are items of their own, joined to the board by an arrow. */
export function boardAudio(p, it) {
  const get = id => p.board.items.find(i => i.id === id), out = [];
  for (const a of p.board.items) if (a.type === 'arrow' && (a.from === it.id || a.to === it.id)) { const o = get(a.from === it.id ? a.to : a.from); if (o?.type === 'audio') out.push({ id: a.id, asset: o.asset, at: a.at || 0, vol: a.vol ?? 1, stop: a.stop }); } return out;
}
export const SOUND = { w: 280, h: 46 };
/** An empty place for a w x h item next to box A: below it first, then above and to the sides. */
export function freeSpot(boxes, A, w, h) {
  const x = A.x + (A.w - w) / 2, gap = 44, clear = (px, py) => !boxes.some(b => px < b.x + b.w + 12 && px + w + 12 > b.x && py < b.y + b.h + 12 && py + h + 12 > b.y);
  for (let k = 0; k < 40; k++) { const d = k * (h + 14); for (const q of [[x, A.y + A.h + gap + d], [x, A.y - gap - h - d], [A.x - gap - w, A.y + d], [A.x + A.w + gap, A.y + d]]) if (clear(...q)) return q.map(Math.round); } return [x, A.y + A.h + gap].map(Math.round);
}
/** Put sounds next to a board in a draft, each with an arrow to it. boxOf gives the area an item covers. */
export function addSounds(d, board, sounds, boxOf) {
  const boxes = d.board.items.filter(i => i.type !== 'arrow' && i.type !== 'section').map(boxOf), A = boxOf(board), ids = []; for (const { asset, id: _id, ...o } of sounds) { const [x, y] = freeSpot(boxes, A, SOUND.w, SOUND.h), id = uid('b'); boxes.push({ x, y, ...SOUND }); d.board.items.push({ id, type: 'audio', asset, x, y, w: SOUND.w }, { id: uid('b'), type: 'arrow', from: id, to: board.id, ...o }); ids.push(id); } return ids;
}
/** Sounds used to be stored inside a board. Older projects get a sound item and an arrow for each. */
function splitSounds(p) {
  const high = i => { if (i.h) return i.h; if (i.type === 'audio') return SOUND.h; const o = i.type === 'panel' ? p.drawings[i.asset] : i.type === 'scene' ? { w: p.scenes[i.asset]?.ow, h: p.scenes[i.asset]?.oh } : i.ar ? { w: i.ar, h: 1 } : null; return o?.w ? i.w * o.h / o.w + 24 + (i.caption ? 40 : 0) : 160; }, box = i => ({ x: i.x, y: i.y, w: i.w, h: high(i) });
  for (const i of [...p.board.items]) { if (i.audio?.length) addSounds(p, i, i.audio, box); delete i.audio; } return p;
}
/** Projects saved before arrows set the order get arrows matching their old order. */
export function upgradeBoard(p) {
  splitSounds(p); if (p.board.flow) return p; p.board.flow = 1; const get = id => p.board.items.find(i => i.id === id), has = p.board.items.some(a => a.type === 'arrow' && arrowKind(a, get) === 'order');
  if (!has) { const l = p.board.items.filter(i => i.inReel).sort((a, b) => a.order - b.order); for (let i = 1; i < l.length; i++) p.board.items.push({ id: uid('b'), type: 'arrow', from: l[i - 1].id, to: l[i].id }); }
  for (const i of p.board.items) { delete i.inReel; delete i.order; } return p;
}

// ---------- routing
const PADDING = 16, mid = b => [b.x + b.w / 2, b.y + b.h / 2], grow = (b, m) => ({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m }), inside = (p, b) => p[0] > b.x && p[0] < b.x + b.w && p[1] > b.y && p[1] < b.y + b.h;
function crosses(p, q, b) { // does the segment pass through the inside of the box
  let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1], e = .5; for (const [d, a, z] of [[dx, b.x + e - p[0], b.x + b.w - e - p[0]], [dy, b.y + e - p[1], b.y + b.h - e - p[1]]]) { if (Math.abs(d) < 1e-9) { if (a >= 0 || z <= 0) return false; continue; } let u = a / d, v = z / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 >= t1) return false; } return true;
}
function shortest(a, b, boxes, avoid) {
  const pts = [a, b]; for (const o of boxes) { const g = grow(o, 1); for (const c of [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]]) if (!boxes.some(k => inside(c, k)) && !avoid.some(k => inside(c, k))) pts.push(c); }
  const n = pts.length, dist = new Array(n).fill(Infinity), from = new Array(n).fill(-1), done = new Array(n).fill(false); dist[0] = 0;
  for (; ;) { let u = -1; for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i; if (u < 0) return null; if (u === 1) break; done[u] = true; for (let v = 1; v < n; v++) { if (done[v]) continue; const L = dist[u] + Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]) + 24; if (L < dist[v] && !boxes.some(k => crosses(pts[u], pts[v], k))) { dist[v] = L; from[v] = u; } } }
  const path = []; for (let i = 1; i >= 0; i = from[i]) path.unshift(pts[i]); return path;
}
const leave = (box, p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], tx = dx > 0 ? (box.x + box.w - p[0]) / dx : dx < 0 ? (box.x - p[0]) / dx : Infinity, ty = dy > 0 ? (box.y + box.h - p[1]) / dy : dy < 0 ? (box.y - p[1]) / dy : Infinity, t = Math.min(tx, ty); return t < 1 ? [p[0] + dx * t, p[1] + dy * t] : p; };
/** Points from box A to box B that go around the obstacles. */
export function route(A, B, obstacles) {
  const a = mid(A), b = mid(B), obs = obstacles.map(o => grow(o, PADDING)).filter(o => !inside(a, o) && !inside(b, o)), use = []; let path = [a, b];
  for (let i = 0; i < 14; i++) { const hit = obs.filter(o => !use.includes(o) && path.some((p, k) => k && crosses(path[k - 1], p, o))); if (!hit.length) break; use.push(...hit); path = shortest(a, b, use, [A, B]) || shortest(a, b, use, []) || [a, b]; }
  while (path.length > 2 && inside(path[1], A)) path.splice(1, 1); while (path.length > 2 && inside(path[path.length - 2], B)) path.splice(path.length - 2, 1); const z = path.length - 1, s = leave(A, a, path[1]), e = leave(grow(B, 3), b, path[z - 1]); path[0] = s; path[z] = e; return path;
}
/** SVG path with rounded corners. */
export function pathD(p, r = 18) { let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`; for (let i = 1; i < p.length; i++) { const c = p[i], a = p[i - 1], b = p[i + 1]; if (!b) { d += ` L${c[0].toFixed(1)} ${c[1].toFixed(1)}`; break; } const la = Math.hypot(a[0] - c[0], a[1] - c[1]) || 1, lb = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1, k = Math.min(r, la / 2, lb / 2), u = [c[0] + (a[0] - c[0]) / la * k, c[1] + (a[1] - c[1]) / la * k], v = [c[0] + (b[0] - c[0]) / lb * k, c[1] + (b[1] - c[1]) / lb * k]; d += ` L${u[0].toFixed(1)} ${u[1].toFixed(1)} Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${v[0].toFixed(1)} ${v[1].toFixed(1)}`; } return d; }
