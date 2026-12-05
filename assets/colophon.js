/* Colophon: preview any day's theme and show the palettes around it. */
(function () {
  'use strict';
  var input = document.getElementById('day'), readout = document.getElementById('readout');
  var strips = [document.getElementById('strip'), document.getElementById('strip-nba'), document.getElementById('strip-letterboxd')].filter(Boolean);
  var ROLES = [['paper', 'Background'], ['surface', 'Surface'], ['ink', 'Text'], ['muted', 'Muted text'], ['accent', 'Accent'], ['accent-2', 'Art accent']];
  var today = Theme.today();

  function shift(dateStr, days) {
    var p = dateStr.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + days)).toISOString().slice(0, 10);
  }
  function nice(dateStr, opts) { return new Date(dateStr + 'T12:00:00').toLocaleDateString(undefined, opts); }

  function show(dateStr) {
    var t = Theme.applyPage(dateStr);
    input.value = dateStr;
    readout.textContent = '';
    var head = document.createElement('p');
    head.innerHTML = '<strong></strong>';
    head.firstChild.textContent = nice(dateStr, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) +
      (dateStr === today ? ' (today)' : '');
    head.appendChild(document.createTextNode(' · base hue ' + t.hue + '°, headline width ' + t.fonts.wdth + ', weight ' + t.fonts.wght + ', ' + t.mode + ' mode'));
    readout.appendChild(head);
    var list = document.createElement('ul'); list.className = 'chips';
    ROLES.forEach(function (r) {
      var li = document.createElement('li'), sw = document.createElement('i');
      sw.style.background = t.palette[r[0]];
      li.appendChild(sw);
      li.appendChild(document.createTextNode(r[1] + ' ' + t.palette[r[0]]));
      list.appendChild(li);
    });
    readout.appendChild(list);
    var c = t.contrast, p = document.createElement('p'); p.className = 'muted';
    p.textContent = 'Contrast: text ' + c.inkOnPaper.toFixed(1) + ':1, muted ' + c.mutedOnPaper.toFixed(1) +
      ':1, accent ' + c.accentOnPaper.toFixed(1) + ':1, button label ' + c.onAccent.toFixed(1) + ':1.';
    readout.appendChild(p);
    strips.forEach(function (s) { drawStrip(s, dateStr, t.mode); });
  }

  function drawStrip(el, start, mode) {
    el.textContent = '';
    for (var i = 0; i < 14; i++) {
      var d = shift(start, i), t = Theme.generate(el.getAttribute('data-spec'), d, mode);
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'day' + (i === 0 ? ' is-current' : '');
      b.style.background = t.palette.paper; b.style.color = t.palette.ink; b.style.fontFamily = t.fonts.display;
      b.setAttribute('aria-label', 'Preview ' + nice(d, { month: 'long', day: 'numeric' }));
      b.innerHTML = '<span class="d"></span><span class="bars"><i></i><i></i><i></i></span>';
      b.querySelector('.d').textContent = (i === 0 || d.slice(8) === '01') ? nice(d, { month: 'short', day: 'numeric' }) : String(+d.slice(8));
      var bars = b.querySelectorAll('.bars i');
      bars[0].style.background = t.palette.ink; bars[1].style.background = t.palette.accent; bars[2].style.background = t.palette['accent-2'];
      b.addEventListener('click', show.bind(null, d));
      el.appendChild(b);
    }
  }

  input.addEventListener('change', function () { if (input.value) show(input.value); });
  document.getElementById('prev').addEventListener('click', function () { show(shift(input.value, -1)); });
  document.getElementById('next').addEventListener('click', function () { show(shift(input.value, 1)); });
  document.getElementById('reset').addEventListener('click', function () { show(today); });
  show(Theme.current.date);
})();
