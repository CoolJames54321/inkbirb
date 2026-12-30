// Drawing surface: viewport, art tools and the select/transform tool. The host supplies the
// drawing being edited, so the storyboard and the animation tab share this code.
import { h, btn, num, select, check, drag, toast, menu, icon, row } from './ui.js';
import { tools, setTools, setOpt, setColor, usedColor, onTools, swapColors } from './color.js';
import { uid, mul, inv, pt, chain, T, Sc, ID, clamp, round, rectOf, union, mkCanvas, rgb2hex } from './util.js';
import { Mask, hardStroke, softStroke, SoftStroke, primeObj, paintMask, cell, objBox, objAt, rasterObj, primeAppend, deriveCut, isBlank, flood, limits, mapPts, ptsBox } from './raster.js';
import { hitBox, dragBox, drawBox, boxOf } from './transform.js';
import { endMerge, S } from './store.js';
import { rebase } from './sync.js';
import { live as peers } from './live.js';
import { markCopy, pasteNow } from './clip.js';

export const TOOLS = [['pixel', 'pen-line', 'Pixel pen', 'P'], ['brush', 'brush', 'Fade brush', 'B'], ['eraser', 'eraser', 'Eraser', 'E'], ['fill', 'paint-bucket', 'Fill', 'G'], ['pick', 'pipette', 'Color picker', 'I'], ['select', 'square-dashed-mouse-pointer', 'Select and transform', 'V'], ['line', 'slash', 'Line', 'L'], ['rect', 'square', 'Rectangle', 'R'], ['ellipse', 'circle', 'Ellipse', 'O'], ['hand', 'hand', 'Pan view', 'H'], ['link', 'link', 'Attach: drag from one smart object to the one that should carry it', 'A']];
export const RIG_TOOLS = ['select', 'hand', 'link'];
export const SEL_MODES = { area: ['square-dashed', 'Area'], lasso: ['lasso', 'Lasso'], object: ['spline', 'Items'], layer: ['layers', 'Layer'] };
export let clipboard = null;
let swap = null, redrawPanels = []; /** Lets the Animation tab add controls for smart objects to these panels. */
export const setSwap = s => { swap = s; s.refresh = () => { for (const f of redrawPanels) f(); }; };
const top = o => o.g?.[o.g.length - 1];
/** Ids of every object that moves with the given ones because they share a group. */
const withGroups = (objs, ids) => { const gs = new Set(objs.filter(o => ids.has(o.id) && top(o)).map(top)); return new Set(objs.filter(o => ids.has(o.id) || gs.has(top(o))).map(o => o.id)); };

