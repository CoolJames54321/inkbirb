// Working on one project together. The creator's copy is the real one: everyone's changes go to it, and it passes them on in order.
import { S, on, load, receive, refresh, quiet } from './store.js';
import { diff, apply, tidy } from './sync.js';
import { Link } from './link.js';
import { live } from './live.js';
import { waiting } from './media.js';
import { toast, dialog, h, put } from './ui.js';
const N = window.native, COLORS = ['#d43f3a', '#2f7d2f', '#8b55c4', '#c06a00', '#00808a', '#c2338b', '#4a5fd0', '#7a5230', '#5c6b00', '#a03050'];
/** Ask the account service to do something. */
export const cloud = (fn, ...a) => N.cloud(fn, ...a);
export const C = { role: null, sid: null, cloud: { configured: false, invites: [], shared: [] }, status: '', files: 0, owner: '', me: null };
let app = null, last = null, base = null, pend = [], peers = new Map(), link = null, timer = 0, loading = false, tries = 0, starting = null; const subs = new Set(), tell = () => { for (const f of subs) f(); }; export const onCollab = f => { subs.add(f); };
const strip = p => { const { share: _s, ...r } = p; return r; }, all = (m, not) => { for (const p of peers.values()) if (p.ready && p.conn !== not) p.link.send('main', m); }, people = () => [{ id: 'host', uid: C.cloud.user?.uid, name: C.cloud.user?.name || 'Creator', color: '#0078d7', role: 'owner' }, ...[...peers.values()].filter(p => p.ready).map(p => ({ id: p.conn, uid: p.uid, name: p.name, color: p.color, role: p.role }))];
const sound = p => p && p.lib && Array.isArray(p.lib.folders) && p.board && Array.isArray(p.board.items) && p.video && Array.isArray(p.video.clips) && Array.isArray(p.video.tracks) && p.reel && Array.isArray(p.palette) && ['scenes', 'drawings', 'mixes'].every(k => p[k] && typeof p[k] === 'object') && p.lib.items && Object.values(p.scenes).every(s => s && Array.isArray(s.layers)) && Object.values(p.mixes).every(m => m && Array.isArray(m.clips) && Array.isArray(m.tracks)) && Object.values(p.drawings).every(d => d && Array.isArray(d.objs));

// ---------- changes
/** Send this person's changes since the last time. */
function flush() { clearTimeout(timer); timer = 0; if (!C.role || S.p === last || !last) return; const ops = diff(last, S.p); last = S.p; if (!ops.length) return; if (C.role === 'host') { all({ t: 'ops', ops }); fetchFiles(); } else { pend.push(ops); link?.send('main', { t: 'ops', ops }); } }
on(why => { if (why === 'load') { if (!loading) { last = null; (async () => { if (C.role) await stop(); tryHost(); })(); } } else if (C.role && why !== 'media') timer ||= setTimeout(flush, 30); });
const filesOf = p => Object.values(p.lib.items).flatMap(i => [i.file, i.audio]).filter(Boolean), had = new Set(), asked = new Map(); // had: files known to be on this computer. asked: people waiting for a file that is still coming here
/** Mark files that may not be here yet, before anything tries to open them. */
const mark = p => { const now = new Set(filesOf(S.p)); for (const f of filesOf(p)) if (!had.has(f) && !now.has(f)) waiting.add(f); };
const accept = p => { mark(p); S.remote = true; try { receive(p); } finally { S.remote = false; } last = S.p; };
function fromGuest(p, m) {
  if (p.role !== 'edit' || !Array.isArray(m.ops)) return p.link.send('main', { t: 'reset', p: strip(S.p) }); flush(); let next = null; try { next = apply(S.p, m.ops); if (!sound(next)) next = null; } catch (e) { console.warn(e); } if (!next) return p.link.send('main', { t: 'reset', p: strip(S.p) });
  accept(next); p.link.send('main', { t: 'ack' }); all({ t: 'ops', ops: m.ops }, p.conn); const t = tidy(S.p); if (t !== S.p) { const ops = diff(S.p, t); accept(t); all({ t: 'ops', ops }); } fetchFiles(p.link);
}
function fromHost(m) {
  if (m.t === 'ack') { const o = pend.shift(); if (o) base = apply(base, o); return; } if (m.t === 'reset') { pend = []; base = m.p; return accept(m.p); }
  flush(); base = apply(base, m.ops); let p = pend.length ? base : S.p; if (pend.length) for (const o of pend) p = apply(p, o); else p = base; accept(p); fetchFiles();
}

