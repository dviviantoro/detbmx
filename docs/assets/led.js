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
  window.DetBMX.initMinis = initMinis;
})();
