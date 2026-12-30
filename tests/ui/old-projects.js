// Checks that .inkreel projects, saved before the app was renamed, still open.
const { start } = require('./launch.js'), fs = require('fs'), path = require('path');
(async () => {
  const { saveProject } = require('../../main/project-file.js'); let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
  const { app, p, errs } = await start(); const f = '/tmp/Old one.inkreel', d = fs.mkdtempSync('/tmp/s-'); fs.mkdirSync(path.join(d, 'media')); const json = await p.evaluate(() => { const q = JSON.parse(JSON.stringify(__app.S.p)); q.palette = ['#123456']; return JSON.stringify(q); }); await saveProject(d, json, [], f);
  await app.evaluate(({ app }, f) => app.emit('second-instance', {}, ['x', f]), f); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => __app.S.p.palette[0]) === '#123456', 'old project opens'); const t = await p.title(); ok(/^Old one - Inkbirb/.test(t), 'title: ' + t); console.log(errs, 'fails', fails); app.process().kill(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