export class Painter {
  constructor(host) {
    this.host = host; this.view = { z: 1, x: 0, y: 0, flip: false, flipV: false }; this.fitted = false; this.sel = null; this.live = null;
    this.stage = h('canvas'); this.over = h('canvas.ov', { tabIndex: 0, 'aria-label': 'Drawing canvas' }); this.el = h('div.stage', null, this.stage, this.over);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el); this.unspot = peers.painterSpot(this);
    this.over.addEventListener('pointerdown', e => this.down(e)); this.over.addEventListener('pointermove', e => this.hover(e)); this.over.addEventListener('pointerleave', () => { this.cur = null; this.drawOver(); });
    this.over.addEventListener('wheel', e => { e.preventDefault(); const r = this.over.getBoundingClientRect(); if (e.ctrlKey || !e.shiftKey) this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * .0015)); else { this.view.x -= e.deltaY; this.redraw(); } }, { passive: false });
    this.over.addEventListener('contextmenu', e => { e.preventDefault(); this.context(e); }); this.over.addEventListener('dblclick', e => this.host.dbl?.(e));
    this.off = onTools(y => { if (y === 'tool') { if (tools.tool !== 'select') this.deselect(); } if (y === 'opt' || y === 'tool') this.cursor(); this.drawOver(); });
  }
  destroy() { this.off(); this.ro.disconnect(); this.unspot(); }
  resize() { const r = this.el.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; this.w = r.width; this.h = r.height; this.dpr = d; for (const c of [this.stage, this.over]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); c.style.width = c.width / d + 'px'; c.style.height = c.height / d + 'px'; } if (!this.fitted || this.auto) this.fit(); this.paint(); }
  fit() { if (!this.w) return; const [w, hh] = this.host.viewSize?.() || this.host.size(), z = Math.min((this.w - 48) / w, (this.h - 48) / hh); this.view = { ...this.view, z, x: (this.w - w * z) / 2, y: (this.h - hh * z) / 2 }; this.fitted = this.auto = true; this.redraw(); }
  zoomAt(x, y, k) { this.auto = false; const z = clamp(this.view.z * k, .03, 40), r = z / this.view.z; this.view.x = x - (x - this.view.x) * r; this.view.y = y - (y - this.view.y) * r; this.view.z = z; this.redraw(); this.host.viewChanged?.(); }
  zoomTo(z) { this.zoomAt(this.w / 2, this.h / 2, z / this.view.z); }
  baseV() { const { z, flip, flipV } = this.view, d = this.dpr || 1, x = Math.round(this.view.x * d) / d, y = Math.round(this.view.y * d) / d, m = [z, 0, 0, z, x, y]; if (!flip && !flipV) return m; const [w, hh] = this.host.viewSize?.() || this.host.size(); return chain(m, T(flip ? w : 0, flipV ? hh : 0), Sc(flip ? -1 : 1, flipV ? -1 : 1)); }
  V() { const c = this.host.viewMat?.(); return c ? mul(this.baseV(), c) : this.baseV(); } // canvas -> css px
  LV() { return mul(this.V(), this.host.layerMat()); } // layer -> css px
  toLayer(e) { const r = this.over.getBoundingClientRect(); return pt(inv(this.LV()), e.clientX - r.left, e.clientY - r.top); }
  css(e) { const r = this.over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  redraw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  paint() { if (!this.w || !this.el.isConnected) return; const g = this.stage.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.stage.width, this.stage.height); this.host.render(g, mul(Sc(this.dpr), this.baseV()), this.override(), !!S.settings.smoothView && this.view.z * this.dpr < 2); this.drawOver(); if (this.view.z !== this.shownZ) { this.shownZ = this.view.z; Painter.onZoom?.(this.view.z); } }

  // ---- live content while a tool is being dragged
  override() {
    const L = this.live; if (!L) return null; if (L.parts) return new Map(L.parts.map(({ id, M, runs }, i) => [id, this.moving(i, runs, chain(inv(M), L.D, M))])); const [w, hh] = this.host.size(), l = limits(w, hh), W = l.x2 - l.x, H = l.y2 - l.y;
    if (!this.lc || this.lc.width !== W || this.lc.height !== H) { this.lc = mkCanvas(W, H); this.lcFor = null; } const g = this.lc.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const out = { c: this.lc, x: l.x, y: l.y, w: W, h: H }, r = L.flush?.(), base = this.host.objs(); let clipped = false;
    if (L.flush && this.lcFor === L && this.lcBase === base) { if (!r) return out; g.save(); g.beginPath(); g.rect(...r); g.clip(); g.clearRect(...r); clipped = true; } else g.clearRect(0, 0, W, H); // only repaint what changed
    this.lcFor = L; this.lcBase = base; g.translate(-l.x, -l.y);
    const put = r => { if (r) g.drawImage(r.c, r.x, r.y); };
    if (L.runs) for (const r of L.runs) { g.setTransform(1, 0, 0, 1, -l.x, -l.y); if (r.sel) g.transform(...L.D); g.imageSmoothingEnabled = true; put(cell(r.objs, w, hh)); }
    else { put(cell(this.host.objs() || [], w, hh)); if (L.c) { if (L.erase) g.globalCompositeOperation = 'destination-out'; g.globalAlpha = L.op; g.drawImage(L.c, L.x, L.y); } }
    if (clipped) g.restore(); return out;
  }
  /** One layer's strokes while a selection across layers is dragged. D is the move in that layer's own space. */
  moving(i, runs, D) {
    const [w, hh] = this.host.size(), l = limits(w, hh), W = l.x2 - l.x, H = l.y2 - l.y, a = this.lcs ||= []; if (a[i]?.width !== W || a[i].height !== H) a[i] = mkCanvas(W, H); const c = a[i], g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    for (const r of runs) { g.setTransform(1, 0, 0, 1, -l.x, -l.y); if (r.sel) g.transform(...D); const q = cell(r.objs, w, hh); if (q) g.drawImage(q.c, q.x, q.y); } return { c, x: l.x, y: l.y, w: W, h: H };
  }
  guides(g) {
    const [w, hh] = this.host.viewSize?.() || this.host.size(), { z, x, y } = this.view, W = w * z, H = hh * z, o = S.settings.overlays || {}; g.lineWidth = 1; g.strokeStyle = '#000'; g.strokeRect(Math.round(x) - .5, Math.round(y) - .5, Math.round(W) + 1, Math.round(H) + 1);
    const L = (a, b, c, d) => { g.moveTo(x + a * W, y + b * H); g.lineTo(x + c * W, y + d * H); }; g.strokeStyle = 'rgba(0,110,200,.55)'; g.beginPath();
    if (o.grid) { const s = Math.max(8, Math.round(w / 32)) * z; for (let i = s; i < W; i += s) { g.moveTo(x + i, y); g.lineTo(x + i, y + H); } for (let i = s; i < H; i += s) { g.moveTo(x, y + i); g.lineTo(x + W, y + i); } } if (o.center) { L(.5, .45, .5, .55); const k = .1 * H / W / 2; L(.5 - k, .5, .5 + k, .5); } if (o.thirds) for (const t of [1 / 3, 2 / 3]) { L(t, 0, t, 1); L(0, t, 1, t); } g.stroke(); if (o.safe) for (const k of [.05, .1]) g.strokeRect(x + W * k, y + H * k, W * (1 - 2 * k), H * (1 - 2 * k));
  }
  // ---- overlay: selection box, brush cursor
  drawOver() {
    const g = this.over.getContext('2d'); if (!this.w) return; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h); this.guides(g); this.host.overlay?.(g, this.V()); peers.paint(g, this);
    const s = this.sel, V = this.LV(); if (peers.on) { const w = this.host.place?.(), hb = !s && tools.tool === 'select' && this.host.box?.(), m = s ? mul(this.host.layerMat(), s.B) : hb ? this.hostB || hb.B : null; if (w) peers.set({ box: m ? { ...w, m: m.map(v => round(v, 2)) } : null }); }
    if (this.marq) { g.setLineDash([5, 4]); for (const [c, o] of [['#000', 0], ['#fff', 4.5]]) { g.strokeStyle = c; g.lineDashOffset = o; g.beginPath(); for (let i = 0; i < this.marq.length; i += 2) g.lineTo(...pt(V, this.marq[i], this.marq[i + 1])); if (!this.lassoing) g.closePath(); g.stroke(); } g.setLineDash([]); }
    if (s && !this.live?.hideBox) { if (s.poly && !this.live) { g.setLineDash([5, 4]); g.strokeStyle = '#4fb3ea'; g.beginPath(); for (let i = 0; i < s.poly.length; i += 2) g.lineTo(...pt(V, s.poly[i], s.poly[i + 1])); g.closePath(); g.stroke(); g.setLineDash([]); } if (s.ids && !this.live) { const objs = this.host.objs() || []; g.strokeStyle = 'rgba(79,179,234,.45)'; g.lineWidth = 1; if (s.ids.size > 1 && s.ids.size < 60) for (const o of objs) if (s.ids.has(o.id)) { const b = objBox(o); g.beginPath(); for (const p of [[b.x, b.y], [b.x2, b.y], [b.x2, b.y2], [b.x, b.y2]]) g.lineTo(...pt(V, ...p)); g.closePath(); g.stroke(); } } drawBox(g, s.B, V); }
    const hb = !s && tools.tool === 'select' && this.host.box?.(); if (hb) drawBox(g, this.hostB || hb.B, this.V(), hb.color);
    if (this.cur && !this.panning && ['pixel', 'brush', 'eraser'].includes(tools.tool)) { const o = tools.set[tools.tool], [x, y] = this.cur, m = this.LV(), r = Math.max(1.5, o.size / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))); for (const [c, d] of [['rgba(0,0,0,.6)', .7], ['rgba(255,255,255,.9)', -.3]]) { g.strokeStyle = c; g.lineWidth = 1; g.beginPath(); g.arc(x, y, Math.max(1, r + d), 0, 7); g.stroke(); } if (tools.tool === 'brush' && o.fade > 5 && r > 12) { g.strokeStyle = 'rgba(128,128,128,.6)'; g.setLineDash([3, 3]); g.beginPath(); g.arc(x, y, r * (1 - o.fade / 100), 0, 7); g.stroke(); g.setLineDash([]); } }
    if (this.sampled) { const [x, y] = this.cur || [0, 0]; g.beginPath(); g.arc(x, y - 34, 16, 0, 7); g.fillStyle = this.sampled; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 1; g.strokeStyle = '#000'; g.stroke(); }
  }
  cursor(hit, own) { const t = tools.tool; if (own) { this.over.style.cursor = this.panning ? 'grabbing' : this.space ? 'grab' : own || 'default'; return; } this.over.style.cursor = this.space || t === 'hand' ? (this.panning ? 'grabbing' : 'grab') : t === 'select' ? hit?.cursor || 'crosshair' : ['pixel', 'brush', 'eraser'].includes(t) ? 'none' : 'crosshair'; }
  hover(e) { this.cur = this.css(e); const own = !e.buttons && this.host.hoverCursor?.(e); if (own) this.cursor(null, own); else if (tools.tool === 'select' && !e.buttons) this.cursor(this.hit(e)); else if (!e.buttons) this.cursor(); this.host.hover?.(this.toLayer(e)); this.drawOver(); }
  hit(e) { const [x, y] = this.css(e); if (this.sel) return hitBox(this.sel.B, this.LV(), x, y); const hb = this.host.box?.(); return hb ? hitBox(hb.B, this.V(), x, y) : null; }

  down(e) {
    this.over.focus({ preventScroll: true }); this.cur = this.css(e);
    if (e.button === 1 || this.space || (tools.tool === 'hand' && e.button === 0)) return this.pan(e);
    if (e.button !== 0) return; if (this.host.grab?.(e)) return; const t = tools.tool; if (t === 'link') return;
    if (t === 'pick' || (e.altKey && t !== 'select')) return this.pick(e);
    if (t === 'select') return this.selectDown(e);
    const why = this.host.block?.(); if (why) return toast(why);
    if (t === 'fill') return this.fill(e); if (!this.host.begin?.(t)) { if (this.host.objs() === null) return; }
    if (['line', 'rect', 'ellipse'].includes(t)) return this.shape(e); this.stroke(e);
  }
  pan(e) { e.preventDefault(); this.panning = this.panned = true; this.auto = false; this.cursor(); const x = e.clientX - this.view.x, y = e.clientY - this.view.y; drag(e, ev => { this.view.x = ev.clientX - x; this.view.y = ev.clientY - y; this.redraw(); }, () => { this.panning = false; this.cursor(); }); }
  pick(e) {
    const [w, hh] = this.host.size(), c = this.host.flat(), g = c.getContext('2d', { willReadFrequently: true });
    const at = ev => { const [x, y] = pt(inv(this.V()), ...this.css(ev)); this.cur = this.css(ev); if (x < 0 || y < 0 || x >= w || y >= hh) return; const d = g.getImageData(Math.floor(x), Math.floor(y), 1, 1).data; if (d[3]) { this.sampled = rgb2hex(d[0], d[1], d[2]); } this.drawOver(); };
    at(e); drag(e, at, () => { if (this.sampled) setColor(this.sampled); this.sampled = null; this.drawOver(); });
  }
  /** Buffers for a live stroke are kept between strokes; only the area that was used gets cleared. */
  mask(soft) {
    const [w, hh] = this.host.size(), l = limits(w, hh), W = l.x2 - l.x, H = l.y2 - l.y; let p = this.pool;
    if (!p || p.m.w !== W || p.m.h !== H) p = this.pool = { m: new Mask(l.x, l.y, W, H), c: mkCanvas(W, H) }; if (p.used) { const [x, y, x2, y2] = p.used; for (let r = y; r < y2; r++) { p.m.data.fill(0, r * W + x, r * W + x2); p.sum?.fill(0, r * W + x, r * W + x2); } p.c.getContext('2d').clearRect(x, y, x2 - x, y2 - y); p.used = null; }
    if (soft) p.sum ||= new Float32Array(W * H); p.m.sum = null; return p;
  }
  stroke(e) {
    const t = tools.tool, o = tools.set[t], erase = t === 'eraser', hard = t === 'pixel' || (erase && o.hard), fade = (o.fade || 0) / 100, pool = this.mask(!hard && fade > 0), m = pool.m, c = pool.c, g = c.getContext('2d'), color = erase ? '#000000' : tools.color, q = 1 - o.smooth / 115;
    let p = this.toLayer(e), raw = [p], pts = [...p], target = p, start = p, done = 0, dirty = null; const soft = hard ? null : new SoftStroke(m, o.size / 2, fade, pool.sum); if (soft) m.sum = soft.sum;
    const mark = r => { if (!r) return; const b = [r[0], r[1], r[0] + r[2], r[1] + r[3]], j = a => a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b; dirty = j(dirty); pool.used = j(pool.used); };
    // Points are only collected as the mouse moves. Pixels are worked out once per screen refresh.
    const flush = () => {
      if (done < pts.length) {
        if (soft) { for (; done < pts.length; done += 2) soft.to(pts[done], pts[done + 1]); mark(soft.take()); }
        else { const from = Math.max(0, done - 2), b = ptsBox(pts.slice(from)), r = o.size / 2 + 3; hardStroke(m, pts, o.size, ID, from); done = pts.length; const x = clamp(Math.floor(b.x - r) - m.x, 0, m.w), y = clamp(Math.floor(b.y - r) - m.y, 0, m.h), x2 = clamp(Math.ceil(b.x2 + r) - m.x, 0, m.w), y2 = clamp(Math.ceil(b.y2 + r) - m.y, 0, m.h); if (x2 > x && y2 > y) mark([x, y, x2 - x, y2 - y]); }
      }
      const d = dirty; dirty = null; if (!d) return null; const r = [d[0], d[1], d[2] - d[0], d[3] - d[1]]; paintMask(g, m, color, r); return r;
    };
    const push = n => { // smooth corners between samples with quadratic curves
      raw.push(n); const k = raw.length; if (k < 3) return; const a = raw[k - 3], b = raw[k - 2], s = k === 3 ? a : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], f = [(b[0] + n[0]) / 2, (b[1] + n[1]) / 2], N = clamp(Math.ceil(Math.hypot(f[0] - s[0], f[1] - s[1]) / 3), 1, 24);
      for (let i = 1; i <= N; i++) { const u = i / N, v = 1 - u; pts.push(v * v * s[0] + 2 * u * v * b[0] + u * u * f[0], v * v * s[1] + 2 * u * v * b[1] + u * u * f[1]); }
    };
    this.live = { c, x: m.x, y: m.y, op: (erase ? 100 : o.op) / 100, erase, flush }; this.redraw(); const ink = peers.ink(this, { size: o.size, color, op: this.live.op, erase, fade: hard ? 0 : fade }); ink.add(pts);
    drag(e, ev => {
      for (const v of ev.getCoalescedEvents?.() || [ev]) { let n = this.toLayer(v); if (ev.shiftKey) { const a = Math.abs(n[0] - start[0]) > Math.abs(n[1] - start[1]); n = a ? [n[0], start[1]] : [start[0], n[1]]; } target = n; const l = [p[0] + (n[0] - p[0]) * q, p[1] + (n[1] - p[1]) * q]; if (Math.hypot(l[0] - p[0], l[1] - p[1]) * this.view.z < .7) continue; p = l; push(p); }
      this.cur = this.css(ev); this.redraw(); ink.add(pts);
    }, () => {
      if (raw.length > 1) { if (Math.hypot(target[0] - p[0], target[1] - p[1]) > .5) push(target); pts.push(...raw[raw.length - 1]); }
      ink.add(pts); ink.end(); flush(); if (soft) { soft.stamp(pts[pts.length - 2], pts[pts.length - 1]); mark(soft.take()); flush(); }
      if (erase) { if (m.sum && pool.used) m.fold(pool.used); this.commitErase({ pts: pts.map(v => round(v, 1)), size: o.size, hard, fade }, m); }
      else { const u = pool.used; this.append({ t: 's', pts: pts.map(v => round(v, 1)), size: o.size, hard, fade, color, op: o.op / 100 }, t === 'pixel' ? 'Pixel pen' : 'Brush', false, u && (() => { const w = u[2] - u[0], h2 = u[3] - u[1], k = mkCanvas(w, h2); k.getContext('2d', { willReadFrequently: true }).drawImage(c, -u[0], -u[1]); return { c: k, x: m.x + u[0], y: m.y + u[1], w, h: h2 }; })()); usedColor(color); }
      this.live = null; this.redraw();
    });
  }
  append(o, label, bottom, drawn) {
    const prev = this.host.objs() || [], obj = { id: uid('o'), m: ID, cuts: [], ...o }, next = bottom ? [obj, ...prev] : [...prev, obj]; if (drawn) primeObj(obj, drawn); this.host.setObjs(label, next); if (!bottom) primeAppend(prev, next, ...this.host.size()); return obj;
  }
  commitErase(s, mask) {
    const [w, hh] = this.host.size(), objs = this.host.objs() || [], b = ptsBox(s.pts), r = s.size / 2 + 1; let changed = false;
    const next = objs.map(o => {
      const q = objBox(o), x0 = Math.max(q.x, b.x - r), y0 = Math.max(q.y, b.y - r), x1 = Math.min(q.x2, b.x2 + r), y1 = Math.min(q.y2, b.y2 + r); if (x1 <= x0 || y1 <= y0) return o;
      const R = rasterObj(o, w, hh); if (!R) return o; const ax = Math.max(R.x, Math.floor(x0)), ay = Math.max(R.y, Math.floor(y0)), aw = Math.min(R.x + R.w, Math.ceil(x1)) - ax, ah = Math.min(R.y + R.h, Math.ceil(y1)) - ay; if (aw <= 0 || ah <= 0) return o;
      const d = R.c.getContext('2d').getImageData(ax - R.x, ay - R.y, aw, ah).data; let hit = false; for (let y = 0; y < ah && !hit; y++) for (let x = 0; x < aw; x++) if (d[(y * aw + x) * 4 + 3] && mask.data[(y + ay - mask.y) * mask.w + x + ax - mask.x]) { hit = true; break; } if (!hit) return o;
      changed = true; const n = { ...o, cuts: [...(o.cuts || []), { k: 'e', ...s, m: inv(o.m) }] }; deriveCut(o, n); return isBlank(n, w, hh) ? null : n;
    }).filter(Boolean);
    if (changed) this.host.setObjs('Erase', next);
  }
  shape(e) {
    const t = tools.tool, o = tools.set.shape, s = this.toLayer(e), solid = o.solid && t !== 'line', color = tools.color, [w, hh] = this.host.size(), l = limits(w, hh), c = mkCanvas(l.x2 - l.x, l.y2 - l.y); let pts = [...s, ...s];
    const build = ev => {
      let [x, y] = this.toLayer(ev); if (ev.shiftKey) { if (t === 'line') { const a = Math.round(Math.atan2(y - s[1], x - s[0]) / (Math.PI / 12)) * Math.PI / 12, d = Math.hypot(x - s[0], y - s[1]); x = s[0] + Math.cos(a) * d; y = s[1] + Math.sin(a) * d; } else { const d = Math.max(Math.abs(x - s[0]), Math.abs(y - s[1])); x = s[0] + d * Math.sign(x - s[0] || 1); y = s[1] + d * Math.sign(y - s[1] || 1); } }
      const [a, b] = ev.altKey && t !== 'line' ? [2 * s[0] - x, 2 * s[1] - y] : s;
      if (t === 'line') pts = [a, b, x, y]; else if (t === 'rect') pts = [a, b, x, b, x, y, a, y, a, b]; else { pts = []; const rx = (x - a) / 2, ry = (y - b) / 2, N = clamp(Math.ceil((Math.abs(rx) + Math.abs(ry)) / 3), 16, 240); for (let i = 0; i <= N; i++) { const k = i / N * Math.PI * 2; pts.push(a + rx + Math.cos(k) * rx, b + ry + Math.sin(k) * ry); } }
      const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (solid) { g.fillStyle = color; g.beginPath(); for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i] - l.x, pts[i + 1] - l.y); g.fill(); }
      else { const q = ptsBox(pts), r = o.size / 2 + 2, m = new Mask(q.x - r, q.y - r, q.x2 - q.x + 2 * r + 1, q.y2 - q.y + 2 * r + 1); o.soft ? softStroke(m, pts, o.size / 2, 0) : hardStroke(m, pts, o.size); const k = mkCanvas(m.w, m.h); paintMask(k.getContext('2d'), m, color); g.drawImage(k, m.x - l.x, m.y - l.y); }
      this.redraw();
    };
    this.live = { c, x: l.x, y: l.y, op: 1 }; build(e); let moved = false; const ink = peers.ink(this, { size: solid ? 1 : o.size, color, op: 1, solid });
    drag(e, ev => { moved = true; build(ev); ink.all(pts); }, () => { ink.end();
      this.live = null; if (!moved) return this.redraw(); usedColor(color); const label = { line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse' }[t];
      if (solid) { const q = ptsBox(pts), x = Math.floor(q.x), y = Math.floor(q.y), W = Math.ceil(q.x2) - x, H = Math.ceil(q.y2) - y; if (W < 1 || H < 1) return this.redraw(); const k = mkCanvas(W, H), g = k.getContext('2d'); g.beginPath(); for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i] - x, pts[i + 1] - y); g.fill(); const d = g.getImageData(0, 0, W, H).data, rle = []; let on = 0, n = 0; for (let i = 3; i < d.length; i += 4) { const v = d[i] > 127 ? 1 : 0; if (v === on) n++; else { rle.push(n); on = v; n = 1; } } rle.push(n); this.append({ t: 'f', x, y, w: W, h: H, rle, color, op: 1 }, label); }
      else this.append({ t: 's', pts: pts.map(v => round(v, 1)), size: o.size, hard: !o.soft, fade: 0, color, op: 1 }, label); this.redraw();
    });
  }
  /** Erase what a fill would have covered. Color goes right up to and under the lines around it, and those lines are kept whole. */
  eraseFill(objs, img, x, y, o) {
    const [w, hh] = this.host.size(), tight = flood(img, x, y, { tol: o.tol, gap: o.gap, grow: 0 }), wide = tight && flood(img, x, y, { tol: o.tol, gap: o.gap, grow: 2 }); if (!wide) return; const on = objAt(objs, x + .5, y + .5, w, hh, 0); if (!on) return toast('There is nothing here to erase on this layer.'); let changed = false;
    const next = objs.map(q => {
      const r = q === on || (q.t === 'f' && on.t === 'f') ? wide : tight, R = rasterObj(q, w, hh); if (!R || R.wait) return q; const ax = Math.max(R.x, r.x), ay = Math.max(R.y, r.y), aw = Math.min(R.x + R.w, r.x + r.w) - ax, ah = Math.min(R.y + R.h, r.y + r.h) - ay; if (aw <= 0 || ah <= 0) return q;
      const d = R.c.getContext('2d').getImageData(ax - R.x, ay - R.y, aw, ah).data; let hit = false; for (let j = 0; j < ah && !hit; j++) for (let i = 0; i < aw; i++) if (d[(j * aw + i) * 4 + 3] && r.area[(j + ay) * w + i + ax]) { hit = true; break; } if (!hit) return q;
      changed = true; const n = { ...q, cuts: [...(q.cuts || []), { k: 'r', x: r.x, y: r.y, w: r.w, h: r.h, rle: r.rle, m: inv(q.m) }] }; deriveCut(q, n); return isBlank(n, w, hh) ? null : n;
    }).filter(Boolean); if (changed) this.host.setObjs('Erase fill', next); this.redraw();
  }
  fill(e) {
    const [w, hh] = this.host.size(), o = tools.set.fill, p = this.toLayer(e), x = Math.floor(p[0]), y = Math.floor(p[1]); if (x < 0 || y < 0 || x >= w || y >= hh) return; if (o.erase && !this.host.objs()?.length) return toast('There is nothing here to erase on this layer.');
    if (this.host.objs() === null && !this.host.begin?.('fill')) return; const c = mkCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }), objs = this.host.objs() || [], own = cell(objs, w, hh);
    if (o.all) { g.setTransform(...inv(this.host.layerMat())); g.drawImage(this.host.flat(), 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); } else if (own) g.drawImage(own.c, own.x, own.y);
    if (o.erase) return this.eraseFill(objs, g.getImageData(0, 0, w, hh), x, y, o); let empty = true; if (own) { const d = own.c.getContext('2d'); if (x >= own.x && y >= own.y && x < own.x + own.w && y < own.y + own.h) empty = d.getImageData(x - own.x, y - own.y, 1, 1).data[3] < 128; }
    const r = flood(g.getImageData(0, 0, w, hh), x, y, { tol: o.tol, gap: o.gap, grow: empty ? 2 : 1 }); if (!r) return; delete r.area;
    this.append({ t: 'f', ...r, color: tools.color, op: 1 }, 'Fill', empty); usedColor(tools.color); this.redraw(); // fills on empty areas go under the lines
  }

  // ---- select / transform
  deselect() { if (this.sel) { this.sel = null; this.host.selChanged?.(); this.drawOver(); } }
  setSel(s) { this.sel = s; this.host.selChanged?.(); this.drawOver(); }
  selectIds(ids) { const objs = this.host.objs() || []; ids = withGroups(objs, new Set(ids)); let u = null; for (const o of objs) if (ids.has(o.id)) u = union(u, objBox(o)); this.setSel(u ? { ids, B: boxOf(u) } : null); }
  /** Keep the selection valid after undo, redo or a frame change. */
  resync(full) { const s = this.sel; if (!s) return; const objs = this.host.objs() || []; if (s.key !== undefined && s.key !== this.host.key()) return this.deselect(); if (!s.ids) return full && this.deselect(); const have = objs.filter(o => s.ids.has(o.id)); if (!have.length) return this.deselect(); if (full) this.selectIds(have.map(o => o.id)); }
  /** Cut an area selection out of the strokes it crosses so it can move on its own. */
  float() { const s = this.sel; if (!s || s.ids) return this.host.objs() || []; const { out, ids } = this.carve(this.host.objs() || [], s); this.sel = { ...s, ids, floated: true }; return out; }
  /** Split a list of strokes along a selection: the new list, and the ids of the parts inside. */
  carve(objs, s) {
    if (s.ids) return { out: objs, ids: s.ids }; const [w, hh] = this.host.size(), P = s.poly, b = ptsBox(P), ids = new Set(), out = [];
    for (const o of objs) {
      const q = objBox(o); if (q.x >= b.x2 || q.x2 <= b.x || q.y >= b.y2 || q.y2 <= b.y) { out.push(o); continue; }
      if (s.rect && q.x >= b.x && q.y >= b.y && q.x2 <= b.x2 && q.y2 <= b.y2) { ids.add(o.id); out.push(o); continue; }
      const m = inv(o.m), a = { ...o, cuts: [...(o.cuts || []), { k: 'n', poly: P, m }] }, z = { ...o, cuts: [...(o.cuts || []), { k: 'x', poly: P, m }] };
      if (isBlank(a, w, hh)) { out.push(o); continue; } if (isBlank(z, w, hh)) { ids.add(o.id); out.push(o); continue; } a.id = uid('o'); if (a.g) a.g = []; out.push(z, a); ids.add(a.id);
    }
    return { out, ids };
  }
  selectDown(e) {
    const mode = tools.set.select.mode, hit = this.hit(e), p = this.toLayer(e), hb = !this.sel && this.host.box?.();
    if (hb) { // whole layer or camera
      if (!hit) return this.host.boxMiss?.(e); const s = pt(inv(this.V()), ...this.css(e)); let B = hb.B, ch = false;
      return drag(e, ev => { const q = pt(inv(this.V()), ...this.css(ev)); B = dragBox(hb.B, hit, s, q, { shift: ev.shiftKey, alt: ev.altKey, uniform: hb.uniform }); this.hostB = B; ch = true; hb.apply(mul(B, inv(hb.B)), B); }, () => { this.hostB = null; if (ch) endMerge(); this.redraw(); });
    }
    const why = this.host.block?.(); if (why) return toast(why); if (this.host.objs() === null && ['object', 'layer'].includes(mode)) { this.host.click?.(e); return; }
    if (this.sel && hit) {
      const B0 = this.sel.B, before = this.host.objs() || [], sel0 = this.sel; let D = ID, B = B0, objs = null, moved = false; const s = p;
      if (mode === 'object' && hit.type === 'move' && e.shiftKey) { const o = objAt(before, ...p, ...this.host.size()); if (o) return this.toggle(o); }
      if (mode !== 'object') hit.snap = true;
      return drag(e, ev => {
        const q = this.toLayer(ev); if (!moved && Math.hypot(q[0] - s[0], q[1] - s[1]) * this.view.z < 2) return;
        if (!moved) { moved = true; objs = this.float(); if (ev.altKey && hit.type === 'move') { const ids = new Set(); objs = objs.flatMap(o => { if (!this.sel.ids.has(o.id)) return [o]; const n = { ...o, id: uid('o') }; ids.add(n.id); return [o, n]; }); this.sel = { ...this.sel, ids }; hit.dup = true; } const split = (list, is) => { const runs = []; for (const o of list) { const k = is(o), l = runs[runs.length - 1]; if (l && l.sel === k) l.objs.push(o); else runs.push({ sel: k, objs: [o] }); } return runs; }, on = o => this.sel.ids.has(o.id);
          if (this.host.many?.()) { const by = new Map(); for (const o of objs) by.has(o._l) ? by.get(o._l).push(o) : by.set(o._l, [o]); this.live = { parts: this.host.many().filter(l => by.get(l.id)?.some(on)).map(l => { const list = by.get(l.id), own = this.host.part(list).get(l.id), sel = new Set(own.filter((_, i) => on(list[i]))); return { id: l.id, M: this.host.matOf(l), runs: split(own, o => sel.has(o)) }; }), D }; }
          else this.live = { runs: split(objs, on), D }; }
        B = dragBox(B0, hit, s, q, { shift: ev.shiftKey, alt: ev.altKey && !hit.dup }); D = mul(B, inv(B0)); this.live.D = D; this.sel = { ...this.sel, B, poly: null }; this.redraw();
      }, ev => {
        this.live = null; if (!moved) { if (mode === 'object') { const o = objAt(before, ...p, ...this.host.size()); if (o) this.selectIds([o.id]); } return; }
        if (!this.sel.ids.size) { this.setSel({ ...sel0, B, poly: mapPts(D, sel0.poly), rect: sel0.rect && !D[1] && !D[2] }); return this.redraw(); }
        const ids = this.sel.ids; this.host.setObjs({ move: hit.dup ? 'Duplicate' : 'Move', scale: 'Scale', rotate: 'Rotate' }[hit.type], rebase(before, objs.map(o => ids.has(o.id) ? { ...o, m: mul(D, o.m) } : o), this.host.objs() || [])); this.sel.key = this.host.key(); this.host.selChanged?.(); this.redraw();
      });
    }
    // no handle hit: deselect, then start a new marquee
    const had = this.sel; if (!(mode === 'object' && e.shiftKey)) this.deselect(); let far = false; const lasso = mode === 'lasso', path = [...p]; this.lassoing = lasso;
    if (mode === 'object') { const o = objAt(this.host.objs(), ...p, ...this.host.size()); if (o) { if (e.shiftKey && had) return this.toggle(o); this.selectIds([o.id]); this.sel.key = this.host.key(); return this.selectDown(e); } }
    drag(e, ev => { const q = this.toLayer(ev); if (!far && Math.hypot(q[0] - p[0], q[1] - p[1]) * this.view.z < 4) return; far = true; if (lasso) path.push(...q); const r = v => Math.round(v), [w, hh] = this.host.size(); this.marq = lasso ? path : [r(p[0]), r(p[1]), r(q[0]), r(p[1]), r(q[0]), r(q[1]), r(p[0]), r(q[1])]; this.drawOver(); }, () => {
      const P = this.marq; this.marq = null; this.lassoing = false; if (!far) this.host.click?.(e); if (!far || !P) return this.drawOver(); const b = ptsBox(P); if (b.x2 - b.x < 1 || b.y2 - b.y < 1) return this.drawOver();
      if (mode === 'object') { const ids = (this.host.objs() || []).filter(o => { const q = objBox(o); if (q.x > b.x2 || q.x2 < b.x || q.y > b.y2 || q.y2 < b.y) return false; const r = rasterObj(o, ...this.host.size()); if (!r) return false; const x = Math.max(r.x, b.x), y = Math.max(r.y, b.y), w = Math.min(r.x + r.w, b.x2) - x, hh = Math.min(r.y + r.h, b.y2) - y; if (w < 1 || hh < 1) return false; const d = r.c.getContext('2d').getImageData(x - r.x, y - r.y, w, hh).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) return true; return false; }).map(o => o.id); this.selectIds([...ids, ...(e.shiftKey && had?.ids ? had.ids : [])]); if (this.sel) this.sel.key = this.host.key(); }
      else this.setSel({ poly: P, rect: !lasso, B: boxOf(b), key: this.host.key() });
    });
  }
  toggle(o) { const g = withGroups(this.host.objs(), new Set([o.id])), ids = new Set(this.sel?.ids || []); const has = ids.has(o.id); for (const i of g) has ? ids.delete(i) : ids.add(i); this.selectIds(ids); if (this.sel) this.sel.key = this.host.key(); }
  /** Replace the selected objects using fn(obj) -> obj | null. */
  edit(label, fn) { if (!this.sel) return false; const objs = this.float(), ids = this.sel.ids; if (!ids.size) { this.deselect(); return true; } this.host.setObjs(label, objs.map(o => ids.has(o.id) ? fn(o) : o).filter(Boolean)); this.resync(true); if (this.sel) this.sel.key = this.host.key(); this.redraw(); return true; }
  warp(label, D) { const [cx, cy] = pt(this.sel.B, .5, .5), M = chain(T(cx, cy), D, T(-cx, -cy)); return this.edit(label, o => ({ ...o, m: mul(M, o.m) })); }
  remove() { return this.edit('Delete selection', () => null); }
  copy(own) { if (!this.sel) return false; if (!own) markCopy(); const s = this.sel, all = this.host.copyArea?.(s); if (all) clipboard = Object.assign(all, { page: true }); else { const objs = this.float(), ids = this.sel.ids; clipboard = Object.assign(objs.filter(o => ids.has(o.id)), { page: !!this.host.many?.() }); this.sel = s; } this.host.copied?.(); if (clipboard.length) toast(clipboard.length === 1 ? 'Copied 1 item' : `Copied ${clipboard.length} items`); else toast('There is nothing in the selection.'); return true; }
  paste(objs = clipboard, label = 'Paste') { if (!objs?.length) return false; if (tools.set.select.all && this.host.many) { setTools({ tool: 'select' }); if (tools.set.select.mode === 'layer') setOpt('select', { mode: 'object' }); } this.host.beforePaste?.(); if (objs.page) { const I = inv(this.host.layerMat()); objs = objs.map(o => ({ ...o, m: mul(I, o.m) })); } const why = this.host.block?.(); if (why) { toast(why); return true; } if (this.host.objs() === null && !this.host.begin?.('paste')) return true; const gm = new Map(), many = !!this.host.many?.(), n = objs.map(({ _l, ...o }) => ({ ...o, ...(many && _l && { _l }), id: uid('o'), g: (o.g || []).map(g => gm.get(g) || (gm.set(g, uid('g')), gm.get(g))) })); this.host.setObjs(label, [...(this.host.objs() || []), ...n]); setTools({ tool: 'select' }); if (tools.set.select.mode === 'layer') setOpt('select', { mode: 'object' }); this.selectIds(n.map(o => o.id)); if (this.sel) this.sel.key = this.host.key(); this.redraw(); return true; }
  selectAll() { setTools({ tool: 'select' }); if (tools.set.select.mode === 'layer') setOpt('select', { mode: 'object' }); this.selectIds((this.host.objs() || []).map(o => o.id)); if (this.sel) this.sel.key = this.host.key(); }
  group() {
    if (!this.sel) return; const objs = this.float(), ids = this.sel.ids; if (!ids.size) return this.deselect(); const g = uid('g'), last = objs.reduce((r, o, i) => ids.has(o.id) ? i : r, -1);
    const inside = objs.filter(o => ids.has(o.id)).map(o => ({ ...o, g: [...(o.g || []), g] })); // grouped strokes are stacked together
    this.host.setObjs('Group', [...objs.slice(0, last + 1).filter(o => !ids.has(o.id)), ...inside, ...objs.slice(last + 1)]); this.selectIds(inside.map(o => o.id)); this.sel.key = this.host.key(); setOpt('select', { mode: 'object' }); toast(`Grouped ${inside.length} item${inside.length > 1 ? 's' : ''}`); this.redraw();
  }
  ungroup() { if (!this.sel?.ids) return; const ids = [...this.sel.ids]; this.edit('Ungroup', o => o.g?.length ? { ...o, g: o.g.slice(0, -1) } : o); toast('Ungrouped'); this.selectIds(ids); if (this.sel) this.sel.key = this.host.key(); }
  order(dir) { if (!this.sel) return; const objs = this.float(), ids = this.sel.ids, a = objs.filter(o => ids.has(o.id)), b = objs.filter(o => !ids.has(o.id)); this.host.setObjs(dir > 0 ? 'Bring to front' : 'Send to back', dir > 0 ? [...b, ...a] : [...a, ...b]); this.redraw(); }
  context(e) {
    if (this.host.context?.(e)) return;
    if (tools.tool !== 'select') return; const s = this.sel, grouped = s?.ids && (this.host.objs() || []).some(o => s.ids.has(o.id) && o.g?.length);
    menu(e, [{ label: 'Cut', key: 'Ctrl+X', disabled: !s, on: () => { this.copy(); this.remove(); } }, { label: 'Copy', key: 'Ctrl+C', disabled: !s, on: () => this.copy() }, { label: 'Paste', key: 'Ctrl+V', on: pasteNow }, { label: 'Delete', key: 'Del', disabled: !s, on: () => this.remove() }, '-',
    { label: 'Group', icon: 'group', key: 'Ctrl+G', disabled: !s, on: () => this.group() }, { label: 'Ungroup', icon: 'ungroup', key: 'Ctrl+Shift+G', disabled: !grouped, on: () => this.ungroup() }, '-', { label: 'Bring to front', disabled: !s, on: () => this.order(1) }, { label: 'Send to back', disabled: !s, on: () => this.order(-1) }, { label: 'Recolor with current color', disabled: !s, on: () => this.edit('Recolor', o => o.t === 'i' ? o : ({ ...o, color: tools.color })) }, ...(this.host.menu?.() || [])]);
  }
  key(e) {
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (k === ' ' && !e.repeat) { this.space = true; this.panned = false; this.spaceAt = performance.now(); this.cursor(); return true; } if (k === ' ') return true;
    if (c) { if (k === 'c') return this.copy(); if (k === 'x') { if (this.copy()) return this.remove(); return false; } if (k === 'v') return this.paste(); if (k === 'd' && this.sel) { this.copy(true); return this.paste(clipboard, 'Duplicate'); } if (k === 'a') { this.selectAll(); return true; } if (k === 'g') { e.shiftKey ? this.ungroup() : this.group(); return true; } if (k === '0') { this.fit(); return true; } if (k === '1') { this.zoomTo(1); return true; } if (k === '=' || k === '+') { this.zoomTo(this.view.z * 1.25); return true; } if (k === '-') { this.zoomTo(this.view.z / 1.25); return true; } return false; }
    if ((k === 'delete' || k === 'backspace') && this.sel) return this.remove(); if (k === 'escape' && this.sel) { this.deselect(); return true; } if (k === 'enter' && this.sel) { this.deselect(); return true; }
    if (this.sel && k.startsWith('arrow')) { const n = e.shiftKey ? 10 : 1, d = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k]; this.warp('Nudge', T(...d)); return true; }
    if (e.altKey) return false; const t = TOOLS.find(t => t[3].toLowerCase() === k); if (t) { setTools({ tool: t[0] }); return true; } if (k === 'x') { swapColors(); return true; }
    if (k === '[' || k === ']') { const id = ['line', 'rect', 'ellipse'].includes(tools.tool) ? 'shape' : tools.tool, o = tools.set[id]; if (o?.size) { const s = o.size, st = s < 10 ? 1 : s < 50 ? 4 : 12; setOpt(id, { size: clamp(k === ']' ? s + st : s - st, 1, 500) }); } return true; }
    if (k === 'm') { this.view.flip = !this.view.flip; this.redraw(); return true; } return false;
  }
  keyup(e) { if (e.key === ' ' && this.space) { this.space = false; this.cursor(); if (!this.panned && performance.now() - this.spaceAt < 350) this.host.tap?.(); } }
}

