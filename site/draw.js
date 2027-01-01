// A small flipbook to try: three drawings of a ball, and room to draw the rest. The drawing before shows in red and the one after in blue, like in the app.
(function () {
  var c = document.getElementById('draw'); if (!c) return;
  var g = c.getContext('2d'), W = 720, H = 540, GROUND = 532, MAX = 16, frames = [], cur = 2, timer = 0, live = null, $ = function (id) { return document.getElementById(id); }, row = $('dframes'), play = $('dplay'), add = $('dnew'), wipe = $('dwipe');
  function ring(x, y, a, b, n) { var p = []; for (var i = 0; i <= 26; i++) { var t = i / 24 * Math.PI * 2 - 1.9, k = 1 + .025 * Math.sin(i * 1.7 + n * 2.1); p.push([x + Math.cos(t) * a * k, y + Math.sin(t) * b * k]); } return p; }
  function first() { frames = [[ring(120, 110, 46, 46, 1)], [ring(200, 290, 44, 50, 2)], [ring(286, GROUND - 38, 60, 34, 3)]]; cur = 2; }
  function size() { var r = c.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1); c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0); draw(); }
  function ink(list, color, a) { g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = 9; g.lineCap = g.lineJoin = 'round'; list.forEach(function (p) { g.beginPath(); p.forEach(function (q, i) { i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); if (p.length === 1) g.lineTo(p[0][0] + .1, p[0][1]); g.stroke(); }); g.globalAlpha = 1; }
  function draw() {
    g.clearRect(0, 0, W, H); if (!timer) { if (frames[cur - 2]) ink(frames[cur - 2], '#e2483d', .18); if (frames[cur - 1]) ink(frames[cur - 1], '#e2483d', .42); if (frames[cur + 1]) ink(frames[cur + 1], '#2f8fd0', .42); }
    ink(frames[cur], '#1c1a17', 1); if (row.childElementCount !== frames.length) { row.replaceChildren.apply(row, frames.map(function (_, i) { var b = document.createElement('button'); b.type = 'button'; b.textContent = i + 1; b.setAttribute('aria-label', 'Drawing ' + (i + 1)); b.onclick = function () { stop(); cur = i; draw(); }; return b; })); }
    Array.prototype.forEach.call(row.children, function (b, i) { b.setAttribute('aria-pressed', i === cur); }); add.disabled = frames.length >= MAX;
  }
  function stop() { clearInterval(timer); timer = 0; play.textContent = 'Play'; }
  play.onclick = function () { if (timer) { stop(); draw(); return; } cur = 0; timer = setInterval(function () { cur = (cur + 1) % frames.length; draw(); }, 1000 / 8); play.textContent = 'Stop'; draw(); };
  add.onclick = function () { stop(); frames.splice(cur + 1, 0, []); cur++; draw(); };
  wipe.onclick = function () { stop(); first(); draw(); };
  function at(e) { var r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; }
  c.onpointerdown = function (e) { if (e.button) return; stop(); c.setPointerCapture(e.pointerId); live = [at(e)]; frames[cur].push(live); draw(); e.preventDefault(); };
  c.onpointermove = function (e) { if (!live) return; (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach(function (q) { live.push(at(q)); }); draw(); };
  c.onpointerup = c.onpointercancel = function () { live = null; };
  first(); window.addEventListener('resize', size); size();
})();
