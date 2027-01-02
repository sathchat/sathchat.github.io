/* Headphones article: everything on the page is drawn from data.json (built by tools/headphones/build.py). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var D, by = {}, shade = 'black', ref = 'major4', MIN = 25;
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pic(m, label) { return '<div class="tile" data-pic="' + m.id + '">' + Headphones.draw(m, shade, label && ('Illustration of the ' + m.name)) + '</div>'; }
  function bar(x, cls) { return '<span class="bar ' + (cls || '') + '"><i style="width:' + Math.round(100 * Math.max(0, Math.min(1, x))) + '%"></i></span>'; }
  function why(m) { return m.hours < MIN ? 'Out: under 25 hours' : m.aux === 'none' ? 'Out: no aux input' : ''; }
  function ok(m) { return !why(m); }
  var AUX = { jack: 'Aux socket', usbc: 'Aux by USB-C cable, included', extra: 'Aux cable sold separately', none: 'No aux, USB audio only' };
  var SIGN = { '1': '+', '0': '·', '-1': '−' };
  function quotes(list) {
    return '<ul>' + list.slice().sort(function (a, b) { return b[0] - a[0]; }).map(function (n) {
      return '<li><b>' + SIGN[n[0]] + '<span class="sr-only">' + ({ '1': ' good: ', '0': ' mixed: ', '-1': ' bad: ' })[n[0]] + '</span></b><span>' + esc(n[2]) + ' <span class="muted">(' + esc(n[3]) + ')</span></span></li>';
    }).join('') + '</ul>';
  }

  // ---------- Lineup, filter ----------
  function lineup() {
    $('#lineup').innerHTML = D.models.map(function (m) {
      return '<li class="' + (ok(m) ? '' : 'out') + '"><button type="button" data-open="' + m.id + '">' + pic(m) + '<b>' + esc(m.name) + '</b><span>' + (why(m) || '$' + m.low + ' to $' + m.list).replace(/^\$(\d+) to \$\1$/, '$$$1') + '</span></button></li>';
    }).join('');
  }
  function battery() {
    var rows = D.models.slice().sort(function (a, b) { return b.hours - a.hours; });
    $('#battery').innerHTML = '<div class="head"><span></span><span class="plot">25 hours or out</span><span>Hours</span><span class="aux">Wired</span></div>' + rows.map(function (m) {
      return '<div class="' + (ok(m) ? '' : 'out') + '" title="' + (m.tested ? 'Tested ' + m.tested + ' hours, rated ' + m.rated : 'Rated ' + m.rated + ' hours') + '"><b>' + esc(m.short) + '</b><span class="plot">' + bar(m.hours / 100, m.tested ? '' : 'soft') + '</span><span class="num">' + Math.round(m.hours) + '</span><span class="aux">' + AUX[m.aux] + '</span></div>';
    }).join('');
  }

  // ---------- Shape and cushion ----------
  var NAMES = { fit: 'fit', round: 'cup shape', arm: 'arms', band: 'headband style', bulk: 'cup bulk', metal: 'metal', plush: 'plushness', depth: 'cup depth', airy: 'breathability', clamp: 'clamp', bandpad: 'headband padding' };
  function gap(a, b, f) { var x = a.shape[f[0]], y = b.shape[f[0]]; return f[2] ? Math.abs(x - y) / f[2] : +(x !== y); }
  function alike(a, b, set) { var t = 0, w = 0; set.forEach(function (f) { t += f[1] * gap(a, b, f); w += f[1]; }); return 1 - t / w; }
  function feel() {
    var a = by[ref], mix = +$('#mix').value / 100, only = $('#only').checked, all = D.features.shape.concat(D.features.cushion);
    var rows = D.models.filter(function (m) { return m !== a && (!only || ok(m)); }).map(function (m) {
      var s = alike(a, m, D.features.shape), c = alike(a, m, D.features.cushion);
      var g = all.map(function (f) { return [f[0], gap(a, m, f)]; }).filter(function (x) { return x[0] !== 'band' || x[1]; }).sort(function (x, y) { return x[1] - y[1]; });
      var near = g.filter(function (x) { return x[1] <= .13; }).slice(0, 3), far = g.filter(function (x) { return x[1] >= .25; }).slice(-3).reverse();
      return { m: m, s: s, c: c, t: s * (1 - mix) + c * mix, near: near, far: far };
    }).sort(function (x, y) { return y.t - x.t; });
    var names = function (l) { return l.map(function (x) { return NAMES[x[0]]; }).join(', '); };
    $('#match').innerHTML = rows.map(function (r) {
      return '<li><button type="button" class="plain" data-open="' + r.m.id + '" aria-label="Details for ' + esc(r.m.name) + '">' + pic(r.m) + '</button><div><b>' + esc(r.m.name) + '</b><span class="two"><span>Shape</span>' + bar(r.s) + '<span>Cushion</span>' + bar(r.c, 'soft') + '</span><span class="why">' + (r.near.length ? 'Same: ' + names(r.near) + '. ' : '') + (r.far.length ? 'Different: ' + names(r.far) + '.' : '') + '</span></div><span class="pct num">' + Math.round(r.t * 100) + '%</span></li>';
    }).join('');
    var s = a.shape, lv = function (x) { return x <= 1.75 ? 'very low' : x <= 2.5 ? 'low' : x < 3.5 ? 'medium' : x < 4.5 ? 'high' : 'very high'; };
    $('#refpic').innerHTML = pic(a, true);
    $('#refdesc').textContent = (s.fit === 'on' ? 'On-ear' : 'Over-ear') + ', ' + { square: 'small square cups', tall: 'tall rounded-rectangle cups', oval: 'oval cups', round: 'round cups' }[s.outline] + '. Plushness ' + lv(s.plush) + ', clamp ' + lv(s.clamp) + ', breathability ' + lv(s.airy) + '. ' + a.weight + ' g.';
    $('#ref').value = ref;
    map();
  }
  function map() {
    var W = 1000, H = 640, sz = 74, xs = D.models.map(function (m) { return m.xy[0]; }), ys = D.models.map(function (m) { return m.xy[1]; });
    var lo = [Math.min.apply(0, xs), Math.min.apply(0, ys)], hi = [Math.max.apply(0, xs), Math.max.apply(0, ys)];
    var P = D.models.map(function (m) { return { m: m, x: 70 + (m.xy[0] - lo[0]) / (hi[0] - lo[0]) * (W - 140), y: 56 + (m.xy[1] - lo[1]) / (hi[1] - lo[1]) * (H - 140) }; });
    for (var k = 0; k < 300; k++) P.forEach(function (a, i) {
      P.forEach(function (b, j) {
        if (j <= i) return;
        var dx = b.x - a.x, dy = b.y - a.y, ox = 98 - Math.abs(dx), oy = 96 - Math.abs(dy);
        if (ox <= 0 || oy <= 0) return;
        if (ox < oy) { var s = (dx < 0 ? -1 : 1) * ox / 4; a.x -= s; b.x += s; } else { var t = (dy < 0 ? -1 : 1) * oy / 4; a.y -= t; b.y += t; }
      });
      a.x = Math.max(55, Math.min(W - 55, a.x)); a.y = Math.max(45, Math.min(H - 65, a.y));
    });
    $('#map').innerHTML = '<svg class="map" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="Map of headphones by shape and cushion. Closer means more alike.">' + P.map(function (p) {
      var inner = Headphones.draw(p.m, shade).replace('<svg ', '<svg x="' + (p.x - sz / 2 + 4) + '" y="' + (p.y - sz / 2 + 3) + '" width="' + (sz - 8) + '" height="' + (sz - 8) + '" ');
      return '<g class="n' + (p.m.id === ref ? ' on' : '') + '" tabindex="0" role="button" aria-label="Compare with ' + esc(p.m.name) + '" data-ref="' + p.m.id + '"><rect x="' + (p.x - sz / 2) + '" y="' + (p.y - sz / 2) + '" width="' + sz + '" height="' + sz + '" rx="8" fill="' + (shade === 'black' ? '#dcdcd8' : '#3a3c41') + '"/>' + inner + '<text x="' + p.x + '" y="' + (p.y + sz / 2 + 15) + '">' + esc(p.m.short) + '</text></g>';
    }).join('') + '</svg>';
  }

  // ---------- Topics ----------
  function topics() {
    var max = Math.max.apply(0, D.topics.map(function (t) { return t.n; }));
    $('#topics').innerHTML = D.topics.map(function (t) {
      return '<div><b>' + esc(t.name) + '</b>' + bar(t.n / max) + '<span class="num">' + t.n + '</span><span class="muted words">' + t.words.slice(0, 7).join(', ').replace(/\banc\b/g, 'noise cancelling') + '</span></div>';
    }).join('');
    var head = '<thead><tr><th scope="col"><span class="sr-only">Headphone</span></th>' + D.topics.map(function (t) { return '<th scope="col">' + esc(t.name) + '</th>'; }).join('') + '</tr></thead>';
    $('#heat').innerHTML = head + '<tbody>' + D.models.map(function (m) {
      return '<tr><th scope="row">' + esc(m.short) + '</th>' + m.score.map(function (v, t) {
        var c = v >= 0 ? '--accent' : '--accent-2';
        return '<td><button type="button" aria-pressed="false" data-cell="' + m.id + ',' + t + '" style="background:color-mix(in srgb, var(' + c + ') ' + Math.round(Math.min(1, Math.abs(v)) * 52) + '%, var(--surface))">' + (v >= .05 ? '+' : v <= -.05 ? '−' : '') + Math.abs(v).toFixed(1) + '</button></td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody>';
  }
  function cell(id, t) {
    var m = by[id], list = m.notes.filter(function (n) { return n[1] === t; });
    document.querySelectorAll('[data-cell]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.cell === id + ',' + t); });
    $('#quotes').innerHTML = '<h3>' + esc(m.short) + ': ' + esc(D.topics[t].name.toLowerCase()) + '</h3>' + (list.length ? quotes(list) : '<p class="muted">No review note is mainly about this, so the score is mostly the average for all pairs.</p>');
  }
  function tough() {
    var hinge = ['Folds', 'Folds, hinge praised or metal', 'Never folds in'], bat = { '0': '–', '1': 'By repair', '2': 'Yourself' }, pads = { '0': '–', '0.5': 'By repair or vendor', '1': 'Yourself' };
    $('#tough').innerHTML = '<thead><tr><th scope="col">Pair</th><th scope="col">Hinge</th><th scope="col" class="opt">Swap the battery</th><th scope="col" class="opt">Swap the pads</th><th scope="col">Toughness out of 10</th></tr></thead><tbody>' + D.models.slice().sort(function (a, b) { return b.toughness - a.toughness; }).map(function (m) {
      var t = m.tough; return '<tr><th scope="row" style="color:var(--ink);font-size:14px">' + esc(m.short) + '</th><td>' + hinge[t.hinge] + '</td><td class="opt">' + bat[t.battery] + '</td><td class="opt">' + pads[t.pads] + '</td><td><span style="display:grid;grid-template-columns:1fr 30px;gap:10px;align-items:center">' + bar(m.toughness / 10) + '<b class="num">' + m.toughness.toFixed(1) + '</b></span></td></tr>';
    }).join('') + '</tbody>';
  }

  // ---------- Weighted ranking ----------
  var CRIT = [['tough', 'Toughness', 5], ['comfort', 'Comfort', 4], ['plug', 'Plain aux socket', 3], ['price', 'Low price', 3], ['sound', 'Sound', 3], ['look', 'Look', 3], ['battery', 'Extra battery', 2], ['anc', 'Noise cancelling', 0]];
  function unit(x) { return Math.max(0, Math.min(1, x)); }
  function parts(m) {
    var s = m.score; return { tough: unit(m.toughness / 8), comfort: (s[0] + 1) / 2, plug: m.aux === 'jack' ? 1 : .5, price: unit(1 - Math.log(m.low / 60) / Math.log(10)), sound: (s[3] + 1) / 2, look: (s[2] + 1) / 2, battery: unit(Math.log(m.hours / 25) / Math.log(4)), anc: (s[7] + 1) / 2 };
  }
  function rank(w) {
    var sum = 0; Object.keys(w).forEach(function (k) { sum += w[k]; });
    return D.models.filter(ok).map(function (m) { var v = m.parts || (m.parts = parts(m)), t = 0; Object.keys(w).forEach(function (k) { t += w[k] * v[k]; }); return { m: m, t: sum ? 100 * t / sum : 0 }; }).sort(function (a, b) { return b.t - a.t; });
  }
  function weigh() {
    var w = {}; CRIT.forEach(function (c) { var i = $('#w-' + c[0]); w[c[0]] = +i.value; i.nextElementSibling.textContent = i.value; });
    $('#rank').innerHTML = rank(w).slice(0, 8).map(function (r) { return '<li>' + pic(r.m) + '<b>' + esc(r.m.short) + '</b>' + bar(r.t / 100) + '<span class="num">' + Math.round(r.t) + '</span></li>'; }).join('');
  }
  function shuffle() {   // How often does each pair win when the weights are random? Seeded, so everyone sees the same answer.
    var a = 2027, win = {}, N = 2000;
    function rnd() { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    for (var i = 0; i < N; i++) { var w = {}; CRIT.forEach(function (c) { if (c[0] !== 'anc') w[c[0]] = rnd(); }); var id = rank(w)[0].m.id; win[id] = (win[id] || 0) + 1; }
    $('#wins').innerHTML = Object.keys(win).sort(function (x, y) { return win[y] - win[x]; }).filter(function (k) { return win[k] / N >= .01; }).map(function (k) { return '<li>' + pic(by[k]) + '<b>' + esc(by[k].short) + '</b>' + bar(win[k] / N) + '<span class="num">' + Math.round(100 * win[k] / N) + '%</span></li>'; }).join('');
  }

  // ---------- Details card ----------
  function open(id) {
    var m = by[id], dlg = $('#card'), row = function (k, v) { return '<dt>' + k + '</dt><dd>' + v + '</dd>'; };
    dlg.innerHTML = '<div class="top">' + pic(m, true) + '<div><h2 id="card-h">' + esc(m.name) + '</h2><dl>' +
      row('Price', '$' + m.list + ' list, $' + m.low + ' lowest seen') + row('Battery', (m.tested ? m.tested + ' hours tested, ' : '') + m.rated + ' hours rated' + (m.off ? ', ' + m.off + ' with noise cancelling off' : '')) +
      row('Aux', esc(m.auxnote)) + row('Weight', m.weight + ' g') + row('Water', m.water || 'No rating') + row('Toughness', m.toughness.toFixed(1) + ' out of 10') + '</dl>' + (why(m) ? '<p class="fine" style="margin:12px 0 0">' + why(m) + '.</p>' : '') +
      '</div></div><div class="foot"><div class="quotes" tabindex="0" aria-label="Review notes">' + quotes(m.notes) + '</div><p class="fine" style="margin-top:12px">Read the reviews: ' + Object.keys(m.src).map(function (o) { return '<a href="' + esc(m.src[o]) + '">' + esc(o) + '</a>'; }).join(', ') + '</p><div class="actions"><button type="button" class="btn" data-use="' + id + '">Find pairs that feel like this</button><button type="button" class="btn ghost" data-close>Close</button></div></div>';
    dlg.showModal();
  }
  function use(id) { ref = id; feel(); }

  function start(data) {
    D = data; D.models.forEach(function (m) { by[m.id] = m; });
    document.body.insertAdjacentHTML('beforeend', Headphones.defs());
    $('#ref').innerHTML = D.models.map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + '</option>'; }).join('');
    $('#weights').innerHTML = CRIT.map(function (c) { return '<label>' + c[1] + '<input type="range" id="w-' + c[0] + '" min="0" max="5" step="1" value="' + c[2] + '"><span class="num">' + c[2] + '</span></label>'; }).join('');
    $('#sources').innerHTML = D.models.map(function (m) { return '<li><b>' + esc(m.short) + ':</b> ' + Object.keys(m.src).map(function (o) { return '<a href="' + esc(m.src[o]) + '">' + esc(o) + '</a>'; }).join(', ') + '</li>'; }).join('');
    document.querySelectorAll('[data-pick]').forEach(function (e) { e.innerHTML = pic(by[e.dataset.pick], true); });
    lineup(); battery(); feel(); topics(); cell('major5', 0); tough(); weigh(); shuffle();
    document.querySelectorAll('[data-shade-set]').forEach(function (b) {
      b.addEventListener('click', function () {
        shade = b.dataset.shadeSet; document.documentElement.dataset.shade = shade;
        document.querySelectorAll('[data-shade-set]').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.shadeSet === shade); });
        document.querySelectorAll('[data-pic]').forEach(function (e) { var s = e.firstChild, l = s.getAttribute('aria-label'); e.innerHTML = Headphones.draw(by[e.dataset.pic], shade, l); });
        map();
      });
    });
    $('#ref').addEventListener('change', function () { use(this.value); });
    ['mix', 'only'].forEach(function (i) { $('#' + i).addEventListener('input', feel); });
    $('#weights').addEventListener('input', weigh);
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-open],[data-ref],[data-cell],[data-use],[data-close]'), c = $('#card');
      if (e.target === c) return c.close();
      if (!t) return;
      if (t.dataset.open) open(t.dataset.open);
      else if (t.dataset.ref) use(t.dataset.ref);
      else if (t.dataset.cell) { var p = t.dataset.cell.split(','); cell(p[0], +p[1]); }
      else if (t.dataset.use) { c.close(); use(t.dataset.use); $('#feel').scrollIntoView(); }
      else c.close();
    });
    $('#map').addEventListener('keydown', function (e) { var g = e.target.closest('[data-ref]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); use(g.dataset.ref); var n = $('#map [data-ref="' + ref + '"]'); if (n) n.focus(); } });
  }
  fetch('data.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(start)
    .catch(function () { $('#load-error').hidden = false; });
})();
