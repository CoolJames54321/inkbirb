// Accounts, invites and connecting people. Projects are never stored online: this only says who may join what,
// whether the creator has it open, and passes the short messages two computers need to find each other.
const { app, shell, safeStorage, Notification, ipcMain } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
let cfg = null; try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'cloud-config.json'), 'utf8')); } catch { }
const emu = !app.isPackaged && process.env.INKBIRB_CLOUD ? JSON.parse(process.env.INKBIRB_CLOUD) : null; if (emu) cfg = emu.cfg; // tests only
let fb, auth, db, user = null, ready = false, send = () => { }, wake = () => { }, windowOpen = () => true, stops = [], watching = new Map(), room = null;
const file = () => path.join(app.getPath('userData'), 'account.json'), read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } }, write = o => { fs.writeFileSync(file() + '.tmp', JSON.stringify({ ...read(), ...o })); fs.renameSync(file() + '.tmp', file()); };
const sealed = () => safeStorage.isEncryptionAvailable();
/** Keeps the person signed in. The sign-in is encrypted with their Windows account. */
class Store {
  static type = 'LOCAL'; type = 'LOCAL'; async _isAvailable() { return true; } _addListener() { } _removeListener() { }
  async _set(k, v) { if (!sealed() && app.isPackaged) return; const s = JSON.stringify(v); write({ auth: { ...read().auth, [k]: sealed() ? safeStorage.encryptString(s).toString('base64') : 'plain:' + s } }); }
  async _get(k) { const v = read().auth?.[k]; if (!v) return null; try { return JSON.parse(v.startsWith('plain:') ? v.slice(6) : safeStorage.decryptString(Buffer.from(v, 'base64'))); } catch { return null; } }
  async _remove(k) { const a = { ...read().auth }; delete a[k]; write({ auth: a }); }
}
const ek = e => String(e).trim().toLowerCase().replace(/\./g, ','), R = p => p ? fb.ref(db, p) : fb.ref(db), okId = s => typeof s === 'string' && /^[\w-]{6,60}$/.test(s), need = () => { if (!user) throw new Error('Sign in first.'); }, sid0 = s => { if (!okId(s)) throw new Error('That project link is not valid.'); return s; };
const state = { invites: {}, shared: {}, project: null, contacts: {}, online: false };
const view = () => ({ configured: !!cfg, ready, online: state.online, user: user && { uid: user.uid, name: read().name || user.displayName || user.email.split('@')[0], email: user.email }, notify: !!read().notify, invites: Object.entries(state.invites).map(([sid, i]) => ({ sid, ...i })), shared: Object.entries(state.shared).map(([sid, p]) => ({ sid, name: p.name, ownerName: p.ownerName, live: p.live || null, role: p.members?.[user?.uid]?.role })), project: state.project && { ...state.project, contacts: state.contacts } });
let t = 0; const changed = () => { clearTimeout(t); t = setTimeout(() => send('cloud-state', view()), 20); };
const note = (title, body, act) => { send('cloud-note', { title, body }); if (!Notification.isSupported()) return; const n = new Notification({ title, body, icon: path.join(__dirname, '../renderer/icon.png') }); note.keep.add(n); n.on('click', () => { note.keep.delete(n); act(); }); n.on('close', () => note.keep.delete(n)); n.show(); }; note.keep = new Set(); // kept so Windows can still report a click
function off() { for (const s of stops.splice(0)) s(); for (const s of watching.values()) s(); watching.clear(); state.invites = {}; state.shared = {}; state.project = null; state.contacts = {}; }
function follow() {
  off(); const seen = read().seen || {}; let first = true;
  stops.push(fb.onValue(R('.info/connected'), s => { state.online = !!s.val(); if (state.online && live) goLive(); changed(); }));
  stops.push(fb.onValue(R('invites/' + ek(user.email)), s => { const now = s.val() || {}; for (const [sid, i] of Object.entries(now)) if (!state.invites[sid] && !(first && windowOpen()) && read().seen?.['i' + sid] !== i.at) { write({ seen: { ...read().seen, ['i' + sid]: i.at } }); note(`${i.fromName} invited you`, `Open Inkbirb to join “${i.name}”.`, () => wake(null)); } first = false; state.invites = now; changed(); }, () => { }));
  stops.push(fb.onValue(R('mine/' + user.uid), s => {
    const now = s.val() || {}; for (const [sid, stop] of watching) if (!now[sid]) { stop(); watching.delete(sid); delete state.shared[sid]; }
    for (const sid of Object.keys(now)) if (!watching.has(sid) && okId(sid)) { let prev = null; watching.set(sid, fb.onValue(R('projects/' + sid), p => {
      const v = p.val(); if (!v) { forget(sid); return; } const was = prev?.live?.sess; prev = v; state.shared[sid] = v; const L = v.live;
      if (L && L.sess !== was && (read().seen || seen)[sid] !== L.sess) { write({ seen: { ...read().seen, [sid]: L.sess } }); if (room?.sid !== sid) note(`${v.ownerName} is online`, `“${v.name}” is open. Click to join.`, () => wake(sid)); } changed();
    }, () => forget(sid))); } changed();
  }, () => { }));
}
const forget = sid => { watching.get(sid)?.(); watching.delete(sid); delete state.shared[sid]; if (user) fb.remove(R(`mine/${user.uid}/${sid}`)).catch(() => { }); send('cloud-lost', sid); changed(); };