export function toolbar() {
  const el = h('div.tools', { role: 'toolbar', 'aria-label': 'Art tools' }), draw = () => el.replaceChildren(...TOOLS.filter(t => S.tab === 'anim' && swap?.rigging ? RIG_TOOLS.includes(t[0]) : t[0] !== 'link').map(([id, ic, name, key]) => btn(ic, name, () => setTools({ tool: id }), { key, on: tools.tool === id, size: 22, press: true }))); onTools(y => { if (y === 'tool') draw(); }); redrawPanels.push(draw); draw(); return el;
}
/** Settings for the active tool. painter() returns the canvas they act on. */
export function optionsBar(painter, layerMode) {
  const el = h('div.opts'), size = (id, max = 500) => num({ label: 'Width', value: tools.set[id].size, min: 1, max, curve: 2.2, unit: 'px', on: v => setOpt(id, { size: v }) }), N = (id, key, label, max = 100, unit = '%', min = 0) => num({ label, value: tools.set[id][key], min, max, unit, on: v => setOpt(id, { [key]: v }) });
  let shown = '';
  const draw = force => {
    const t = tools.tool, P = painter(), s = P?.sel, grouped = !!s?.ids && (P.host.objs() || []).some(o => s.ids.has(o.id) && o.g?.length), sig = [t, tools.set.select.mode, !!s, grouped, tools.set.eraser.hard, tools.set.shape.solid, layerMode(), tools.set.select.all, P?.host.inside, swap?.rigging].join(); if (!force && sig === shown) { for (const n of el.children) n.sync?.(); return; } shown = sig; const c = [];
    if (t === 'pixel') c.push(size('pixel'), N('pixel', 'op', 'Opacity', 100, '%', 1), N('pixel', 'smooth', 'Stabilizer'));
    if (t === 'brush') c.push(size('brush'), N('brush', 'fade', 'Fade'), N('brush', 'op', 'Opacity', 100, '%', 1), N('brush', 'smooth', 'Stabilizer'));
    if (t === 'eraser') c.push(size('eraser'), row('Edge', select({ hard: 'Pixel (hard)', soft: 'Fade (soft)' }, tools.set.eraser.hard ? 'hard' : 'soft', v => setOpt('eraser', { hard: v === 'hard' }), 'Eraser edge')), !tools.set.eraser.hard && N('eraser', 'fade', 'Fade'), N('eraser', 'smooth', 'Stabilizer'));
    if (t === 'fill') c.push(check('Erase', !!tools.set.fill.erase, v => setOpt('fill', { erase: v }), 'Clicking an area erases it from this layer instead of filling it'), N('fill', 'tol', 'Tolerance', 200, ''), N('fill', 'gap', 'Close gaps', 40, 'px'), check('Use lines from all layers', tools.set.fill.all, v => setOpt('fill', { all: v })));
    if (['line', 'rect', 'ellipse'].includes(t)) c.push(size('shape'), t !== 'line' && check('Filled', tools.set.shape.solid, v => setOpt('shape', { solid: v })), check('Smooth edges', tools.set.shape.soft, v => setOpt('shape', { soft: v })));
    if (t === 'select') {
      c.push(h('div.modes', null, Object.entries(SEL_MODES).filter(([k]) => k !== 'layer' || layerMode()).map(([k, [ic, l]]) => h('button', { type: 'button', class: tools.set.select.mode === k ? 'on' : '', title: { area: 'Select a rectangular area', lasso: 'Select a freehand area', object: 'Item selection: click strokes to select them as objects', layer: 'Move, scale and rotate the whole layer' }[k], onpointerdown: () => { P.deselect(); setOpt('select', { mode: k }); } }, icon(ic, 18), h('span', null, l)))));
      if (layerMode() && !P.host.inside) c.push(check('All layers', !!tools.set.select.all, v => { P.deselect(); setOpt('select', { all: v }); P.redraw(); }, 'Select and transform on every visible, unlocked layer at once'));
      const D = { size: 18 }; if (s) c.push(layerMode() && h('button.tb', { type: 'button', title: 'Turn the selection into an object you can click, pose and attach (Ctrl+J)', onclick: () => swap?.make?.() }, icon('smart', 15), 'Make Smart Object'), layerMode() && swap?.rigging && h('button.tb', { type: 'button', title: 'Turn the selection into one drawing you can bend and stretch with bones', onclick: () => swap?.makeRig?.() }, icon('bones', 15), 'Make Smart Rig'), h('div.bs.wrap', null, btn('group', 'Group', () => P.group(), { key: 'Ctrl+G', ...D }), grouped && btn('ungroup', 'Ungroup', () => P.ungroup(), { key: 'Ctrl+Shift+G', size: 18 }), btn('flip-horizontal-2', 'Flip selection horizontally', () => P.warp('Flip', Sc(-1, 1)), D), btn('flip-vertical-2', 'Flip selection vertically', () => P.warp('Flip', Sc(1, -1)), D), btn('bring-to-front', 'Bring to front', () => P.order(1), D), btn('send-to-back', 'Send to back', () => P.order(-1), D), btn('palette', 'Recolor with current color', () => P.edit('Recolor', o => o.t === 'i' ? o : { ...o, color: tools.color }), D), btn('copy', 'Duplicate', () => { P.copy(true); P.paste(clipboard, 'Duplicate'); }, { key: 'Ctrl+D', ...D }), btn('trash-2', 'Delete', () => P.remove(), { key: 'Del', ...D })));
    }
    el.replaceChildren(...c.filter(Boolean)); const id = ['line', 'rect', 'ellipse'].includes(t) ? 'shape' : t; for (const n of el.children) { const k = { Width: 'size', Opacity: 'op' }[n.querySelector?.('.num-l')?.textContent]; if (k) n.sync = () => n.set(tools.set[id][k]); }
  };
  onTools(y => { if (y === 'tool' || y === 'opt') { draw(); } }); redrawPanels.push(draw); draw(); el.refresh = () => { draw(); }; return el;
}
