/*
  Main page: the photo carousel, its photo viewer, and the timeline tabs.

  Photos ride a belt around the greeting. The belt is a rounded box (a superellipse). Tiles are square and never
  turn, so spacing along the path is measured as max(|dx|, |dy|) instead of ordinary length: one tile of that is
  enough for two squares to sit side by side on a straight or a diagonal, and corners overlap only slightly.
  About 20 photos ride at once. Every few seconds one of them fades into the next photo waiting its turn, so the
  page can hold any number without shrinking them, and a photo is only downloaded when its turn comes.

  Hovering a photo stops the belt, dragging spins it, and clicking opens the photo large. Scrolling scrolls the page.
*/
(function () {
  'use strict';
  function el(tag, cls, html) { var e = document.createElement(tag); e.className = cls || ''; if (html) e.innerHTML = html; return e; }

  // ---------- Timeline tabs ----------
  (function () {
    var box = document.querySelector('.timelines'), panels = Array.prototype.slice.call(box.querySelectorAll('.panel'));
    var tabs = el('div', 'tabs'), wrap = el('div', 'panels');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Timelines');
    var buttons = panels.map(function (p, i) {
      var b = el('button'), name = p.querySelector('h2').textContent;
      b.type = 'button'; b.textContent = name; b.id = 'tab-' + i; p.id = 'panel-' + i;
      b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', p.id);
      p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', b.id);
      b.addEventListener('click', function () { pick(i); });
      tabs.appendChild(b); wrap.appendChild(p);
      return b;
    });
    function pick(k) {
      panels.forEach(function (p, i) { p.classList.toggle('on', i === k); });
      buttons.forEach(function (b, i) { b.setAttribute('aria-selected', i === k); b.tabIndex = i === k ? 0 : -1; });
    }
    tabs.addEventListener('keydown', function (e) {
      var step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, n = buttons.length;
      if (!step) return;
      var k = (buttons.indexOf(document.activeElement) + step + n) % n;
      pick(k); buttons[k].focus();
    });
    box.appendChild(tabs); box.appendChild(wrap); pick(0);
  })();

  // ---------- Photos ----------
  var stage = document.querySelector('.carousel'), loop = stage.querySelector('.loop'), story = stage.querySelector('.story');
  var photos = Array.prototype.map.call(loop.querySelectorAll('a'), function (a) {
    var img = a.querySelector('img');
    a.draggable = img.draggable = false;
    return { a: a, img: img, text: a.getAttribute('data-caption') || '' };   // captions are optional
  });
  if (!photos.length || !window.HTMLDialogElement) { document.documentElement.classList.remove('belt'); return; }
  var pause = el('button', 'motion-toggle');
  pause.type = 'button';
  story.appendChild(pause);

  // Largest text that fits the space inside the loop.
  function fit() {
    for (var f = Math.max(14, Math.min(21, story.clientWidth / 34)); f >= 11; f -= 0.5) {
      story.style.fontSize = f + 'px';
      if (window.Square) window.Square.run();
      if (story.scrollHeight <= story.clientHeight + 1) break;
    }
  }

  // ---------- The path ----------
  var N = 0, belt = [], leaving = [], waiting = photos.slice(), STEPS = 720, xs = [], ys = [], len = [], total = 1, tile = 100;
  function trace(a, b) {
    var x0, y0, sum = 0;
    for (var i = 0; i <= STEPS; i++) {
      var t = i / STEPS * 2 * Math.PI - Math.PI / 2, c = Math.cos(t), s = Math.sin(t);
      var x = a * Math.sign(c) * Math.pow(Math.abs(c), 0.55), y = b * Math.sign(s) * Math.pow(Math.abs(s), 0.55);
      if (i) sum += Math.max(Math.abs(x - x0), Math.abs(y - y0));
      xs[i] = x0 = x; ys[i] = y0 = y; len[i] = sum;
    }
    return sum;
  }
  // Puts n photos on the belt, in the order of the page; the others wait.
  function fill(n) {
    if (n === N) return;
    photos.forEach(function (p) { p.a.classList.remove('on', 'faint'); });
    belt = photos.slice(0, n); waiting = photos.slice(n); leaving = []; N = n;
    belt.forEach(function (p) { p.img.loading = 'eager'; p.a.classList.add('on'); });
  }
  function layout() {
    var w = stage.clientWidth, h = stage.clientHeight, gap = Math.max(5, w / 130), edge = gap + 4;
    if (!w || !h) return;
    fill(Math.min(photos.length, w > 760 ? 20 : 22));
    for (var k = 0; k < 12; k++) {
      total = trace((w - tile) / 2 - edge, (h - tile) / 2 - edge);
      tile = Math.max(36, Math.min(total / N - gap, h * 0.24, w * 0.24));
    }
    total = trace((w - tile) / 2 - edge, (h - tile) / 2 - edge);
    stage.style.setProperty('--tile', tile + 'px');
    stage.style.setProperty('--in-x', tile + edge * 2 + w * 0.02 + 'px');
    stage.style.setProperty('--in-y', tile + edge * 2 + 4 + 'px');
    place(); fit();
    stage.classList.add('ready');
  }
  var shift = 0, clock = 0;
  function place() {
    var w = stage.clientWidth / 2 - tile / 2, h = stage.clientHeight / 2 - tile / 2, i;
    function put(p, n) {
      var d = ((n / N * total + shift) % total + total) % total, lo = 0, hi = STEPS;
      while (hi - lo > 1) { i = (lo + hi) >> 1; if (len[i] > d) hi = i; else lo = i; }
      var f = (d - len[lo]) / ((len[hi] - len[lo]) || 1);
      var x = xs[lo] + (xs[hi] - xs[lo]) * f, y = ys[lo] + (ys[hi] - ys[lo]) * f;
      // A slow swell in and out keeps the outline a little blobby.
      var swell = 1 - 0.012 * (1 + Math.sin(d / total * 6 * Math.PI + clock * 0.6));
      p.a.style.transform = 'translate3d(' + (w + x * swell) + 'px,' + (h + y * swell) + 'px,0)';
    }
    belt.forEach(put);
    leaving.forEach(function (l) { put(l.p, l.n); });
  }

  // ---------- Motion ----------
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches, held = false, seen = true, speed = 0, push = 0, last = 0;
  function label() { pause.textContent = still ? 'Play' : 'Pause'; pause.setAttribute('aria-label', still ? 'Play the photo carousel' : 'Pause the photo carousel'); }
  pause.addEventListener('click', function () { still = !still; label(); });
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    speed += ((still || held || box.open ? 0 : tile * 0.22) - speed) * Math.min(1, dt * 6);
    push *= Math.exp(-dt * 2.5);
    if (Math.abs(push) < 1) push = 0;
    if (seen && (speed > 0.2 || push)) { shift += (speed + push) * dt; if (!still) clock += dt; place(); }
    requestAnimationFrame(frame);
  }
  var turn = 0, busy = false;
  function swap() {
    if (still || held || !seen || box.open || drag || busy || !waiting.length || document.hidden) return;
    var n = turn = (turn + 7) % N, next = waiting.shift();   // steps of 7 spread the changes around the belt
    busy = true;
    next.img.loading = 'eager';
    next.img.decode().then(function () {
      var old = belt[n];
      if (!old || belt.indexOf(next) > -1) return;   // the belt was refilled meanwhile
      belt[n] = next; leaving.push({ p: old, n: n }); waiting.push(old);
      next.a.classList.add('on', 'faint');
      place();
      next.a.offsetWidth;   // start the fade from invisible
      next.a.classList.remove('faint'); old.a.classList.add('faint');
      setTimeout(function () {
        leaving = leaving.filter(function (l) { return l.p !== old; });
        if (belt.indexOf(old) < 0) old.a.classList.remove('on', 'faint');
      }, 900);
    }, function () { waiting.push(next); }).then(function () { busy = false; });
  }
  setInterval(swap, 2400);
  if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; }).observe(stage);
  loop.addEventListener('pointerover', function (e) { if (e.pointerType === 'mouse' && e.target.closest('a')) held = true; });
  loop.addEventListener('pointerout', function (e) { if (!e.relatedTarget || !loop.contains(e.relatedTarget) || !e.relatedTarget.closest('a')) held = false; });
  loop.addEventListener('focusin', function (e) { if (e.target.matches(':focus-visible')) held = true; });
  loop.addEventListener('focusout', function () { held = false; });
  // Dragging pulls the belt along with the finger, in whichever direction the loop runs at that spot.
  var drag = null, dragged = false;
  loop.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, far: 0 }; dragged = false; });
  addEventListener('pointermove', function (e) {
    if (!drag) return;
    var r = stage.getBoundingClientRect(), cx = e.clientX - r.left - r.width / 2, cy = e.clientY - r.top - r.height / 2;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    var move = Math.abs(cx) / r.width > Math.abs(cy) / r.height ? dy * Math.sign(cx) : -dx * Math.sign(cy);
    drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy);
    if (drag.far > 8) { dragged = true; shift += move; push = move * 25; place(); }
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { addEventListener(n, function () { drag = null; }); });

  // ---------- Photo viewer ----------
  var box = el('dialog', 'viewer', '<img alt=""><div><button class="btn ghost" type="button" aria-label="Previous photo">←</button>' +
    '<p data-square="off" aria-live="polite"></p><button class="btn ghost" type="button" aria-label="Next photo">→</button>' +
    '<button class="btn" type="button">Close</button></div>');
  box.setAttribute('aria-label', 'Photo viewer');
  document.body.appendChild(box);
  var big = box.querySelector('img'), text = box.querySelector('p'), buttons = box.querySelectorAll('button'), open = 0;
  function look(i) {
    var p = photos[open = (i + photos.length) % photos.length];
    big.src = p.a.href; big.alt = p.img.alt; text.textContent = p.text;
  }
  photos.forEach(function (p, i) {
    p.a.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (!dragged) { look(i); box.showModal(); }
    });
  });
  // Small originals are only doubled in size.
  big.addEventListener('load', function () { big.style.maxWidth = /-1600\./.test(photos[open].a.href) ? '' : 2 * big.naturalWidth + 'px'; });
  buttons[0].addEventListener('click', function () { look(open - 1); });
  buttons[1].addEventListener('click', function () { look(open + 1); });
  buttons[2].addEventListener('click', function () { box.close(); });
  big.addEventListener('click', function () { box.close(); });
  box.addEventListener('close', function () { held = false; });
  box.addEventListener('keydown', function (e) {
    var step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (step) look(open + step);
  });

  // ---------- Start ----------
  label(); layout();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  addEventListener('themechange', fit);
  if (window.ResizeObserver) new ResizeObserver(layout).observe(stage); else addEventListener('resize', layout);
  requestAnimationFrame(frame);
})();
