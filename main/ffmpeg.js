const { spawn } = require('child_process');
const path = require('path'), fs = require('fs');

function ffmpegPath() {
  const packed = path.join(process.resourcesPath || '', 'ffmpeg.exe');
  if (process.platform === 'win32') return fs.existsSync(packed) ? packed : path.join(__dirname, '../vendor/win/ffmpeg.exe');
  return process.env.INKREEL_FFMPEG || 'ffmpeg';
}
const jobs = new Map();
function run(args, { id, onTime } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    if (id) jobs.set(id, p);
    let err = '';
    p.stderr.on('data', d => {
      err = (err + d).slice(-8000);
      const m = /time=(\d+):(\d+):([\d.]+)/.exec(String(d));
      if (m && onTime) onTime(+m[1] * 3600 + +m[2] * 60 + +m[3]);
    });
    p.on('error', reject);
    p.on('close', code => { if (id) jobs.delete(id); code === 0 ? resolve(err) : reject(new Error(p.cancelled ? 'Cancelled' : lastLine(err))); });
  });
}
const lastLine = s => s.trim().split('\n').slice(-2).join(' ') || 'The media tool failed.';
function cancel(id) { const p = jobs.get(id); if (p) { p.cancelled = true; p.kill(); } }

function probe(file) {
  return new Promise(resolve => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-i', file], { windowsHide: true });
    let s = '';
    p.stderr.on('data', d => s += d);
    p.on('error', () => resolve({}));
    p.on('close', () => {
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(s);
      const vl = s.split('\n').find(l => /Stream.*Video:/.test(l) && !/attached pic/.test(l));
      const al = s.split('\n').find(l => /Stream.*Audio:/.test(l));
      const dim = vl && /,\s(\d{2,5})x(\d{2,5})/.exec(vl);
      const fps = vl && (/([\d.]+) fps/.exec(vl) || /([\d.]+) tbr/.exec(vl));
      const rot = /rotation of (-?[\d.]+) degrees/.exec(s);
      let w = dim ? +dim[1] : 0, h = dim ? +dim[2] : 0;
      if (rot && Math.abs(Math.round(+rot[1])) % 180 === 90) [w, h] = [h, w];
      resolve({
        dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, hasVideo: !!vl, hasAudio: !!al, w, h,
        fps: fps ? +fps[1] : 0, vcodec: vl ? /Video: (\w+)/.exec(vl)[1] : '', pix: vl ? (/yuv\w+|rgb\w+|gbr\w+/.exec(vl) || [''])[0] : ''
      });
    });
  });
}

class Encoder {
  constructor({ w, h, fps, crf, audio, out }) {
    this.err = ''; this.out = out;
    const a = ['-hide_banner', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0'];
    if (audio) a.push('-i', audio);
    a.push('-map', '0:v', ...(audio ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '256k'] : []),
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+bicubic', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-deblock', '-2:-2',
      '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-f', 'mp4', out);
    this.p = spawn(ffmpegPath(), a, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    this.p.stderr.on('data', d => this.err = (this.err + d).slice(-4000));
    this.p.stdin.on('error', () => { });
    this.done = new Promise((res, rej) => {
      this.p.on('error', rej);
      this.p.on('close', c => { this.closed = true; c === 0 ? res() : rej(new Error(lastLine(this.err))); });
    });
    this.done.catch(() => { });
  }
  write(buf) {
    if (this.closed) return this.done;
    return new Promise(res => {
      if (this.p.stdin.write(buf)) return res();
      const ok = () => { this.p.stdin.off('drain', ok); this.p.off('close', ok); res(); };
      this.p.stdin.once('drain', ok); this.p.once('close', ok);
    });
  }
  finish() { this.p.stdin.end(); return this.done; }
  abort() { this.p.kill(); }
}
module.exports = { run, probe, cancel, Encoder };
