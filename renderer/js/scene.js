import { S, commit, uniqueName, sceneNames, addItem } from './store.js';
import { uid, mul, chain, T, Rot, Sc, lerp, ease, mkCanvas, clamp } from './util.js';
import { cell, tinted, crispCell, enlarged } from './raster.js';
import { rigged, mixPose } from './bones.js';
import { videoFrame, ensureFrames } from './media.js';
import { decompose } from './transform.js';

export const BLENDS = { 'source-over': 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'hard-light': 'Hard light', 'soft-light': 'Soft light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity', lighter: 'Add' };
export const LAYER_COLORS = ['#6fa8c9', '#d9695b', '#d6a13f', '#7fae5e', '#a180c4', '#cf7fa6', '#8f9499'];
export const TF = { x: 0, y: 0, sx: 1, sy: 1, r: 0, o: 1 };
export const newLayer = (name, o = {}) => ({ id: uid('l'), name, type: 'draw', op: 1, blend: 'source-over', vis: true, lock: false, onion: true, auto: true, clip: false, parallax: 1, color: LAYER_COLORS[0], tf: { ...TF }, keys: [], cells: [], ...o });
export const BUILTIN_PRESETS = [
  { id: 'basic', name: 'Basic', layers: [{ name: 'Lines', color: '#6fa8c9' }, { name: 'Color', color: '#d6a13f' }, { name: 'Background', color: '#7fae5e', auto: false, onion: false }] },
  { id: 'character', name: 'Full character', layers: [{ name: 'Effects', color: '#cf7fa6' }, { name: 'Lines', color: '#6fa8c9' }, { name: 'Shadows', color: '#a180c4', blend: 'multiply', op: .5 }, { name: 'Color', color: '#d6a13f' }, { name: 'Rough', color: '#d9695b', op: .4 }, { name: 'Background', color: '#7fae5e', auto: false, onion: false }] },
  { id: 'single', name: 'Single layer', layers: [{ name: 'Layer 1' }] }
];
export const presets = () => [...BUILTIN_PRESETS, ...(S.settings.presets || [])];
export const defaultPreset = () => presets().find(p => p.id === S.settings.defaultPreset) || BUILTIN_PRESETS[0];
const PROPS = ['name', 'op', 'blend', 'vis', 'lock', 'onion', 'auto', 'clip', 'parallax', 'color'];
export const presetLayers = p => p.layers.map(l => newLayer(l.name, l));
export const toPreset = (name, scene) => ({ id: uid('p'), name, layers: scene.layers.filter(l => l.type === 'draw').map(l => Object.fromEntries(PROPS.map(k => [k, l[k]]))) });
export function createScene(o = {}) {
  const id = uid('s'), d = S.settings.sceneDefaults || {};
  const sc = { id, name: uniqueName(o.name || 'Scene 1', sceneNames()), w: d.w || 1920, h: d.h || 1080, ow: d.ow || d.w || 1920, oh: d.oh || d.h || 1080, fps: d.fps || 12, len: d.len || 24, bg: '#ffffff', layers: presetLayers(o.preset || defaultPreset()), cam: { on: false, keys: [] }, ...o.props };
  commit('New scene', p => { p.scenes[id] = sc; addItem(p, { id, type: 'scene' }); p.activeScene = id; });
  return id;
}
export const cellIdx = (l, f) => { let r = -1; for (let i = 0; i < l.cells.length && l.cells[i].f <= f; i++) r = i; return r; };
export const cellAt = (l, f) => l.cells[cellIdx(l, f)] || null;
const wrap = r => r - Math.round(r / (2 * Math.PI)) * 2 * Math.PI;
/** Values between keyframes. With short, turning takes the shortest way round unless the next key is marked as a full turn. */
const mix = (keys, f, ks, short) => {
  if (f <= keys[0].f) return keys[0]; const n = keys.length; if (f >= keys[n - 1].f) return keys[n - 1];
  let i = 0; while (i < n - 2 && keys[i + 1].f <= f) i++; const a = keys[i], b = keys[i + 1], t = ease(a.e, (f - a.f) / (b.f - a.f), a.cv), o = {}; for (const k of ks) o[k] = lerp(a[k], k === 'r' && short && !b.turn ? a.r + wrap(b.r - a.r) : b[k], t); if (a.b || b.b) o.b = mixPose(a.b, b.b, t); return o;
};
export const layerTf = (l, f) => l.keys?.length ? mix(l.keys, f, Object.keys(TF), l.type === 'smart') : l.tf || TF;
export const tfMat = (tf, w, h) => chain(T(w / 2 + tf.x, h / 2 + tf.y), Rot(tf.r), Sc(tf.sx, tf.sy), T(-w / 2, -h / 2));
export const layerById = (s, id) => id ? s.layers.find(l => l.id === id) || null : null;
/** A layer's own movement, around its anchor (the middle of the canvas unless it has one). */
export const ownMat = (l, f, s) => tfMat(layerTf(l, f), (l.ax ?? s.w / 2) * 2, (l.ay ?? s.h / 2) * 2);
/** Layer to canvas, including every parent it is attached to. */
export function layerMat(l, f, s) { let m = ownMat(l, f, s), p = layerById(s, l.parent), n = 0; while (p && n++ < 64) { m = mul(ownMat(p, f, s), m); p = layerById(s, p.parent); } return m; }
export const shown = (s, l) => l.vis && (layerById(s, l.folder)?.vis ?? true), isLocked = (s, l) => !!(l.lock || layerById(s, l.folder)?.lock);
/** The drawing a smart object shows at frame f, or null when it shows none. */
export const smartDraw = (l, f) => { const c = cellAt(l, f); return c ? l.draws.find(d => d.id === c.d) || l.draws[0] || null : null; };
export function matToTf(m, w, h) { const d = decompose(chain(T(-w / 2, -h / 2), m, T(w / 2, h / 2))); return { x: d.x, y: d.y, sx: d.sx, sy: d.sy, r: d.r }; }
export const camDefault = s => ({ x: s.w / 2, y: s.h / 2, zoom: 1, r: 0 });
export const camAt = (s, f) => s.cam.on && s.cam.keys.length ? mix(s.cam.keys, f, ['x', 'y', 'zoom', 'r']) : camDefault(s);
export const camMat = (s, c) => chain(T(s.ow / 2, s.oh / 2), Sc(c.zoom), Rot(-c.r), T(-c.x, -c.y));
export const camBox = (s, c) => chain(T(c.x, c.y), Rot(c.r), Sc(s.ow / c.zoom, s.oh / c.zoom), T(-.5, -.5));
export const videoSpan = (l, fps) => { const d = (l.out - l.in) / l.speed; return Math.max(1, Math.round(d * fps)); };
/** Source frame number a video layer shows at scene frame f, or -1 when nothing shows. */
export function videoIndex(l, it, fps, f) {
  let t = (f - l.start) / fps; if (t < 0) return -1; const d = (l.out - l.in) / l.speed; if (t >= d - 1e-6) { if (l.loop) t %= d; else if (l.hold) t = d - 1e-4; else return -1; }
  let s = t * l.speed; s = Math.floor(s * l.fps + 1e-6) / l.fps; if (l.reverse) s = Math.max(0, l.out - l.in - s - 1 / it.fps);
  return Math.floor((l.in + s) * it.fps + 1e-4);
}
export function fitMat(cw, ch, w, h, mode = 'contain') { const k = mode === 'none' ? 1 : mode === 'cover' ? Math.max(w / cw, h / ch) : Math.min(w / cw, h / ch); return [k, 0, 0, k, (w - cw * k) / 2, (h - ch * k) / 2]; }
/** Drawable content of a layer at frame f: {c,x,y,w,h,m?} */
export function layerContent(s, l, f, playing) {
  if (l.type === 'draw') { const c = cellAt(l, f); return c && c.objs ? cell(c.objs, s.w, s.h) : null; }
  if (l.type === 'smart') { const d = smartDraw(l, f); return d ? rigged(l, d.objs, f, x => layerTf(l, x), s.w, s.h) || cell(d.objs, s.w, s.h) : null; }
  if (l.type === 'video') {
    const it = S.p.lib.items[l.asset]; if (!it) return null; const i = videoIndex(l, it, s.fps, f); if (i < 0) return null;
    const b = videoFrame(l.asset, i, playing ? 8 : 0); if (!b) return null;
    return { c: b, x: 0, y: 0, w: it.w, h: it.h, m: fitMat(it.w, it.h, s.w, s.h, l.fit) };
  }
  return null;
}
const temps = [];
function temp(i, w, h) { let c = temps[i]; if (!c) c = temps[i] = mkCanvas(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h); return g; }

