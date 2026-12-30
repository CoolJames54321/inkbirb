// Video timeline rendering and audio. The storyboard preview is converted to the same
// structure, so preview, playback and export all share this code.
import { S } from './store.js';
import { mul, chain, T, Rot, Sc, DEG, keyVal, clamp, mkCanvas, rand, uid, hex2rgb } from './util.js';
import { renderScene, sceneAudio, camAt, pagePath } from './scene.js';
import { cell, crispCell, enlarged } from './raster.js';
import { flowOrder, boardAudio } from './flow.js';
import { image, videoAt, audioBuffer, actx, pauseVideos, settle } from './media.js';

// id: [label, group, default, min, max, step, unit]
export const PROPS = {
  x: ['X', 'Transform', 0, -4000, 4000, 1, 'px'], y: ['Y', 'Transform', 0, -4000, 4000, 1, 'px'], scale: ['Scale', 'Transform', 100, 0, 800, 1, '%'], sx: ['Width', 'Transform', 100, -400, 400, 1, '%'], sy: ['Height', 'Transform', 100, -400, 400, 1, '%'], rot: ['Rotation', 'Transform', 0, -720, 720, 1, '°'], op: ['Opacity', 'Transform', 100, 0, 100, 1, '%'],
  cl: ['Crop left', 'Crop', 0, 0, 100, 1, '%'], cr: ['Crop right', 'Crop', 0, 0, 100, 1, '%'], ct: ['Crop top', 'Crop', 0, 0, 100, 1, '%'], cb: ['Crop bottom', 'Crop', 0, 0, 100, 1, '%'],
  bright: ['Brightness', 'Color', 100, 0, 300, 1, '%'], contrast: ['Contrast', 'Color', 100, 0, 300, 1, '%'], sat: ['Saturation', 'Color', 100, 0, 300, 1, '%'], hue: ['Hue shift', 'Color', 0, -180, 180, 1, '°'], gray: ['Grayscale', 'Color', 0, 0, 100, 1, '%'], sepia: ['Sepia', 'Color', 0, 0, 100, 1, '%'], invert: ['Invert', 'Color', 0, 0, 100, 1, '%'], tint: ['Tint amount', 'Color', 0, 0, 100, 1, '%'],
  blur: ['Blur', 'Effects', 0, 0, 100, .5, 'px'], glow: ['Glow', 'Effects', 0, 0, 100, 1, ''], shadow: ['Drop shadow', 'Effects', 0, 0, 100, 1, 'px'], pixel: ['Pixelate', 'Effects', 0, 0, 100, 1, 'px'], shake: ['Shake', 'Effects', 0, 0, 200, 1, 'px'], wobble: ['Rotate shake', 'Effects', 0, 0, 45, .5, '°'], vig: ['Vignette', 'Effects', 0, 0, 100, 1, '%'], chroma: ['Remove color', 'Effects', 0, 0, 100, 1, '%'],
  vol: ['Volume', 'Audio', 100, 0, 200, 1, '%'], pan: ['Pan', 'Audio', 0, -100, 100, 1, '']
};
export const TRANSITIONS = { none: 'None', fade: 'Fade', wipeL: 'Wipe left', wipeR: 'Wipe right', wipeU: 'Wipe up', wipeD: 'Wipe down', slideL: 'Slide from right', slideR: 'Slide from left', slideU: 'Slide from bottom', slideD: 'Slide from top', iris: 'Circle', zoom: 'Zoom', spin: 'Spin', blur: 'Blur', pop: 'Pop' };
export const prop = (c, id, t) => { const k = c.keys?.[id]; return k && k.length ? keyVal(k, t) : c.props?.[id] ?? PROPS[id][2]; };
export const seqLen = q => q.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
export const TEXT = { text: 'Text', font: 'Segoe UI', size: 120, color: '#ffffff', bold: true, italic: false, align: 'center', stroke: 0, strokeColor: '#000000', bg: null, lh: 1.15, sp: 0, reveal: 'none', width: 0 };
export const hasAudio = c => { const it = S.p.lib.items[c.asset]; return c.kind === 'audio' || (c.kind === 'video' && !!it?.audio) || (c.kind === 'scene' && !!S.p.scenes[c.asset]?.layers.some(l => l.type === 'audio' || (l.type === 'video' && l.sound))); };

