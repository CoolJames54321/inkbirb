const { app, BrowserWindow, ipcMain, dialog, protocol, shell, screen, session: webSession, Menu, nativeTheme, Tray, nativeImage } = require('electron');
const path = require('path'), fs = require('fs'), fsp = fs.promises, crypto = require('crypto');
const { Readable } = require('stream'), { execFile } = require('child_process');
const { saveProject, openProject } = require('./project-file');
const ff = require('./ffmpeg'), cloud = require('./cloud'), recents = require('./recents');

const EXT = 'inkbirb', OLD_EXT = 'inkreel'; // projects from before the app was renamed still open
if (process.env.INKBIRB_DATA) app.setPath('userData', process.env.INKBIRB_DATA);
if (!app.isReady()) protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

const root = path.join(__dirname, '../renderer');
const sessionsDir = () => path.join(app.getPath('userData'), 'sessions');
let win, session = null, forceClose = false, encoder = null, encOut = null;
const isProject = f => typeof f === 'string' && (f.toLowerCase().endsWith('.' + EXT) || f.toLowerCase().endsWith('.' + OLD_EXT));
const argFile = argv => argv.slice(1).find(a => isProject(a) && fs.existsSync(a)) || null;

function newSession() {
  const dir = path.join(sessionsDir(), Date.now() + '-' + crypto.randomBytes(4).toString('hex'));
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cache'), { recursive: true });
  return dir;
}
async function dropSession(dir) { if (dir) await fsp.rm(dir, { recursive: true, force: true }).catch(() => { }); }
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = s => { fs.writeFileSync(settingsFile() + '.tmp', JSON.stringify(s, null, 1)); fs.renameSync(settingsFile() + '.tmp', settingsFile()); };

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac' };
async function serve(req) {
  const u = new URL(req.url);
  const p = decodeURIComponent(u.pathname);
  let file;
  if (p.startsWith('/session/') && session) {
    file = path.normalize(path.join(session, p.slice(9)));
    if (!file.startsWith(session + path.sep)) return new Response('', { status: 403 });
  } else {
    file = path.normalize(path.join(root, p === '/' ? 'index.html' : p));
    if (!file.startsWith(root + path.sep)) return new Response('', { status: 403 });
  }
  let st; try { st = await fsp.stat(file); } catch { return new Response('', { status: 404 }); }
  const headers = { 'Content-Type': TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = 0, end = st.size - 1, status = 200;
  if (m && st.size) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else start = Math.max(0, st.size - +m[2]);
    if (start > end) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = String(st.size ? end - start + 1 : 0);
  if (!st.size) return new Response('', { status, headers });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status, headers });
}

// ---------- running in the background, only when the person asked to be told about shared projects
let tray = null; const later = process.argv.includes('--background') && cloud.wantsNotify(), joinArg = argv => argv.map(a => /^--join=([\w-]+)$/.exec(a)?.[1]).find(Boolean) || null;
const tell = (ch, m) => { if (win && !win.isDestroyed()) win.webContents.send(ch, m); };
/** Bring Inkbirb up. With no window it starts afresh, so it also picks up any update. */
function wake(sid, file) { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (sid) tell('cloud-join', sid); if (file) tell('open-file', file); return; } app.relaunch({ args: [...process.argv.slice(1).filter(a => !/^--(background|join=)/.test(a) && !isProject(a)), ...(sid ? ['--join=' + sid] : []), ...(file ? [file] : [])] }); app.exit(0); }
function stayInTray() { tray ||= new Tray(nativeImage.createFromPath(path.join(__dirname, '../renderer/icon.png')).resize({ width: 16, height: 16 })); tray.setToolTip('Inkbirb: waiting for shared projects'); tray.on('click', () => wake()); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Inkbirb', click: () => wake() }, { type: 'separator' }, { label: 'Quit', click: () => app.exit(0) }])); }
function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1600, width), height: Math.min(980, height), minWidth: 1080, minHeight: 640, show: false,
    backgroundColor: '#f0f0f0', title: 'Inkbirb', icon: path.join(__dirname, '../renderer/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false }
  });
  win.once('ready-to-show', () => { if (!process.env.INKBIRB_NOMAX) win.maximize(); win.show(); app.emit('inkbirb-shown'); });
  win.loadURL('app://inkbirb/index.html');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, i) => { if (i.key === 'F12' && i.control) win.webContents.toggleDevTools(); });
  win.on('close', e => { if (!forceClose) { e.preventDefault(); win.webContents.send('close-request'); } });
}
app.on('second-instance', (_e, argv) => {
  if (!argv.includes('--background')) wake(joinArg(argv), argFile(argv));
});
app.whenReady().then(() => { nativeTheme.themeSource = 'light'; webSession.defaultSession.setPermissionRequestHandler((_wc, kind, reply, d) => reply(kind === 'media' ? !(d.mediaTypes || []).includes('video') : ['fullscreen', 'clipboard-sanitized-write'].includes(kind))); Menu.setApplicationMenu(null); protocol.handle('app', serve); fs.mkdirSync(sessionsDir(), { recursive: true });
  if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId(process.execPath); // lets Windows show notifications under the Start menu entry
  if (later) { stayInTray(); setTimeout(() => { app.emit('inkbirb-good'); app.emit('inkbirb-shown'); }); } else createWindow();
  cloud.init({ send: (ch, m) => { if (later && ch === 'cloud-state' && m.ready && !m.user) return app.quit(); tell(ch, m); }, wake, windowOpen: () => !!win && !win.isDestroyed() }); });
