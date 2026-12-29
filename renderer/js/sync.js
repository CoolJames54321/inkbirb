// Finds what changed between two versions of a project and applies those changes to another version.
// Lists of things with an id (or a frame number) are matched by it, so edits by different people combine.
// Changes: ['s', path, value] set, ['d', path] delete, ['i', path, after, value] insert into a list, ['o', path, keys] reorder a list.
export const LOCAL = new Set(['activeScene', 'activeMix', 'share']); // what each person has open is their own, and only the creator holds the share link
const BAD = new Set(['__proto__', 'constructor', 'prototype']), own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), isObj = v => v !== null && typeof v === 'object';
export const keyOf = o => !isObj(o) || Array.isArray(o) ? null : typeof o.id === 'string' ? '#' + o.id : typeof o.f === 'number' ? '@' + o.f : null;
/** Map of key -> element, or null when the list can't be matched by key. */
function keyed(a) { const m = new Map(); for (const x of a) { const k = keyOf(x); if (k === null || m.has(k)) return null; m.set(k, x); } return m; }
export function same(a, b) {
  if (a === b) return true; if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) return a !== a && b !== b; if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k in a) if (a[k] !== undefined && !same(a[k], b[k])) return false; for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false; return true;
}
export function diff(a, b, path = [], out = []) {
  if (a === b) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    const A = keyed(a), B = keyed(b); if (!A || !B) { if (!same(a, b)) out.push(['s', path, b]); return out; }
    for (const k of A.keys()) if (!B.has(k)) out.push(['d', [...path, k]]); const was = [...A.keys()].filter(k => B.has(k)), now = [...B.keys()].filter(k => A.has(k)), moved = was.some((k, i) => k !== now[i]); let prev = null;
    for (const [k, v] of B) { if (A.has(k)) diff(A.get(k), v, [...path, k], out); else out.push(['i', path, prev, v]); prev = k; } if (moved) out.push(['o', path, [...B.keys()]]); return out;
  }
  if (isObj(a) && isObj(b) && !Array.isArray(a) && !Array.isArray(b)) {
    const top = !path.length; for (const k in a) if (!(top && LOCAL.has(k)) && a[k] !== undefined && b[k] === undefined) out.push(['d', [...path, k]]);
    for (const k in b) if (!(top && LOCAL.has(k)) && b[k] !== undefined) { if (a[k] === undefined) out.push(['s', [...path, k], b[k]]); else diff(a[k], b[k], [...path, k], out); } return out;
  }
  if (!same(a, b)) out.push(['s', path, b]); return out;
}
/** Returns a new version with the changes made. Changes to things that no longer exist are skipped. */
export function apply(p, ops) { for (const op of ops) p = one(p, op); return p; }
function one(p, [t, path, x, v]) {
  if (!Array.isArray(path) || path.some(k => typeof k !== 'string' || BAD.has(k)) || (path.length && LOCAL.has(path[0]))) return p; if (!path.length) return p; // the project itself is never replaced
  const last = path.length - 1, walk = (node, i) => {
    if (!isObj(node)) return node; const k = path[i], arr = Array.isArray(node), at = arr ? node.findIndex(e => keyOf(e) === k) : 0; if (arr && at < 0) return node; if (!arr && !own(node, k) && !(i === last && t === 's')) return node;
    const cur = arr ? node[at] : node[k]; let next;
    if (i < last) next = walk(cur, i + 1); else if (t === 's') next = x; else if (t === 'd') { if (arr) return node.filter((_, j) => j !== at); const c = { ...node }; delete c[k]; return c; } else next = list(cur, t, x, v);
    if (next === cur) return node; if (arr) { const c = node.slice(); c[at] = next; return c; } return { ...node, [k]: next };
  }; return walk(p, 0);
}
function list(a, t, x, v) {
  if (!Array.isArray(a)) return a; if (t === 'i') { const k = keyOf(v); if (k === null) return a; const c = a.filter(e => keyOf(e) !== k), j = x === null ? -1 : c.findIndex(e => keyOf(e) === x); c.splice(x !== null && j < 0 ? c.length : j + 1, 0, v); return c; }
  if (t === 'o' && Array.isArray(x)) { const pos = new Map(x.map((k, i) => [k, i])), out = [], tail = new Map(); let prev = null; for (const e of a) { const k = keyOf(e); if (pos.has(k)) prev = k; else { if (!tail.has(prev)) tail.set(prev, []); tail.get(prev).push(e); } } const known = a.filter(e => pos.has(keyOf(e))).sort((m, n) => pos.get(keyOf(m)) - pos.get(keyOf(n))); out.push(...(tail.get(null) || [])); for (const e of known) out.push(e, ...(tail.get(keyOf(e)) || [])); return out; } // items the other person had not seen stay behind their neighbour
  return a;
}
/** Redo the change from `before` to `after` on top of a newer list. */
export const rebase = (before, after, now) => before === now ? after : apply({ x: now }, diff({ x: before }, { x: after })).x;
/** Remove things left pointing at something another person deleted. Returns the same object when nothing is wrong. */
export function tidy(p) {
  const it = p.lib.items, keep = (a, f) => a.every(f) ? a : a.filter(f), gone = new Set(Object.values(it).filter(i => (i.type === 'scene' && !p.scenes[i.id]) || (i.type === 'drawing' && !p.drawings[i.id])).map(i => i.id)), has = id => !!it[id] && !gone.has(id), set = (o, k, v) => o[k] === v ? o : { ...o, [k]: v }; let q = p;
  if (gone.size) q = { ...q, lib: { ...q.lib, items: Object.fromEntries(Object.entries(it).filter(([k]) => !gone.has(k))) } };
  let b = keep(p.board.items, i => i.type === 'arrow' || !i.asset || has(i.asset)); const ids = new Set(b.map(i => i.id)); b = keep(b, i => i.type !== 'arrow' || (ids.has(i.from) && ids.has(i.to))); q = set(q, 'board', set(q.board, 'items', b));
  const vt = new Set(p.video.tracks.map(t => t.id)); q = set(q, 'video', set(q.video, 'clips', keep(q.video.clips, c => vt.has(c.tr) && (!c.asset || has(c.asset)))));
  for (const m of Object.values(q.mixes)) { const T = new Set(m.tracks.map(t => t.id)), c = keep(m.clips, c => T.has(c.tr) && has(c.asset)); if (c !== m.clips) q = { ...q, mixes: { ...q.mixes, [m.id]: { ...m, clips: c } } }; }
  for (const s of Object.values(q.scenes)) { const l = keep(s.layers, l => !l.asset || has(l.asset)); if (l !== s.layers) q = { ...q, scenes: { ...q.scenes, [s.id]: { ...s, layers: l } } }; } return q;
}
