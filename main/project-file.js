// .inkreel project files are a zip container: mimetype, project.json, media/*
const fs = require('fs'), path = require('path');
const yazl = require('yazl'), yauzl = require('yauzl');
const MIME = 'application/x-inkreel-project';

function saveProject(sessionDir, json, usedFiles, outPath) {
  return new Promise((resolve, reject) => {
    const tmp = outPath + '.saving';
    const zip = new yazl.ZipFile();
    const out = fs.createWriteStream(tmp);
    const fail = e => { out.destroy(); fs.rm(tmp, { force: true }, () => reject(e)); };
    zip.on('error', fail); out.on('error', fail);
    zip.outputStream.pipe(out).on('close', () => {
      fs.rename(tmp, outPath, e => e ? fail(e) : resolve());
    });
    zip.addBuffer(Buffer.from(MIME), 'mimetype', { compress: false });
    zip.addBuffer(Buffer.from(json, 'utf8'), 'project.json');
    for (const f of new Set(usedFiles)) {
      const p = path.join(sessionDir, 'media', path.basename(f));
      if (fs.existsSync(p)) zip.addFile(p, 'media/' + path.basename(f), { compress: false });
    }
    zip.end();
  });
}

function openProject(file, sessionDir) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(new Error('This file is not a valid Inkreel project.'));
      let json = null;
      const media = path.join(sessionDir, 'media');
      fs.mkdirSync(media, { recursive: true });
      zip.on('error', reject);
      zip.on('entry', entry => {
        const next = () => zip.readEntry();
        const n = entry.fileName;
        if (n === 'project.json' || /^media\/[\w.-]+$/.test(n)) {
          zip.openReadStream(entry, (e, rs) => {
            if (e) return reject(e);
            rs.on('error', reject);
            if (n === 'project.json') {
              const parts = [];
              rs.on('data', d => parts.push(d)).on('end', () => { json = Buffer.concat(parts).toString('utf8'); next(); });
            } else {
              rs.pipe(fs.createWriteStream(path.join(media, path.basename(n)))).on('error', reject).on('close', next);
            }
          });
        } else next();
      });
      zip.on('end', () => json ? resolve(json) : reject(new Error('This file is not a valid Inkreel project.')));
      zip.readEntry();
    });
  });
}
module.exports = { saveProject, openProject };
