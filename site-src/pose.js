// The character on the home page that visitors can pose. It runs the bending code of the app itself.
// Build with scripts/site-demo.sh, which writes site/pose.js.
import { rigged, solvePose, meshOf, boneAt, boneOf, kids, ordered, swings, REST } from '../renderer/js/bones.js';
import { solve, near } from '../renderer/js/solve.js';
import { clamp } from '../renderer/js/util.js';
const W = 640, H = 624, INK = '#1c1a17', TAU = Math.PI * 2;

function bird(g) {
  const line = (p, w, c) => { g.beginPath(); g.moveTo(p[0], p[1]); if (p.length === 4) g.lineTo(p[2], p[3]); else g.quadraticCurveTo(p[2], p[3], p[4], p[5]); g.lineWidth = w; g.strokeStyle = c; g.stroke(); }; g.lineCap = g.lineJoin = 'round';
  const boot = (x, d) => { g.beginPath(); g.moveTo(x - 24 * d, 548); g.lineTo(x + 20 * d, 547); g.lineTo(x + 21 * d, 580); g.quadraticCurveTo(x + 66 * d, 582, x + 64 * d, 612); g.lineTo(x - 25 * d, 613); g.closePath(); g.lineWidth = 13; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#d93f2b'; g.fill(); };
  line([280, 400, 262, 470, 258, 556], 26, INK); line([360, 400, 378, 470, 382, 556], 26, INK); boot(258, -1); boot(382, 1);
  line([306, 78, 298, 50, 280, 44], 11, INK); line([322, 74, 326, 44, 346, 32], 11, INK);
  const shape = (e, c) => { line([300, 306, 196, 366, 76, 316], 46 + e, c); line([340, 306, 456, 306, 558, 184], 46 + e, c); line([320, 260, 320, 170], 66 + e, c); g.fillStyle = c; for (const [x, y, a, b] of [[320, 342, 88, 100], [320, 132, 66, 62]]) { g.beginPath(); g.ellipse(x, y, a + e / 2, b + e / 2, 0, 0, TAU); g.fill(); } }; shape(26, INK); shape(0, '#2c80be');
  g.fillStyle = '#8fc4e4'; g.beginPath(); g.ellipse(320, 366, 52, 58, 0, 0, TAU); g.fill();
  g.fillStyle = INK; for (const x of [292, 350]) { g.beginPath(); g.ellipse(x, 118, 8, 12, 0, 0, TAU); g.fill(); } line([278, 94, 290, 88, 302, 93], 6, INK); line([340, 90, 352, 83, 364, 90], 6, INK);
  g.beginPath(); g.moveTo(294, 146); g.quadraticCurveTo(320, 128, 348, 146); g.quadraticCurveTo(324, 186, 294, 146); g.closePath(); g.lineWidth = 11; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#f5b335'; g.fill();
}
const objs = [{ paint: bird, x: 20, y: 0, w: 600, h: 624 }];

// the points someone would click in the app, connected from the hips outwards
const bone = (id, parent, x, y, x2, y2, o) => ({ id, name: id, parent, x, y, x2, y2, ...o }), BONES = [bone('body', null, 320, 370, 320, 290), bone('neck', 'body', 320, 290, 320, 200), bone('head', 'neck', 320, 200, 320, 90, { limit: true, min: -60, max: 60 }),
  bone('left shoulder', 'body', 320, 290, 252, 330, { limit: true, min: -12, max: 12 }), bone('left', 'left shoulder', 252, 330, 180, 350), bone('left tip', 'left', 180, 350, 92, 324),
  bone('right shoulder', 'body', 320, 290, 392, 306, { limit: true, min: -12, max: 12 }), bone('right', 'right shoulder', 392, 306, 470, 282), bone('right tip', 'right', 470, 282, 545, 200), bone('leg', null, 320, 370, 263, 480), bone('foot', 'leg', 263, 480, 258, 585), bone('leg 2', null, 320, 370, 377, 480), bone('foot 2', 'leg 2', 377, 480, 382, 585)];

function begin(c) {
  const g = c.getContext('2d'), rig = { bones: BONES, bend: 1 }, layer = { type: 'smart', rig }, roots = BONES.filter(b => !b.parent).map(b => b.id), M = meshOf(rig, objs, W, H), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let pose = {}, sel = null, showBones = true, hot = null, drag = null, touched = false, S = 1, ox = 0, oy = 0, D = 1, wave = 0, queued = false;
  const at = () => ({ b: pose }), solved = () => solvePose(rig, 0, at), redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } }, scr = p => [ox + p[0] * S, oy + p[1] * S], back = p => [(p[0] - ox) / S, (p[1] - oy) / S];
  function size() { const r = c.getBoundingClientRect(); D = Math.min(2, devicePixelRatio || 1); c.width = Math.round(r.width * D); c.height = Math.round(r.height * D); S = Math.min(r.width / W, r.height / H); ox = (r.width - W * S) / 2; oy = r.height - H * S; draw(); }
  const knob = o => { const a = scr(o.head), z = scr(o.tail), d = far(a, z) || 1; return [z[0] + (z[0] - a[0]) / d * 26, z[1] + (z[1] - a[1]) / d * 26]; };
  function draw() {
    const T = [S * D, 0, 0, S * D, ox * D, oy * D]; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); const r = rigged(layer, objs, 0, at, W, H); if (r) { const q = r.warp(T, c.width, c.height); if (q) g.drawImage(q.c, q.x, q.y); } else { g.setTransform(...T); bird(g); }
    g.setTransform(D, 0, 0, D, 0, 0); if (!showBones) return; const P = solved();
    for (const b of ordered(rig)) { const o = P.get(b.id), a = scr(o.head), z = scr(o.tail), d = far(a, z) || 1, u = [(z[0] - a[0]) / d, (z[1] - a[1]) / d], w = clamp(d * .09, 4, 8), k = Math.min(d * .22, 14); g.beginPath(); g.moveTo(...a); g.lineTo(a[0] + u[0] * k - u[1] * w, a[1] + u[1] * k + u[0] * w); g.lineTo(...z); g.lineTo(a[0] + u[0] * k + u[1] * w, a[1] + u[1] * k - u[0] * w); g.closePath(); g.fillStyle = b.id === sel ? '#ffffff' : '#ffc62e'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke(); g.beginPath(); g.arc(...a, 4.5, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.stroke(); }
    if (sel) { const [x, y] = knob(P.get(sel)); g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fillStyle = hot === 'turn' ? '#ffd98c' : '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); g.beginPath(); g.arc(x, y, 5, -.4, 4.2); g.stroke(); }
  }
  const spot = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  /** What is under a point: the turning handle, or the bone that holds that part of the drawing. */
  function hit(p, slack = 0) {
    const P = solved(); if (sel && showBones && far(knob(P.get(sel)), p) < 15 + slack) return { turn: true, id: sel, o: P.get(sel) }; const q = back(p), n = 3 + slack, d = g.getImageData(Math.max(0, Math.round((p[0] - n) * D)), Math.max(0, Math.round((p[1] - n) * D)), Math.ceil(2 * n * D), Math.ceil(2 * n * D)).data; let on = false; for (let i = 3; i < d.length && !on; i += 4) on = d[i] > 40; if (!on) return null; const id = boneAt(M, P, ...q); return { id: id || roots[0], o: P.get(id || roots[0]), whole: !id };
  }
  const limb = b => { const out = [b]; for (let q = boneOf(rig, b.parent); q && (q.parent || swings(rig, q)) && kids(rig, q.id).length === 1; q = boneOf(rig, q.parent)) out.unshift(q); return out; }, set = (base, list) => { const b = { ...base }; for (const [id, o] of list) { b[id] = { ...REST, ...b[id], ...o }; const l = boneOf(rig, id); if (l.limit) b[id].r = clamp(b[id].r, l.min * Math.PI / 180, l.max * Math.PI / 180); } pose = b; redraw(); }, ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), wrap = d => d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
  function take(h, p) {
    const q0 = back(p), base = pose, now = solved(), o = now.get(h.id); sel = h.id;
    if (h.turn) { let a0 = ang(o.head, q0), sum = 0; return q => { const a = ang(o.head, q); sum += wrap(a - a0); a0 = a; set(base, [[h.id, { r: o.p.r + sum }]]); }; }
    let list = h.whole ? [] : limb(boneOf(rig, h.id)); if (far(q0, o.head) < Math.max(8, far(o.head, o.tail) * .2)) list = list.slice(0, -1);
    if (!list.length) { const b0 = { ...REST, ...base[roots[0]] }; return q => { const at = { x: clamp(b0.x + q[0] - q0[0], -170, 170), y: clamp(b0.y + q[1] - q0[1], -120, 120) }; set(base, roots.map(id => [id, at])); }; }
    const J = [...list.map(b => now.get(b.id).head), q0], prev = list.map(() => 0); return q => { const N = solve(J, q); let was = 0; set(base, list.map((b, i) => { const d = prev[i] = near(ang(N[i], N[i + 1]) - ang(J[i], J[i + 1]), prev[i]), r = now.get(b.id).p.r + d - was; was = d; return [b.id, { r }]; })); };
  }
  const halt = () => { touched = true; if (wave) { cancelAnimationFrame(wave); wave = 0; } };
  c.addEventListener('touchstart', e => { if (hit(spot(e.touches[0]), 8)) e.preventDefault(); }, { passive: false }); // a finger beside the character still scrolls the page
  c.onpointerdown = e => { if (e.button) return; const p = spot(e), h = hit(p, e.pointerType === 'touch' ? 8 : 0); halt(); if (!h) { sel = null; return redraw(); } c.setPointerCapture(e.pointerId); drag = take(h, p); c.style.cursor = 'grabbing'; redraw(); };
  c.onpointermove = e => { const p = spot(e); if (drag) return drag(back(p)); const h = hit(p), n = h?.turn ? 'turn' : h ? 'grab' : null; if (n !== hot) { hot = n; c.style.cursor = n === 'turn' ? 'pointer' : n || 'default'; redraw(); } };
  c.onpointerup = c.onpointercancel = () => { drag = null; c.style.cursor = 'grab'; };
  const list = ordered(rig).map(b => b.id); c.onkeydown = e => { const k = { ArrowUp: -1, ArrowDown: 1 }[e.key], t = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k && !t) return; e.preventDefault(); halt(); if (k || !sel) { sel = list[(list.indexOf(sel) + (k || 1) + list.length) % list.length]; return redraw(); } set(pose, [[sel, { r: ({ ...REST, ...pose[sel] }).r + t * .08 }]]); };
  document.getElementById('unpose').onclick = () => { halt(); pose = {}; sel = null; redraw(); }; const bt = document.getElementById('bones'); bt.onclick = () => { showBones = !showBones; bt.textContent = showBones ? 'Hide the bones' : 'Show the bones'; redraw(); };
  addEventListener('resize', size); size();
  // wave once when it scrolls into view, so it is clear that it moves
  const up = boneOf(rig, 'right tip');
  if (up && !matchMedia('(prefers-reduced-motion: reduce)').matches) { const io = new IntersectionObserver(es => { if (!es[0].isIntersecting || touched) return; io.disconnect(); const t0 = performance.now(), step = t => { const k = (t - t0) / 2200; if (k >= 1) { pose = {}; wave = 0; return draw(); } pose = { [up.id]: { ...REST, r: Math.sin(k * TAU * 3) * .5 * Math.sin(k * Math.PI) } }; draw(); wave = requestAnimationFrame(step); }; wave = requestAnimationFrame(step); }, { threshold: .7 }); io.observe(c); }
  c.rig = { rig, sel: () => sel, screen: id => solved() && [scr(solved().get(id).head), scr(solved().get(id).tail)], knob: () => sel && knob(solved().get(sel)) };
}
const still = document.getElementById('drawing'); if (still) { const g = still.getContext('2d'), k = still.width / W; g.setTransform(k, 0, 0, k, 0, 0); bird(g); }
const stage = document.getElementById('pose'); if (stage) begin(stage);