// ---------- files
const usedFiles = () => filesOf(S.p), want = new Map(); let checking = null;
/** Ask for media files this computer doesn't have yet. */
async function fetchFiles(from) {
  if (checking) { checking = from || true; return; } checking = true; const src = from || link; try { const use = usedFiles(), gone = new Set(await N.mediaMissing(use)); let fresh = false; for (const f of use) if (!gone.has(f)) { had.add(f); if (waiting.delete(f)) fresh = true; } else if (!want.has(f)) { want.set(f, { from: src, n: 0 }); waiting.add(f); } if (fresh) refresh('media'); } catch (e) { console.warn(e); } const again = checking; checking = null; nextFile(); if (again !== true) fetchFiles(again);
}
function nextFile() { C.files = want.size; tell(); if ([...want.values()].some(w => w.asked)) return; const [f, w] = [...want].find(([, x]) => x.from && !x.from.dead && (!x.wait || x.wait < Date.now())) || []; if (!f) { if (want.size) setTimeout(nextFile, 3000); return; } w.asked = true; w.from.send('main', { t: 'need', name: f }); }
const writes = { q: Promise.resolve() };
function gotFile(h0, bytes) { const w = want.get(h0?.name); if (!w) return; writes.q = writes.q.then(async () => { try { await N.mediaWrite(h0.name, bytes, h0.at, h0.done); if (h0.done) { want.delete(h0.name); waiting.delete(h0.name); had.add(h0.name); for (const l of asked.get(h0.name) || []) l.sendFile(h0.name); asked.delete(h0.name); refresh('media'); nextFile(); } } catch (e) { console.warn(e.message); w.asked = false; w.wait = Date.now() + 4000; nextFile(); } }); }
const fileMsg = (l, m) => { if (m.t === 'need') { if (want.has(m.name) || waiting.has(m.name)) asked.set(m.name, [...(asked.get(m.name) || []), l]); else if (usedFiles().includes(m.name)) l.sendFile(m.name); else l.send('main', { t: 'nofile', name: m.name }); return true; } if (m.t === 'nofile') { const w = want.get(m.name); if (w) { w.asked = false; w.wait = Date.now() + 4000 * ++w.n; if (w.n > 8) want.delete(m.name); setTimeout(nextFile, 4100 * w.n); } return true; } return false; };

