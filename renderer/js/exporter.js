import { S } from './store.js';
import { h, put, dialog, row, select, num, toast } from './ui.js';
import { renderSeq, seqLen, mixdown, sceneSeq, reelSeq } from './sequence.js';
import { mkCanvas } from './util.js';
import { pending, settle, framesReady } from './media.js';
export let exporting = false;
const seqFor = (k, id) => k === 'scene' ? sceneSeq(S.p.scenes[id]) : k === 'board' ? reelSeq() : S.p.video;
/** Render every frame of a sequence and encode it to MP4. */
export async function exportSeq(q, out, { k = 1, crf = 18, a = 0, b, onProgress, cancelled } = {}) {
  b ??= q.len || seqLen(q); const w = Math.max(2, Math.round(q.w * k / 2) * 2), hh = Math.max(2, Math.round(q.h * k / 2) * 2), c = mkCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); exporting = true; let started = false;
  try {
    for (const cl of q.clips) if (cl.kind === 'scene') for (const l of S.p.scenes[cl.asset]?.layers || []) if (l.type === 'video' && l.vis) await framesReady(l.asset);
    const wav = await mixdown(q, a, b); await window.native.exportStart({ w, h: hh, fps: q.fps, crf, wav, out }); started = true;
    for (let f = a; f < b; f++) { if (cancelled?.()) throw new Error('Cancelled'); for (let i = 0; i < 12; i++) { renderSeq(g, q, f, { k: w / q.w, tag: 'ex' }); if (!pending.size) break; await settle(); } const d = g.getImageData(0, 0, w, hh).data; await window.native.exportFrame(new Uint8Array(d.buffer)); onProgress?.((f - a + 1) / (b - a), f - a + 1, b - a); }
    await window.native.exportEnd(); return { w, h: hh, frames: b - a };
  } catch (e) { if (started) await window.native.exportAbort().catch(() => { }); throw e; } finally { exporting = false; }
}
export async function exportDialog(kind = 'video') {
  const o = { what: kind, k: 1, crf: 18, scene: S.p.activeScene }, what = { video: 'Finished video', scene: 'One animation scene', board: 'Storyboard preview' };
  const r = await dialog('Export MP4', b => {
    const box = h('div'), draw = () => { const q = o.what === 'scene' && !S.p.scenes[o.scene] ? null : seqFor(o.what, o.scene), n = q ? q.len ?? seqLen(q) : 0; box.replaceChildren(...[o.what === 'scene' && row('Scene', select(Object.fromEntries(Object.values(S.p.scenes).map(s => [s.id, s.name])), o.scene, v => { o.scene = v; draw(); })), q && row('Size', select(Object.fromEntries([.5, .75, 1, 2, 4].filter(k => q.w * k <= 4096 && q.h * k <= 4096).map(k => [k, `${Math.round(q.w * k / 2) * 2} x ${Math.round(q.h * k / 2) * 2}${k === 1 ? ' (full size)' : ''}`])), o.k, v => o.k = +v)), h('p.hint', null, n ? `${n} frames at ${q.fps} fps, ${(n / q.fps).toFixed(1)} seconds.` : o.what === 'video' ? 'The video timeline is empty. Add clips to it first.' : 'There is nothing to export yet.')].filter(Boolean)); };
    put(b, row('Export', select(what, o.what, v => { o.what = v; draw(); })), box, row('Quality', select({ 14: 'Best (largest file)', 18: 'High', 23: 'Medium', 28: 'Small file' }, o.crf, v => o.crf = +v))); draw(); return () => o;
  }, { ok: 'Choose where to save' }); if (!r) return;
  const q = r.what === 'scene' && !S.p.scenes[r.scene] ? null : seqFor(r.what, r.scene); if (!q || !(q.len ?? seqLen(q))) return toast('There is nothing to export yet.');
  const out = await window.native.saveDialog(r.what === 'scene' ? S.p.scenes[r.scene].name : r.what === 'board' ? S.name + ' storyboard' : S.name, 'mp4'); if (!out) return; let stop = false, close; const bar = h('i'), tx = h('p.mono', null, 'Mixing sound'), t0 = performance.now();
  const dlg = dialog('Exporting', (b, done) => { close = done; put(b, h('div.prog', null, bar), tx); return () => undefined; }, { ok: '', cancel: 'Cancel export' }); dlg.then(v => { if (v !== 'ok') stop = true; });
  try { await exportSeq(q, out, { k: r.k, crf: r.crf, cancelled: () => stop, onProgress: (p, n, all) => { bar.style.width = p * 100 + '%'; const left = (performance.now() - t0) / p * (1 - p) / 1000; tx.textContent = `Frame ${n} of ${all}${n > 10 ? `, about ${left > 90 ? Math.ceil(left / 60) + ' min' : Math.ceil(left) + ' s'} left` : ''}`; } }); close('ok'); const s = await dialog('Export finished', b => { put(b, h('p', null, 'Your MP4 is saved.')); return () => 'show'; }, { ok: 'Show in folder', cancel: 'Close' }); if (s) window.native.showFile(out); }
  catch (e) { close('ok'); toast(e.message === 'Cancelled' ? 'Export cancelled' : `Export failed: ${e.message}`, e.message === 'Cancelled' ? '' : 'err'); }
}
