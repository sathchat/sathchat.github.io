/*
  About page: photos ride a belt around the text, and the whole page fits one screen.

  The page is written as an ordinary scrolling page (portrait, sections, photo rows), which is what shows
  without JavaScript. This script moves the photos onto the belt and shows one section ("chapter") at a time.

  The belt is a rounded box (a superellipse). Tiles are square and never turn, so spacing along the path is
  measured as max(|dx|, |dy|) instead of ordinary length: one tile of that is enough for two squares to sit
  side by side on a straight or a diagonal, and corners overlap only slightly. Tile size follows from path length / number of photos.

  Hovering a photo stops the belt, scrolling or dragging spins it, and clicking opens the photo large.
*/
(function () {
  'use strict';
  var root = document.documentElement, main = document.getElementById('main');
  var links = Array.prototype.slice.call(document.querySelectorAll('.portrait a, .photos a'));
  if (!links.length || !window.HTMLDialogElement) { root.classList.remove('belt'); return; }
  function el(tag, cls, html) { var e = document.createElement(tag); e.className = cls || ''; if (html) e.innerHTML = html; return e; }

  // ---------- Chapters ----------
  var hello = el('div', 'hello'), sections = Array.prototype.slice.call(main.querySelectorAll('section'));
  var photos = links.map(function (a) {
    return { a: a, img: a.querySelector('img'), text: a.parentNode.querySelector('figcaption').textContent, chapter: sections.indexOf(a.closest('section')) + 1 };
  });
  hello.appendChild(main.querySelector('h1'));
  hello.appendChild(main.querySelector('.lead'));
  var poem = main.querySelector('.poem');
  hello.appendChild(poem);
  var chapters = [hello].concat(sections);
  var names = chapters.map(function (c, i) { return i ? c.querySelector('h2').textContent : 'Hello'; });

  var stage = el('div', 'stage'), loop = el('div', 'loop'), story = el('div', 'story shell'), page = el('div', 'page');
  var steer = el('div', 'steer', '<button class="btn ghost" type="button" data-square="off"></button>' +
    '<button class="btn ghost" type="button"></button><button class="btn" type="button"></button>');
  var back = steer.children[0], pause = steer.children[1], next = steer.children[2];
  back.textContent = '←'; back.setAttribute('aria-label', 'Previous chapter');
  chapters.forEach(function (c) { page.appendChild(c); });
  photos.forEach(function (p) { p.img.loading = 'eager'; p.img.sizes = '220px'; p.a.draggable = p.img.draggable = false; loop.appendChild(p.a); });
  page.querySelectorAll('.photos').forEach(function (n) { n.remove(); });
  story.appendChild(page); story.appendChild(steer);
  stage.appendChild(loop); stage.appendChild(story);
  main.textContent = ''; main.appendChild(stage);

  var at = 0;
  function show(i) {
    at = (i + chapters.length) % chapters.length;
    chapters.forEach(function (c, k) { c.hidden = k !== at; });
    next.textContent = names[(at + 1) % names.length] + ' →';
    var any = photos.some(function (p) { return p.chapter === at; });
    photos.forEach(function (p) { p.a.classList.toggle('away', at > 0 && any && p.chapter !== at); });
    layout();
  }
  // Largest text that fits the space inside the loop. Very small screens scroll inside it as a last resort.
  function fit() {
    var top = Math.max(14, Math.min(21, story.clientWidth / 38));
    for (var f = top; f >= 13; f -= 0.5) {
      page.style.fontSize = f + 'px';
      if (window.Square) window.Square.run();
      if (page.scrollHeight <= page.clientHeight + 1) break;
    }
    page.scrollTop = 0;
  }
  back.addEventListener('click', function () { show(at - 1); });
  next.addEventListener('click', function () { show(at + 1); });

  // ---------- The path ----------
  var N = photos.length, STEPS = 720, xs = [], ys = [], len = [], total = 1, tile = 100;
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
  function layout() {
    var w = stage.clientWidth, h = stage.clientHeight, gap = Math.max(5, w / 130), edge = gap + 4;
    if (!w || !h) return;
    var most = chapters[at].querySelector('.hobbies') ? 0.12 : 0.24;   // the timeline needs the room, so photos shrink for it
    for (var k = 0; k < 12; k++) {
      total = trace((w - tile) / 2 - edge, (h - tile) / 2 - edge);
      tile = Math.max(36, Math.min(total / N - gap, h * most, w * most));
    }
    total = trace((w - tile) / 2 - edge, (h - tile) / 2 - edge);
    stage.style.setProperty('--tile', tile + 'px');
    stage.style.setProperty('--in-x', tile + edge * 2 + w * (most < 0.2 ? 0.035 : 0.02) + 'px');
    stage.style.setProperty('--in-y', tile + edge * 2 + 4 + 'px');
    place(); fit();
  }
  var shift = 0, clock = 0;
  function place() {
    var w = stage.clientWidth / 2 - tile / 2, h = stage.clientHeight / 2 - tile / 2, i;
    photos.forEach(function (p, n) {
      var d = ((n / N * total + shift) % total + total) % total, lo = 0, hi = STEPS;
      while (hi - lo > 1) { i = (lo + hi) >> 1; if (len[i] > d) hi = i; else lo = i; }
      var f = (d - len[lo]) / ((len[hi] - len[lo]) || 1);
      var x = xs[lo] + (xs[hi] - xs[lo]) * f, y = ys[lo] + (ys[hi] - ys[lo]) * f;
      // A slow swell in and out keeps the outline a little blobby.
      var swell = 1 - 0.012 * (1 + Math.sin(d / total * 6 * Math.PI + clock * 0.6));
      p.a.style.transform = 'translate3d(' + (w + x * swell) + 'px,' + (h + y * swell) + 'px,0)';
    });
  }

  // ---------- Motion ----------
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches, held = false, speed = 0, push = 0, last = 0;
  function label() { pause.textContent = still ? 'Play' : 'Pause'; pause.setAttribute('aria-label', still ? 'Play the photo belt' : 'Pause the photo belt'); }
  pause.addEventListener('click', function () { still = !still; label(); });
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    speed += ((still || held || box.open ? 0 : tile * 0.22) - speed) * Math.min(1, dt * 6);
    push *= Math.exp(-dt * 2.5);
    if (Math.abs(push) < 1) push = 0;
    if (speed > 0.2 || push) { shift += (speed + push) * dt; if (!still) clock += dt; place(); }
    requestAnimationFrame(frame);
  }
  loop.addEventListener('pointerover', function (e) { if (e.pointerType === 'mouse' && e.target.closest('a')) held = true; });
  loop.addEventListener('pointerout', function (e) { if (!e.relatedTarget || !loop.contains(e.relatedTarget) || !e.relatedTarget.closest('a')) held = false; });
  loop.addEventListener('focusin', function (e) { if (e.target.matches(':focus-visible')) held = true; });
  loop.addEventListener('focusout', function () { held = false; });
  stage.addEventListener('wheel', function (e) {
    if (e.ctrlKey || page.contains(e.target) && page.scrollHeight > page.clientHeight + 1) return;
    e.preventDefault();
    push = Math.max(-2400, Math.min(2400, push + (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 30 : 1.6)));
  }, { passive: false });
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
    var p = photos[open = (i + N) % N];
    big.src = p.a.href; big.alt = p.img.alt; text.textContent = p.text;
    big.style.maxWidth = 2 * p.img.getAttribute('width') + 'px';   // small originals are only doubled
  }
  photos.forEach(function (p, i) {
    p.a.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (!dragged) { look(i); box.showModal(); }
    });
  });
  buttons[0].addEventListener('click', function () { look(open - 1); });
  buttons[1].addEventListener('click', function () { look(open + 1); });
  buttons[2].addEventListener('click', function () { box.close(); });
  big.addEventListener('click', function () { box.close(); });
  box.addEventListener('close', function () { held = false; show(photos[open].chapter); });   // land on that photo's chapter
  addEventListener('keydown', function (e) {
    var step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
    if (box.open) look(open + step); else show(at + step);
  });

  // ---------- Poem of the day ----------
  // about/poems.json: { "start": "2026-12-30", "poems": [{ "title": "...", "lines": ["...", "", "..."] }, ...] }.
  // The first poem belongs to the start date and each day takes the next one, looping after the last. An empty string is
  // a stanza break. No file, no poem. Add ?theme-date=2027-01-15 to the URL to see another day's.
  function dayOf(date) { return Math.round(Date.parse(date + 'T00:00:00Z') / 864e5); }
  fetch(poem.getAttribute('data-src'), { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) {
    var n = (d.poems || []).length, days = dayOf(window.Theme.today()) - dayOf(d.start);
    if (!n || isNaN(days)) return;
    var today = d.poems[(days % n + n) % n];
    poem.appendChild(el('h2')).textContent = today.title;
    var verse = poem.appendChild(el('p'));
    verse.setAttribute('data-square', 'off');
    verse.textContent = today.lines.join('\n');
    poem.hidden = false;
    fit();
  }).catch(function () { /* the page is fine without it */ });

  // ---------- Start ----------
  label(); show(0);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  addEventListener('themechange', fit);
  if (window.ResizeObserver) new ResizeObserver(layout).observe(stage); else addEventListener('resize', layout);
  requestAnimationFrame(frame);
})();