// ---------- the creator
export const mayShare = () => !!C.cloud.user && !S.guest;
/** Open the project to the people it is shared with. */
export async function tryHost() {
  const s = S.p.share, u = C.cloud.user; if (!s || !u || C.role || starting || s.owner !== u.uid) return; starting = s.id; const p0 = S.path;
  try { const ok = await cloud('startHost', s.id, S.name); if (S.path !== p0 || S.p.share?.id !== s.id) { if (ok) await cloud('unlive'); return; } if (!ok) return; C.role = 'host'; C.sid = s.id; last = S.p; live.out = m => { for (const p of peers.values()) if (p.ready) p.send('host', m); }; } catch (e) { console.warn('Sharing:', e.message); } finally { starting = null; tell(); if (!C.role && S.p.share && S.p.share.id !== s.id) tryHost(); }
}
export async function shareProject() { if (S.p.share?.owner === C.cloud.user?.uid) { await tryHost(); if (C.role) return true; } if (!S.path && !await app.save()) return false; const s = await cloud('create', S.name); quiet(d => { d.share = s; }); await app.save(); await tryHost(); return C.role === 'host'; }
export async function stopSharing() { const id = S.p.share?.id; byeAll('The creator stopped sharing this project.'); if (id) await cloud('stopSharing', id); end(); quiet(d => { delete d.share; }); await app.save(); tell(); }
/** Joins cursor updates together so slower connections aren't flooded. */
function liveSender(l) { const box = new Map(); let t = 0; return (id, m) => { const b = box.get(id) || { set: {}, ink: [] }; Object.assign(b.set, m.set); b.ink.push(...(m.ink || [])); box.set(id, b); t ||= setTimeout(() => { t = 0; for (const [k, v] of box) l.send('live', { id: k, set: v.set, ink: v.ink }); box.clear(); }, l.mode === 'relay' ? 300 : 0); }; }
function knock({ conn, uid, msg, gone }) {
  let p = peers.get(conn); if (gone) { if (p && p.link.mode === 'relay') p.link.close(); return; } if (p) return p.link.signal(msg); const m = C.cloud.project?.members?.[uid]; if (!m || peers.size >= 12) return; const used = new Set([...peers.values()].map(x => x.color));
  p = { conn, uid, name: String(m.name).slice(0, 60), role: m.role, color: COLORS.find(c => !used.has(c)) || COLORS[0], ready: false }; peers.set(conn, p);
  p.link = new Link({ signal: t => cloud('roomSend', conn, t), open: () => { }, closed: () => gonePeer(conn), file: (a, b) => gotFile(a, b), message: (c, x) => {
    if (c === 'live') { if (!p.ready) return; const q = { set: x.set, ink: x.ink }; live.got(conn, q); for (const o of peers.values()) if (o !== p && o.ready) o.send(conn, q); return; } if (fileMsg(p.link, x)) return;
    if (x.t === 'hello' && !p.ready) { flush(); p.send = liveSender(p.link); p.link.send('main', { t: 'welcome', p: strip(S.p), id: conn, name: S.name, role: p.role }); p.ready = true; live.peers.set(conn, { ...p, id: conn, st: {}, inks: new Map() }); roster(); live.everything(); for (const o of live.peers.values()) if (o.id !== conn) p.send(o.id, { set: o.st }); toast(`${p.name} joined`); }
    if (x.t === 'ops' && p.ready) fromGuest(p, x); if (x.t === 'save') app.saveQuiet().then(ok => p.link.send('main', { t: 'saved', ok }));
  } }, false); p.link.signal(msg);
}
function roster() { all({ t: 'people', list: people() }); live.changed(); tell(); }
function gonePeer(conn) { const p = peers.get(conn); if (!p) return; peers.delete(conn); live.peers.delete(conn); cloud('drop', conn).catch(() => { }); for (const [f, w] of want) if (w.from === p.link) { want.delete(f); } if (p.ready) toast(`${p.name} left`); roster(); }
function checkRoles() { if (C.role !== 'host' || !C.cloud.project) return; for (const p of [...peers.values()]) { const m = C.cloud.project.members?.[p.uid]; if (!m) { p.link.send('main', { t: 'bye', why: 'The creator removed you from this project.' }); setTimeout(() => { p.link.close(true); gonePeer(p.conn); }, 150); } else if (m.role !== p.role) { flush(); p.role = m.role; const l = live.peers.get(p.conn); if (l) l.role = m.role; p.link.send('main', { t: 'role', role: m.role }); roster(); } } }
const byeAll = why => { flush(); all({ t: 'bye', why }); };
setInterval(() => { if (C.role === 'host' && [...peers.values()].some(p => p.ready) && S.path && S.rev !== S.savedRev) app.saveQuiet(); }, 60000);

