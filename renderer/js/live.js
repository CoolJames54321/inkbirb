// What other people are doing right now: cursors, strokes in progress, selections. None of this is saved.
import { pt, inv, mul, round } from './util.js';
import { RULER, PAD } from './timeline.js';
const spots = new Map(), subs = new Set(), painters = new Set(), me = {}; let layer = null, raf = 0, want = 0, sent = {}, inks = [], timer = 0;
export const live = {
  peers: new Map(), out: null, every: 33, // peers: id -> { id, uid, name, color, role, st, inks }
  get on() { return this.peers.size > 0; },
  /** Change what others see of this person. Only differences are sent. */
  set(o) { Object.assign(me, o); if (this.on && this.out) timer ||= setTimeout(flush, this.every); },
  everything() { sent = {}; this.set({}); },
  onChange(f) { subs.add(f); },
  /** Something came in from another person. */
  got(id, m) {
    const p = this.peers.get(id); if (!p || !m) return; if (m.set) Object.assign(p.st, m.set);
    for (const e of Array.isArray(m.ink) ? m.ink : []) { if (e.a === 'start') p.inks.set(e.i, { ...e.o, pts: [] }); const k = p.inks.get(e.i); if (!k) continue; if (e.a === 'add') k.pts.push(...e.p); if (e.a === 'all') k.pts = e.p; if (e.a === 'end') setTimeout(() => { p.inks.delete(e.i); redraw(); }, 160); } redraw(); for (const f of subs) f(m);
  },
  changed() { redraw(); for (const f of subs) f({}); if (this.on) loop(); else if (layer) layer.replaceChildren(); },
  /** A work area where cursors can be shown. to: screen -> area, from: area -> screen. */
  spot(name, o) { spots.set(name, o); },
  timelineSpot(name, tl, px, key) { this.spot(name, { el: tl.sc, key, to: e => { const p = tl.pos(e); return [p.x / px(), p.y]; }, from: (x, y) => { const r = tl.sc.getBoundingClientRect(); return [r.left + PAD + x * px() - tl.sc.scrollLeft, r.top + RULER + (y < 0 ? y : y - tl.sc.scrollTop)]; } }); subs.add(m => { if (m.set && ('t' in m.set || 'sel' in m.set || 'ghost' in m.set) && tl.el.isConnected) tl.draw(); }); },
  painterSpot(P) { const w = () => P.host.place?.(); const n = P.host.spot; if (!n) return () => { }; painters.add(P); this.spot(n, { el: P.el, key: () => w()?.k, frame: () => w()?.f, to: e => pt(inv(P.V()), ...P.css(e)), from: (x, y) => { const r = P.over.getBoundingClientRect(), [a, b] = pt(P.V(), x, y); return [r.left + a, r.top + b]; } }); return () => painters.delete(P); },
  /** Share a stroke while it is being drawn. */
  ink(P, o) {
    const w = this.on && P.host.place?.(); if (!w) return { add() { }, all() { }, end() { } }; const i = Math.random().toString(36).slice(2, 9), M = P.host.layerMat(), k = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])); let n = 0; const map = a => { const r = []; for (let j = 0; j < a.length; j += 2) { const [x, y] = pt(M, a[j], a[j + 1]); r.push(round(x, 1), round(y, 1)); } return r; }, push = e => { inks.push({ i, ...e }); this.set({}); };
    push({ a: 'start', o: { ...w, size: round(o.size * k, 1), color: o.color, op: o.op, erase: !!o.erase, fade: o.fade || 0, solid: !!o.solid } }); return { add: pts => { if (pts.length > n) { push({ a: 'add', p: map(pts.slice(n)) }); n = pts.length; } }, all: pts => { inks = inks.filter(e => e.i !== i || e.a !== 'all'); push({ a: 'all', p: map(pts) }); }, end: () => push({ a: 'end' }) };
  },
  /** Draw other people's strokes and selections on a drawing canvas. */
  paint(g, P) {
    if (!this.on) return; const w = P.host.place?.(); if (!w) return; const V = P.V(), z = P.view.z, here = o => o && o.n === w.n && o.k === w.k && o.f === w.f;
    for (const p of this.peers.values()) {
      for (const s of p.inks.values()) { if (!here(s) || s.pts.length < 2) continue; g.save(); g.lineCap = g.lineJoin = 'round'; g.lineWidth = Math.max(1, s.size * z); g.strokeStyle = g.fillStyle = s.erase ? 'rgba(255,255,255,.8)' : s.color; g.globalAlpha = s.erase ? 1 : s.op ?? 1; if (s.fade > .05 && s.pts.length < 6000) g.filter = `blur(${round(Math.min(40, s.size * s.fade * z / 5), 1)}px)`; g.beginPath(); for (let i = 0; i < s.pts.length; i += 2) g.lineTo(...pt(V, s.pts[i], s.pts[i + 1])); if (s.pts.length === 2) g.lineTo(...pt(V, s.pts[0] + .01, s.pts[1])); s.solid ? g.fill() : g.stroke(); g.restore(); }
      const b = p.st.box; if (here(b)) { g.strokeStyle = p.color; g.lineWidth = 1.5; g.beginPath(); for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) g.lineTo(...pt(mul(V, b.m), x, y)); g.closePath(); g.stroke(); }
    }
  },
  /** Called while a timeline paints: shares this person's position in it and draws everyone else's. */
  timeline(g, n, k, mine, { X, rect, row, h, height }) {
    if (!this.on) return; this.set({ tl: [n, k], t: mine.t, sel: mine.sel || null, ghost: mine.ghost || null }); g.save(); g.font = '10px Tahoma,"Segoe UI",sans-serif'; g.textBaseline = 'middle';
    for (const p of this.peers.values()) { const s = p.st; if (s.tl?.[0] !== n || s.tl[1] !== k || !tabOf(s, n)) continue; g.strokeStyle = g.fillStyle = p.color; g.lineWidth = 2; for (const id of s.sel || []) { const r = rect?.(id); if (r) g.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2); } for (const [a, d, i] of s.ghost || []) { const x = X(a), w = X(a + d) - x, y = row(i); g.globalAlpha = .3; g.fillRect(x, y, w, h); g.globalAlpha = 1; g.strokeRect(x + 1, y + 1, w - 2, h - 2); } if (typeof s.t === 'number') { const x = Math.round(X(s.t)); g.fillRect(x, 0, 1, height); const t = p.name.split(' ')[0].slice(0, 12), w = g.measureText(t).width + 6; g.fillRect(x, RULER, w, 11); g.fillStyle = '#fff'; g.fillText(t, x + 3, RULER + 6); } } g.restore();
  },
  /** ids others have selected in a place -> color */
  picked(n) { const m = new Map(); for (const p of this.peers.values()) if (p.st.pick?.[0] === n) for (const i of p.st.pick[1]) m.set(i, p); return m; }
};
const tabOf = (s, n) => s.tab === n;
const redraw = () => { want ||= requestAnimationFrame(() => { want = 0; for (const P of painters) if (P.el.isConnected) P.drawOver(); }); };
function flush() { timer = 0; if (!live.on || !live.out) return; const set = {}; let n = 0; for (const k in me) { const s = JSON.stringify(me[k] ?? null); if (sent[k] !== s) { sent[k] = s; set[k] = me[k] ?? null; n++; } } const ink = inks; inks = []; if (n || ink.length) live.out({ ...(n ? { set } : {}), ...(ink.length ? { ink } : {}) }); }
window.addEventListener('pointermove', e => { if (!live.on) return; for (const [n, s] of spots) if (s.el.isConnected && s.el.contains(e.target)) { const [x, y] = s.to(e); return live.set({ c: [n, s.key?.() ?? '', round(x, 2), round(y, 2)] }); } live.set({ c: null }); }, true);
document.addEventListener('pointerleave', () => { if (live.on) live.set({ c: null }); });
const ARROW = c => `<svg width="16" height="20" viewBox="0 0 16 20"><path d="M1 1v15l4-3.600 2.600 6 2.700-1.200-2.600-5.800H13z" fill="${c}" stroke="#fff" stroke-width="1.200"/></svg>`;
/** Move the cursors. Runs every frame so they stay in place while this person scrolls or zooms. */
function loop() {
  if (raf) return; if (!layer) { layer = document.createElement('div'); layer.id = 'cursors'; document.body.append(layer); }
  const step = () => {
    raf = 0; const seen = new Set(); for (const p of live.peers.values()) {
      const c = p.st.c, s = c && spots.get(c[0]); let el = layer.querySelector(`[data-id="${CSS.escape(p.id)}"]`); if (!s || !s.el.isConnected || !s.el.offsetWidth || (s.key?.() ?? '') !== c[1]) { el?.remove(); continue; }
      const r = s.el.getBoundingClientRect(), [x, y] = s.from(c[2], c[3]); if (x < r.left - 2 || y < r.top - 2 || x > r.right || y > r.bottom) { el?.remove(); continue; } seen.add(p.id);
      if (!el) { el = document.createElement('div'); el.className = 'cur'; el.dataset.id = p.id; el.innerHTML = ARROW(/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#0078d7'); const b = document.createElement('b'); b.style.background = p.color; el.append(b); layer.append(el); } const b = el.lastChild, t = p.name + (c[0] === 'canvas' && p.st.t !== undefined && p.st.t !== spots.get('canvas').frame?.() ? ` (frame ${p.st.t + 1})` : ''); if (b.textContent !== t) b.textContent = t; el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    } for (const e of [...layer.children]) if (!seen.has(e.dataset.id)) e.remove(); if (live.on) raf = requestAnimationFrame(step);
  }; raf = requestAnimationFrame(step);
}
