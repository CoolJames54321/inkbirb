// Starts Inkbirb. Checks for a newer version first, like a game launcher, then loads the newest working copy.
// Updates are single .asar files kept in the user's data folder, so the installed program is never modified.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path'), crypto = require('crypto'), fs = require('original-fs');
const SHELL = 2; // raise when an update needs a new Electron or FFmpeg, which only the installer can deliver
const pkg = require('../package.json');
const FEED = (!app.isPackaged && process.env.INKBIRB_FEED) || pkg.updateFeed;

if (process.env.INKBIRB_DATA) app.setPath('userData', process.env.INKBIRB_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

// Up to 1.7 the app was called Inkreel and kept its data under that name. Bring the settings and any unsaved work along once.
try {
  const now = app.getPath('userData'), old = path.join(app.getPath('appData'), 'Inkreel');
  if (app.isPackaged && !fs.existsSync(path.join(now, 'settings.json')) && fs.existsSync(path.join(old, 'settings.json'))) { fs.mkdirSync(now, { recursive: true }); if (fs.existsSync(path.join(old, 'sessions'))) fs.cpSync(path.join(old, 'sessions'), path.join(now, 'sessions'), { recursive: true }); fs.copyFileSync(path.join(old, 'settings.json'), path.join(now, 'settings.json')); }
} catch (e) { console.warn('Old settings:', e.message); }
const dir = path.join(app.getPath('userData'), 'updates'), stateFile = path.join(dir, 'state.json');
const parts = v => String(v).split('.').map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const read = () => { try { return { bad: [], ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { return { bad: [] }; } };
const write = s => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s)); fs.renameSync(stateFile + '.tmp', stateFile); };
const fileOf = v => path.join(dir, `app-${v}.asar`);
const okVersion = v => /^\d+\.\d+\.\d+$/.test(v);

/** Versions on this computer, newest first. The installed one is always last resort. */
function choices(s) {
  let l = []; try { l = fs.readdirSync(dir).map(f => /^app-(\d+\.\d+\.\d+)\.asar$/.exec(f)?.[1]).filter(Boolean); } catch { }
  return l.filter(v => newer(v, pkg.version) && !s.bad.includes(v)).sort((a, b) => newer(a, b) ? -1 : 1);
}
async function check(s, say) {
  const get = async (url, ms) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await net.fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return { r, stop: () => clearTimeout(t) }; } catch (e) { clearTimeout(t); throw e; } };
  const a = await get(FEED, 6000), info = await a.r.json(); a.stop();
  if (!okVersion(info.version) || !/^[0-9a-f]{64}$/.test(info.sha256)) throw new Error('The update list is not valid.');
  const have = choices(s)[0] || pkg.version;
  if (!newer(info.version, have) || s.bad.includes(info.version)) return;
  if (info.shell > SHELL) { global.inkbirbNeedsInstaller = info.version; return; }
  const url = new URL(info.file, FEED); if (url.protocol !== 'https:' && app.isPackaged) throw new Error('Updates must use a secure address.');
  say(`Downloading version ${info.version}`, 0);
  const b = await get(url.href, 120000), chunks = []; let n = 0;
  for await (const c of b.r.body) { chunks.push(Buffer.from(c)); n += c.length; if (n > 200e6) throw new Error('The update is too large.'); say(null, info.size ? n / info.size : 0); }
  b.stop(); const data = Buffer.concat(chunks);
  if (crypto.createHash('sha256').update(data).digest('hex') !== info.sha256) throw new Error('The download was damaged.');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(fileOf(info.version) + '.part', data); fs.renameSync(fileOf(info.version) + '.part', fileOf(info.version));
  s.notes = { version: info.version, text: String(info.notes || '').slice(0, 500) }; write(s);
}
function start(s) {
  for (const v of choices(s)) {
    // An update that did not finish starting twice in a row is skipped from then on.
    if (s.trying === v && s.tries >= 2) { s.bad.push(v); delete s.trying; delete s.tries; write(s); continue; }
    s.tries = s.trying === v ? s.tries + 1 : 1; s.trying = v; write(s);
    app.once('inkbirb-good', () => { const t = read(); delete t.trying; delete t.tries; const notes = t.notes?.version === v ? t.notes : null; delete t.notes; write(t); if (notes) global.inkbirbNotes = notes; for (const o of choices(t).slice(2)) fs.rmSync(fileOf(o), { force: true }); });
    try { require(path.join(fileOf(v), 'main', 'main.js')); return; }
    catch (e) { console.error(e); s.bad.push(v); delete s.trying; delete s.tries; write(s); app.relaunch(); app.exit(0); return; }
  }
  require('./main.js');
}
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  const s = read(), hidden = process.argv.includes('--background'); let win = null, open = true;
  const wait = () => { }; app.on('window-all-closed', wait);
  win = new BrowserWindow({ width: 340, height: 118, show: !hidden, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, title: 'Inkbirb', autoHideMenuBar: true, center: true, icon: path.join(__dirname, '../renderer/icon.png'), backgroundColor: '#f0f0f0', webPreferences: { sandbox: true } });
  win.setMenu(null); win.on('closed', () => { open = false; }); await win.loadFile(path.join(__dirname, 'splash.html')).catch(() => { });
  const say = (text, p) => { if (open) win.webContents.executeJavaScript(`show(${JSON.stringify(text)},${JSON.stringify(p ?? null)})`).catch(() => { }); };
  try { if (FEED) await check(s, say); } catch (e) { console.warn('Update check:', e.message); }
  if (!open) return app.quit(); // the person closed the window while it was checking
  say('Starting Inkbirb', 1);
  app.once('inkbirb-shown', () => { app.off('window-all-closed', wait); if (open) win.destroy(); });
  start(s);
});