/** Updates replace the program's files but not Inkbirb.exe, so give an installed copy's shortcuts and project files the current icon. */
async function freshIcons() {
  if (process.platform !== 'win32' || !app.isPackaged) return; const dir = path.dirname(process.execPath), ico = path.join(dir, 'icon.ico'); if (!fs.existsSync(path.join(dir, 'Uninstall Inkbirb.exe'))) return;
  const data = await fsp.readFile(path.join(root, 'icon.ico')), old = await fsp.readFile(ico).catch(() => null), pins = path.join(app.getPath('appData'), 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar'); if (!old?.equals(data)) await fsp.writeFile(ico, data); let changed = !old?.equals(data);
  for (const link of [path.join(app.getPath('desktop'), 'Inkbirb.lnk'), path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Inkbirb.lnk'), path.join(pins, 'Inkbirb.lnk')]) {
    try { if (!fs.existsSync(link)) continue; const l = shell.readShortcutLink(link); if (path.normalize(l.target).toLowerCase() !== process.execPath.toLowerCase() || l.icon?.toLowerCase() === ico.toLowerCase()) continue; shell.writeShortcutLink(link, 'update', { target: l.target, icon: ico, iconIndex: 0 }); changed = true; } catch (e) { console.warn('Shortcut icon:', e.message); }
  }
  if (changed) execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ie4uinit.exe'), ['-show'], { windowsHide: true }, () => { }); // makes Windows reload its saved icons
}
app.once('inkbirb-shown', () => freshIcons().catch(e => console.warn('Icons:', e.message)));
app.on('window-all-closed', () => { if (!tray) app.quit(); });

const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => { try { return { ok: await fn(...a) }; } catch (e) { return { err: e.message || String(e) }; } });

handle('boot', async () => {
  const stale = [];
  for (const d of await fsp.readdir(sessionsDir())) {
    const dir = path.join(sessionsDir(), d), j = path.join(dir, 'project.json');
    if (fs.existsSync(j)) {
      let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'))); } catch { }
      stale.push({ id: d, time: fs.statSync(j).mtimeMs, name: meta.name || 'Untitled' });
    } else await dropSession(dir);
  }
  stale.sort((a, b) => b.time - a.time);
  for (const s of stale.slice(5)) await dropSession(path.join(sessionsDir(), s.id));
  session = newSession(); app.emit('inkbirb-good');
  return { join: joinArg(process.argv), notes: global.inkbirbNotes || null, needsInstaller: global.inkbirbNeedsInstaller || null, settings: readSettings(), recover: stale.slice(0, 1)[0] || null, open: argFile(process.argv), version: require('../package.json').version };
});
handle('settings', s => writeSettings(s));
handle('new', async () => { const old = session; session = newSession(); await dropSession(old); });
handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open project', filters: [{ name: 'Inkbirb project', extensions: [EXT, OLD_EXT] }], properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
});
handle('open', async file => {
  const next = newSession();
  let json; try { json = await openProject(file, next); JSON.parse(json); } catch (e) { await dropSession(next); throw e; }
  const old = session; session = next; await dropSession(old);
  recents.opened(file); return { json, path: file, name: path.parse(file).name, key: recents.keyOf({ path: file }) };
});
handle('recover', async id => {
  const dir = path.join(sessionsDir(), path.basename(id));
  const json = await fsp.readFile(path.join(dir, 'project.json'), 'utf8'); JSON.parse(json);
  let meta = {}; try { meta = JSON.parse(await fsp.readFile(path.join(dir, 'meta.json'), 'utf8')); } catch { }
  const old = session; session = dir; fs.mkdirSync(path.join(dir, 'cache'), { recursive: true }); await dropSession(old);
  return { json, path: meta.path || null, name: meta.name || 'Untitled' };
});
handle('discard-recovery', async () => { for (const d of await fsp.readdir(sessionsDir())) if (path.join(sessionsDir(), d) !== session) await dropSession(path.join(sessionsDir(), d)); });
handle('save-dialog', async (name, kind) => {
  const mp4 = kind === 'mp4', ext = mp4 ? 'mp4' : EXT;
  const safe = String(name || 'Untitled').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const r = await dialog.showSaveDialog(win, { title: mp4 ? 'Export MP4' : 'Save project', defaultPath: path.join(app.getPath(mp4 ? 'videos' : 'documents'), safe + '.' + ext), filters: [{ name: mp4 ? 'MP4 video' : 'Inkbirb project', extensions: [ext] }] });
  if (r.canceled) return null;
  return r.filePath.toLowerCase().endsWith('.' + ext) ? r.filePath : r.filePath + '.' + ext;
});
handle('save', async (json, files, out) => {
  await saveProject(session, json, files, out);
  await fsp.rm(path.join(session, 'project.json'), { force: true }); recents.opened(out);
  return { key: recents.keyOf({ path: out }), path: out, name: path.basename(out, '.' + EXT) };
});
handle('save-copy', async (json, files, out) => { await saveProject(session, json, files, out); return { path: out, name: path.basename(out, '.' + EXT) }; });
// Files for shared projects come from other people's computers, so only plain media names are accepted.
const mediaPath = f => { if (typeof f !== 'string' || !/^[\w-]{1,80}\.\w{1,5}$/.test(f) || ![...IMG, ...AUD, ...VID].includes(f.split('.')[1].toLowerCase())) throw new Error('That file name is not allowed.'); return path.join(session, 'media', f); };
handle('media-missing', files => files.filter(f => { try { return !fs.existsSync(mediaPath(f)); } catch { return false; } }));
handle('media-size', async f => (await fsp.stat(mediaPath(f))).size);
handle('media-read', async (f, at, n) => { const h = await fsp.open(mediaPath(f)); try { const b = Buffer.alloc(Math.min(n, 1 << 20)), r = await h.read(b, 0, b.length, at); return b.subarray(0, r.bytesRead); } finally { await h.close(); } });
handle('media-write', async (f, buf, at, done) => { const p = mediaPath(f), b = Buffer.from(buf); if (at + b.length > 4e9) throw new Error('That file is too large.'); const part = p + '.part'; if (at === 0) await fsp.writeFile(part, b); else { if ((await fsp.stat(part)).size !== at) throw new Error('The file arrived out of order.'); await fsp.appendFile(part, b); } if (done) await fsp.rename(part, p); });
handle('autosave', async (json, meta) => {
  const p = path.join(session, 'project.json');
  await fsp.writeFile(p + '.tmp', json); await fsp.rename(p + '.tmp', p);
  await fsp.writeFile(path.join(session, 'meta.json'), JSON.stringify(meta));
});
handle('close', async () => { forceClose = true; await cloud.unlive().catch(() => { }); await dropSession(session); if (cloud.stayOn()) stayInTray(); win.destroy(); win = null; });
handle('recents', () => recents.all());
handle('recent-joined', (sid, name, owner) => recents.joined(sid, name, owner));
handle('recent-picture', (k, pic) => recents.picture(k, pic));
handle('recent-remove', k => recents.remove(k));
handle('releases', () => shell.openExternal('https://github.com/CoolJames54321/inkbirb#install'));
handle('show-file', f => shell.showItemInFolder(f));

