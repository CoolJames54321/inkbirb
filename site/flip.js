// The bird at the top of the page. It is a flipbook: 12 frames, and whatever is drawn on a frame stays on it.
(function () {
  var c = document.getElementById('flip'); if (!c) return;
  var g = c.getContext('2d'), N = Bird.N, cur = 0, timer = 0, color = '#1c1a17', marks = [], W, H, S, live = null;
  for (var i = 0; i < N; i++) marks.push([]);
  var play = document.getElementById('play'), wipe = document.getElementById('wipe'), row = document.getElementById('frames'), cells = [];
  function size() { var r = c.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1); W = r.width; H = r.height; c.width = Math.round(W * d); c.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); S = Math.min(.82, (H - 30) / 640); draw(); }
  function ink(list, a) { g.globalAlpha = a; g.lineCap = g.lineJoin = 'round'; list.forEach(function (m) { g.strokeStyle = m.c; g.lineWidth = 7; g.beginPath(); m.p.forEach(function (p, i) { i ? g.lineTo(W * .5 + p[0], H - p[1]) : g.moveTo(W * .5 + p[0], H - p[1]); }); if (m.p.length === 1) g.lineTo(W * .5 + m.p[0][0] + .1, H - m.p[0][1]); g.stroke(); }); g.globalAlpha = 1; }
  function draw() {
    g.clearRect(0, 0, W, H); var ground = H - 11, x = W > 820 ? Math.min(W * .72, W / 2 + 360) : W * .5;
    Bird.draw(g, Bird.ground(cur, W, ground, S)); Bird.draw(g, Bird.frame(cur, x, ground, S)); if (!timer) ink(marks[(cur + N - 1) % N], .22); ink(marks[cur], 1);
    cells.forEach(function (b, i) { b.setAttribute('aria-pressed', i === cur); b.className = marks[i].length ? 'marked' : ''; }); wipe.hidden = !marks.some(function (m) { return m.length; });
  }
  function stop() { clearInterval(timer); timer = 0; play.textContent = 'Play'; }
  function start() { stop(); timer = setInterval(function () { cur = (cur + 1) % N; draw(); }, 1000 / 12); play.textContent = 'Stop'; draw(); }
  for (i = 0; i < N; i++) (function (i) { var b = document.createElement('button'); b.type = 'button'; b.textContent = i + 1; b.setAttribute('aria-label', 'Frame ' + (i + 1)); b.onclick = function () { stop(); cur = i; draw(); }; row.appendChild(b); cells.push(b); })(i);
  row.onkeydown = function (e) { var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); stop(); cur = (cur + d + N) % N; cells[cur].focus(); draw(); };
  play.onclick = function () { timer ? (stop(), draw()) : start(); };
  wipe.onclick = function () { marks = marks.map(function () { return []; }); draw(); play.focus(); };
  document.querySelectorAll('.pens button').forEach(function (b) { b.onclick = function () { color = b.dataset.c; document.querySelectorAll('.pens button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); }; });
  function at(e) { var r = c.getBoundingClientRect(); return [e.clientX - r.left - W * .5, H - (e.clientY - r.top)]; } // measured from the middle of the ground, so marks stay with the bird when the window changes size
  c.onpointerdown = function (e) { if (e.button) return; stop(); c.setPointerCapture(e.pointerId); live = { c: color, p: [at(e)] }; marks[cur].push(live); draw(); e.preventDefault(); };
  c.onpointermove = function (e) { if (!live) return; (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach(function (q) { live.p.push(at(q)); }); draw(); };
  c.onpointerup = c.onpointercancel = function () { live = null; };
  window.addEventListener('resize', size); size();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) start(); else stop();
  document.addEventListener('visibilitychange', function () { if (document.hidden && timer) { stop(); draw(); } });
})();
