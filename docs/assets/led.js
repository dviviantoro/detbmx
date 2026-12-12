/* Draws four 7-segment digits as SVG (the simulator uses it too), plus the small blinking examples
   in "Read the display": <svg class="led" data-mini="0,0.,0,0|,,0,0"> = two frames shown in turn,
   four cells per frame, an empty cell is dark, a trailing "." lights the dot. */
(function () {
  'use strict';
  var Core = window.RaceSimCore;
  if (!Core) return;
  var NS = 'http://www.w3.org/2000/svg';

  // Segment outlines for one 80 x 140 digit, in firmware bit order: a b c d e f g
  var POLY = [
    '8,6 14,0 66,0 72,6 66,12 14,12',          // a
    '74,10 80,16 80,60 74,66 68,60 68,16',     // b
    '74,74 80,80 80,124 74,130 68,124 68,80',  // c
    '8,134 14,128 66,128 72,134 66,140 14,140',// d
    '6,74 12,80 12,124 6,130 0,124 0,80',      // e
    '6,10 12,16 12,60 6,66 0,60 0,16',         // f
    '8,70 14,64 66,64 72,70 66,76 14,76'       // g
  ];

  function el(name, attrs) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  // The firmware already compensates for digit 3 being mounted upside down, so shapes are drawn upright.
  function LedDisplay(svg) {
    svg.setAttribute('viewBox', '0 0 490 152');
    var root = el('g', { transform: 'translate(12,5) skewX(-4)' });
    var segs = [];
    for (var d = 0; d < 4; d++) {
      var g = el('g', { transform: 'translate(' + (d * 116 + 10) + ',0)' });
      segs[d] = [];
      for (var b = 0; b < 7; b++) {
        var p = el('polygon', { points: POLY[b], 'class': 'seg' });
        g.appendChild(p);
        segs[d][b] = p;
      }
      var dp = d === 2 ? el('circle', { cx: -14, cy: 6, r: 7, 'class': 'seg' })
                       : el('circle', { cx: 92, cy: 134, r: 7, 'class': 'seg' });
      g.appendChild(dp);
      segs[d][7] = dp;
      root.appendChild(g);
    }
    svg.appendChild(root);
    var last = null;
    return {
      update: function (frame) {
        var key = frame.join(',');
        if (key === last) return;
        last = key;
        for (var d = 0; d < 4; d++)
          for (var b = 0; b < 8; b++)
            segs[d][b].classList.toggle('on', !!(frame[d] & (1 << b)));
      }
    };
  }

  // The same four digits on a <canvas> (the 3D timer uses this as the picture on its front panel).
  // The canvas should have the aspect of the SVG, 490 : 152, plus a little margin that is drawn dark.
  var POLY_PTS = POLY.map(function (p) {
    return p.split(' ').map(function (xy) { var a = xy.split(','); return [+a[0], +a[1]]; });
  });
  function drawLedCanvas(ctx, frame, W, H) {
    var s = Math.min(W / 506, H / 160);
    ctx.save();
    ctx.fillStyle = '#080304';
    ctx.fillRect(0, 0, W, H);
    ctx.translate((W - 490 * s) / 2, (H - 152 * s) / 2);
    ctx.scale(s, s);
    ctx.transform(1, 0, -0.0699, 1, 0, 0);              // skewX(-4)
    ctx.translate(12, 5);
    for (var pass = 0; pass < 2; pass++) {              // pass 0: soft glow under the lit segments, pass 1: the segments
      for (var d = 0; d < 4; d++) {
        var f = frame[d] | 0, ox = d * 116 + 10;
        for (var b = 0; b < 8; b++) {
          var on = !!(f & (1 << b));
          if (pass === 0 && !on) continue;
          ctx.beginPath();
          if (b < 7) {
            var pts = POLY_PTS[b];
            ctx.moveTo(ox + pts[0][0], pts[0][1]);
            for (var k = 1; k < pts.length; k++) ctx.lineTo(ox + pts[k][0], pts[k][1]);
            ctx.closePath();
          } else {
            ctx.arc(d === 2 ? ox - 14 : ox + 92, d === 2 ? 6 : 134, 7, 0, 6.2832);
          }
          if (pass === 0) { ctx.shadowColor = '#ff3b1f'; ctx.shadowBlur = 26; ctx.fillStyle = '#ff4a2a'; }
          else { ctx.shadowBlur = 0; ctx.fillStyle = on ? '#ff7a55' : '#2b0e0a'; }
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  var GLYPH = { b: Core.SEG.B, o: Core.SEG.O, E: Core.SEG.E, r: Core.SEG.R, '-': Core.SEG.MINUS, F: Core.SEG.F, U: Core.SEG.U, P: Core.SEG.P };
  function cell(tok) {
    if (!tok) return 0;
    var dot = tok.charAt(tok.length - 1) === '.';
    var c = dot ? tok.slice(0, -1) : tok;
    var v = 0;
    if (c >= '0' && c <= '9') v = Core.FONT[+c];
    else if (GLYPH[c] !== undefined) v = GLYPH[c];
    return dot ? v | Core.SEG.DP : v;
  }
  function parseFrames(spec) {
    return spec.split('|').map(function (f) { return f.split(',').map(cell); });
  }

  function initMinis() {
    var minis = [];
    document.querySelectorAll('svg[data-mini]').forEach(function (svg) {
      minis.push({ disp: LedDisplay(svg), frames: parseFrames(svg.getAttribute('data-mini')) });
    });
    function tick() {
      var phase = Math.floor(Date.now() / 500);
      minis.forEach(function (m) { m.disp.update(m.frames[phase % m.frames.length]); });
    }
    tick();
    setInterval(tick, 125);
  }

  window.DetBMX = window.DetBMX || {};
  window.DetBMX.LedDisplay = LedDisplay;
  window.DetBMX.drawLedCanvas = drawLedCanvas;
  window.DetBMX.initMinis = initMinis;
  window.DetBMX.parseMini = parseFrames;
})();