const IMG = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'], AUD = ['mp3', 'wav', 'ogg', 'opus', 'flac', 'm4a', 'aac', 'wma', 'aiff', 'aif'], VID = ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'wmv', 'mpg', 'mpeg', 'gif'];
handle('import-dialog', async kind => {
  const f = { image: [{ name: 'Images', extensions: IMG }], audio: [{ name: 'Audio', extensions: AUD }], video: [{ name: 'Video', extensions: VID }] }[kind] || [{ name: 'Images, audio and video', extensions: [...new Set([...IMG, ...AUD, ...VID])] }];
  const r = await dialog.showOpenDialog(win, { title: 'Import files', filters: f, properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
handle('record-save', async (buf, dur) => { const id = 'm' + crypto.randomBytes(6).toString('hex'), file = id + '.wav'; await fsp.writeFile(path.join(session, 'media', file), Buffer.from(buf)); return { id, type: 'audio', name: 'Recording', file, dur }; });
handle('paste-image', async (buf, ext) => { if (!IMG.includes(ext)) throw new Error('This kind of picture can’t be pasted.'); const id = 'm' + crypto.randomBytes(6).toString('hex'), file = `${id}.${ext}`; await fsp.writeFile(path.join(session, 'media', file), Buffer.from(buf)); return { id, type: 'image', name: 'Pasted image', file }; });
handle('paste', () => win.webContents.paste());
handle('import', async file => {
  const ext = path.extname(file).slice(1).toLowerCase(), name = path.basename(file, path.extname(file));
  const id = 'm' + crypto.randomBytes(6).toString('hex'), dst = e => path.join(session, 'media', `${id}.${e}`);
  const prog = msg => win.webContents.send('job', { id, name, ...msg });
  if (IMG.includes(ext)) { await fsp.copyFile(file, dst(ext)); return { id, type: 'image', name, file: `${id}.${ext}` }; }
  if (!AUD.includes(ext) && !VID.includes(ext)) throw new Error(`${path.basename(file)}: this file type is not supported.`);
  const info = await ff.probe(file);
  if (info.hasVideo && !AUD.includes(ext)) {
    const native = ['h264', 'vp8', 'vp9'].includes(info.vcodec) && ['mp4', 'm4v', 'mov', 'webm'].includes(ext) && /^yuvj?420p$/.test(info.pix);
    const e = native ? (ext === 'webm' ? 'webm' : 'mp4') : 'mp4';
    try {
      if (native) await fsp.copyFile(file, dst(e));
      else { prog({ label: `Converting ${name}`, p: 0 }); await ff.run(['-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', dst(e)], { id, onTime: t => prog({ label: `Converting ${name}`, p: info.dur ? t / info.dur : 0 }) }); }
      let audio = null;
      if (info.hasAudio) { audio = `${id}.flac`; await ff.run(['-i', file, '-vn', '-ar', '48000', '-ac', '2', path.join(session, 'media', audio)]); }
      return { id, type: 'video', name, file: `${id}.${e}`, audio, dur: info.dur, w: info.w, h: info.h, fps: Math.round((info.fps || 30) * 1000) / 1000 };
    } finally { prog({ done: true }); }
  }
  if (!info.hasAudio) throw new Error(`${path.basename(file)}: no audio or video was found in this file.`);
  if (['mp3', 'wav', 'ogg', 'opus', 'flac', 'm4a', 'aac'].includes(ext)) await fsp.copyFile(file, dst(ext));
  else await ff.run(['-i', file, '-vn', dst('flac')]);
  return { id, type: 'audio', name, file: `${id}.${fs.existsSync(dst(ext)) ? ext : 'flac'}`, dur: info.dur };
});
// Splits a video into numbered JPEG frames so the animation editor can show exact frames.
const framing = new Map();
handle('frames', async (id, file, dur, fps, name) => {
  if (!/^[\w-]{1,80}$/.test(id)) throw new Error('That item is not valid.');
  if (framing.has(id)) return framing.get(id);
  const dir = path.join(session, 'cache', id), done = path.join(dir, 'done.json');
  if (fs.existsSync(done)) return JSON.parse(fs.readFileSync(done, 'utf8'));
  const job = (async () => {
    await fsp.rm(dir, { recursive: true, force: true }); await fsp.mkdir(dir, { recursive: true });
    const prog = p => win.webContents.send('job', { id, label: `Reading frames from ${name}`, p, cancel: true });
    prog(0);
    try {
      await ff.run(['-i', path.join(session, 'media', path.basename(file)), '-an', '-r', String(fps), '-vf', "scale='min(1920,iw)':-2", '-q:v', '3', path.join(dir, '%06d.jpg')], { id, onTime: t => prog(dur ? t / dur : 0) });
      const count = (await fsp.readdir(dir)).length;
      await fsp.writeFile(done, JSON.stringify({ count }));
      return { count };
    } finally { win.webContents.send('job', { id, done: true }); framing.delete(id); }
  })();
  framing.set(id, job);
  return job;
});
ipcMain.on('cancel-job', (_e, id) => ff.cancel(id));

handle('export-start', async o => {
  let audio = null;
  if (o.wav) { audio = path.join(session, 'cache', 'mix.wav'); await fsp.writeFile(audio, Buffer.from(o.wav)); }
  encOut = o.out; encoder = new ff.Encoder({ ...o, audio, out: o.out + '.part' });
});
handle('export-frame', buf => encoder.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)));
handle('export-end', async () => {
  try { await encoder.finish(); await fsp.rm(encOut, { force: true }); await fsp.rename(encOut + '.part', encOut); return encOut; }
  finally { encoder = null; }
});
handle('export-abort', async () => { if (encoder) { encoder.abort(); await encoder.done.catch(() => { }); encoder = null; await fsp.rm(encOut + '.part', { force: true }); } });