// ---------- everyone else
/** Join a project someone shared. */
export async function join(sid) {
  if (C.role === 'guest' && C.sid === sid) return; const s = C.cloud.shared.find(x => x.sid === sid); if (!s) return toast('This project is not shared with you.', 'err'); if (!s.live) return toast(`${s.ownerName} does not have “${s.name}” open right now.`, 'err');
  if (!await app.okToLeave()) return; await stop(); tries = 0; await connect(sid, false);
}
async function connect(sid, again) {
  C.status = again ? 'Reconnecting...' : 'Connecting...'; tell(); let info; try { info = await cloud('join', sid); } catch (e) { C.status = ''; tell(); return again ? over('The creator closed this project.') : toast(e.message, 'err'); } C.sid = sid; C.owner = info.ownerName; const l = link = new Link({
    signal: t => cloud('roomSend', 'host', t), open: () => l.send('main', { t: 'hello' }), file: (a, b) => gotFile(a, b), closed: () => { if (link === l) lost(); },
    message: (c, x) => l.held ? l.held.push([c, x]) : handle(c, x)
  }, true);
  const handle = async (c, x) => {
      if (link !== l) return; if (c === 'live') { if (x.id !== C.me) live.got(x.id, x); return; } if (fileMsg(l, x)) return;
      // Messages that arrive while the project loads wait in l.held.
      if (x.t === 'welcome') { l.held = []; try { await welcome(x, l, again); } finally { const q = l.held; l.held = null; for (const m of q) handle(...m); } return; } if (C.role !== 'guest') return; if (['ops', 'ack', 'reset'].includes(x.t)) return fromHost(x);
      if (x.t === 'people') { const was = live.peers, m = new Map(); for (const p of x.list) if (p.id !== C.me) m.set(p.id, { ...was.get(p.id), ...p, st: was.get(p.id)?.st || {}, inks: was.get(p.id)?.inks || new Map() }); for (const p of m.values()) if (!was.has(p.id) && was.size) toast(`${p.name} joined`); live.peers = m; live.changed(); live.everything(); tell(); }
      if (x.t === 'role') { S.view = x.role !== 'edit'; toast(S.view ? 'You can now only view this project.' : 'You can now edit this project.'); tell(); refresh('edit'); } if (x.t === 'saved') toast(x.ok ? `Saved on ${C.owner}’s computer` : `${C.owner}’s computer could not save the project`); if (x.t === 'bye') { l.close(true); over(x.why); }
  };
  setTimeout(() => { if (link === l && !l.greeted && !l.dead) { l.close(true); lost(); } }, 45000);
}
async function welcome(x, l, again) {
  l.greeted = true; tries = 0; C.me = x.id; C.status = ''; const keep = again ? pend : []; if (!again) { await N.newSession(); app.reset(); want.clear(); waiting.clear(); had.clear(); } if (link !== l) return; const p = app.read(JSON.stringify(x.p)); delete p.share; pend = []; if (!again) for (const f of filesOf(p)) waiting.add(f);
  if (!again) { loading = true; try { load(p, { name: x.name }); } finally { loading = false; } } S.guest = true; S.view = x.role !== 'edit'; C.role = 'guest'; base = p; if (again) { for (const w of want.values()) { w.from = l; w.asked = false; } accept(p); } last = S.p; const send = liveSender(l); live.out = m => send(C.me, m); fetchFiles(l); if (!again) app.joined(); if (keep.length && !S.view) { let q = S.p; for (const o of keep) q = apply(q, o); if (q !== S.p) { S.p = q; refresh('edit'); flush(); } } toast(again ? 'Connected again' : S.view ? `Viewing “${x.name}” with ${C.owner}` : `Working on “${x.name}” with ${C.owner}`); live.everything(); tell();
}
/** The connection dropped without a goodbye. */
function lost() { if (!C.role && !C.status) return; const sid = C.sid, was = C.role === 'guest'; link = null; live.peers.clear(); live.changed(); cloud('leave').catch(() => { }); if (!was) { if (++tries < 3) { C.status = 'Connecting...'; tell(); setTimeout(() => { if (C.status && !C.role && C.sid === sid) connect(sid, false); }, 1000); return; } C.status = ''; tries = 0; tell(); return toast('Could not connect. Check your internet connection and try again.', 'err'); } S.view = true; if (++tries > 6) return over('The connection was lost.'); C.status = 'Reconnecting...'; tell(); setTimeout(() => { if (C.sid !== sid || C.role !== 'guest') return; const s = C.cloud.shared.find(q => q.sid === sid); if (!s) return over('You no longer have access to this project.'); if (!s.live) return ++tries > 4 ? over(`${C.owner} closed the project.`) : lost(); connect(sid, true); }, 1500 * tries); }
/** The session is finished. This person can keep their own separate copy. */
async function over(why) {
  if (C.role !== 'guest' && !C.status) return; const name = S.name, left = want.size, was = C.role === 'guest'; end(); if (!was) return toast(why, 'err'); S.view = true; S.guest = true; tell();
  const r = await dialog('Session ended', b => { put(b, h('p', null, why), h('p', null, 'You can save your own copy to this computer. It won’t be connected to the shared project.'), left > 0 && h('p.hint', null, `${left} file${left > 1 ? 's' : ''} had not finished downloading and will be missing from the copy.`)); return () => 'copy'; }, { ok: 'Save a copy...', cancel: 'Close project' }); if (C.role) return; if (r === 'copy' && !await makeCopy(name)) toast('No copy was saved.'); await app.fresh();
}
/** Save a private copy that isn't shared with anyone. */
export async function makeCopy(name = S.name) { const out = await N.saveDialog(name + ' copy', 'project'); if (!out) return false; if (out === S.path) { toast('Choose a different name for the copy.', 'err'); return false; } try { const r = await N.saveCopy(JSON.stringify(strip(S.p)), usedFiles(), out); toast(`Saved a private copy as “${r.name}”`); return true; } catch (e) { toast('The copy could not be saved: ' + e.message, 'err'); return false; } }
export async function leaveSession() { if (C.role !== 'guest') return; flush(); await new Promise(r => setTimeout(r, 80)); end(); await app.fresh(); }
export const askSave = () => { flush(); link?.send('main', { t: 'save' }); };