function init(o) {
  ({ send, wake, windowOpen } = o); if (!cfg) return;
  fb = require('./vendor/firebase.js'); const a = fb.initializeApp(cfg); auth = fb.initializeAuth(a, { persistence: Store }); db = fb.getDatabase(a); if (emu) { fb.connectAuthEmulator(auth, emu.auth, { disableWarnings: true }); fb.connectDatabaseEmulator(db, '127.0.0.1', emu.db); }
  fb.onAuthStateChanged(auth, u => { user = u; ready = true; if (u) follow(); else off(); changed(); });
}
let server = null;
async function signIn() {
  if (!cfg) throw new Error('Sharing is not set up in this version.'); if (emu) { const u = emu.user; await fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(JSON.stringify({ sub: u, email: u + '@example.com', email_verified: true, name: u[0].toUpperCase() + u.slice(1) }))); return; }
  server?.close(); const key = crypto.randomBytes(18).toString('hex'), page = fs.readFileSync(path.join(__dirname, 'signin/page.html'), 'utf8').replace('%CFG%', () => JSON.stringify(cfg).replace(/</g, '\\u003c')), js = fs.readFileSync(path.join(__dirname, 'signin/signin.js'));
  const answer = async (q, r) => {
    const put = (c, type, b) => { r.writeHead(c, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); r.end(b); }, p = q.url.split('?')[0], port = server?.address()?.port;
    if (q.headers.host !== `localhost:${port}` || !p.startsWith(`/${key}/`)) return put(404, 'text/plain', 'Not found'); if (q.method === 'GET' && p === `/${key}/`) return put(200, 'text/html; charset=utf-8', page); if (q.method === 'GET' && p === `/${key}/signin.js`) return put(200, 'text/javascript', js);
    if (q.method !== 'POST' || p !== `/${key}/done` || q.headers.origin !== `http://localhost:${port}`) return put(404, 'text/plain', 'Not found');
    let b = ''; for await (const c of q) { b += c; if (b.length > 20000) return put(413, 'text/plain', 'Too large'); }
    try { const { idToken, accessToken } = JSON.parse(b); await fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(idToken || null, accessToken || null)); put(200, 'text/plain', 'ok'); send('cloud-front'); setTimeout(() => { server?.close(); server = null; }, 3000); } catch (e) { put(400, 'text/plain', e.message); }
  };
  const s = server = http.createServer((q, r) => answer(q, r).catch(() => { r.statusCode = 500; r.end(); })); await new Promise((y, n) => s.once('error', n).listen(0, 'localhost', y)); setTimeout(() => { if (server === s) { s.close(); server = null; } }, 600000).unref(); await shell.openExternal(`http://localhost:${s.address().port}/${key}/`);
}
async function signOut() { await unlive(); leave(); off(); await fb.signOut(auth); write({ name: null, notify: false, seen: {} }); }

