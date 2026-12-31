// The projects opened last, for the start screen. Files on this computer and shared projects the person has joined.
const { app, shell } = require('electron'), fs = require('fs'), path = require('path');
const file = () => path.join(app.getPath('userData'), 'recents.json'), MAX = 40, isProject = f => /\.(inkbirb|inkreel)$/i.test(f), key = r => r.sid ? 's:' + r.sid : 'f:' + path.normalize(r.path).toLowerCase();
/** Before the first list exists, use what Windows remembers about project files. */
function fromWindows() {
  if (process.platform !== 'win32') return []; const out = [], dir = app.getPath('recent'); for (const f of fs.readdirSync(dir)) { if (!/\.(inkbirb|inkreel)\.lnk$/i.test(f)) continue; try { const p = shell.readShortcutLink(path.join(dir, f)).target; if (isProject(p) && fs.existsSync(p)) out.push({ path: p, name: path.parse(p).name, time: fs.statSync(path.join(dir, f)).mtimeMs }); } catch { } } return out;
}
let list = null;
function read() { if (list) return list; try { list = JSON.parse(fs.readFileSync(file(), 'utf8')); if (!Array.isArray(list)) list = []; } catch { try { list = fromWindows(); } catch { list = []; } } return list; }
function write() { try { fs.writeFileSync(file() + '.tmp', JSON.stringify(list)); fs.renameSync(file() + '.tmp', file()); } catch (e) { console.warn('Recent projects:', e.message); } }
function add(r) { const l = read(), k = key(r), old = l.find(x => key(x) === k); list = [{ ...old, ...r, time: Date.now() }, ...l.filter(x => x !== old)].slice(0, MAX); write(); }
const opened = p => add({ path: p, name: path.parse(p).name }), joined = (sid, name, owner) => { if (!/^[\w-]{6,60}$/.test(sid)) throw new Error('That project is not valid.'); add({ sid, name: String(name).slice(0, 120), owner: String(owner).slice(0, 80) }); };
const picture = (k, pic) => { const r = read().find(x => key(x) === k); if (r && /^data:image\/jpeg;base64,[\w+/=]{1,60000}$/.test(pic)) { r.pic = pic; write(); } }, remove = k => { list = read().filter(x => key(x) !== k); write(); };
const all = () => [...read()].sort((a, b) => b.time - a.time).map(r => ({ ...r, key: key(r), missing: !r.sid && !fs.existsSync(r.path) }));
module.exports = { opened, joined, picture, remove, all, keyOf: key };
