/* Opens an About photo large, with arrow keys, buttons and Escape. Without JavaScript the links open the file. */
(function () {
  'use strict';
  var links = Array.prototype.slice.call(document.querySelectorAll('.photos a')), at = 0;
  if (!links.length || !window.HTMLDialogElement) return;
  var box = document.createElement('dialog');
  box.className = 'viewer';
  box.setAttribute('aria-label', 'Photo viewer');
  box.innerHTML = '<img alt=""><div><button class="btn ghost" type="button" aria-label="Previous photo">←</button>' +
    '<p data-square="off" aria-live="polite"></p><button class="btn ghost" type="button" aria-label="Next photo">→</button>' +
    '<button class="btn" type="button">Close</button></div>';
  document.body.appendChild(box);
  var img = box.querySelector('img'), text = box.querySelector('p'), buttons = box.querySelectorAll('button');
  function show(i) {
    at = (i + links.length) % links.length;
    img.src = links[at].href;
    // Small originals are only doubled, so they don't turn to mush.
    img.style.maxWidth = 2 * links[at].querySelector('img').getAttribute('width') + 'px';
    img.alt = links[at].querySelector('img').alt;
    text.textContent = links[at].parentNode.querySelector('figcaption').textContent;
  }
  links.forEach(function (a, i) {
    a.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault(); show(i); box.showModal();
    });
  });
  buttons[0].addEventListener('click', function () { show(at - 1); });
  buttons[1].addEventListener('click', function () { show(at + 1); });
  buttons[2].addEventListener('click', function () { box.close(); });
  img.addEventListener('click', function () { box.close(); });
  box.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
  box.addEventListener('close', function () { links[at].focus(); });
})();
