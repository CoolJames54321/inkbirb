// Collects the Lucide icons that the interface names into one module.
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '../renderer/js'), src = path.join(__dirname, '../node_modules/lucide-static/icons');
const names = new Set(); for (const f of fs.readdirSync(dir)) if (f !== 'icons.js') for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/'([a-z][a-z0-9-]+)'/g)) if (fs.existsSync(path.join(src, m[1] + '.svg'))) names.add(m[1]);
const out = {}; for (const n of [...names].sort()) out[n] = fs.readFileSync(path.join(src, n + '.svg'), 'utf8').replace(/<!--.*?-->/gs, '').replace(/\s*\n\s*/g, ' ').replace(/ class="[^"]*"/, '').trim();
fs.writeFileSync(path.join(dir, 'icons.js'), '// Lucide icons, ISC License, https://lucide.dev\nexport const icons = ' + JSON.stringify(out, null, 0) + ';\n'); console.log(names.size, 'icons');
