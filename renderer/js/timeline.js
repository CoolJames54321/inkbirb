import { h } from './ui.js';
export const RULER = 24, PAD = 9;
/** Scrollable canvas with a fixed column of row headers. Coordinates given to handlers are in content space. */
export class TimeCanvas {
  constructor({ paint, size, on, label }) {
    this.cv = h('canvas'); this.sp = h('div'); this.sc = h('div.tl-sc', { tabIndex: 0, 'aria-label': label }, this.sp); this.heads = h('div.tl-hl'); this.corner = h('div.tl-co');
    this.el = h('div.tl', null, h('div.tl-h', null, this.corner, h('div.tl-hw', null, this.heads)), h('div.tl-b', null, this.cv, this.sc)); this._paint = paint; this._size = size;
    this.sc.onscroll = () => this.draw(); this.heads.parentElement.addEventListener('wheel', e => { this.sc.scrollTop += e.deltaY; }); new ResizeObserver(() => { const r = this.sc.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; this.w = r.width; this.h = r.height; this.d = d; this.cv.width = r.width * d; this.cv.height = r.height * d; this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px'; this.draw(true); }).observe(this.sc);
    this.sc.onpointerdown = e => { const p = this.pos(e); if (e.offsetX > this.sc.clientWidth && e.target === this.sc) return; on.down?.(e, p); }; this.sc.onpointermove = e => { if (!e.buttons) this.sc.style.cursor = on.hover?.(e, this.pos(e)) || ''; }; this.sc.oncontextmenu = e => { e.preventDefault(); on.menu?.(e, this.pos(e)); }; this.sc.ondblclick = e => on.dbl?.(e, this.pos(e));
    this.sc.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); on.zoom?.(Math.exp(-e.deltaY * .002), this.pos(e)); } else if (e.shiftKey) { e.preventDefault(); this.sc.scrollLeft += e.deltaY; } }, { passive: false });
    this.sc.ondragover = e => on.over?.(e, this.pos(e)); this.sc.ondragleave = () => on.leave?.(); this.sc.ondrop = e => on.drop?.(e, this.pos(e));
  }
  /** x in content px, y in content px below the ruler (negative = in the ruler). */
  pos(e) { const r = this.sc.getBoundingClientRect(), vy = e.clientY - r.top; return { x: e.clientX - r.left + this.sc.scrollLeft - PAD, y: vy < RULER ? vy - RULER : vy - RULER + this.sc.scrollTop, vx: e.clientX - r.left - PAD, vw: this.sc.clientWidth }; }
  draw(now) { if (now) { cancelAnimationFrame(this.raf); this.raf = 0; return this.go(); } if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.go(); }); }
  go() { if (!this.w || !this.el.isConnected) return; const [w, hh] = this._size(); this.sp.style.width = w + PAD + 'px'; this.sp.style.height = hh + RULER + 'px'; const g = this.cv.getContext('2d'), x = this.sc.scrollLeft, y = this.sc.scrollTop; this.heads.style.transform = `translateY(${-y}px)`; g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, this.w, this.h); this._paint(g, { x: x - PAD, y, w: this.w, h: this.h }); }
  reveal(x) { const s = this.sc; if (x < s.scrollLeft + 10) s.scrollLeft = Math.max(0, x - 60); else if (x > s.scrollLeft + s.clientWidth - 24) s.scrollLeft = x - s.clientWidth * .35; }
  auto(e) { const r = this.sc.getBoundingClientRect(); if (e.clientX > r.right - 24) this.sc.scrollLeft += 14; else if (e.clientX < r.left + 14) this.sc.scrollLeft -= 14; }
}
export function diamond(g, x, y, r, fill, stroke = '#141517') { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
export function ruler(g, v, px, fps, len) {
  g.fillStyle = '#fff'; g.fillRect(0, 0, v.w, RULER); g.fillStyle = '#a0a0a0'; g.fillRect(0, RULER - 1, v.w, 1); const steps = [1, 2, 4, 8, fps, fps * 2, fps * 5, fps * 10, fps * 30, fps * 60, fps * 300].filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b), big = steps.find(s => s * px >= 46) || steps[steps.length - 1], small = steps.find(s => s * px >= 6 && big % s === 0) || big; g.font = '11px Tahoma,"Segoe UI",sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
  for (let f = Math.max(0, Math.floor(v.x / px / small) * small); f * px < v.x + v.w; f += small) { const x = Math.round(f * px - v.x), b = f % big === 0; g.fillStyle = f < len ? '#2b2b2b' : '#9a9a9a'; g.fillRect(x, b ? 0 : 0, 1, b ? 6 : 3); if (b) g.fillText(big >= fps ? `${Math.floor(f / fps / 60)}:${String(Math.floor(f / fps) % 60).padStart(2, '0')}` : f + 1, Math.max(8, big >= fps ? x : x + px / 2), 14); } g.textAlign = 'left';
}
