// A 12-frame walk. Each frame is a list of shapes drawn back to front: { pts, w, c } is a line, { pts, fill } is a filled area.
(function (root) {
  var INK = '#1c1a17', N = 12, TAU = Math.PI * 2;
  // same wobble every time for a given frame, so the loop repeats exactly
  function noise(seed) { var s = seed * 9301 + 49297; return function () { s = (s * 233280 + 49297) % 2147483647; return (s / 2147483647) * 2 - 1; }; }
  function smooth(p, closed) { // Catmull-Rom through the points
    var out = [], n = p.length, last = closed ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var a = closed ? p[(i - 1 + n) % n] : p[Math.max(0, i - 1)], b = p[i], c = p[(i + 1) % n], d = closed ? p[(i + 2) % n] : p[Math.min(n - 1, i + 2)];
      for (var k = 0; k < 8; k++) { var t = k / 8, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(function (j) { return .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3); })); }
    }
    out.push(closed ? out[0] : p[n - 1]); return out;
  }
  function frame(f, cx, ground, S, step) {
    var shapes = [], ph = f / N * TAU, rnd = noise(f + 3), bob = Math.cos(ph * 2) * 13, lean = Math.sin(ph * 2) * 5, y0 = ground - 330 + bob;
    function P(x, y) { return [cx + x * S, ground + (y - ground) * 1]; }
    function pt(x, y, j) { j = j === undefined ? 2.6 : j; return [cx + (x + rnd() * j) * S, ground - (ground - y + rnd() * j) * S]; }
    function line(p, w) { shapes.push({ pts: smooth(p), w: (w || 15) * S, c: INK }); }
    function area(p, fill, w) { var q = smooth(p, true); shapes.push({ pts: q, fill: fill }); shapes.push({ pts: q, w: (w || 15) * S, c: INK }); }
    function leg(phase, back) {
      var a = ph + phase, st = ((a / TAU) % 1 + 1) % 1, x, y, tilt; // first half: foot on the ground sliding back, second half: swinging forward
      if (st < .5) { x = 95 - st * 2 * 190; y = 0; tilt = st < .09 ? -.35 : st > .4 ? (st - .4) * 5 : 0; if (st > .4) y = -(st - .4) * 260; } else { var u = (st - .5) * 2; x = -95 + (1 - Math.cos(u * Math.PI)) / 2 * 190; y = -Math.sin(u * Math.PI) * 70 - (1 - u) * 30; tilt = (1 - u) * .6 - u * .4; }
      var hx = (back ? 26 : -14), hy = y0 + 118, fy = ground + y - 34, kx = (hx + x) / 2 + 30 + (st > .5 ? 24 : 0), ky = (hy + fy) / 2 - 4, c = Math.cos(tilt), s = Math.sin(tilt);
      line([pt(hx, hy), pt(kx, ky), pt(x, fy - 14)], 19);
      var B = [[-30, -46], [26, -46], [28, -12], [66, -2], [74, 24], [60, 34], [-26, 34], [-34, 8]].map(function (q) { return pt(x + q[0] * c - q[1] * s, fy + q[0] * s + q[1] * c, 1.6); });
      area(B, back ? '#a82c20' : '#d8402f', 13);
    }
    function L(x, y, j) { return pt(x + lean * (-(y - y0) / 90), y, j); }
    leg(Math.PI, true);
    // tail, body and head in one outline
    area([L(-168, y0 - 62), L(-128, y0 - 34), L(-80, y0 - 38), L(-28, y0 - 88), L(-14, y0 - 176), L(30, y0 - 232), L(88, y0 - 226), L(118, y0 - 172), L(106, y0 - 112), L(118, y0 - 30), L(104, y0 + 64), L(34, y0 + 124), L(-54, y0 + 112), L(-118, y0 + 48), L(-150, y0 - 8), L(-192, y0 - 28)], '#2c80be');
    area([L(112, y0 - 186), L(160, y0 - 168), L(204, y0 - 146 + Math.sin(ph * 2) * 5), L(158, y0 - 132), L(110, y0 - 134)], '#f5b63f', 13);
    shapes.push({ pts: [L(66, y0 - 180, 1), L(67, y0 - 168, 1)], w: 21 * S, c: INK });
    line([L(44, y0 - 214), L(66, y0 - 222), L(86, y0 - 214)], 11);
    var w = Math.sin(ph) * 34; // the wing swings against the near leg
    area([L(8, y0 - 48), L(34, y0 - 18), L(20 - w * .5, y0 + 34), L(-26 - w, y0 + 70), L(-46 - w, y0 + 52), L(-44 - w * .4, y0 + 8), L(-22, y0 - 38)], '#1f6296', 13);
    leg(0, false);
    // three hairs
    line([L(40, y0 - 236), L(30, y0 - 268), L(12, y0 - 282 - bob * .5)], 11); line([L(52, y0 - 240), L(52, y0 - 276), L(42, y0 - 298 - bob * .5)], 11);
    return shapes;
  }
  function groundLine(f, W, ground, S) { // the ground moves 2 x 190 units per loop, the same distance as the feet
    var D = 380 * S, out = [{ pts: [[0, ground + 6], [W, ground + 6]], w: 13 * S, c: INK }], off = f / N * D, tuft = [[60, 1], [230, .7]];
    for (var k = -1; k * D < W + D; k++) tuft.forEach(function (t) { var x = k * D + t[0] * S * 1 - off + D, h = 40 * S * t[1]; [[-16, .7], [0, 1], [15, .75]].forEach(function (b) { out.push({ pts: smooth([[x + b[0] * .4 * S, ground + 2], [x + b[0] * .8 * S, ground - h * b[1] * .6], [x + b[0] * 1.5 * S, ground - h * b[1]]]), w: 9 * S, c: INK }); }); });
    return out;
  }
  function draw(g, shapes) { g.lineCap = g.lineJoin = 'round'; shapes.forEach(function (s) { g.beginPath(); s.pts.forEach(function (p, i) { i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); if (s.fill) { g.closePath(); g.fillStyle = s.fill; g.fill(); } else { g.lineWidth = s.w; g.strokeStyle = s.c; g.stroke(); } }); }
  root.Bird = { N: N, frame: frame, ground: groundLine, draw: draw };
})(typeof window === 'undefined' ? globalThis : window);
