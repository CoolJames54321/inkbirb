// Runs on the audio thread and passes microphone samples to the recorder with their exact time.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0]; if (!ch.length) return true; const a = ch[0], b = ch[1]; if (!this.n) this.t = currentTime;
    for (let i = 0; i < a.length; i++) this.buf[this.n + i] = b ? (a[i] + b[i]) / 2 : a[i]; this.n += a.length;
    if (this.n >= this.buf.length) { this.port.postMessage({ t: this.t, data: this.buf }, [this.buf.buffer]); this.buf = new Float32Array(2048); this.n = 0; } return true;
  }
}
registerProcessor('tap', Tap);
