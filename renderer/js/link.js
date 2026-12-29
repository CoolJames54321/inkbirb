// One connection to another person's computer. Data goes straight between the two computers when possible.
// If their networks don't allow that, it is passed through the account service instead, which is slower.
const N = window.native, ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], PIECE = 48000, CH = ['main', 'live', 'file'];
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export class Link {
  /** o: signal(text) sends a note through the account service. message(channel, object), file(header, bytes), open(), closed() */
  constructor(o, caller) {
    Object.assign(this, { o, caller, mode: 'direct', ready: false, dead: false, ch: {}, parts: {}, early: [], waitingIn: [], chain: Promise.resolve(), files: Promise.resolve(), relayQ: { main: [], live: [], file: [] }, waiters: [] });
    if (Link.noDirect) { if (caller) setTimeout(() => this.relay(true)); return; } const pc = this.pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = e => { if (e.candidate) this.say({ s: 'ice', d: e.candidate.toJSON() }); }; pc.onconnectionstatechange = () => { if (this.mode === 'direct' && pc.connectionState === 'failed' && this.ready) this.close(); }; pc.ondatachannel = e => this.take(e.channel);
    if (caller) { for (const c of CH) this.take(pc.createDataChannel(c)); pc.createOffer().then(async d => { await pc.setLocalDescription(d); this.say({ s: 'sdp', d: { type: d.type, sdp: d.sdp } }); }).catch(() => this.relay(true)); this.timer = setTimeout(() => { if (!this.ready) this.relay(true); }, Link.patience); } else this.timer = setTimeout(() => { if (!this.ready) this.close(); }, 60000);
  }
  say(m) { this.o.signal(JSON.stringify(m)); }
  take(c) { if (!CH.includes(c.label)) return; this.ch[c.label] = c; c.binaryType = 'arraybuffer'; c.bufferedAmountLowThreshold = 262144; c.onmessage = e => this.got(c.label, e.data); c.onclose = () => { if (this.mode === 'direct') this.close(); }; c.onopen = () => { if (CH.every(k => this.ch[k]?.readyState === 'open')) this.start(); }; if (c.readyState === 'open') c.onopen(); }
  start() { if (this.ready || this.dead) return; clearTimeout(this.timer); this.ready = true; this.o.open(); for (const [c, d] of this.waitingIn.splice(0)) this.got(c, d); }
  relay(tell) { if (this.dead || this.ready) return; this.mode = 'relay'; for (const c of Object.values(this.ch)) c.onclose = null; this.pc?.close(); if (tell) this.say({ s: 'relay' }); this.start(); }
  /** A note from the other side, in order. */
  signal(text) { let m; try { m = JSON.parse(text); } catch { return; } if (m.s === 'm') return this.got(m.c, m.d); if (m.s === 'f') { const u = un64(m.d); return this.o.file(m.h, u); } this.chain = this.chain.then(() => this.step(m)).catch(e => console.warn('Connection:', e.message)); }
  async step(m) {
    if (this.dead) return; if (m.s === 'relay') return this.relay(false); const pc = this.pc; if (!pc || this.mode === 'relay') return;
    if (m.s === 'sdp') { await pc.setRemoteDescription(m.d); if (m.d.type === 'offer') { const a = await pc.createAnswer(); await pc.setLocalDescription(a); this.say({ s: 'sdp', d: { type: a.type, sdp: a.sdp } }); } for (const c of this.early.splice(0)) await pc.addIceCandidate(c).catch(() => { }); }
    if (m.s === 'ice') pc.remoteDescription ? await pc.addIceCandidate(m.d).catch(() => { }) : this.early.push(m.d);
  }
  got(c, d) {
    if (!this.ready) { this.waitingIn.push([c, d]); return; } // the other side can be ready a moment sooner
    if (c === 'file' && typeof d !== 'string') { const h = this.head; this.head = null; if (h) this.o.file(h, new Uint8Array(d)); return; } if (typeof d !== 'string') return; const k = d[0], s = d.slice(1); let text = s; if (k !== 'W') { const p = this.parts[c] ||= []; p.push(s); if (p.length > 8000) return this.close(); if (k === 'P') return; text = p.join(''); this.parts[c] = []; }
    let m; try { m = JSON.parse(text); } catch { return; } if (c === 'file' && m.name) this.head = m; else this.o.message(c, m);
  }
  send(c, obj) { if (this.dead || !this.ready) return; const s = JSON.stringify(obj); if (s.length <= PIECE) this.raw(c, 'W' + s); else for (let i = 0; i < s.length; i += PIECE) this.raw(c, (i + PIECE >= s.length ? 'E' : 'P') + s.slice(i, i + PIECE)); }
  raw(c, d) {
    if (this.mode === 'direct') { const q = this.relayQ[c]; q.push(d); this.pump(c); } else { this.relayQ[c].push(JSON.stringify({ s: 'm', c, d })); this.pumpRelay(); }
  }
  pump(c) { const dc = this.ch[c], q = this.relayQ[c]; if (!dc || dc.readyState !== 'open') return; while (q.length && dc.bufferedAmount < 1e6) dc.send(q.shift()); if (q.length) dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; this.pump(c); }; else for (const w of this.waiters.splice(0)) w(); }
  async pumpRelay() { if (this.busy) return; this.busy = true; const Q = this.relayQ; while (!this.dead) { const k = Q.main.length ? 'main' : Q.live.length ? 'live' : Q.file.length ? 'file' : null; if (!k) break; try { await this.o.signal(Q[k].shift()); } catch { this.close(); } } this.busy = false; for (const w of this.waiters.splice(0)) w(); }
  /** Send a media file, one at a time. */
  sendFile(name) {
    this.files = this.files.then(async () => {
      const size = await N.mediaSize(name), step = this.mode === 'direct' ? 65536 : 60000; let at = 0; do { if (this.dead) return; const u = new Uint8Array(await N.mediaRead(name, at, step)), h = { name, at, size, done: at + u.length >= size }; if (this.mode === 'direct') { this.raw('file', 'W' + JSON.stringify(h)); this.relayQ.file.push(u); this.pump('file'); } else { this.relayQ.file.push(JSON.stringify({ s: 'f', h, d: b64(u) })); this.pumpRelay(); } at += u.length; if (this.relayQ.file.length > 8) await new Promise(r => this.waiters.push(r)); } while (at < size);
    }).catch(e => { console.warn('Sending a file:', e.message); this.send('main', { t: 'nofile', name }); });
  }
  close(quiet) { if (this.dead) return; this.dead = true; clearTimeout(this.timer); for (const c of Object.values(this.ch)) c.onclose = null; this.pc?.close(); for (const w of this.waiters.splice(0)) w(); if (!quiet) this.o.closed(); }
}
Link.patience = 12000; Link.noDirect = false;