// ---------- the creator's side
let live = null, stopProject = [];
const me = () => view().user.name;
function watchProject(sid) { for (const s of stopProject.splice(0)) s(); state.project = null; state.contacts = {}; if (!sid) return changed(); stopProject.push(fb.onValue(R('projects/' + sid), s => { state.project = s.val() ? { sid, ...s.val() } : null; changed(); }, () => { state.project = null; changed(); }), fb.onValue(R('contacts/' + sid), s => { state.contacts = s.val() || {}; changed(); }, () => { })); }
async function create(name) { need(); const sid = 'p' + crypto.randomBytes(12).toString('hex'); await fb.set(R('projects/' + sid), { owner: user.uid, ownerName: me().slice(0, 80), name: name.slice(0, 120) }); return { id: sid, owner: user.uid }; }
/** Tell members the project is open. Cleared by the server if this computer disconnects. */
async function goLive() { const { sid, sess } = live, L = R(`projects/${sid}/live`); await fb.onDisconnect(L).remove(); if (live?.sess === sess) await fb.set(L, { at: fb.serverTimestamp(), sess }); }
async function startHost(sid, name) {
  need(); sid0(sid); await unlive(); leave(); const p = (await fb.get(R('projects/' + sid)).catch(() => null))?.val(); if (!p || p.owner !== user.uid) return false; await fb.update(R('projects/' + sid), { name: name.slice(0, 120), ownerName: me().slice(0, 80) }); await fb.remove(R('rooms/' + sid));
  watchProject(sid); room = { sid, host: true, subs: [] }; const subs = room.subs, seen = new Map();
  subs.push(fb.onChildAdded(R('rooms/' + sid), u => { if (seen.has(u.key)) return; const uid = u.key, s = [fb.onChildAdded(R(`rooms/${sid}/${uid}`), c => { const conn = uid + '/' + c.key; subs.push(fb.onChildAdded(R(`rooms/${sid}/${conn}/h`), m => { if (m.key === 'here') return; send('cloud-room', { conn, uid, msg: m.val() }); fb.remove(m.ref).catch(() => { }); })); }), fb.onChildRemoved(R(`rooms/${sid}/${uid}`), c => send('cloud-room', { conn: uid + '/' + c.key, uid, gone: true }))]; seen.set(uid, s); subs.push(...s); }));
  live = { sid, sess: crypto.randomBytes(8).toString('hex') }; await goLive(); return true;
}
async function unlive() { if (!live) return; const { sid } = live; live = null; const L = R(`projects/${sid}/live`); leave(); watchProject(null); await Promise.race([Promise.all([fb.onDisconnect(L).cancel(), fb.remove(L), fb.remove(R('rooms/' + sid))]).catch(() => { }), new Promise(r => setTimeout(r, 1500))]); }
async function invite(sid, email, role) {
  need(); sid0(sid); email = String(email).trim().toLowerCase(); if (!/^[^\s@#$/[\]]+@[^\s@#$/[\]]+\.[^\s@#$/[\]]+$/.test(email)) throw new Error('That does not look like an email address.'); if (email === user.email.toLowerCase()) throw new Error('That is your own email address.'); if (Object.values(state.contacts).some(e => e.toLowerCase() === email)) throw new Error('That person already has access.');
  const at = Date.now(), k = ek(email); role = role === 'view' ? 'view' : 'edit'; await fb.update(R(''), { [`projects/${sid}/invited/${k}`]: { role, at }, [`invites/${k}/${sid}`]: { fromUid: user.uid, from: user.email, fromName: me().slice(0, 80), name: state.project.name, role, at } });
}
const uninvite = (sid, k) => fb.update(R(''), { [`projects/${sid0(sid)}/invited/${k}`]: null, [`invites/${k}/${sid}`]: null });
const setRole = (sid, uid, role) => fb.set(R(`projects/${sid0(sid)}/members/${uid}/role`), role === 'view' ? 'view' : 'edit');
const removeMember = async (sid, uid) => { await fb.remove(R(`projects/${sid0(sid)}/members/${uid}`)); await fb.remove(R(`rooms/${sid}/${uid}`)).catch(() => { }); };
async function stopSharing(sid) { need(); sid0(sid); const p = (await fb.get(R('projects/' + sid))).val(); await unlive(); for (const k of Object.keys(p?.invited || {})) await fb.remove(R(`invites/${k}/${sid}`)).catch(() => { }); await fb.remove(R('contacts/' + sid)).catch(() => { }); await fb.remove(R('rooms/' + sid)).catch(() => { }); await fb.remove(R('projects/' + sid)); }

// ---------- everyone else's side
async function accept(sid) { need(); sid0(sid); const i = state.invites[sid], k = ek(user.email); if (!i) throw new Error('This invite is no longer available.'); try { await fb.update(R(''), { [`projects/${sid}/members/${user.uid}`]: { role: i.role, name: me().slice(0, 80) }, [`contacts/${sid}/${user.uid}`]: user.email, [`mine/${user.uid}/${sid}`]: true, [`projects/${sid}/invited/${k}`]: null, [`invites/${k}/${sid}`]: null }); } catch { await fb.remove(R(`invites/${k}/${sid}`)).catch(() => { }); throw new Error('This invite is no longer available.'); } }
const decline = async sid => { const k = ek(user.email); await fb.remove(R(`invites/${k}/${sid0(sid)}`)); await fb.remove(R(`projects/${sid}/invited/${k}`)).catch(() => { }); };
const leaveProject = async sid => { await fb.remove(R(`contacts/${sid0(sid)}/${user.uid}`)).catch(() => { }); await fb.remove(R(`projects/${sid}/members/${user.uid}`)).catch(() => { }); await fb.remove(R(`mine/${user.uid}/${sid}`)); };
async function join(sid) {
  need(); sid0(sid); await unlive(); leave(); const p = state.shared[sid]; if (!p?.live) throw new Error('The creator does not have this project open right now.'); const conn = `${user.uid}/${crypto.randomBytes(6).toString('hex')}`, base = `rooms/${sid}/${conn}`; await fb.onDisconnect(R(base)).remove(); await fb.set(R(base + '/h/here'), '1'); // stays until this person leaves
  room = { sid, conn, sess: p.live.sess, subs: [] }; room.subs.push(fb.onChildAdded(R(base + '/g'), m => { send('cloud-room', { conn: 'host', msg: m.val() }); fb.remove(m.ref).catch(() => { }); })); return { name: p.name, ownerName: p.ownerName, role: p.members?.[user.uid]?.role };
}
function leave() { if (!room) return; const r = room; room = null; for (const s of r.subs) s(); if (r.conn) { const b = R(`rooms/${r.sid}/${r.conn}`); fb.onDisconnect(b).cancel().catch(() => { }); fb.remove(b).catch(() => { }); } }
async function roomSend(conn, msg) { if (!room) return; const p = room.host ? `rooms/${room.sid}/${conn}/g` : `rooms/${room.sid}/${room.conn}/h`; if (room.host && !/^[\w-]+\/[\w-]+$/.test(conn)) return; await fb.push(R(p), String(msg)); }
const drop = conn => room?.host && /^[\w-]+\/[\w-]+$/.test(conn) ? fb.remove(R(`rooms/${room.sid}/${conn}`)).catch(() => { }) : null;
const setName = n => { write({ name: String(n || '').trim().slice(0, 60) || null }); changed(); };
function setNotify(on) { write({ notify: !!on }); if (process.platform === 'win32' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!on, args: ['--background'] }); changed(); }

const api = { signIn, signOut, create, startHost, unlive, invite, uninvite, setRole, removeMember, stopSharing, accept, decline, leaveProject, join, leave, roomSend, drop, setName, setNotify, state: view };
ipcMain.handle('cloud', async (_e, fn, ...a) => { try { if (!Object.hasOwn(api, fn)) throw new Error('Unknown request'); if (!cfg && fn !== 'state') throw new Error('Sharing is not set up in this version.'); return { ok: await api[fn](...a) }; } catch (e) { return { err: /PERMISSION_DENIED|permission_denied/i.test(e.message) ? 'You don’t have access to do that.' : e.message }; } });
module.exports = { init, stayOn: () => !!(cfg && user && read().notify), wantsNotify: () => !!read().notify, unlive };