// ---------- ending
function end() { clearTimeout(timer); timer = 0; const l = link; link = null; l?.close(true); for (const p of peers.values()) p.link.close(true); peers.clear(); live.peers.clear(); live.out = null; live.changed(); if (C.role === 'guest' || C.status) cloud('leave').catch(() => { }); C.role = C.sid = C.me = null; C.status = ''; C.files = 0; last = base = null; pend = []; tries = 0; want.clear(); waiting.clear(); had.clear(); asked.clear(); tell(); }
/** Leave or close the shared project before opening something else. */
export async function stop() { const h0 = C.role === 'host'; if (h0) { byeAll(`${C.cloud.user?.name || 'The creator'} closed the project.`); await new Promise(r => setTimeout(r, peers.size ? 150 : 0)); } end(); if (h0) await cloud('unlive').catch(() => { }); }
export function initCollab(o) {
  app = o; N.onCloud(s => { const u0 = C.cloud.user?.uid; C.cloud = s; if (u0 && u0 !== s.user?.uid && C.role) end(); checkRoles(); tryHost(); tell(); }); N.onRoom(m => { if (C.role === 'host') knock(m); else if (m.conn === 'host') link?.signal(m.msg); }); N.onLost(sid => { if (C.role === 'guest' && C.sid === sid) { link?.close(true); over('You no longer have access to this project.'); } }); N.onNote(n => toast(`${n.title}. ${n.body}`)); N.cloud('state').then(s => { C.cloud = s; tell(); tryHost(); }).catch(() => { });
}
export const collabTest = { tell, get base() { return base; }, get pend() { return pend; }, get mode() { return link?.mode || [...peers.values()].map(p => p.link.mode); }, Link, flush, drop: () => link?.close(), want };
