/*
  Squares off text blocks: no paragraph should end in a short leftover line.

  For each block of two or more lines, it finds the narrowest width that keeps the same number of
  lines, so the last line ends about as wide as the rest. If letting the block grow a little (12%)
  saves a whole line, it takes that instead. CSS text-wrap: balance does the first half, but browsers
  give up on it after a few lines, so site.css uses it only as the fallback and for text added later.

  All blocks are measured together (one layout per step), and everything reruns on resize.
*/
(function () {
  'use strict';
  var BLOCKS = '.masthead .lead, main p, main li, main figcaption, .notice, .changelog span';
  var SKIP = '.sr-only, .crumbs, .art-hint, .field-note, .status-pill, .drop, .netwrap, .results, .choose, .tiles, .embed-note, .employer-list, .try-status, [data-square="off"]';
  var STRETCH = 1.12, STEPS = 8;

  function blocks() {
    return Array.prototype.filter.call(document.querySelectorAll(BLOCKS), function (el) {
      if (el.closest(SKIP) || !el.offsetWidth) return false;
      if (el.querySelector('p, ul, ol, div, svg, input')) return false;   // only plain text
      var d = getComputedStyle(el).display;
      return d === 'block' || d === 'list-item';
    });
  }
  function run() {
    var set = blocks().map(function (el) { el.style.width = el.style.maxWidth = ''; return { el: el }; });
    // Natural size, and how far the block could grow before it leaves its section.
    set.forEach(function (b) {
      var r = b.el.getBoundingClientRect(), cs = getComputedStyle(b.el);
      var boxed = [b.el.parentNode, b.el.parentNode.parentNode].some(function (x) { return x.matches('.prose, .cards, .pair, .cards > div') && getComputedStyle(x).display === 'grid'; });
      var room = boxed || b.el.closest('.cards, .pair, .disclosure, .notice, .details, .work-list, .project-row, .steps, .pipeline, .passes, .ladder, .changelog, figure, .section-head')
        ? r.right : b.el.closest('.shell').getBoundingClientRect().right - parseFloat(getComputedStyle(b.el.closest('.shell')).paddingRight);
      b.w = r.width; b.h = r.height; b.line = parseFloat(cs.lineHeight) || 24;
      b.wide = Math.max(r.width, Math.min(r.width * STRETCH, room - r.left));
    });
    set = set.filter(function (b) { return b.h > b.line * 1.6; });
    function width(b, w) { b.el.style.maxWidth = 'none'; b.el.style.width = w + 'px'; }
    set.forEach(function (b) { width(b, b.wide); });
    set.forEach(function (b) {
      var h = b.el.getBoundingClientRect().height;
      if (h < b.h - b.line / 2) { b.h = h; b.w = b.wide; }
      b.lo = b.w / 2; b.hi = b.w;
    });
    for (var i = 0; i < STEPS; i++) {
      set.forEach(function (b) { b.mid = (b.lo + b.hi) / 2; width(b, b.mid); });
      set.forEach(function (b) { if (b.el.getBoundingClientRect().height > b.h + 2) b.lo = b.mid; else b.hi = b.mid; });
    }
    set.forEach(function (b) { width(b, Math.ceil(b.hi)); });
  }
  var last = 0, timer = 0;
  function start() {
    run(); last = innerWidth;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
    addEventListener('resize', function () {
      if (innerWidth === last) return;   // phones fire resize when the address bar hides
      last = innerWidth; clearTimeout(timer); timer = setTimeout(run, 120);
    });
    addEventListener('themechange', run);
    // Sections that start hidden have no size until something shows them.
    new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(run, 60); })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  }
  window.Square = { run: run };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