const pool = []; let used = 0;
function temp(w, h) { w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h)); let c = pool[used]; if (!c) c = pool[used] = mkCanvas(w, h); used++; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.imageSmoothingEnabled = true; g.clearRect(0, 0, w, h); return g; }
const meas = mkCanvas(1, 1).getContext('2d');
const fontOf = t => `${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} ${t.size}px "${t.font}", "Segoe UI", sans-serif`;
export function textLayout(t) {
  meas.font = fontOf(t); meas.letterSpacing = (t.sp || 0) + 'px'; const lines = [];
  for (const raw of String(t.text).split('\n')) { if (!t.width) { lines.push(raw); continue; } let cur = ''; for (const w of raw.split(' ')) { const n = cur ? cur + ' ' + w : w; if (cur && meas.measureText(n).width > t.width) { lines.push(cur); cur = w; } else cur = n; } lines.push(cur); }
  const pad = Math.ceil((t.stroke || 0) + (t.bg ? t.size * .3 : t.size * .12)), lh = t.size * t.lh, tw = Math.max(1, ...lines.map(l => meas.measureText(l).width));
  return { lines, pad, lh, tw, w: Math.ceil(tw + pad * 2), h: Math.ceil(lines.length * lh + pad * 2) };
}
function drawText(g, t, L, p) {
  if (t.bg) { g.fillStyle = t.bg; g.beginPath(); g.roundRect(0, 0, L.w, L.h, t.size * .12); g.fill(); }
  g.font = fontOf(t); g.letterSpacing = (t.sp || 0) + 'px'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineJoin = 'round';
  let left = Infinity; const all = L.lines.join('\n'); if (t.reveal === 'type') left = Math.floor(p * (all.length + 1)); if (t.reveal === 'word') { const w = all.split(/(\s+)/); left = w.slice(0, Math.floor(p * (w.length + 1))).join('').length; }
  L.lines.forEach((l, i) => { const lw = g.measureText(l).width, x = L.pad + (t.align === 'left' ? 0 : t.align === 'right' ? L.tw - lw : (L.tw - lw) / 2), y = L.pad + L.lh * (i + .5), s = l.slice(0, Math.max(0, left)); left -= l.length + 1; if (!s) return; if (t.stroke) { g.lineWidth = t.stroke * 2; g.strokeStyle = t.strokeColor; g.strokeText(s, x, y); } g.fillStyle = t.color; g.fillText(s, x, y); });
}
/** Natural size of a clip's picture. */
export function clipSize(c, q) {
  if (c.kind === 'scene') { const s = S.p.scenes[c.asset]; return s ? [s.ow, s.oh] : [q.w, q.h]; }
  if (c.kind === 'drawing') { const d = S.p.drawings[c.asset]; return d ? [d.w, d.h] : [q.w, q.h]; }
  if (c.kind === 'video') { const i = S.p.lib.items[c.asset]; return i ? [i.w, i.h] : [q.w, q.h]; }
  if (c.kind === 'image') { const b = image(c.asset); return b ? [b.width, b.height] : [q.w, q.h]; }
  if (c.kind === 'text') { const L = textLayout(c.text); return [L.w, L.h]; }
  return [q.w, q.h];
}
export function clipFit(c, q, cw, ch) { return c.kind === 'text' || c.fit === 'none' ? 1 : c.fit === 'cover' ? Math.max(q.w / cw, q.h / ch) : Math.min(q.w / cw, q.h / ch); }
/** Matrix from clip content pixels to sequence pixels, without shake or transitions. */
export function clipMat(c, q, t) { const [cw, ch] = clipSize(c, q), k = clipFit(c, q, cw, ch) * prop(c, 'scale', t) / 100; return chain(T(q.w / 2 + prop(c, 'x', t), q.h / 2 + prop(c, 'y', t)), Rot(prop(c, 'rot', t) * DEG), Sc(k * prop(c, 'sx', t) / 100, k * prop(c, 'sy', t) / 100), T(-cw / 2, -ch / 2)); }

/** The picture of a clip. m maps it to output pixels. Drawings and text are painted at their final size and angle
    (at: they are already in place), so nothing is stretched afterwards. */
