/* Job Search page: fills the tiles and employer list from summary.json, and points the
   dashboard iframe at the Dash app with today's palette in the URL so the two match. */
(function () {
  var embed = document.querySelector('[data-embed]');

  function fmt(k, v) {
    if (v === null || v === undefined) return 'n/a';
    if (k === 'heard_back_pct') return v + '%';
    if (k === 'median_days_to_decision') return v + ' days';
    return String(v);
  }

  fetch('summary.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (s) {
    document.querySelectorAll('[data-k]').forEach(function (el) {
      var k = el.getAttribute('data-k');
      if (k in s) el.textContent = fmt(k, s[k]);
    });
    var wk = (s.as_of_week || '').split('-W');
    var asOf = document.querySelector('[data-as-of]');
    if (asOf && wk.length === 2) asOf.textContent = 'Data as of week ' + Number(wk[1]) + ', ' + wk[0] + '.';
    var list = document.querySelector('[data-employers]');
    if (list) list.textContent = s.employers.join(' · ');
    var n = document.querySelector('[data-employer-count]');
    if (n) n.textContent = s.employers.length;
  }).catch(function () { /* the tiles keep their built-in values */ });

  function dashSrc(base) {
    var t = window.Theme && Theme.current;
    if (!t) return base;
    var p = t.palette, q = new URLSearchParams({ mode: t.mode });
    ['paper', 'surface', 'ink', 'muted', 'line', 'accent'].forEach(function (k) { q.set(k, p[k].replace('#', '')); });
    q.set('accent2', p['accent-2'].replace('#', ''));
    return base.replace(/\/?$/, '/') + '?' + q.toString();
  }

  function load() {
    var base = embed && embed.getAttribute('data-dash-url');
    if (!base) return;
    var frame = embed.querySelector('iframe'), src = dashSrc(base);
    if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
    frame.hidden = false;
    embed.querySelector('[data-embed-note]').textContent = 'Loading the dashboard…';
    frame.addEventListener('load', function () { embed.classList.add('loaded'); }, { once: true });
    var wake = document.querySelector('[data-embed-wake]');
    wake.hidden = false;
    wake.querySelector('[data-embed-open]').href = src;
  }

  // The dashboard reports its full height (a number only), and the frame grows to fit, so the
  // page is the only thing that scrolls. Messages from anywhere but the dashboard are ignored.
  window.addEventListener('message', function (e) {
    var base = embed && embed.getAttribute('data-dash-url');
    if (!base || e.origin !== new URL(base).origin) return;
    var d = e.data;
    if (!d || d.type !== 'job-search-dash:height' || typeof d.height !== 'number') return;
    var h = Math.max(300, Math.min(20000, Math.round(d.height)));
    var frame = embed.querySelector('iframe');
    frame.style.height = h + 'px';
    frame.setAttribute('scrolling', 'no');
  });

  load();
  window.addEventListener('themechange', load);
})();
