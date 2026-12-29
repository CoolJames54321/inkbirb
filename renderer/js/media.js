// Loads images, video frames and audio. Anything not ready yet is added to `pending`
// so live views redraw when it arrives and the exporter can wait for it.
import { S, refresh } from './store.js';
export const pending = new Set();
const images = new Map(), audio = new Map(), frameCounts = new Map(), frames = new Map(), videos = new Map(), failed = new Set();
export let AC = null;
export const actx = () => AC || (AC = new AudioContext({ sampleRate: 48000 }));
let queued = false;
const ready = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; refresh('media'); }); } };
export function track(p, quietly) { pending.add(p); p.catch(e => console.warn(e)).finally(() => { pending.delete(p); if (!quietly) ready(); }); return p; }
export async function settle() { while (pending.size) await Promise.allSettled([...pending]); }
export const mediaUrl = f => '/session/media/' + f;
export function resetMedia() { for (const v of videos.values()) { v.el.removeAttribute('src'); v.el.load(); } for (const m of [images, audio, frameCounts, frames, videos]) m.clear(); failed.clear(); }

async function loadBitmap(url) {
  const im = new Image(); im.src = url; await im.decode();
  const w = im.naturalWidth || 512, h = im.naturalHeight || 512, k = Math.min(1, 4096 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c;
}
/** Files of a shared project that are still on their way from someone else's computer. */
export const waiting = new Set();
export function image(id) {
  if (images.has(id)) return images.get(id);
  const it = S.p.lib.items[id]; if (!it || failed.has(id) || waiting.has(it.file)) return null;
  images.set(id, null);
  track(loadBitmap(mediaUrl(it.file)).then(b => images.set(id, b), e => { images.delete(id); failed.add(id); throw e; }));
  return null;
}
export async function imageSize(id) { image(id); while (images.has(id) && !images.get(id) && !waiting.has(S.p.lib.items[id]?.file)) await settle(); return images.get(id) || { width: 100, height: 100 }; }

export function ensureFrames(id) {
  if (frameCounts.has(id)) return frameCounts.get(id);
  const it = S.p.lib.items[id]; if (!it || waiting.has(it.file)) return 0;
  frameCounts.set(id, 0);
  const p = window.native.frames(id, it.file, it.dur, it.fps, it.name).then(r => { frameCounts.set(id, r.count); return r.count; }, e => { frameCounts.set(id, -1); throw e; });
  track(p); return 0;
}
export async function framesReady(id) { ensureFrames(id); while (frameCounts.get(id) === 0) await settle(); return Math.max(0, frameCounts.get(id) || 0); }
export function retryFrames(id) { if (frameCounts.get(id) === -1) frameCounts.delete(id); }
export function videoFrame(id, i, preload = 0) {
  const n = ensureFrames(id); if (n <= 0) return null;
  i = Math.max(0, Math.min(n - 1, i));
  const get = (j, quiet) => {
    const k = id + '/' + j;
    if (frames.has(k)) { const b = frames.get(k); frames.delete(k); frames.set(k, b); return b; }
    frames.set(k, null);
    track(fetch(`/session/cache/${id}/${String(j + 1).padStart(6, '0')}.jpg`).then(r => { if (!r.ok) throw new Error('Missing frame'); return r.blob(); }).then(createImageBitmap)
      .then(b => { if (frames.has(k)) frames.set(k, b); }, e => { frames.delete(k); throw e; }), quiet);
    while (frames.size > 72) { const [o, b] = frames.entries().next().value; frames.delete(o); b?.close(); }
    return null;
  };
  for (let j = 1; j <= preload; j++) if (i + j < n) get(i + j, true);
  const hit = get(i);
  if (hit) return hit;
  if (preload) for (let j = 1; j < 6; j++) { const b = frames.get(id + '/' + (i - j)); if (b) return b; } // show a close frame while loading
  return null;
}

export function audioBuffer(id) {
  const it = S.p.lib.items[id]; const f = it && (it.type === 'video' ? it.audio : it.file);
  if (audio.get(id)?.f === f) return audio.get(id).buf; // a re-exported sound keeps its id but gets a new file
  if (!f || waiting.has(f)) return null;
  const e = { f, buf: null, peaks: null }; audio.set(id, e);
  track(fetch(mediaUrl(f)).then(r => r.arrayBuffer()).then(b => actx().decodeAudioData(b)).then(b => { e.buf = b; e.peaks = peaksOf(b); }));
  return null;
}
const PPS = 100; // waveform samples per second
function peaksOf(b) {
  const d = b.getChannelData(0), n = Math.ceil(b.duration * PPS), step = b.sampleRate / PPS, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; const a = Math.floor(i * step), z = Math.min(d.length, Math.floor(a + step)); for (let j = a; j < z; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; }
  return out;
}
export const peaks = id => { audioBuffer(id); return audio.get(id)?.peaks || null; };
export function drawWave(ctx, id, x, y, w, h, t0, spp, color) { // spp = seconds per pixel
  const p = peaks(id); if (!p) return;
  ctx.fillStyle = color; const mid = y + h / 2;
  for (let i = 0; i < w; i++) {
    const a = Math.floor((t0 + i * spp) * PPS), z = Math.max(a + 1, Math.floor((t0 + (i + 1) * spp) * PPS)); let m = 0;
    for (let j = Math.max(0, a); j < z && j < p.length; j++) if (p[j] > m) m = p[j];
    if (a >= p.length) break;
    const hh = Math.max(.5, m * h / 2 * .95); ctx.fillRect(x + i, mid - hh, 1, hh * 2);
  }
}

/** Video element for a timeline clip, positioned at time t. */
export function videoAt(key, id, t, { playing, rate = 1 }) {
  const it = S.p.lib.items[id]; if (!it || waiting.has(it.file)) return null;
  let v = videos.get(key);
  if (!v || v.id !== id) {
    const el = document.createElement('video'); el.muted = true; el.preload = 'auto'; el.playsInline = true; el.src = mediaUrl(it.file);
    v = { el, id, want: -1, ok: false }; videos.set(key, v);
    track(new Promise((r, j) => { el.onloadeddata = r; el.onerror = () => j(new Error('This video could not be decoded.')); }).then(() => { v.loaded = true; }, e => { v.bad = true; throw e; }));
    if (videos.size > 12) for (const [k, o] of videos) if (k !== key && !o.live) { o.el.removeAttribute('src'); o.el.load(); videos.delete(k); break; }
  }
  v.live = true;
  if (v.bad) return null; if (!v.loaded) return null;
  t = Math.max(0, Math.min(t, Math.max(0, (v.el.duration || it.dur) - .5 / (it.fps || 30))));
  if (playing) {
    v.el.playbackRate = Math.max(.1, Math.min(8, rate));
    if (v.el.paused) v.el.play().catch(() => { });
    if (Math.abs(v.el.currentTime - t) > .2 && !v.el.seeking) v.el.currentTime = t;
    v.want = -1; return v.el;
  }
  if (!v.el.paused) v.el.pause();
  if (v.want !== t && !v.seeking) {
    v.seeking = true; const goal = t;
    track(new Promise(r => {
      const el = v.el, end = () => { clearTimeout(to); v.want = goal; v.seeking = false; r(); };
      const to = setTimeout(end, 3000);
      if (Math.abs(el.currentTime - goal) < 1e-4 && !el.seeking) return end();
      el.requestVideoFrameCallback(() => end()); el.currentTime = goal + 1e-4;
    }));
  }
  return v.el;
}
export function pauseVideos(keep) { for (const [k, v] of videos) if (!keep || !keep.has(k)) { v.live = false; if (!v.el.paused) v.el.pause(); } }