function clipContent(c, q, t, o, m, W, H) {
  const at = !o.fx, L = c.kind === 'text' && textLayout(c.text), size = () => { const [w, h] = clipSize(c, q), k = Math.min(8, Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]), 1e-3), Math.sqrt(3e7 / (w * h))); return [w, h, Sc(Math.max(1, Math.round(w * k)) / w, Math.max(1, Math.round(h * k)) / h)]; }, make = draw => { const [w, h, k] = size(), M = at ? m : k, g = at ? temp(W, H) : temp(Math.round(w * k[0]), Math.round(h * k[3])); draw(g, M); return { c: g.canvas, w, h, at }; };
  if (c.kind === 'scene') {
    const s = S.p.scenes[c.asset]; if (!s) return null; let f = Math.floor((c.in + t / q.fps * c.speed) * s.fps + 1e-4); if (c.loop) f %= s.len; else f = Math.min(f, s.len - 1);
    return make((g, M) => renderScene(g, s, f, { base: M, cam: true, playing: o.playing, crisp: true }));
  }
  if (c.kind === 'drawing') { const d = S.p.drawings[c.asset]; if (!d) return null; return make((g, M) => { pagePath(g, M, d.w, d.h); g.clip(); if (d.bg) { g.fillStyle = d.bg; g.fill(); } g.setTransform(...M); const r = crispCell(d.objs, M, g.canvas.width, g.canvas.height, o.playing); if (r) { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(r.c, r.x, r.y); } else if (r === undefined) { const n = cell(d.objs, d.w, d.h); g.imageSmoothingEnabled = false; if (n) g.drawImage(n.c, n.x, n.y); } }); }
  if (c.kind === 'image') { const b = image(c.asset); return b && { c: b, w: b.width, h: b.height }; }
  if (c.kind === 'video') { const it = S.p.lib.items[c.asset]; if (!it) return null; let s = c.in + t / q.fps * c.speed; const v = videoAt(o.tag + c.id, c.asset, s, { playing: o.playing, rate: c.speed }); return v && v.readyState >= 2 ? { c: v, w: it.w, h: it.h } : null; }
  if (c.kind === 'text') return make((g, M) => { g.setTransform(...M); drawText(g, c.text, L, clamp(t / Math.max(1, Math.min(c.dur * .6, q.fps * 3)), 0, 1)); });
  if (c.kind === 'solid') { const g = temp(16, c.color2 ? 1024 : 16), n = g.canvas.height; if (c.color2) { const gr = g.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, c.color); gr.addColorStop(1, c.color2); g.fillStyle = gr; } else g.fillStyle = c.color; g.fillRect(0, 0, 16, n); return { c: g.canvas, w: q.w, h: q.h }; }
  return null;
}
function filterOf(P, k) {
  let f = ''; const pc = (n, id, d) => { if (P(id) !== d) f += `${n}(${P(id)}%) `; };
  pc('brightness', 'bright', 100); pc('contrast', 'contrast', 100); pc('saturate', 'sat', 100); if (P('hue')) f += `hue-rotate(${P('hue')}deg) `; pc('grayscale', 'gray', 0); pc('sepia', 'sepia', 0); pc('invert', 'invert', 0);
  if (P('blur') > 0) f += `blur(${P('blur') * k}px) `; if (P('shadow') > 0) f += `drop-shadow(${P('shadow') * k * .6}px ${P('shadow') * k * .6}px ${P('shadow') * k * .5}px rgba(0,0,0,.6)) `;
  return f.trim() || 'none';
}
const needsFx = P => ['cl', 'cr', 'ct', 'cb', 'tint', 'vig', 'chroma'].some(P) || P('pixel') >= 1.5;
function pixelFx(src, c, P) { // effects that need the pixels themselves
  const crop = ['cl', 'cr', 'ct', 'cb'].map(P), tint = P('tint'), px = P('pixel'), vig = P('vig'), ch = P('chroma');
  if (!crop.some(Boolean) && !tint && px < 1.5 && !vig && !ch) return src;
  const sw = src.c.videoWidth || src.c.width, sh = src.c.videoHeight || src.c.height, g = temp(sw, sh), w = g.canvas.width, h = g.canvas.height;
  const [x0, x1, y0, y1] = [w * crop[0] / 100, w * (1 - crop[1] / 100), h * crop[2] / 100, h * (1 - crop[3] / 100)].map(Math.round); if (x1 <= x0 || y1 <= y0) return null;
  g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
  if (px >= 1.5) { const d = Math.max(1.5, px * w / src.w), s = temp(w / d, h / d); s.imageSmoothingEnabled = true; s.drawImage(src.c, 0, 0, s.canvas.width, s.canvas.height); g.imageSmoothingEnabled = false; g.drawImage(s.canvas, 0, 0, w, h); } else g.drawImage(src.c, 0, 0, w, h);
  g.restore();
  if (ch) { const im = g.getImageData(0, 0, w, h), d = im.data, [r, gg, b] = hex2rgb(c.chromaColor || '#00ff00'), lo = ch * 2.2, hi = lo * 1.35 + 1; for (let i = 0; i < d.length; i += 4) { const e = Math.hypot(d[i] - r, d[i + 1] - gg, d[i + 2] - b); if (e < lo) d[i + 3] = 0; else if (e < hi) d[i + 3] *= (e - lo) / (hi - lo); } g.putImageData(im, 0, 0); }
  if (tint) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = tint / 100; g.fillStyle = c.tintColor || '#ff8a3d'; g.fillRect(0, 0, w, h); g.globalAlpha = 1; }
  if (vig) { const gr = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.hypot(w, h) / 2); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${vig / 100})`); g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, w, h); }
  g.globalCompositeOperation = 'source-over'; return { ...src, c: g.canvas };
}
function transition(ctx, q, type, p, st) { // p: 0 hidden .. 1 fully shown. Changes st or clips ctx (already in sequence space)
  const e = 1 - (1 - p) ** 3, R = (x, y, w, h) => { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); };
  switch (type) {
    case 'fade': st.a *= p; break;
    case 'wipeL': R(q.w * (1 - p), 0, q.w * p, q.h); break; case 'wipeR': R(0, 0, q.w * p, q.h); break; case 'wipeU': R(0, q.h * (1 - p), q.w, q.h * p); break; case 'wipeD': R(0, 0, q.w, q.h * p); break;
    case 'slideL': st.x += q.w * (1 - e); break; case 'slideR': st.x -= q.w * (1 - e); break; case 'slideU': st.y += q.h * (1 - e); break; case 'slideD': st.y -= q.h * (1 - e); break;
    case 'iris': ctx.beginPath(); ctx.arc(q.w / 2, q.h / 2, Math.hypot(q.w, q.h) / 2 * p, 0, 7); ctx.clip(); break;
    case 'zoom': st.s *= .3 + .7 * e; st.a *= Math.min(1, p * 1.5); break; case 'spin': st.r += (1 - e) * Math.PI; st.s *= .2 + .8 * e; st.a *= Math.min(1, p * 2); break;
    case 'blur': st.blur += (1 - p) * 40; st.a *= p; break; case 'pop': { const c1 = 1.70158, u = p - 1; st.s *= Math.max(0, 1 + (c1 + 1) * u ** 3 + c1 * u * u); break; }
  }
}
/** Draw sequence q at frame f. k = output pixels per sequence pixel. */
export function renderSeq(ctx, q, f, { k = 1, playing = false, tag = '' } = {}) {
  used = 0; const live = new Set();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = q.bg || '#000'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = q.tracks.length - 1; i >= 0; i--) {
    const tr = q.tracks[i]; if (tr.type !== 'v' || tr.off) continue;
    for (const c of q.clips) {
      if (c.tr !== tr.id || f < c.start || f >= c.start + c.dur) continue; const t = f - c.start, P = id => prop(c, id, t), mark = used;
      if (c.kind === 'video') live.add(tag + c.id);
      const st = { a: P('op') / 100, x: 0, y: 0, s: 1, r: 0, blur: 0 };
      ctx.save(); ctx.setTransform(k, 0, 0, k, 0, 0);
      if (c.tin && c.tin.type !== 'none' && t < c.tin.d) transition(ctx, q, c.tin.type, (t + 1) / (c.tin.d + 1), st);
      if (c.tout && c.tout.type !== 'none' && t >= c.dur - c.tout.d) transition(ctx, q, c.tout.type, (c.dur - t) / (c.tout.d + 1), st);
      if (P('shake')) { const s = P('shake'); st.x += (rand(f * 2.13) - .5) * 2 * s; st.y += (rand(f * 3.71 + 9) - .5) * 2 * s; } if (P('wobble')) st.r += (rand(f * 1.37 + 4) - .5) * 2 * P('wobble') * DEG;
      if (c.kind === 'adjust') { const g = temp(ctx.canvas.width, ctx.canvas.height); g.drawImage(ctx.canvas, 0, 0); ctx.imageSmoothingEnabled = false; const r = pixelFx({ c: g.canvas, w: q.w, h: q.h }, c, P, k); if (r) { ctx.globalAlpha = st.a; ctx.filter = filterOf(id => id === 'blur' ? P('blur') + st.blur : P(id), k); ctx.setTransform(...chain(Sc(k), T(q.w / 2 + st.x + P('x'), q.h / 2 + st.y + P('y')), Rot(st.r + P('rot') * DEG), Sc(st.s * P('scale') / 100), T(-q.w / 2, -q.h / 2))); ctx.drawImage(r.c, 0, 0, q.w, q.h); } ctx.restore(); used = mark; continue; }
      let m = chain(Sc(k), T(st.x, st.y), T(q.w / 2, q.h / 2), Rot(st.r), Sc(st.s), T(-q.w / 2, -q.h / 2), clipMat(c, q, t)); if (Math.abs(m[1]) + Math.abs(m[2]) < 1e-6) m = [...m.slice(0, 4), Math.round(m[4]), Math.round(m[5])]; // upright clips sit on whole pixels
      let r = clipContent(c, q, t, { playing, tag, fx: needsFx(P) }, m, ctx.canvas.width, ctx.canvas.height); if (r) r = pixelFx(r, c, P);
      if (r) {
        ctx.setTransform(...(r.at ? [1, 0, 0, 1, 0, 0] : m)); if (r.at) { r.w = ctx.canvas.width; r.h = ctx.canvas.height; } ctx.imageSmoothingEnabled = c.kind === 'solid' || !!c.smooth || !(r.at || ['scene', 'drawing', 'text'].includes(c.kind) || enlarged(chain(m, Sc(r.w / (r.c.videoWidth || r.c.width), r.h / (r.c.videoHeight || r.c.height))))); ctx.imageSmoothingQuality = 'high'; ctx.globalAlpha = clamp(st.a, 0, 1); ctx.globalCompositeOperation = c.blend || 'source-over'; ctx.filter = filterOf(id => id === 'blur' ? P('blur') + st.blur : P(id), k); ctx.drawImage(r.c, 0, 0, r.w, r.h);
        const gl = P('glow'); if (gl) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp(st.a * gl / 100, 0, 1); ctx.filter = `blur(${(6 + gl * .4) * k}px)`; ctx.drawImage(r.c, 0, 0, r.w, r.h); }
      }
      ctx.restore(); used = mark;
    }
  }
  pauseVideos(live);
}
/** Every sound in a sequence: when it starts, which part of the file, and its volume over time. */
export function seqAudio(q) {
  const out = [], on = Object.fromEntries(q.tracks.map(t => [t.id, !t.mute && !(t.type === 'a' && t.off)])), solo = q.tracks.some(t => t.solo);
  for (const c of q.clips) {
    const tr = q.tracks.find(t => t.id === c.tr); if (!on[c.tr] || (solo && !tr.solo) || c.mute || !hasAudio(c)) continue; const at = c.start / q.fps, dur = c.dur / q.fps;
    const gain = s => { const t = s * q.fps, fi = c.fin ? clamp(t / c.fin, 0, 1) : 1, fo = c.fout ? clamp((c.dur - t) / c.fout, 0, 1) : 1; return prop(c, 'vol', t) / 100 * fi * fo; }, pan = s => prop(c, 'pan', s * q.fps) / 100;
    if (c.kind === 'scene') {
      const sc = S.p.scenes[c.asset], L = sc.len / sc.fps;
      for (let base = 0; base < (c.loop ? c.in + dur * c.speed : 1e-9) || base === 0; base += L) { for (const s of sceneAudio(sc)) { const a = Math.max(base + s.at, c.in), z = Math.min(base + s.at + s.dur, base + L, c.in + dur * c.speed); if (z <= a) continue; const o = (a - c.in) / c.speed, g0 = s.gain(); out.push({ asset: s.asset, at: at + o, off: s.off + (a - base - s.at) * s.rate, dur: (z - a) / c.speed, rate: s.rate * c.speed, gain: x => gain(x + o) * g0, pan: x => pan(x + o) }); } if (!c.loop) break; }
    } else out.push({ asset: c.asset, at, off: c.in, dur, rate: c.speed || 1, gain, pan });
  }
  return out;
}
export function schedule(ctx, list, from, t0, dest = ctx.destination) { // from: position in seconds that plays at ctx time t0
  const nodes = [];
  for (const s of list) {
    const buf = audioBuffer(s.asset); if (!buf) continue; let off = s.off, at = s.at, dur = Math.min(s.dur, (buf.duration - s.off) / s.rate); const skip = Math.max(0, from - at); if (skip >= dur || dur <= 0) continue;
    off += skip * s.rate; at += skip; dur -= skip; const when = t0 + at - from;
    const n = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); n.buffer = buf; n.playbackRate.value = s.rate; n.connect(g).connect(p).connect(dest);
    const N = Math.max(2, Math.min(4000, Math.ceil(dur * 40))), cv = new Float32Array(N), pv = new Float32Array(N); for (let i = 0; i < N; i++) { const x = skip + dur * i / (N - 1); cv[i] = s.gain(x); pv[i] = s.pan ? clamp(s.pan(x), -1, 1) : 0; }
    g.gain.setValueCurveAtTime(cv, when, dur); if (pv.some(Boolean)) p.pan.setValueCurveAtTime(pv, when, dur);
    n.start(when, off, dur * s.rate); nodes.push(n);
  }
  return nodes;
}
export class Player {
  constructor(o) { this.o = o; this.on = false; this.speed = 1; } // o: fps(), range() -> [a,b), loop(), audio(), frame(f), stop(f)
  async play(from) {
    this.halt(); const ctx = actx(); await ctx.resume(); for (const s of this.o.audio()) audioBuffer(s.asset); await Promise.race([settle(), new Promise(r => setTimeout(r, 4000))]);
    const [a, b] = this.o.range(); this.on = true; this.begin(from >= b - 1 || from < a ? a : from); this.tick();
  }
  begin(f) { const ctx = actx(); this.f0 = f; this.t0 = ctx.currentTime + .06; this.kill(); const fps = this.o.fps(); this.nodes = this.speed === 1 ? schedule(ctx, this.o.audio(), f / fps, this.t0) : []; }
  tick = () => {
    if (!this.on) return; const [a, b] = this.o.range(), f = this.f0 + Math.max(0, Math.floor((actx().currentTime - this.t0) * this.o.fps() * this.speed + 1e-6));
    if (f >= b) { if (this.o.loop() && !this.once) { this.begin(a); this.o.frame(a); } else { this.halt(); this.o.frame(b - 1); this.o.stop?.(b - 1); return; } } else if (f !== this.last) { this.last = f; this.o.frame(f); }
    this.raf = requestAnimationFrame(this.tick);
  };
  kill() { for (const n of this.nodes || []) try { n.stop(); } catch { } this.nodes = []; }
  halt() { this.on = false; this.last = -1; cancelAnimationFrame(this.raf); this.kill(); pauseVideos(); }
}
export async function mixdown(q, a, b) { // -> WAV bytes, or null when the range is silent
  const list = seqAudio(q); if (!list.length) return null; for (const s of list) audioBuffer(s.asset); await settle();
  const sec = (b - a) / q.fps, ctx = new OfflineAudioContext(2, Math.ceil(sec * 48000), 48000); if (!schedule(ctx, list, a / q.fps, 0).length) return null;
  return wavOf(await ctx.startRendering());
}
/** 16-bit stereo WAV bytes. */
export function wavOf(r) {
  const L = r.getChannelData(0), R = r.getChannelData(1), n = L.length, out = new DataView(new ArrayBuffer(44 + n * 4)), str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, 48000, true); out.setUint32(28, 192000, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, clamp(L[i], -1, 1) * 32767, true); out.setInt16(46 + i * 4, clamp(R[i], -1, 1) * 32767, true); }
  return out.buffer;
}
export const newClip = (kind, o = {}) => ({ id: uid('c'), kind, start: 0, dur: 48, in: 0, speed: 1, props: {}, keys: {}, tin: { type: 'none', d: 12 }, tout: { type: 'none', d: 12 }, ...o });
export const sceneSeq = s => ({ w: s.ow, h: s.oh, fps: s.fps, bg: s.bg || '#000000', tracks: [{ id: 'v', type: 'v' }], clips: [newClip('scene', { id: 'x', tr: 'v', asset: s.id, dur: s.len })] });

export const MOVES = { none: 'None', in: 'Zoom in', out: 'Zoom out', left: 'Pan left', right: 'Pan right', up: 'Pan up', down: 'Pan down', shake: 'Shake' };
/** Storyboard preview as a sequence. Also returns the start frame of each board. */
export function reelSeq(p = S.p) {
  const R = p.reel, clips = [], starts = []; let at = 0; const F = s => Math.max(1, Math.round(s * R.fps));
  const list = flowOrder(p.board).list.filter(i => !i.skip);
  list.forEach((it, n) => {
    const dur = F(it.dur || R.def), keys = {}, K = (id, a, b) => keys[id] = [{ t: 0, v: a, e: 'easeInOut' }, { t: dur, v: b, e: 'linear' }], z = it.moveAmt ?? 15;
    if (it.move === 'in') K('scale', 100, 100 + z); if (it.move === 'out') K('scale', 100 + z, 100); const dx = R.w * z / 200, dy = R.h * z / 200, props = {};
    if (['left', 'right', 'up', 'down'].includes(it.move)) props.scale = 100 + z; if (it.move === 'left') K('x', dx, -dx); if (it.move === 'right') K('x', -dx, dx); if (it.move === 'up') K('y', dy, -dy); if (it.move === 'down') K('y', -dy, dy); if (it.move === 'shake') props.shake = z / 2;
    const kind = it.type === 'panel' ? 'drawing' : it.type, d = Math.min(F(it.transD ?? .5), dur), has = it.trans && it.trans !== 'none', over = has && n > 0 ? d : 0;
    clips.push(newClip(kind, { id: 'b' + it.id, tr: n % 2 ? 'vb' : 'va', asset: it.asset, start: at, dur, props, keys, speed: 1, tin: { type: has ? it.trans : 'none', d }, mute: it.type === 'video' && it.quiet }));
    if (over) { const prev = clips.filter(c => c.tr === (n % 2 ? 'va' : 'vb')).pop(); if (prev) prev.hold = over; }
    if (R.captions && it.caption) clips.push(newClip('text', { id: 't' + it.id, tr: 'vt', start: at, dur, props: { y: R.h * .41 }, text: { ...TEXT, text: it.caption, size: Math.round(R.h * .042), bg: 'rgba(0,0,0,.65)', width: R.w * .8, bold: false } }));
    for (const a of boardAudio(p, it)) { const A = p.lib.items[a.asset]; if (!A) continue; clips.push(newClip('audio', { id: 'a' + a.id, tr: 'as', asset: a.asset, start: at + Math.round((a.at || 0) * R.fps), dur: Math.max(1, Math.min(F(A.dur - (a.in || 0)), a.stop ? dur - Math.round((a.at || 0) * R.fps) : 1e9)), in: a.in || 0, props: { vol: (a.vol ?? 1) * 100 } })); }
    starts.push({ id: it.id, start: at, dur }); at += dur;
  });
  if (R.music && p.lib.items[R.music] && at) { const L = F(p.lib.items[R.music].dur); for (let t = 0; t < at; t += L) clips.push(newClip('audio', { id: 'm' + t, tr: 'am', asset: R.music, start: t, dur: Math.min(L, at - t), props: { vol: R.musicVol * 100 } })); }
  // keep the previous board on screen underneath while the next one transitions in
  for (const c of clips) if (c.hold) { const freeze = {}; for (const [k, v] of Object.entries(c.keys)) freeze[k] = v[v.length - 1].v; clips.push({ ...newClip(c.kind, { id: c.id + 'h', asset: c.asset, start: c.start + c.dur, dur: c.hold, in: Math.max(0, (c.dur - 1) / R.fps), speed: 0.0001, mute: true }), tr: 'v0', props: { ...c.props, ...freeze } }); }
  return { w: R.w, h: R.h, fps: R.fps, bg: R.bg, len: at, starts, tracks: [{ id: 'vt', type: 'v' }, { id: 'vb', type: 'v' }, { id: 'va', type: 'v' }, { id: 'v0', type: 'v' }, { id: 'as', type: 'a' }, { id: 'am', type: 'a' }], clips };
}
