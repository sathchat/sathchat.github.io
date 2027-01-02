/* Draws a headphone from its shape codes (see tools/headphones/specs.py). These are illustrations, not product photos:
   left cup shows the outer shell, right cup shows the cushion, and sizes follow the codes. */
(function (root) {
  'use strict';
  var INK = {
    black: { a: '#5a5b61', b: '#1b1b1e', cush: '#37373c', cush2: '#232327', hole: '#0c0c0e', metal: '#9a9da4', edge: '#08080a', detail: '#77797f' },
    white: { a: '#ffffff', b: '#c9cbd0', cush: '#eceae6', cush2: '#d5d3ce', hole: '#85868b', metal: '#aeb2b9', edge: '#8e9197', detail: '#a3a6ac' }
  };
  function size(s) {
    if (s.fit === 'on') return [26, 28];
    return { round: [36, 37], oval: [31, 40], tall: [31, 41] }[s.outline];
  }
  function cup(s, x, y, w, h, attr) {
    if (s.outline === 'oval' || s.outline === 'round') return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + w + '" ry="' + h + '" ' + attr + '/>';
    return '<rect x="' + (x - w) + '" y="' + (y - h) + '" width="' + 2 * w + '" height="' + 2 * h + '" rx="' + (w * (s.round + .12)) + '" ' + attr + '/>';
  }
  // One or two touches that make each pair recognisable, without logos.
  var DETAIL = {
    knob: function (c, x, y, w, h) { return '<circle cx="' + (x + w * .55) + '" cy="' + (y + h * .62) + '" r="4" fill="#c9a24a" stroke="' + c.edge + '" stroke-width=".6"/>'; },
    window: function (c, x, y, w, h) { return '<rect x="' + (x - w * .68) + '" y="' + (y - h * .72) + '" width="' + w * 1.36 + '" height="' + h * 1.44 + '" rx="9" fill="none" stroke="' + c.detail + '" stroke-width="1.6"/><ellipse cx="' + x + '" cy="' + y + '" rx="' + w * .42 + '" ry="' + h * .5 + '" fill="none" stroke="' + c.detail + '" stroke-width="1.6"/><circle cx="' + x + '" cy="' + (y - h * .3) + '" r="1.8" fill="#d33a2c"/>'; },
    ring: function (c, x, y, w, h) { return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + w * .68 + '" ry="' + h * .68 + '" fill="none" stroke="' + c.detail + '" stroke-width="1.8"/>'; },
    plate: function (c, x, y, w, h) { return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + w * .6 + '" ry="' + h * .66 + '" fill="' + c.metal + '" opacity=".38"/>'; },
    dots: function (c, x, y, w, h) {
      var o = ''; for (var i = 1; i < 60; i++) { var r = Math.sqrt(i / 60) * .78, a = i * 2.39996; o += '<circle cx="' + (x + Math.cos(a) * r * w).toFixed(1) + '" cy="' + (y + Math.sin(a) * r * h).toFixed(1) + '" r="' + (.8 + r).toFixed(1) + '" fill="' + c.edge + '" opacity=".55"/>'; }
      return o + '<circle cx="' + x + '" cy="' + y + '" r="6" fill="' + c.metal + '"/>';
    },
    crown: function (c, x, y, w, h) { return '<rect x="' + (x - w * .62) + '" y="' + (y - h - 4) + '" width="9" height="6" rx="2" fill="' + c.metal + '" stroke="' + c.edge + '" stroke-width=".5"/>'; },
    dial: function (c, x, y, w, h) { return '<circle cx="' + x + '" cy="' + y + '" r="' + w * .72 + '" fill="none" stroke="' + c.detail + '" stroke-width="1.2"/><rect x="' + (x - 7) + '" y="' + (y + h - 4) + '" width="14" height="6" rx="2" fill="' + c.metal + '"/>'; },
    slot: function (c, x, y, w, h) { return '<rect x="' + (x - w * .95) + '" y="' + (y - 7) + '" width="3.4" height="15" rx="1.7" fill="' + c.metal + '"/>'; },
    seam: function (c, x, y, w, h) { return '<path d="M' + (x - w * .55) + ' ' + (y + h * .62) + 'q' + w * .55 + ' ' + h * .26 + ' ' + w * 1.1 + ' 0" fill="none" stroke="' + c.detail + '" stroke-width="1.4"/>'; }
  };
  var MARK = { major4: 'knob', major5: 'knob', milton: 'knob', monitor3: 'knob', n1: 'window', na: 'window', cmf: 'dial', bathys: 'dots', apm2: 'crown', ace: 'slot', px7s3: 'plate', m50: 'ring', m5: 'ring', space2: 'ring', xm6: 'seam', ch730n: 'seam', tourone: 'plate', w830nb: 'ring', qcu2: 'seam' };

  function draw(m, shade, label) {
    var s = m.shape, c = INK[shade] || INK.black, g = 'hp-' + shade, wh = size(s), w = wh[0], h = wh[1];
    var y = 142, L = 52, R = 148, top = y - h, o = '';
    var wide = 5 + s.bandpad * 1.7, e = 'stroke="' + c.edge + '" stroke-width=".9"';
    function arc(x0, x1, yEnd, peak) { return 'M' + x0 + ' ' + yEnd + 'C' + x0 + ' ' + peak + ' ' + x1 + ' ' + peak + ' ' + x1 + ' ' + yEnd; }
    var end = s.arm === 'stem' ? top - 22 : s.arm === 'wire' ? top - 10 : top - 6;
    // Arms sit behind the cups.
    [L, R].forEach(function (x) {
      var out = x === L ? -1 : 1;
      if (s.arm === 'stem') o += '<path d="M' + x + ' ' + (end - 6) + 'V' + (top + 6) + '" stroke="' + c.metal + '" stroke-width="5" stroke-linecap="round"/>';
      if (s.arm === 'wire') o += '<path d="M' + x + ' ' + (end - 8) + 'V' + (top - 5) + 'H' + (x + out * (w + 4)) + 'V' + (y + 4) + '" fill="none" stroke="' + c.metal + '" stroke-width="2.6" stroke-linejoin="round"/>';
      if (s.arm === 'yoke') o += '<path d="M' + x + ' ' + end + 'V' + (top - 5) + 'M' + (x - w - 3) + ' ' + (y + 3) + 'C' + (x - w - 3) + ' ' + (top - 12) + ' ' + (x + w + 3) + ' ' + (top - 12) + ' ' + (x + w + 3) + ' ' + (y + 3) + '" fill="none" stroke="' + (s.metal > 2.9 ? c.metal : c.b) + '" stroke-width="5" stroke-linecap="round"/>';
      if (s.arm === 'arm') o += '<path d="M' + (x - 7) + ' ' + end + 'L' + (x - 12) + ' ' + (top + 14) + 'H' + (x + 12) + 'L' + (x + 7) + ' ' + end + 'Z" fill="url(#' + g + ')" ' + e + '/>';
    });
    // Headband: shell, then the padding underneath. The mesh canopy is a thin frame with a net inside.
    if (s.band === 'mesh') {
      o += '<path d="M60 56C70 15 130 15 140 56C122 41 78 41 60 56Z" fill="' + c.cush + '" opacity=".75"/>';
      for (var i = 0; i < 13; i++) { var u = Math.sin((i + .5) / 13 * Math.PI); o += '<path d="M' + (64 + i * 6) + ' ' + (52 - u * 24) + 'v' + (2 + u * 15) + '" stroke="' + c.detail + '" stroke-width=".7"/>'; }
      o += '<path d="' + arc(L, R, end, 4) + '" fill="none" stroke="' + c.edge + '" stroke-width="7" stroke-linecap="round"/><path d="' + arc(L, R, end, 4) + '" fill="none" stroke="url(#' + g + ')" stroke-width="5.4" stroke-linecap="round"/>';
    } else {
      o += '<path d="' + arc(L + 13, R - 13, 72, 26) + '" fill="none" stroke="' + c.cush2 + '" stroke-width="' + (wide * .8) + '" stroke-linecap="round"/>';
      o += '<path d="' + arc(L, R, end, 4) + '" fill="none" stroke="' + c.edge + '" stroke-width="' + (wide + 1.6) + '" stroke-linecap="round"/><path d="' + arc(L, R, end, 4) + '" fill="none" stroke="url(#' + g + ')" stroke-width="' + wide + '" stroke-linecap="round"/>';
    }
    var deep = 3 + s.depth * 2.4, bulk = 2 + s.bulk * 1.8, ring = .74 - s.plush * .055;
    // Left cup: cushion peeking out behind the outer shell.
    o += cup(s, L + deep, y, w * .93, h * .95, 'fill="' + c.cush + '" ' + e) + cup(s, L + deep * .5, y, w * .97, h * .98, 'fill="' + c.cush2 + '"');
    o += cup(s, L, y, w, h, 'fill="url(#' + g + ')" ' + e) + (DETAIL[MARK[m.id]] || DETAIL.ring)(c, L, y, w, h);
    // Right cup: shell behind, cushion in front, ear opening in the middle.
    o += cup(s, R + bulk, y, w * .95, h * .97, 'fill="url(#' + g + ')" ' + e) + cup(s, R, y, w * .95, h, 'fill="' + c.cush + '" ' + e);
    o += cup(s, R, y, w * .84, h * .88, 'fill="none" stroke="' + c.cush2 + '" stroke-width="1.6"') + cup(s, R, y, w * ring, h * (ring + .06), 'fill="' + c.hole + '"');
    if (s.airy > 4) o += cup(s, R, y, w * .9, h * .93, 'fill="none" stroke="' + c.detail + '" stroke-width="2.6" stroke-dasharray="1 1.6"');
    return '<svg viewBox="0 0 200 196" ' + (label ? 'role="img" aria-label="' + label + '"' : 'aria-hidden="true"') + '>' + o + '</svg>';
  }
  function defs() {
    return '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + Object.keys(INK).map(function (k) {
      return '<linearGradient id="hp-' + k + '" x1="0" y1="0" x2=".8" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stop-color="' + INK[k].a + '"/><stop offset=".65" stop-color="' + INK[k].b + '"/></linearGradient>';
    }).join('') + '</defs></svg>';
  }
  root.Headphones = { draw: draw, defs: defs };
  if (typeof module !== 'undefined') module.exports = root.Headphones;
})(typeof window !== 'undefined' ? window : globalThis);
