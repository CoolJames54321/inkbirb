// Microphone recorder: a small window that stays open over the workspace, so a scene or video can play while you record.
import { S, commit, addItem, itemName, uniqueName, saveSettings } from './store.js';
import { h, icon, drag, toast, confirm, select, check, row } from './ui.js';
import { actx } from './media.js';
import { mkCanvas, clamp } from './util.js';
const RATE = 48000, MAX = 30 * 60; let R = null; // the open recorder
export const recorderOpen = () => !!R, recorderKey = () => R?.main();
const why = e => ({ NotAllowedError: 'Windows is not letting Inkreel use the microphone. Open Windows Settings, go to Privacy, then Microphone, and allow desktop apps to use it.', NotFoundError: 'No microphone was found. Plug one in and try again.', NotReadableError: 'The microphone could not be started. Another program may be using it.' }[e.name] || 'The microphone could not be started: ' + e.message);
const wav = (x, a) => { const n = x.length, d = new DataView(new ArrayBuffer(44 + n * 2)), s = (o, t) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); }; s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, a, true); d.setUint32(28, a * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * 2, true); for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, clamp(x[i], -1, 1) * 32767, true); return d.buffer; };
const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** ctx() describes the current tab: { places: [[id, label]], playable, play() -> {t0, at}, stop(), put(place, assetId, at) } */
export async function openRecorder(ctx, want) {
  if (R) { if (want && R.state === 'ready') { R.want = want; R.draw(); } R.el.querySelector('.rgo')?.focus(); return; }
  const o = { device: '', clean: true, count: true, along: true, ...(S.settings.rec || {}) }, keep = () => { S.settings.rec = o; saveSettings(); };
  const r = R = { state: 'starting', want, chunks: [], len: 0, peak: 0, over: false }; let stream, src, tap, timer, take = null, node = null, info = null, gen = 0;
  const body = h('div.dlg-b'), meter = h('i'), mbox = h('div.rmeter', { title: 'Microphone level' }, meter), time = h('span.rtime', null, '0:00.0'), note = h('p.hint');
  const el = r.el = h('div.rec', { role: 'dialog', 'aria-label': 'Record audio' }, h('div.dlg-t', { onpointerdown: e => { if (e.target.closest('button')) return; const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; drag(e, ev => { el.style.left = clamp(ev.clientX - x, 0, innerWidth - 80) + 'px'; el.style.top = clamp(ev.clientY - y, 0, innerHeight - 30) + 'px'; el.style.right = el.style.bottom = 'auto'; }); } }, h('h2', null, 'Record Audio'), h('button', { type: 'button', title: 'Close', onclick: () => close() }, icon('x', 12))), body);
  el.addEventListener('keydown', e => { if (e.ctrlKey && e.key.toLowerCase() === 'r') return; e.stopPropagation(); if (e.key === 'Escape') close(); }); document.body.append(el);
  const release = () => { gen++; stream?.getTracks().forEach(t => t.stop()); src?.disconnect(); if (tap) tap.port.onmessage = null; tap?.disconnect(); stream = src = tap = null; };
  const quiet = () => { if (node) { const n = node; node = null; n.onended = null; try { n.stop(); } catch { } } };
  async function close(force) { if (!force && (r.state === 'recording' || r.state === 'review') && !await confirm('Discard this recording?', 'It has not been saved.', 'Discard')) return; clearInterval(timer); if (r.state === 'recording') info?.stop?.(); release(); quiet(); el.remove(); R = null; }
  async function listen() {
    release(); const g = gen; r.state = 'starting'; draw();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: o.device ? { ideal: o.device } : undefined, echoCancellation: o.clean, noiseSuppression: o.clean, autoGainControl: false } }); if (g !== gen || R !== r) return s.getTracks().forEach(t => t.stop()); stream = s;
      const a = actx(); await a.resume(); if (!a.tapReady) a.tapReady = a.audioWorklet.addModule('/js/recorder-worklet.js'); await a.tapReady; r.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'); if (g !== gen || R !== r) return;
      src = a.createMediaStreamSource(s); tap = new AudioWorkletNode(a, 'tap', { numberOfOutputs: 0 }); src.connect(tap); s.getAudioTracks()[0].onended = () => { if (R !== r) return; if (r.state === 'recording') finish(); toast('The microphone was disconnected.', 'err'); };
      tap.port.onmessage = ({ data: m }) => { let p = 0; for (let i = 0; i < m.data.length; i++) { const v = Math.abs(m.data[i]); if (v > p) p = v; } if (p >= .99 && r.state === 'recording') r.over = true; r.peak = Math.max(p, r.peak * .8); meter.style.width = Math.min(100, Math.sqrt(r.peak) * 100) + '%'; meter.style.background = r.peak > .95 ? '#d42a2a' : r.peak > .7 ? '#e08a1c' : '#06b025'; if (r.state === 'recording') { r.chunks.push(m); r.len += m.data.length; time.textContent = clock(r.len / RATE); if (r.len / RATE > MAX) { finish(); toast('Recording stopped at the 30 minute limit.'); } } };
      r.state = 'ready'; r.err = null;
    } catch (e) { if (g !== gen || R !== r) return; r.state = 'error'; r.err = why(e); } draw(); if (r.state === 'ready') el.querySelector('.rgo')?.focus();
  }
  function begin() { if (r.state !== 'ready') return; if (!o.count) return go(); let n = 3; r.state = 'count'; r.n = n; draw(); timer = setInterval(() => { if (--n) { r.n = n; draw(); } else { clearInterval(timer); go(); } }, 800); }
  async function go() {
    const c = ctx(); info = { put: c.put, stop: null, at: c.at ?? 0, places: c.places }; r.chunks = []; r.len = 0; r.over = false; r.from = actx().currentTime; r.state = 'recording'; draw();
    if (o.along && c.playable) { info.stop = c.stop; const p = await c.play(); if (R !== r || r.state !== 'recording') return c.stop(); info.at = p.at; const a = actx(), late = (a.outputLatency || a.baseLatency || 0) + (stream?.getAudioTracks()[0]?.getSettings().latency || 0); r.from = p.t0 + late; } // line the take up with what was heard
  }
  function finish() {
    if (r.state !== 'recording') return; info.stop?.(); const all = new Float32Array(r.len); let i = 0; for (const c of r.chunks) { all.set(c.data, i); i += c.data.length; } const cut = r.chunks.length ? clamp(Math.round((r.from - r.chunks[0].t) * RATE), 0, all.length) : 0; r.chunks = []; const x = all.subarray(cut);
    if (x.length < RATE * .1) { r.state = 'ready'; toast('That recording was too short to keep.'); return draw(); } take = x; let top = 0; for (const v of x) if (Math.abs(v) > top) top = Math.abs(v); r.silent = top < .003; r.top = top; release(); r.state = 'review'; r.name = uniqueName('Recording 1', Object.values(S.p.lib.items).map(itemName)); draw();
  }
  function play() { if (node) { quiet(); return draw(); } const a = actx(), b = a.createBuffer(1, take.length, RATE); b.copyToChannel(take, 0); a.resume(); node = a.createBufferSource(); node.buffer = b; node.connect(a.destination); node.onended = () => { node = null; if (R === r) draw(); }; node.start(); draw(); }
  async function saveTake(place) {
    if (r.saving) return; r.saving = true; try { const name = uniqueName((r.name || '').trim() || 'Recording 1', Object.values(S.p.lib.items).map(itemName)), it = await window.native.saveRecording(wav(take, RATE), take.length / RATE); it.name = name; commit('Record audio', d => addItem(d, it)); quiet(); if (place !== 'lib') info.put(place, it.id, info.at); toast(place === 'lib' ? `Saved “${name}” to the library` : `Added “${name}”`); take = null; listen(); } catch (e) { toast('The recording could not be saved: ' + e.message, 'err'); } r.saving = false;
  }
  function wave() { const c = mkCanvas(330, 56), g = c.getContext('2d'), n = take.length / 330; g.fillStyle = '#2f6b27'; for (let i = 0; i < 330; i++) { let m = 0; for (let j = Math.floor(i * n), z = Math.floor((i + 1) * n), st = Math.max(1, n / 200 | 0); j < z; j += st) m = Math.max(m, Math.abs(take[j])); const q = Math.max(1, m * 54); g.fillRect(i, 28 - q / 2, 1, q); } c.className = 'rwave'; return c; }
  const go2 = (label, ic, fn) => h('button.tb.pri.rgo', { type: 'button', onclick: fn }, icon(ic, 16), label);
  function draw() {
    if (R !== r) return; const c = ctx(), k = [];
    if (r.state === 'starting') k.push(h('p', null, 'Starting the microphone...')); if (r.state === 'error') k.push(h('div.mbox', null, icon('warn', 30), h('p', null, r.err)), h('div.bs2', null, go2('Try again', 'repeat', listen)));
    if (['ready', 'count', 'recording'].includes(r.state)) {
      const busy = r.state !== 'ready'; if (!busy) k.push(row('Microphone', select(Object.fromEntries((r.devices || []).map(d => [d.deviceId, d.label || 'Microphone'])), o.device || 'default', v => { o.device = v; keep(); listen(); }, 'Microphone')));
      k.push(h('div.rline', null, mbox, r.state === 'recording' ? time : null)); if (r.state === 'recording') time.textContent = clock(r.len / RATE);
      if (!busy) k.push(check('Reduce background noise and echo', o.clean, v => { o.clean = v; keep(); listen(); }), check('Count down from 3', o.count, v => { o.count = v; keep(); }), c.playable && check(c.playLabel, o.along, v => { o.along = v; keep(); draw(); }), c.playable && o.along && h('p.hint', null, 'Use headphones so the microphone does not pick up the sound.'));
      k.push(h('div.bs2', null, r.state === 'ready' ? go2('Record', 'record', begin) : r.state === 'count' ? go2(`Starting in ${r.n}... click to cancel`, 'stop', () => { clearInterval(timer); r.state = 'ready'; draw(); }) : go2('Stop', 'stop', finish)));
    }
    if (r.state === 'review') {
      const n = h('input.in', { value: r.name, 'aria-label': 'Recording name', maxlength: '80' }); n.oninput = () => { r.name = n.value; }; n.onkeydown = e => { if (e.key === 'Enter') n.blur(); }; note.textContent = r.silent ? 'This take is silent. Check that the right microphone is selected and not muted.' : r.over ? 'This take was too loud and may sound distorted. Move back a little or lower the microphone volume.' : r.top < .06 ? 'This take is quiet. Move closer to the microphone, or raise the clip volume later.' : ''; const pl = info.places, first = pl.find(p => p[0] === r.want) || pl[0];
      k.push(wave(), h('div.rline', null, h('button.tb', { type: 'button', onclick: play }, icon(node ? 'stop' : 'play', 16), node ? 'Stop' : 'Play'), h('span.mono', null, clock(take.length / RATE)), h('span.sp'), h('button.tb', { type: 'button', onclick: () => { quiet(); take = null; listen(); } }, icon('repeat', 16), 'Record again')), note.textContent && note, row('Name', n), h('div.bs2.wrap2', null, go2(first[1], 'check', () => saveTake(first[0])), ...pl.filter(p => p !== first).map(p => h('button.tb', { type: 'button', onclick: () => saveTake(p[0]) }, p[1]))));
    }
    body.replaceChildren(...k.filter(Boolean));
  }
  r.draw = draw; r.main = () => { if (r.state === 'ready') begin(); else if (r.state === 'recording') finish(); }; listen();
}
