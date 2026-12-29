// Changes how long a sound lasts without changing its pitch (overlap-add with waveform matching), and reverses it.
onmessage = ({ data: { id, ch, factor, reverse } }) => {
  let out = ch; if (reverse) { out = ch.map(c => c.slice().reverse()); } if (Math.abs(factor - 1) > 1e-3) out = stretch(out, factor); postMessage({ id, ch: out }, [...new Set(out.map(c => c.buffer))]);
};
function stretch(ch, S) {
  const N = 2048, H = N / 2, D = 640, len = ch[0].length, total = Math.max(1, Math.round(len * S)), win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const mono = new Float32Array(len + N * 2 + D * 2), pad = D; for (const c of ch) for (let i = 0; i < len; i++) mono[i + pad] += c[i] / ch.length; const out = ch.map(() => new Float32Array(total + N)); let prev = 0;
  for (let k = 0, o = 0; o < total; k++, o += H) {
    let pos = Math.round(o / S); if (k) { const want = prev + H; let best = -Infinity, at = 0; for (let d = -D; d <= D; d += 4) { const p = pos + d; if (p < 0 || p >= len) continue; let s = 0, e = 1e-6; for (let i = 0; i < H; i += 5) { const a = mono[p + i + pad] || 0; s += a * (mono[want + i + pad] || 0); e += a * a; } s /= Math.sqrt(e); if (s > best) { best = s; at = d; } } pos += at; }
    prev = pos; for (let c = 0; c < ch.length; c++) { const x = ch[c], y = out[c]; for (let i = 0; i < N; i++) { const v = x[pos + i]; if (v) y[o + i] += v * (k || i > H ? win[i] : 1); } }
  } return out.map(c => c.slice(0, total));
}
