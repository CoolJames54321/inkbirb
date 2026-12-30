// The Windows clipboard. Whatever was copied last is what gets pasted: when something is copied inside
// Inkreel a marker goes on the clipboard, and copying anything in another app replaces that marker.
import { S, commit, addItem, uniqueName, itemName } from './store.js';
import { typing, modalOpen, toast } from './ui.js';
import { importPaths } from './library.js';
import { mkCanvas } from './util.js';

const MARK = 'application/x-inkreel', EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif' };
let marking = false;
export function markCopy() { marking = true; document.execCommand('copy'); marking = false; }
document.addEventListener('copy', e => { if (marking) { e.clipboardData.setData(MARK, '1'); e.preventDefault(); } });
/** Paste from a menu. It ends up in the same place as Ctrl+V. */
export const pasteNow = () => window.native.paste();

/** Save picture bytes as a library image and return its id. */
export async function addPicture(bytes, ext, name = 'Pasted image') {
  const it = await window.native.pasteImage(bytes, ext); it.name = uniqueName(name, Object.values(S.p.lib.items).map(itemName)); return commit('Paste image', d => addItem(d, it)) === false ? null : it.id;
}
/** Text drawn as a picture that fits a w x h page. */
export async function textPicture(text, color, w, h) {
  const g = mkCanvas(1, 1).getContext('2d'), font = n => `600 ${n}px "Segoe UI", sans-serif`; let size = Math.round(h / 9), lines;
  for (; ; size = Math.floor(size * .85)) {
    g.font = font(size); lines = []; for (const raw of text.replace(/\t/g, '    ').split('\n')) { let cur = ''; for (const word of raw.split(' ')) { const n = cur ? cur + ' ' + word : word; if (cur && g.measureText(n).width > w * .85) { lines.push(cur); cur = word; } else cur = n; } lines.push(cur); }
    if (size <= 12 || (lines.length * size * 1.25 < h * .85 && Math.max(...lines.map(l => g.measureText(l).width)) <= w * .9)) break;
  }
  const lh = size * 1.25, pad = Math.ceil(size * .15), c = mkCanvas(Math.min(8000, Math.ceil(Math.max(...lines.map(l => g.measureText(l).width))) + pad * 2), Math.min(8000, Math.ceil(lines.length * lh) + pad * 2)), q = c.getContext('2d');
  q.font = font(size); q.fillStyle = color; q.textBaseline = 'middle'; lines.forEach((l, i) => q.fillText(l, pad, pad + lh * (i + .5))); const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return addPicture(await blob.arrayBuffer(), 'png', text.trim().split('\n')[0].slice(0, 24));
}

/** tab() returns the open tab, open(path) opens a project file. */
export function initClip({ tab, open }) {
  const inside = () => tab()?.key({ key: 'v', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() { } });
  window.addEventListener('paste', async e => {
    if (typing() || modalOpen()) return; e.preventDefault(); const d = e.clipboardData, files = [...d.files], text = d.getData('text/plain').replace(/\r\n?/g, '\n').trimEnd(), t = tab(); if (d.types.includes(MARK) || (!files.length && !text.trim())) { if (!inside() && !d.types.includes(MARK) && d.types.length) toast('This can’t be pasted here.'); return; }
    try {
      const paths = files.map(f => window.native.pathFor(f)).filter(Boolean); if (paths.length) { const p = paths.find(x => x.toLowerCase().endsWith('.inkreel')); if (p) return open(p); const ids = await importPaths(paths); return ids.length && t.take(ids); }
      const data = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,([\w+/=\s]+)$/.exec(text.trim()), pic = files.find(f => EXT[f.type]);
      if (data) { const id = await addPicture(Uint8Array.from(atob(data[2].replace(/\s/g, '')), c => c.charCodeAt(0)).buffer, data[1].replace('jpeg', 'jpg')); return id && t.take([id]); }
      if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)) { const id = await addPicture(new TextEncoder().encode(/xmlns\s*=/.test(text) ? text : text.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')).buffer, 'svg'); return id && t.take([id]); }
      if (pic && (!text.trim() || /^\S+$/.test(text.trim()))) { const id = await addPicture(await pic.arrayBuffer(), EXT[pic.type]); return id && t.take([id]); } // spreadsheets send a picture along with the text, and there the text is wanted
      if (text.trim()) return t.say(text); toast('This can’t be pasted here.');
    } catch (err) { toast(err.message, 'err'); }
  });
}
