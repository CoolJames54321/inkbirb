// Working with the bones of a smart rig: posing them, placing them, and the Rig panel.
// Posing: drag any part of the drawing and the limb follows the pointer. The selected bone has a handle to turn and one to stretch it.
// Placing (Add points and Connect points over the canvas): click to add points and drag them, then connect them with bones. A point that is not connected holds or pulls the drawing by itself.
import { S, commit, endMerge } from './store.js';
import { h, btn, num, check, menu, toast } from './ui.js';
import { uid, mul, inv, pt, round, clamp, DEG } from './util.js';
import { layerMat, layerTf, smartDraw, TF } from './scene.js';
import { isSmart, near, moveAnchor, solve } from './rig.js';
import { BONE, REST, isRig, boneOf, rootOf, kids, ordered, boneLen, isPoint, swings, poseBone, solvePose, meshOf, gridOf, bend, boneAt, pointsOf, addPoint, connect, movePoint, dropBone, dropPoint, reroot, reposed } from './bones.js';
import { tools, setTools } from './color.js';
import { linkOf } from './links.js';
import { dock } from './docks.js';

export function rigKit(A, K) {
  const { scene, L } = A, cur = () => A.cur(), P = () => A.P(), panel = h('div.pb.rigp'); let setup = null, sel = null, spot = null, joining = false, draft = null, heat = false, more = false, hot = null, sig = ''; dock('rig', 'Rig', panel);
  const refresh = () => { sig = ''; K.refresh(); }, layer = () => { const l = K.one(); return isRig(l) ? l : null; }, bone = () => { const l = layer(); return l && boneOf(l.rig, sel); }, objsOf = l => smartDraw(l, cur())?.objs || [], mat = l => layerMat(l, cur(), scene());
  const posed = l => solvePose(l.rig, cur(), f => layerTf(l, f)), change = (label, fn, merge) => { const l = layer(); if (l) commit(label, d => fn(L(d, l.id).rig, L(d, l.id)), merge ? { merge } : {}); };
  const still = l => setup === l.id ? new Map(l.rig.bones.map(b => [b.id, { b, head: [b.x, b.y], tail: [b.x2, b.y2] }])) : posed(l), ready = l => isRig(l) && l.rig.bones.length > 0;
  const toRoot = x => { const r = rootOf(x.rig); if (r) { x.tf = { ...x.tf }; moveAnchor(x, round(r.x, 2), round(r.y, 2)); } }; // the whole object turns and scales around its root
  const leave = () => { if (!setup) return; setup = null; draft = null; hot = null; sel = null; spot = null; refresh(); P().redraw(); };
  function enter(id) { const l = A.byId(id); if (!l) return; if (!K.free(l)) return toast(`“${l.name}” is locked.`); K.open(); if (setup === id) return; if (!l.rig) commit('Add points', d => { L(d, id).rig = { bones: [], bend: 1 }; }); setup = id; sel = null; spot = null; joining = false; hot = null; setTools({ tool: 'select' }); P().deselect(); refresh(); P().redraw(); }
  const poseB = (l, base, list, label = 'Pose') => { const b = { ...base }; for (const [id, o] of list) b[id] = { ...REST, ...b[id], ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v, 4)])) }; K.poseAll([[l.id, { b }]], label); };
  /** Set one number of the selected bone's pose on this frame. */
  const setPoseOf = (id, o) => { const l = layer(); poseB(l, layerTf(l, cur()).b, [[id, o]]); };

  // ---------- what is under the pointer
  const ends = (l, at = still(l)) => { const V = mul(P().V(), mat(l)); return new Map([...at].map(([id, o]) => [id, { b: boneOf(l.rig, id), a: pt(V, ...o.head), z: pt(V, ...o.tail) }])); };
  const past = (o, n) => { if (isPoint(o.b)) return [o.a[0], o.a[1] - n]; const d = Math.hypot(o.z[0] - o.a[0], o.z[1] - o.a[1]) || 1; return [o.z[0] + (o.z[0] - o.a[0]) / d * n, o.z[1] + (o.z[1] - o.a[1]) / d * n]; }, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** The handles next to the selected bone while posing. */
  function handles(l, E = ends(l)) {
    if (setup) return []; const o = E.get(sel); return o ? [{ part: 'turn', id: sel, at: past(o, 22), label: 'Turn' }, !isPoint(o.b) && { part: 'stretch', id: sel, at: past(o, 44), label: 'Stretch' }].filter(Boolean) : [];
  }
  function hit(l, c) {
    const E = ends(l), g = handles(l, E).find(q => far(q.at, c) < 10); if (g) return g; let best = null; const see = (id, part, v) => { if (!best || v < best.v) best = { id, part, v }; };
    for (const [id, o] of E) { const dx = o.z[0] - o.a[0], dy = o.z[1] - o.a[1], len = Math.hypot(dx, dy), t = clamp(((c[0] - o.a[0]) * dx + (c[1] - o.a[1]) * dy) / (len * len || 1), 0, 1), d = far(c, [o.a[0] + dx * t, o.a[1] + dy * t]), mine = id === sel ? 1 : 0; if (setup && isPoint(o.b)) continue; if (d < (isPoint(o.b) ? 11 : 7)) see(id, 'body', isPoint(o.b) ? d - 4 : d - mine); } return best;
  }
  // ---------- placing points and bones
  const r2 = v => round(v, 2), is = (a, b) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5, spots = l => pointsOf(l.rig).map(p => ({ ...p, at: [p.x, p.y] })), thick = l => { const s = scene(), G = gridOf(objsOf(l), s.w, s.h); return (x, y) => G ? G.thick[G.at(x, y)] : 1; }, posedYet = l => [l.tf, ...(l.keys || [])].some(t => t?.b && Object.keys(t.b).length);
  /** The point under the pointer. */
  const spotAt = (l, c) => { const V = mul(P().V(), mat(l)); let best = null, v = 11; for (const p of spots(l)) { const d = far(pt(V, ...p.at), c); if (d < v) { v = d; best = p; } } return best; };
  function link(a, b) {
    const l = layer(), rig = JSON.parse(JSON.stringify(l.rig)), find = q => pointsOf(rig).find(p => is([p.x, p.y], q)); if (!connect(rig, find(a), find(b), uid('b'), thick(l), posedYet(l))) return toast('Those points are already connected.');
    change('Connect points', (r, x) => { r.bones = rig.bones; toRoot(x); });
  }
  function edit(e, l) {
    const I = inv(mat(l)), c = P().css(e), q = pt(I, ...K.can(c)).map(r2), p = spotAt(l, c), t = !p && hit(l, c); sel = t ? t.id : null; if (t) { spot = null; refresh(); return P().redraw(); }
    if (joining) { const from = spot; if (!p) { spot = null; refresh(); return P().redraw(); } spot = p.at; refresh(); P().redraw(); return K.start(e, (ev, w) => { const z = spotAt(l, P().css(ev)); draft = { a: p.at, b: z ? z.at : pt(I, ...w) }; }, (on, ev) => { draft = null; const z = on ? spotAt(l, P().css(ev))?.at : p.at, a = on ? p.at : from; if (a && z && !is(a, z)) link(a, z); if (z) spot = z; refresh(); P().redraw(); }); }
    let at = p ? p.at : q; if (!p) { const id = uid('b'); change('Add point', (rig, x) => { addPoint(rig, q[0], q[1], id); toRoot(x); }); endMerge(); } spot = at; refresh(); P().redraw();
    K.start(e, (ev, w) => { const z = pt(I, ...w).map(r2), n = [r2(at[0] + z[0] - q[0]), r2(at[1] + z[1] - q[1])], m = p ? n : z; if (spots(layer()).some(o => !is(o.at, spot) && is(o.at, m))) return; change('Move point', (rig, x) => { movePoint(rig, ...spot, ...m); toRoot(x); }, 'bone'); spot = m; });
  }
  // ---------- posing
  const wrap = d => d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d, held = (b, r) => { const v = { ...BONE, ...b }; return v.limit ? clamp(r, v.min * DEG, v.max * DEG) : r; };
  /** The bones that bend when a part is dragged: its own and those before it on the same limb. */
  const limbOf = (l, b) => { const out = [b]; for (let q = boneOf(l.rig, b.parent); q && (q.parent || swings(l.rig, q)) && kids(l.rig, q.id).length === 1 && out.length < 12; q = boneOf(l.rig, q.parent)) out.unshift(q); return out; };
  function grab(e, p, c) {
    const l = layer(); if (!l || !K.on() || !K.free(l)) return false; if (setup) { edit(e, l); return true; } if (!ready(l)) return false; const s = scene(), I = inv(mat(l)), q0 = pt(I, ...p), now = posed(l); let t = hit(l, c);
    if (!t) { if (!K.over(e, l)) return false; const M = meshOf(l.rig, objsOf(l), s.w, s.h); t = { id: M ? boneAt(M, now, ...q0) : rootOf(l.rig).id, part: 'body' }; if (!t.id) { sel = null; refresh(); K.dragWhole(e, p); return true; } } if (sel !== t.id) { sel = t.id; refresh(); P().drawOver(); }
    const o = now.get(t.id), base = layerTf(l, cur()).b || {};
    if (t.part === 'turn') { let a0 = Math.atan2(q0[1] - o.head[1], q0[0] - o.head[0]), sum = 0; K.start(e, (ev, w) => { const z = pt(I, ...w), a = Math.atan2(z[1] - o.head[1], z[0] - o.head[0]); sum += wrap(a - a0); a0 = a; let r = o.p.r + sum; if (ev.shiftKey) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12; poseB(l, base, [[t.id, { r: held(o.b, r) }]]); }); return true; }
    if (t.part === 'stretch') { const u = [Math.cos(Math.atan2(o.tail[1] - o.head[1], o.tail[0] - o.head[0])), Math.sin(Math.atan2(o.tail[1] - o.head[1], o.tail[0] - o.head[0]))], n = boneLen(o.b) || 1; K.start(e, (ev, w) => { const z = pt(I, ...w), k = (z[0] - q0[0]) * u[0] + (z[1] - q0[1]) * u[1]; poseB(l, base, [[t.id, { l: clamp(o.p.l + k / n, .1, 20) }]]); }); return true; }
    if (isPoint(o.b) && l.rig.bones.length > 1) { K.start(e, (ev, w) => { const z = pt(I, ...w); poseB(l, base, [[t.id, { x: o.p.x + z[0] - q0[0], y: o.p.y + z[1] - q0[1] }]]); }); return true; } // a point on its own pulls the drawing along
    let list = o.b.parent || swings(l.rig, o.b) ? limbOf(l, o.b) : []; const near0 = far(q0, o.head) < Math.max(6, far(o.head, o.tail) * .2); if (near0 && list.length > 1) list = list.slice(0, -1); else if (near0) list = []; if (!list.length) { K.dragWhole(e, p); return true; } // the root carries the entire rig
    const J = [...list.map(b => now.get(b.id).head), q0], prev = list.map(() => 0), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    K.start(e, (ev, w) => { const N = solve(J, pt(I, ...w)); let was = 0; poseB(l, base, list.map((b, i) => { const D = prev[i] = near(ang(N[i], N[i + 1]) - ang(J[i], J[i + 1]), prev[i]), r0 = now.get(b.id).p.r, r = held(now.get(b.id).b, r0 + D - was * (b.turn ?? 1)); was = r - r0 + was * (b.turn ?? 1); return [b.id, { r }]; })); }); return true;
  }
  /** Mirror the joints of the selected limb, so an elbow or knee points the other way while its end stays put. */
  const canFlip = l => { const b = ready(l) && boneOf(l.rig, sel); return !!b?.parent && limbOf(l, b).length > 1; };
  function flip() {
    const l = layer(), now = posed(l), list = limbOf(l, bone()), J = [...list.map(b => now.get(b.id).head), now.get(sel).tail], a = J[0], z = J[J.length - 1], d = far(a, z) || 1, u = [(z[0] - a[0]) / d, (z[1] - a[1]) / d], N = J.map(q => { const k = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]; return [2 * (a[0] + u[0] * k) - q[0], 2 * (a[1] + u[1] * k) - q[1]]; }), ang = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]); let was = 0;
    poseB(l, layerTf(l, cur()).b || {}, list.map((b, i) => { const D = wrap(ang(N[i], N[i + 1]) - ang(J[i], J[i + 1])), r0 = now.get(b.id).p.r, r = held(now.get(b.id).b, r0 + D - was * (b.turn ?? 1)); was = r - r0 + was * (b.turn ?? 1); return [b.id, { r }]; }), 'Bend the other way'); endMerge(); refresh();
  }
  function cursor(c, e) { const l = layer(); if (!l || !K.on() || !setup && !ready(l)) { hot = null; return; } const t = hit(l, c), n = t?.label ? t : null; if (n?.part !== hot?.part || n?.id !== hot?.id) { hot = n; P().drawOver(); } if (t?.label) return 'pointer'; if (setup) return spotAt(l, c) ? joining ? 'pointer' : 'move' : t ? 'pointer' : joining ? 'default' : 'crosshair'; if (t || K.over(e, l)) return 'grab'; }
  function draw(g, V0) {
    const l = layer(); if (!l || !K.on()) return; const V = mul(V0, mat(l)), at = still(l), E = ends(l, at), b = bone();
    if (heat && b) { const s = scene(), M = meshOf(l.rig, objsOf(l), s.w, s.h), k = M ? M.ids.indexOf(b.id) : -1; if (k >= 0) { g.globalAlpha = .7; for (const m of M.groups) { const p = setup ? null : bend(M, m, posed(l)), Q = v => p ? pt(V, p[v * 2], p[v * 2 + 1]) : pt(V, m.X[v], m.Y[v]); for (const [i, j, u, v] of m.cells) { const w = (m.w[i * M.nb + k] + m.w[j * M.nb + k] + m.w[u * M.nb + k] + m.w[v * M.nb + k]) / 4; g.fillStyle = `hsl(${Math.round(240 - 240 * w)} 90% 50%)`; g.beginPath(); for (const x of [i, j, v, u]) g.lineTo(...Q(x)); g.fill(); } } g.globalAlpha = 1; } }
    const shape = (a, z, fill) => { const d = far(a, z) || 1, u = [(z[0] - a[0]) / d, (z[1] - a[1]) / d], w = clamp(d * .08, 3, 7), k = Math.min(d * .22, 14), m = [a[0] + u[0] * k, a[1] + u[1] * k]; g.beginPath(); g.moveTo(...a); g.lineTo(m[0] - u[1] * w, m[1] + u[0] * w); g.lineTo(...z); g.lineTo(m[0] + u[1] * w, m[1] - u[0] * w); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.2; g.stroke(); }, dot = (q, r, c) => { g.beginPath(); g.arc(...q, r, 0, 7); g.fillStyle = c; g.fill(); g.strokeStyle = '#2b2b2b'; g.lineWidth = 1; g.stroke(); };
    for (const o of ordered(l.rig)) { if (isPoint(o)) continue; const q = E.get(o.id), up = E.get(o.parent); if (up && setup && far(up.z, q.a) > 4 && far(up.a, q.a) > 4) { g.setLineDash([4, 3]); g.strokeStyle = 'rgba(43,43,43,.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(...up.z); g.lineTo(...q.a); g.stroke(); g.setLineDash([]); } shape(q.a, q.z, o.id === b?.id ? 'rgba(0,120,215,.85)' : 'rgba(255,198,46,.8)'); }
    if (setup) for (const p of spots(l)) dot(pt(V, ...p.at), is(p.at, spot) ? 6.5 : 5, is(p.at, spot) ? '#0078d7' : p.from.some(o => !isPoint(o) && !o.parent) ? '#e2583e' : '#fff'); else for (const o of l.rig.bones) if (isPoint(o)) dot(E.get(o.id).a, 5, o.id === b?.id ? '#0078d7' : '#ffc62e'); // red: the point that stays put
    if (draft) { shape(pt(V, ...draft.a), pt(V, ...draft.b), 'rgba(0,120,215,.6)'); dot(pt(V, ...draft.b), 4, '#fff'); } if (K.busy() && !draft) return;
    for (const q of draft ? [] : handles(l, E)) { const [x, y] = q.at, on = hot && hot.part === q.part && hot.id === q.id; g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.2; g.fillStyle = on ? '#cce4f7' : '#fff'; g.beginPath(); if (q.part === 'stretch') g.rect(x - 6, y - 6, 12, 12); else g.arc(x, y, 7, 0, 7); g.fill(); g.stroke(); g.beginPath(); if (q.part === 'turn') { g.arc(x, y, 3.2, -.4, 4.2); } else { const a = E.get(q.id), d = far(a.a, a.z) || 1, u = [(a.z[0] - a.a[0]) / d * 4, (a.z[1] - a.a[1]) / d * 4]; g.moveTo(x - u[0], y - u[1]); g.lineTo(x + u[0], y + u[1]); } g.stroke(); if (on) { g.font = '12px Tahoma,"Segoe UI",sans-serif'; g.textBaseline = 'middle'; const w = g.measureText(q.label).width; g.fillStyle = '#ffffe1'; g.fillRect(x + 13, y - 9, w + 8, 18); g.strokeStyle = '#767676'; g.lineWidth = 1; g.strokeRect(x + 13.5, y - 8.5, w + 7, 17); g.fillStyle = '#000'; g.fillText(q.label, x + 17, y); } }
  }

  // ---------- changes
  const clean = (rig, x) => { for (const t of [x.tf, ...(x.keys || [])]) if (t?.b) { t.b = { ...t.b }; for (const id in t.b) if (!boneOf(rig, id)) delete t.b[id]; } toRoot(x); };
  const remove = () => { const id = sel, at = spot; if (!id && !at) return; change(id ? 'Delete bone' : 'Delete point', (rig, x) => { if (id) dropBone(rig, id, uid); else { const p = pointsOf(rig).find(q => is([q.x, q.y], at)); if (p) dropPoint(rig, p, uid); } clean(rig, x); }); sel = null; spot = null; refresh(); P().redraw(); };
  /** Make the selected point the one that stays put while its bones turn. */
  function setRoot(at) {
    const l = layer(), next = reroot(l.rig, ...at); if (!next) return; const link = linkOf(l), turn = x => { const old = x.rig; x.keys = (x.keys || []).map(k => ({ ...k })); x.tf = { ...TF, ...x.tf }; for (const t of [x.tf, ...x.keys]) if (t.b) t.b = reposed(old, next, t.b); x.rig = JSON.parse(JSON.stringify(next)); toRoot(x); };
    commit('Set fixed point', d => { for (const s of Object.values(S.p.scenes)) s.layers.forEach((y, i) => { if (isSmart(y) && y.rig && linkOf(y) === link) turn(d.scenes[s.id].layers[i]); }); for (const it of Object.values(S.p.lib.items)) if (it.type === 'smart') it.layers.forEach((y, i) => { if (y.rig && linkOf(y) === link) turn(d.lib.items[it.id].layers[i]); }); }); refresh(); P().redraw();
  }
  function key(e) { const l = layer(), k = e.key.toLowerCase(); if (!l || e.ctrlKey || !setup) return null; if (k === 'escape') { leave(); return true; } if (k === 'delete' || k === 'backspace') { remove(); return true; } return null; }
  /** Select the bone under the pointer. */
  const aim = (e, p) => { const l = layer(); if (!ready(l)) return; const s = scene(), t = hit(l, P().css(e)), M = !t && meshOf(l.rig, objsOf(l), s.w, s.h); sel = t ? t.id : M ? boneAt(M, posed(l), ...pt(inv(mat(l)), ...p)) : null; refresh(); P().drawOver(); };
  const context = e => { const l = layer(); if (!setup || !l) return false; const c = P().css(e), p = spotAt(l, c), t = !p && hit(l, c); if (!p && !t) return true; sel = t ? t.id : null; spot = p ? p.at : null; refresh(); P().redraw(); menu(e, [p && reroot(l.rig, ...p.at) && { label: 'Make this the fixed point', on: () => setRoot(p.at) }, { label: p ? 'Delete point' : 'Delete bone', icon: 'trash-2', key: 'Del', danger: true, on: remove }]); return true; };
  const seg = (label, list, v, on) => h('div.segr', null, h('span', null, label), h('div.seg', { role: 'group', 'aria-label': label }, list.map(([id, t]) => h('button.tb' + (id === v ? '.on' : ''), { type: 'button', 'aria-pressed': String(id === v), onclick: () => on(id) }, t))));

  function paint() {
    const l = layer(); if (setup && (l?.id !== setup || !isRig(l) || tools.tool !== 'select')) { setup = null; draft = null; spot = null; P().redraw(); } if (!K.on()) { sig = ''; return; } if (l && sel && !boneOf(l.rig, sel)) sel = null; if (l && spot && !spots(l).some(p => is(p.at, spot))) spot = null;
    if (!ready(l)) { const o = K.one(), now = ['none', o?.id, o?.name, o?.pin, setup, K.parts(o)].join('|'); if (now === sig) return; sig = now; return panel.replaceChildren(...( o ? [h('b.tn', null, o.name), ...K.side(o)] : [h('p', null, 'Nothing selected')])); }
    const b = bone(), tf = layerTf(l, cur()), now = [l.id, l.name, setup, b?.id, spot, heat, cur(), JSON.stringify(l.rig), JSON.stringify(b && poseBone(tf, b.id))].join('|'); if (now === sig) return; if (sig && panel.contains(document.activeElement) && document.activeElement.matches('.nu,.sl')) return; sig = now;
    const pc = { unit: '%' }, two = (...x) => h('div.two', null, ...x), soft = num({ label: 'Joint softness', title: 'Low for sharp elbows, high for tails and noodles', value: (l.rig.bend ?? 1) * 100, min: 20, max: 300, curve: 2, ...pc, on: x => change('Joint softness', rig => { rig.bend = x / 100; }, 'rrbend'), end: endMerge }); if (!b) return panel.replaceChildren(...[h('b.tn', null, l.name), soft, setup && spot && h('div.bs2', null, reroot(l.rig, ...spot) && h('button.tb', { type: 'button', title: 'The point that stays put while the bones connected to it turn', onclick: () => setRoot(spot) }, 'Make this the fixed point'), btn('trash-2', 'Delete point', remove, { key: 'Del', size: 16 }))].filter(Boolean));
    const v = { ...BONE, ...b }, p = poseBone(tf, b.id), Bn = (label, k, o, title, mu = 1) => num({ label, title, value: v[k] * mu, slider: false, ...o, on: x => change(label, rig => { boneOf(rig, b.id)[k] = x / mu; }, 'rb' + k), end: endMerge }), Pn = (label, k, o, mu = 1) => num({ label, value: p[k] * mu, slider: false, ...o, on: x => setPoseOf(b.id, { [k]: x / mu }), end: endMerge });
    panel.replaceChildren(...[h('b.tn', null, l.name), soft, !!b.parent && seg('This part goes', [[-1, 'Behind'], [0, 'Auto'], [1, 'In front']], Math.sign(v.front), x => { change('Front or behind', rig => { boneOf(rig, b.id).front = x; }); refresh(); }),
      setup ? h('div.bs2', null, btn('trash-2', 'Delete bone', remove, { key: 'Del', size: 16 })) : h('button.tb', { type: 'button', onclick: () => { setPoseOf(b.id, REST); endMerge(); refresh(); } }, 'Straighten this part'),
      h('details.grp', { open: more, ontoggle: e => { more = e.target.open; } }, h('summary', null, 'Advanced'), h('div', null, ...[
        !setup && two(Pn('Turn', 'r', { min: -3600, max: 3600, unit: '°' }, 1 / DEG), Pn('Length', 'l', { min: 10, max: 2000, ...pc }, 100)), !setup && two(Pn('Width', 'w', { min: 10, max: 2000, ...pc }, 100), h('span')),
        check('Limit turning', v.limit, x => { change('Limit turning', rig => { boneOf(rig, b.id).limit = x; }); refresh(); }), v.limit && two(Bn('From', 'min', { min: -360, max: 360, unit: '°' }), Bn('To', 'max', { min: -360, max: 360, unit: '°' })),
        two(Bn('Sway', 'sway', { min: 0, max: 180, unit: '°' }, 'Swings back and forth by itself'), Bn('Every', 'every', { min: 2, max: 480, unit: 'f' }, 'Frames for one swing there and back')), two(Bn('Delay', 'lag', { min: 0, max: 48, unit: 'f' }, 'Turns this many frames late, for tails, hair and ears'), h('span')),
        Bn('Weight', 'weight', { min: 0, max: 500, slider: true, curve: 2, ...pc }, 'How much of the drawing around it this bone holds', 100), check('Show weights', heat, x => { heat = x; refresh(); P().drawOver(); }, 'Red moves fully with this bone, blue not at all')].filter(Boolean)))].filter(Boolean));
  }
  return { aim, flip, canFlip: () => canFlip(layer()), grab, cursor, draw, key, context, paint, enter, leave, ready, get joining() { return joining; }, set joining(v) { joining = v; spot = null; sel = null; refresh(); P().redraw(); }, get setup() { return setup; }, get bone() { return sel; }, pick: id => { sel = id; refresh(); }, handles: () => layer() ? handles(layer()) : [], drop: () => { setup = null; draft = null; hot = null; spot = null; } };
}