/** Path of a w x h page seen through m, on whole pixels when it is upright so its edges are not blended. */
export function pagePath(g, m, w, h) { g.beginPath(); if (Math.abs(m[1]) + Math.abs(m[2]) > 1e-6) { g.setTransform(...m); g.rect(0, 0, w, h); return; } const x = Math.round(m[4]), y = Math.round(m[5]); g.setTransform(1, 0, 0, 1, 0, 0); g.rect(x, y, Math.round(m[4] + m[0] * w) - x, Math.round(m[5] + m[3] * h) - y); }
/** Draw a whole scene. `base` maps canvas (or camera output, when cam is true) to ctx pixels. */
export function renderScene(ctx, s, f, { base, cam = false, override = null, onion = null, playing = false, smooth = true, bg = true, crisp = false, only = null } = {}) {
  const C = camAt(s, f);
  const matFor = l => {
    let b = base;
    if (cam) b = mul(base, camMat(s, C));
    if (cam && l.parallax !== undefined && l.parallax !== 1) { const p = l.parallax; b = mul(base, camMat(s, { x: lerp(s.w / 2, C.x, p), y: lerp(s.h / 2, C.y, p), zoom: 1 + (C.zoom - 1) * p, r: C.r * p })); }
    return b;
  };
  ctx.save(); ctx.imageSmoothingQuality = 'medium';
  if (cam && crisp) { pagePath(ctx, base, s.ow, s.oh); ctx.clip(); if (bg && s.bg) { ctx.fillStyle = s.bg; ctx.fill(); } }
  else if (cam) { ctx.setTransform(...base); ctx.beginPath(); ctx.rect(0, 0, s.ow, s.oh); ctx.clip(); if (bg && s.bg) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, s.ow, s.oh); } }
  else if (bg && s.bg) { ctx.setTransform(...base); ctx.fillStyle = s.bg; ctx.fillRect(0, 0, s.w, s.h); }
  const put = (g, l, ff, r, alpha, blend = 'source-over') => {
    const a = alpha * (layerTf(l, ff).o ?? 1); if (a <= 0) return;
    let M = mul(mul(matFor(l), layerMat(l, ff, s)), r.m || [1, 0, 0, 1, 0, 0]); g.imageSmoothingEnabled = smooth || l.type === 'video';
    if (crisp) { const q = r.warp ? r.warp(M, g.canvas.width, g.canvas.height) : r.objs && crispCell(r.objs, M, g.canvas.width, g.canvas.height, playing); if (q) { r = q; M = [1, 0, 0, 1, 0, 0]; } else if (q === null) return; g.imageSmoothingEnabled = !r.objs && !enlarged(M); }
    g.setTransform(...M); g.globalAlpha = a; g.globalCompositeOperation = blend; g.drawImage(r.c, r.x, r.y, r.w, r.h); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  };
  const content = l => override?.get(l.id) || layerContent(s, l, f, playing); // override: layer id -> what to show instead

  for (let i = s.layers.length - 1; i >= 0; i--) {
    const l = s.layers[i]; if (only ? l.id !== only : !shown(s, l) || l.type === 'audio' || l.type === 'folder') continue;
    if (onion && l.type === 'draw' && l.onion && (onion.all || onion.active === l.id)) for (const o of onionCells(l, f, onion, s.len)) { const r = cell(o.objs, s.w, s.h); if (r) put(ctx, l, o.f, { ...r, c: onion.tint ? tinted(r, o.color) : r.c }, o.a); }
    if (onion?.smart?.has(l.id) && l.onion) for (const o of poseOnion(s, l, f, onion)) { const r = layerContent(s, l, o.f); if (r) put(ctx, l, o.f, { ...r, c: onion.tint ? tinted(r, o.color) : r.c }, o.a); }
    const r = content(l); if (!r) continue;
    if (l.clip) {
      let j = i + 1; while (j < s.layers.length && (s.layers[j].clip || ['audio', 'folder'].includes(s.layers[j].type))) j++;
      const under = s.layers[j]; if (under) {
        const ur = shown(s, under) ? content(under) : null; if (!ur) continue; const W = ctx.canvas.width, H = ctx.canvas.height;
        const g = temp(0, W, H); put(g, l, f, r, 1); const g2 = temp(1, W, H); put(g2, under, f, ur, 1); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(g2.canvas, 0, 0); g.globalCompositeOperation = 'source-over';
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = l.op; ctx.globalCompositeOperation = l.blend; ctx.drawImage(g.canvas, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; continue;
      }
    }
    put(ctx, l, f, r, l.op, l.blend);
  }
  ctx.restore();
}
/** Neighboring poses of a smart object, counting keyframes of anything it is attached to. */
export function poseOnion(s, l, f, o) {
  const fs = new Set(l.cells.map(c => c.f)); for (let p = l, n = 0; p && n++ < 64; p = layerById(s, p.parent)) for (const k of p.keys) fs.add(k.f); const a = [...fs].sort((x, y) => x - y), out = [], push = (g, k, n, color) => { if (g !== undefined && g >= 0 && g < s.len && g !== f) out.push({ f: g, k, color, a: o.op * (1 - (k - 1) / n * .75) }); };
  const back = o.by === 'frames' ? Array.from({ length: o.before }, (_, i) => f - i - 1) : a.filter(x => x < f).reverse(), next = o.by === 'frames' ? Array.from({ length: o.after }, (_, i) => f + i + 1) : a.filter(x => x > f); for (let k = 1; k <= o.before; k++) push(back[k - 1], k, o.before, o.c1); for (let k = 1; k <= o.after; k++) push(next[k - 1], k, o.after, o.c2); return out.sort((x, y) => y.k - x.k);
}
/** Neighboring drawings shown as onion skins, farthest first. */
export function onionCells(l, f, o, len) {
  const out = [], cur = cellIdx(l, f), n = l.cells;
  const push = (c, k, count, color, base) => { if (c && c.objs && c.objs.length) out.push({ objs: c.objs, f: clamp(c.f, 0, len - 1), a: base * (1 - (k - 1) / count * .75), color, k }); };
  if (o.by === 'frames') {
    const seen = new Set([cur]);
    for (let k = 1; k <= o.before; k++) { const i = cellIdx(l, f - k); if (f - k >= 0 && i >= 0 && !seen.has(i)) { seen.add(i); push(n[i], k, o.before, o.c1, o.op); } }
    for (let k = 1; k <= o.after; k++) { const i = cellIdx(l, f + k); if (i >= 0 && !seen.has(i)) { seen.add(i); push(n[i], k, o.after, o.c2, o.op); } }
  } else {
    for (let k = 1; k <= o.before; k++) push(n[cur - k], k, o.before, o.c1, o.op);
    for (let k = 1; k <= o.after; k++) push(n[cur + k], k, o.after, o.c2, o.op);
  }
  return out.sort((a, b) => b.k - a.k);
}
export const warmFrames = s => { for (const l of s.layers) if (l.type === 'video') ensureFrames(l.asset); };
export const sceneAudio = s => s.layers.filter(l => l.type === 'audio' && shown(s, l)).map(l => ({ asset: l.asset, at: l.start / s.fps, off: l.in, dur: l.out - l.in, rate: 1, gain: () => l.vol ?? 1 }))
  .concat(s.layers.filter(l => l.type === 'video' && shown(s, l) && l.sound && S.p.lib.items[l.asset]?.audio && !l.reverse).map(l => ({ asset: l.asset, at: l.start / s.fps, off: l.in, dur: (l.out - l.in) / l.speed, rate: l.speed, gain: () => l.vol ?? 1 })));
