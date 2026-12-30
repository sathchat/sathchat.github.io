/*
  The Instagram grid on the About page. Reads assets/instagram/feed.json and its pictures, which
  tools/fetch-instagram.mjs saves here daily, so visitors never load anything from Meta.
  The section stays hidden until there are posts. Click a picture for a viewer with its caption.
*/
(function () {
  'use strict';
  var section = document.getElementById('instagram');
  if (!section) return;
  var base = '../assets/instagram/', posts = [], at = 0;
  var grid = section.querySelector('.ig-grid'), view = section.querySelector('dialog');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function when(p) {
    return new Date(p.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  function alt(p) { return p.alt || 'Instagram post from ' + when(p); }
  function show(i) {
    at = (i + posts.length) % posts.length;
    var p = posts[at], img = view.querySelector('img');
    img.src = base + p.file; img.alt = alt(p);
    view.querySelector('.ig-date').textContent = when(p);
    view.querySelector('.ig-caption').textContent = p.caption;
    var a = view.querySelector('.ig-out');
    a.href = p.link;
    a.textContent = p.type === 'VIDEO' ? 'Watch on Instagram' : p.type === 'CAROUSEL_ALBUM' ? 'See the full set on Instagram' : 'See it on Instagram';
  }
  function tile(p, i) {
    var b = el('button', 'ig-tile'), img = el('img'), over = el('span', 'ig-over');
    b.type = 'button';
    img.src = base + p.file; img.alt = alt(p); img.loading = 'lazy';
    over.append(el('strong', '', when(p)), el('span', '', p.caption));
    over.setAttribute('aria-hidden', 'true');
    b.append(img, over);
    if (p.type !== 'IMAGE') b.append(el('span', 'ig-kind', p.type === 'VIDEO' ? 'Video' : 'Set'));
    b.addEventListener('click', function () { show(i); view.showModal(); });
    return b;
  }

  view.querySelector('.ig-prev').addEventListener('click', function () { show(at - 1); });
  view.querySelector('.ig-next').addEventListener('click', function () { show(at + 1); });
  view.querySelector('.ig-close').addEventListener('click', function () { view.close(); });
  view.addEventListener('click', function (e) { if (e.target === view) view.close(); });
  view.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
  view.addEventListener('close', function () { grid.children[at].focus(); });

  fetch(base + 'feed.json', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (feed) {
      if (!feed || !feed.posts.length) return;
      posts = feed.posts;
      posts.forEach(function (p, i) { grid.append(tile(p, i)); });
      section.hidden = false;
    })
    .catch(function () {});   // no feed: the section stays hidden
})();
