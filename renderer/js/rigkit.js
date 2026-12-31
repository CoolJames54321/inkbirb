// Working with the bones of a smart rig: posing them, placing them, and the Rig panel.
// Posing: drag any part of the drawing and the limb follows the pointer. The selected bone has a handle to turn and one to stretch it.
// Placing (double-click a rig): drag joints, pull a new bone out of the + or drag anywhere to add one.
import { S, commit, endMerge } from './store.js';
import { h, btn, num, check, menu, toast } from './ui.js';
import { uid, mul, inv, pt, round, clamp, DEG } from './util.js';
import { layerMat, layerTf, smartDraw, TF } from './scene.js';
import { isSmart, near, moveAnchor, solve } from './rig.js';
import { BONE, REST, isRig, boneOf, rootOf, kids, under, ordered, boneLen, poseBone, solvePose, meshOf, bend, boneAt, autoBones, moveJoint, dropBone, reroot, reposed } from './bones.js';
import { tools, setTools } from './color.js';
import { linkOf } from './links.js';
import { dock } from './docks.js';

export function rigKit(A, K) {
  const { scene, L } = A, cur = () => A.cur(), P = () => A.P(), panel = h('div.pb.rigp'); let setup = null, sel = null, draft = null, heat = false, more = false, hot = null, sig = ''; dock('rig', 'Rig', panel);
  const refresh = () => { sig = ''; K.refresh(); }, layer = () => { const l = K.one(); return isRig(l) ? l : null; }, bone = () => { const l = layer(); return l && boneOf(l.rig, sel); }, objsOf = l => smartDraw(l, cur())?.objs || [], mat = l => layerMat(l, cur(), scene());
  const posed = l => solvePose(l.rig, cur(), f => layerTf(l, f)), change = (label, fn, merge) => { const l = layer(); if (l) commit(label, d => fn(L(d, l.id).rig, L(d, l.id)), merge ? { merge } : {}); };
  const still = l => setup === l.id ? new Map(l.rig.bones.map(b => [b.id, { b, head: [b.x, b.y], tail: [b.x2, b.y2] }])) : posed(l), ready = l => isRig(l) && l.rig.bones.length > 0;
  /** A new rig for some strokes, with bones already placed. */
  const NEW = objs => { const s = scene(); return { bones: autoBones(objs, s.w, s.h, uid), bend: 1 }; };
  const toRoot = x => { const r = rootOf(x.rig); if (r) { x.tf = { ...x.tf }; moveAnchor(x, round(r.x, 2), round(r.y, 2)); } }; // the whole object turns and scales around its root
  const leave = () => { if (!setup) return; setup = null; draft = null; hot = null; sel = null; refresh(); P().redraw(); };
  function enter(id) { const l = A.byId(id); if (!l) return; if (!K.free(l)) return toast(`“${l.name}” is locked.`); K.open(); if (!ready(l)) place(id); setup = id; sel = null; hot = null; setTools({ tool: 'select' }); P().deselect(); refresh(); P().redraw(); }
  const place = id => { const l = A.byId(id), r = NEW(objsOf(l)); commit('Place bones', d => { const x = L(d, id); x.rig = { ...x.rig, ...r }; x.keys = (x.keys || []).map(k => ({ ...k })); toRoot(x); }); };
  const poseB = (l, base, list, label = 'Pose') => { const b = { ...base }; for (const [id, o] of list) b[id] = { ...REST, ...b[id], ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v, 4)])) }; K.poseAll([[l.id, { b }]], label); };
  /** Set one number of the selected bone's pose on this frame. */
  const setPoseOf = (id, o) => { const l = layer(); poseB(l, layerTf(l, cur()).b, [[id, o]]); };

  // ---------- what is under the pointer
  const ends = (l, at = still(l)) => { const V = mul(P().V(), mat(l)); return new Map([...at].map(([id, o]) => [id, { b: boneOf(l.rig, id), a: pt(V, ...o.head), z: pt(V, ...o.tail) }])); };
  const past = (o, n) => { const d = Math.hypot(o.z[0] - o.a[0], o.z[1] - o.a[1]) || 1; return [o.z[0] + (o.z[0] - o.a[0]) / d * n, o.z[1] + (o.z[1] - o.a[1]) / d * n]; }, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** The round handles next to the bones: turn and stretch while posing, + while placing. */
  function handles(l, E = ends(l)) {
    if (setup) return [...E.values()].filter(o => o.b.id === sel || !kids(l.rig, o.b.id).length).map(o => ({ part: 'add', id: o.b.id, at: past(o, 24), label: 'Pull out a new bone' })); const o = E.get(sel); return o ? [{ part: 'turn', id: sel, at: past(o, 22), label: 'Turn' }, { part: 'stretch', id: sel, at: past(o, 44), label: 'Stretch' }] : [];
  }
  function hit(l, c) {
    const E = ends(l), g = handles(l, E).find(q => far(q.at, c) < 10); if (g) return g; let best = null; const see = (id, part, v) => { if (!best || v < best.v) best = { id, part, v }; };
    for (const [id, o] of E) { const dx = o.z[0] - o.a[0], dy = o.z[1] - o.a[1], len = Math.hypot(dx, dy), t = clamp(((c[0] - o.a[0]) * dx + (c[1] - o.a[1]) * dy) / (len * len || 1), 0, 1), d = far(c, [o.a[0] + dx * t, o.a[1] + dy * t]), mine = id === sel ? 1 : 0; if (setup && far(o.z, c) < 10) see(id, 'tail', far(o.z, c) - 9 - mine); if (setup && far(o.a, c) < 10) see(id, 'head', far(o.a, c) - 8 - mine - (o.b.parent ? 0 : 1)); if (d < 7) see(id, 'body', d - mine); } return best;
  }
  // ---------- placing bones
  function edit(e, l) {
    const I = inv(mat(l)), c = P().css(e), q = pt(I, ...K.can(c)), t = hit(l, c), r2 = v => round(v, 2);
    if (!t || t.part === 'add') {
      const from = t ? boneOf(l.rig, t.id) : null, at = from ? [from.x2, from.y2] : q; if (!from) sel = null; let up = from?.id || null; if (!from) { let d = Infinity; for (const b of l.rig.bones) { const k = Math.max(0, Math.min(1, ((q[0] - b.x) * (b.x2 - b.x) + (q[1] - b.y) * (b.y2 - b.y)) / (boneLen(b) ** 2 || 1))), v = far(q, [b.x + (b.x2 - b.x) * k, b.y + (b.y2 - b.y) * k]); if (v < d) { d = v; up = b.id; } } } refresh();
      return K.start(e, (ev, w) => { draft = { a: at, b: pt(I, ...w) }; }, on => { const k = draft; draft = null; if (!on || !k || far(k.a, k.b) * P().view.z < 8) return refresh(); const id = uid('b'); let n = l.rig.bones.length + 1; while (l.rig.bones.some(b => b.name === `Bone ${n}`)) n++; change('Add bone', (rig, x) => { rig.bones.push({ id, name: `Bone ${n}`, parent: up, x: r2(k.a[0]), y: r2(k.a[1]), x2: r2(k.b[0]), y2: r2(k.b[1]) }); if (!up) toRoot(x); }); sel = id; refresh(); });
    }
    sel = t.id; refresh(); const b0 = boneOf(l.rig, t.id);
    K.start(e, (ev, w) => { const z = pt(I, ...w); if (t.part === 'body') { const dx = z[0] - q[0], dy = z[1] - q[1]; change('Move bone', (rig, x) => { for (const b of under(l.rig, b0.id)) Object.assign(boneOf(rig, b.id), { x: r2(b.x + dx), y: r2(b.y + dy), x2: r2(b.x2 + dx), y2: r2(b.y2 + dy) }); toRoot(x); }, 'bone'); } else change('Move joint', (rig, x) => { moveJoint(rig, b0.id, t.part === 'tail', r2(z[0]), r2(z[1])); toRoot(x); }, 'bone'); });
  }
  // ---------- posing
  const wrap = d => d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d, held = (b, r) => { const v = { ...BONE, ...b }; return v.limit ? clamp(r, v.min * DEG, v.max * DEG) : r; };
  /** The bones that bend when a part is dragged: its own and those before it on the same limb. */
  const limbOf = (l, b) => { const out = [b]; for (let q = boneOf(l.rig, b.parent); q && q.parent && kids(l.rig, q.id).length === 1 && out.length < 12; q = boneOf(l.rig, q.parent)) out.unshift(q); return out; };
  function grab(e, p, c) {
    const l = layer(); if (!l || !K.on() || !K.free(l)) return false; if (setup) { edit(e, l); return true; } if (!ready(l)) return false; const s = scene(), I = inv(mat(l)), q0 = pt(I, ...p), now = posed(l); let t = hit(l, c);
    if (!t) { if (!K.over(e, l)) return false; const M = meshOf(l.rig, objsOf(l), s.w, s.h); t = { id: M ? boneAt(M, now, ...q0) : rootOf(l.rig).id, part: 'body' }; } if (sel !== t.id) { sel = t.id; refresh(); P().drawOver(); }
    const o = now.get(t.id), base = layerTf(l, cur()).b || {};
    if (t.part === 'turn') { let a0 = Math.atan2(q0[1] - o.head[1], q0[0] - o.head[0]), sum = 0; K.start(e, (ev, w) => { const z = pt(I, ...w), a = Math.atan2(z[1] - o.head[1], z[0] - o.head[0]); sum += wrap(a - a0); a0 = a; let r = o.p.r + sum; if (ev.shiftKey) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12; poseB(l, base, [[t.id, { r: held(o.b, r) }]]); }); return true; }
    if (t.part === 'stretch') { const u = [Math.cos(Math.atan2(o.tail[1] - o.head[1], o.tail[0] - o.head[0])), Math.sin(Math.atan2(o.tail[1] - o.head[1], o.tail[0] - o.head[0]))], n = boneLen(o.b) || 1; K.start(e, (ev, w) => { const z = pt(I, ...w), k = (z[0] - q0[0]) * u[0] + (z[1] - q0[1]) * u[1]; poseB(l, base, [[t.id, { l: clamp(o.p.l + k / n, .1, 20) }]]); }); return true; }
    let list = o.b.parent ? limbOf(l, o.b) : []; const near0 = far(q0, o.head) < Math.max(6, far(o.head, o.tail) * .2); if (near0 && list.length > 1) list = list.slice(0, -1); else if (near0) list = []; if (!list.length) { K.dragWhole(e, p); return true; } // the root carries the entire rig
    const J = [...list.map(b => now.get(b.id).head), q0], prev = list.map(() => 0), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    K.start(e, (ev, w) => { const N = solve(J, pt(I, ...w)); let was = 0; poseB(l, base, list.map((b, i) => { const D = prev[i] = near(ang(N[i], N[i + 1]) - ang(J[i], J[i + 1]), prev[i]), r0 = now.get(b.id).p.r, r = held(now.get(b.id).b, r0 + D - was * (b.turn ?? 1)); was = r - r0 + was * (b.turn ?? 1); return [b.id, { r }]; })); }); return true;
  }
  /** Mirror the joints of the selected limb, so an elbow or knee points the other way while its end stays put. */
  const canFlip = l => { const b = ready(l) && boneOf(l.rig, sel); return !!b?.parent && limbOf(l, b).length > 1; };
  function flip() {
    const l = layer(), now = posed(l), list = limbOf(l, bone()), J = [...list.map(b => now.get(b.id).head), now.get(sel).tail], a = J[0], z = J[J.length - 1], d = far(a, z) || 1, u = [(z[0] - a[0]) / d, (z[1] - a[1]) / d], N = J.map(q => { const k = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]; return [2 * (a[0] + u[0] * k) - q[0], 2 * (a[1] + u[1] * k) - q[1]]; }), ang = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]); let was = 0;
    poseB(l, layerTf(l, cur()).b || {}, list.map((b, i) => { const D = wrap(ang(N[i], N[i + 1]) - ang(J[i], J[i + 1])), r0 = now.get(b.id).p.r, r = held(now.get(b.id).b, r0 + D - was * (b.turn ?? 1)); was = r - r0 + was * (b.turn ?? 1); return [b.id, { r }]; }), 'Bend the other way'); endMerge(); refresh();
  }
  function cursor(c, e) { const l = layer(); if (!l || !K.on() || !setup && !ready(l)) { hot = null; return; } const t = hit(l, c), n = t?.label ? t : null; if (n?.part !== hot?.part || n?.id !== hot?.id) { hot = n; P().drawOver(); } if (t?.label) return 'pointer'; if (setup) return t ? 'move' : 'crosshair'; if (t || K.over(e, l)) return 'grab'; }
  function draw(g, V0) {
    const l = layer(); if (!l || !K.on()) return; const V = mul(V0, mat(l)), at = still(l), E = ends(l, at), b = bone();
    if (heat && b) { const s = scene(), M = meshOf(l.rig, objsOf(l), s.w, s.h), k = M ? M.ids.indexOf(b.id) : -1; if (k >= 0) { g.globalAlpha = .7; for (const m of M.groups) { if (m.ball) continue; const p = setup ? null : bend(M, m, posed(l)), Q = v => p ? pt(V, p[v * 2], p[v * 2 + 1]) : pt(V, m.X[v], m.Y[v]); for (const [i, j, u, v] of m.cells) { const w = (m.w[i * M.nb + k] + m.w[j * M.nb + k] + m.w[u * M.nb + k] + m.w[v * M.nb + k]) / 4; g.fillStyle = `hsl(${Math.round(240 - 240 * w)} 90% 50%)`; g.beginPath(); for (const x of [i, j, v, u]) g.lineTo(...Q(x)); g.fill(); } } g.globalAlpha = 1; } }
    const shape = (a, z, fill) => { const d = far(a, z) || 1, u = [(z[0] - a[0]) / d, (z[1] - a[1]) / d], w = clamp(d * .08, 3, 7), k = Math.min(d * .22, 14), m = [a[0] + u[0] * k, a[1] + u[1] * k]; g.beginPath(); g.moveTo(...a); g.lineTo(m[0] - u[1] * w, m[1] + u[0] * w); g.lineTo(...z); g.lineTo(m[0] + u[1] * w, m[1] - u[0] * w); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.2; g.stroke(); }, dot = (q, r, c) => { g.beginPath(); g.arc(...q, r, 0, 7); g.fillStyle = c; g.fill(); g.strokeStyle = '#2b2b2b'; g.lineWidth = 1; g.stroke(); };
    for (const o of ordered(l.rig)) { const q = E.get(o.id), up = E.get(o.parent); if (up && setup && far(up.z, q.a) > 4 && far(up.a, q.a) > 4) { g.setLineDash([4, 3]); g.strokeStyle = 'rgba(43,43,43,.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(...up.z); g.lineTo(...q.a); g.stroke(); g.setLineDash([]); } shape(q.a, q.z, o.id === b?.id ? 'rgba(0,120,215,.85)' : o.parent ? 'rgba(255,198,46,.8)' : 'rgba(226,88,62,.85)'); }
    if (setup) for (const o of l.rig.bones) { const q = E.get(o.id); dot(q.z, 4.5, '#fff'); if (!o.parent || far(E.get(o.parent)?.z || q.a, q.a) > 4) dot(q.a, 4.5, '#fff'); }
    if (draft) { shape(pt(V, ...draft.a), pt(V, ...draft.b), 'rgba(0,120,215,.6)'); dot(pt(V, ...draft.b), 4, '#fff'); } if (K.busy() && !draft) return;
    for (const q of draft ? [] : handles(l, E)) { const [x, y] = q.at, on = hot && hot.part === q.part && hot.id === q.id; g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.2; g.fillStyle = on ? '#cce4f7' : '#fff'; g.beginPath(); if (q.part === 'stretch') g.rect(x - 6, y - 6, 12, 12); else g.arc(x, y, 7, 0, 7); g.fill(); g.stroke(); g.beginPath(); if (q.part === 'add') { g.moveTo(x - 3.5, y); g.lineTo(x + 3.5, y); g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5); } else if (q.part === 'turn') { g.arc(x, y, 3.2, -.4, 4.2); } else { const a = E.get(q.id), d = far(a.a, a.z) || 1, u = [(a.z[0] - a.a[0]) / d * 4, (a.z[1] - a.a[1]) / d * 4]; g.moveTo(x - u[0], y - u[1]); g.lineTo(x + u[0], y + u[1]); } g.stroke(); if (on) { g.font = '12px Tahoma,"Segoe UI",sans-serif'; g.textBaseline = 'middle'; const w = g.measureText(q.label).width; g.fillStyle = '#ffffe1'; g.fillRect(x + 13, y - 9, w + 8, 18); g.strokeStyle = '#767676'; g.lineWidth = 1; g.strokeRect(x + 13.5, y - 8.5, w + 7, 17); g.fillStyle = '#000'; g.fillText(q.label, x + 17, y); } }
  }

  // ---------- changes
  const remove = id => { change('Delete bone', (rig, x) => { dropBone(rig, id); for (const t of [x.tf, ...x.keys]) if (t.b?.[id]) { t.b = { ...t.b }; delete t.b[id]; } toRoot(x); }); sel = null; refresh(); P().redraw(); };
  function setRoot(id) {
    const l = layer(), next = reroot(l.rig, id); if (next === l.rig) return; const link = linkOf(l), turn = x => { const old = x.rig; x.keys = (x.keys || []).map(k => ({ ...k })); x.tf = { ...TF, ...x.tf }; for (const t of [x.tf, ...x.keys]) { const q = reposed(old, next, t.b), c = Math.cos(t.r), s = Math.sin(t.r); if (t.b) t.b = q.b; t.x += c * t.sx * q.dx - s * t.sy * q.dy; t.y += s * t.sx * q.dx + c * t.sy * q.dy; } x.rig = next; toRoot(x); };
    commit('Set root', d => { for (const s of Object.values(S.p.scenes)) s.layers.forEach((y, i) => { if (isSmart(y) && y.rig && linkOf(y) === link) turn(d.scenes[s.id].layers[i]); }); for (const it of Object.values(S.p.lib.items)) if (it.type === 'smart') it.layers.forEach((y, i) => { if (y.rig && linkOf(y) === link) turn(d.lib.items[it.id].layers[i]); }); }); refresh(); P().redraw();
  }
  function key(e) { const l = layer(), k = e.key.toLowerCase(); if (!l || e.ctrlKey || !setup) return null; if (k === 'escape') { leave(); return true; } if (k === 'delete' || k === 'backspace') { if (bone()) remove(sel); return true; } return null; }
  /** Select the bone under the pointer. */
  const aim = (e, p) => { const l = layer(); if (!ready(l)) return; const s = scene(), t = hit(l, P().css(e)), M = !t && meshOf(l.rig, objsOf(l), s.w, s.h); sel = t ? t.id : M ? boneAt(M, posed(l), ...pt(inv(mat(l)), ...p)) : null; refresh(); P().drawOver(); };
  const context = e => { const l = layer(); if (!setup || !l) return false; const t = hit(l, P().css(e)); if (!t) return true; sel = t.id; refresh(); P().drawOver(); const b = boneOf(l.rig, t.id); menu(e, [b.parent && { label: 'Make this the root', on: () => setRoot(b.id) }, { label: 'Delete bone', icon: 'trash-2', key: 'Del', danger: true, on: () => remove(b.id) }]); return true; };
  const seg = (label, list, v, on) => h('div.segr', null, h('span', null, label), h('div.seg', { role: 'group', 'aria-label': label }, list.map(([id, t]) => h('button.tb' + (id === v ? '.on' : ''), { type: 'button', 'aria-pressed': String(id === v), onclick: () => on(id) }, t))));

  function paint() {
    const l = layer(); if (setup && (l?.id !== setup || tools.tool !== 'select')) { setup = null; draft = null; P().redraw(); } if (!K.on()) { sig = ''; return; } if (l && sel && !boneOf(l.rig, sel)) sel = null;
    if (!ready(l)) { const o = K.one(), now = ['none', o?.id, o?.name, o?.pin, setup, K.parts(o)].join('|'); if (now === sig) return; sig = now; return panel.replaceChildren(...(setup ? [h('button.tb', { type: 'button', onclick: () => { place(l.id); refresh(); } }, 'Place bones for me')] : o ? [h('b.tn', null, o.name), ...K.side(o)] : [h('p', null, 'Nothing selected')])); }
    const b = bone(), tf = layerTf(l, cur()), now = [l.id, l.name, setup, b?.id, heat, cur(), JSON.stringify(l.rig), JSON.stringify(b && poseBone(tf, b.id))].join('|'); if (now === sig) return; if (sig && panel.contains(document.activeElement) && document.activeElement.matches('.nu,.sl')) return; sig = now;
    const pc = { unit: '%' }, two = (...x) => h('div.two', null, ...x), soft = num({ label: 'Joint softness', title: 'Low for sharp elbows, high for tails and noodles', value: (l.rig.bend ?? 1) * 100, min: 20, max: 300, curve: 2, ...pc, on: x => change('Joint softness', rig => { rig.bend = x / 100; }, 'rrbend'), end: endMerge }); if (!b) return panel.replaceChildren(...[h('b.tn', null, l.name), soft, setup && h('button.tb', { type: 'button', title: 'Replaces the bones with new ones worked out from the drawing. Poses made with the old bones are lost.', onclick: () => { place(l.id); refresh(); P().redraw(); } }, 'Place the bones again')].filter(Boolean));
    const v = { ...BONE, ...b }, p = poseBone(tf, b.id), Bn = (label, k, o, title, mu = 1) => num({ label, title, value: v[k] * mu, slider: false, ...o, on: x => change(label, rig => { boneOf(rig, b.id)[k] = x / mu; }, 'rb' + k), end: endMerge }), Pn = (label, k, o, mu = 1) => num({ label, value: p[k] * mu, slider: false, ...o, on: x => setPoseOf(b.id, { [k]: x / mu }), end: endMerge });
    panel.replaceChildren(...[h('b.tn', null, l.name), soft, !!b.parent && seg('This part goes', [[-1, 'Behind'], [0, 'Auto'], [1, 'In front']], Math.sign(v.front), x => { change('Front or behind', rig => { boneOf(rig, b.id).front = x; }); refresh(); }),
      setup ? h('div.bs2', null, h('button.tb', { type: 'button', disabled: !b.parent, title: 'The root is the part you drag to move the whole rig', onclick: () => setRoot(b.id) }, b.parent ? 'Make this the root' : 'This is the root'), btn('trash-2', 'Delete bone', () => remove(b.id), { key: 'Del', size: 16 })) : h('button.tb', { type: 'button', onclick: () => { setPoseOf(b.id, REST); endMerge(); refresh(); } }, 'Straighten this part'),
      h('details.grp', { open: more, ontoggle: e => { more = e.target.open; } }, h('summary', null, 'Advanced'), h('div', null, ...[
        !setup && two(Pn('Turn', 'r', { min: -3600, max: 3600, unit: '°' }, 1 / DEG), Pn('Length', 'l', { min: 10, max: 2000, ...pc }, 100)), !setup && two(Pn('Width', 'w', { min: 10, max: 2000, ...pc }, 100), h('span')),
        check('Limit turning', v.limit, x => { change('Limit turning', rig => { boneOf(rig, b.id).limit = x; }); refresh(); }), v.limit && two(Bn('From', 'min', { min: -360, max: 360, unit: '°' }), Bn('To', 'max', { min: -360, max: 360, unit: '°' })),
        two(Bn('Sway', 'sway', { min: 0, max: 180, unit: '°' }, 'Swings back and forth by itself'), Bn('Every', 'every', { min: 2, max: 480, unit: 'f' }, 'Frames for one swing there and back')), two(Bn('Delay', 'lag', { min: 0, max: 48, unit: 'f' }, 'Turns this many frames late, for tails, hair and ears'), h('span')),
        Bn('Weight', 'weight', { min: 0, max: 500, slider: true, curve: 2, ...pc }, 'How much of the drawing around it this bone holds', 100), check('Show weights', heat, x => { heat = x; refresh(); P().drawOver(); }, 'Red moves fully with this bone, blue not at all')].filter(Boolean)))].filter(Boolean));
  }
  return { aim, flip, canFlip: () => canFlip(layer()), grab, cursor, draw, key, context, paint, enter, leave, NEW, ready, boneLen, get setup() { return setup; }, get bone() { return sel; }, pick: id => { sel = id; refresh(); }, onJoint: e => { const l = layer(); return !!(l && setup && hit(l, P().css(e))); }, handles: () => layer() ? handles(layer()) : [], drop: () => { setup = null; draft = null; hot = null; } };
}
