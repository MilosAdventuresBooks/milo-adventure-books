// Click a preview page to see it bigger. Arrow keys or the side buttons step through the
// pages of the same book; Esc, the close button or a click outside closes it.
(function () {
  var box, img, cap, list = [], at = 0;
  function build() {
    box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = '<button class="lb-close" aria-label="Close">&times;</button>' +
      '<button class="lb-prev" aria-label="Previous page">&#8249;</button>' +
      '<figure><img alt=""><figcaption></figcaption></figure>' +
      '<button class="lb-next" aria-label="Next page">&#8250;</button>';
    document.body.appendChild(box);
    img = box.querySelector('img'); cap = box.querySelector('figcaption');
    box.addEventListener('click', function (e) {
      if (e.target.closest('.lb-prev')) return step(-1);
      if (e.target.closest('.lb-next')) return step(1);
      if (e.target === box || e.target.closest('.lb-close')) close();
    });
  }
  function show() {
    var a = list[at];
    img.src = a.getAttribute('href');
    img.alt = a.querySelector('img').alt;
    cap.textContent = a.dataset.caption || '';
    box.querySelector('.lb-prev').hidden = box.querySelector('.lb-next').hidden = list.length < 2;
  }
  function step(d) { at = (at + d + list.length) % list.length; show(); }
  function close() { box.classList.remove('open'); document.body.classList.remove('lb-open'); img.src = ''; }
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a.zoom');
    if (!a) return;
    e.preventDefault();
    if (!box) build();
    var strip = a.closest('.marquee, .strip');
    list = Array.prototype.filter.call(strip.querySelectorAll('a.zoom'), function (x) { return !x.closest('[aria-hidden]'); });
    var key = a.getAttribute('href');
    at = Math.max(0, list.findIndex(function (x) { return x.getAttribute('href') === key; }));
    show();
    box.classList.add('open'); document.body.classList.add('lb-open');
    box.querySelector('.lb-close').focus();
  });
  document.addEventListener('keydown', function (e) {
    if (!box || !box.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
})();

// Scrolling strips: they drift by themselves; the arrow buttons (or a swipe) move them by hand.
// Without JavaScript the CSS animation still runs.
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SPEED = 38; // px per second
  Array.prototype.forEach.call(document.querySelectorAll('.marquee'), function (mq) {
    var track = mq.querySelector('.track');
    var wrap = document.createElement('div');
    wrap.className = 'mq-wrap';
    mq.parentNode.insertBefore(wrap, mq);
    wrap.appendChild(mq);
    mq.classList.add('js-scroll');
    ['prev', 'next'].forEach(function (dir) {
      var b = document.createElement('button');
      b.className = 'mq-' + dir;
      b.type = 'button';
      b.setAttribute('aria-label', dir === 'prev' ? 'Previous pages' : 'Next pages');
      b.innerHTML = dir === 'prev' ? '&#8249;' : '&#8250;';
      b.addEventListener('click', function () { nudge(dir === 'prev' ? -1 : 1); });
      wrap.appendChild(b);
    });
    var pos = 0, last = 0, hold = 0, hover = false, fills = 0;
    function half() { return track.scrollWidth / 2; }
    // A short strip on a wide screen runs out before it loops: copy the pages again (both
    // halves, so each half still holds whole sets) until a half is wider than the screen.
    function fill() {
      Array.prototype.slice.call(track.children).forEach(function (f) {
        var c = f.cloneNode(true);
        c.setAttribute('aria-hidden', 'true');
        Array.prototype.forEach.call(c.querySelectorAll('a'), function (a) { a.tabIndex = -1; });
        Array.prototype.forEach.call(c.querySelectorAll('img'), function (i) { i.alt = ''; });
        track.appendChild(c);
      });
      fills++;
    }
    // widths are only real once the first set of pages has loaded
    function loaded() {
      return Array.prototype.every.call(track.querySelectorAll('figure:not([aria-hidden]) img'),
        function (i) { return i.complete && i.naturalWidth > 0; });
    }
    function stepSize() { var f = track.querySelector('figure'); return f ? f.getBoundingClientRect().width + 18 : 300; }
    function nudge(d) {
      hold = performance.now() + 3500;
      var h = half(), x = mq.scrollLeft;
      if (d < 0 && x - stepSize() < 0) { x += h; mq.scrollLeft = x; }
      mq.scrollTo({ left: x + d * stepSize(), behavior: 'smooth' });
    }
    wrap.addEventListener('mouseenter', function () { hover = true; });
    wrap.addEventListener('mouseleave', function () { hover = false; });
    mq.addEventListener('touchstart', function () { hold = performance.now() + 60000; }, { passive: true });
    mq.addEventListener('touchend', function () { hold = performance.now() + 3000; }, { passive: true });
    function frame(t) {
      var dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
      var h = half();
      if (fills < 3 && h > 0 && h < mq.clientWidth + stepSize() && loaded()) { fill(); h = half(); }
      if (Math.abs(mq.scrollLeft - pos) > 2) pos = mq.scrollLeft; // moved by hand
      var paused = reduce || hover || t < hold || document.body.classList.contains('lb-open');
      if (!paused) pos += SPEED * dt;
      if (h > 0 && pos >= h) pos -= h;
      if (!paused || Math.abs(mq.scrollLeft - pos) > 0.5 && t >= hold) mq.scrollLeft = pos;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
})();

// Back to top: a round button in the bottom right corner, shown once the jump-to-age buttons
// at the top of the page have scrolled out of sight (under the sticky tabs counts as out of sight).
(function () {
  var bar = document.querySelector('.age-jump');
  if (!bar || !('IntersectionObserver' in window)) return;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'to-top';
  btn.setAttribute('aria-label', 'Back to the top');
  btn.innerHTML = '&#8593;';
  btn.tabIndex = -1;
  document.body.appendChild(btn);
  btn.addEventListener('click', function () {
    window.scrollTo({ top: 0 });
    var first = bar.querySelector('a');
    if (first) first.focus({ preventScroll: true });
  });
  var tabs = document.querySelector('nav.tabs');
  var top = tabs ? tabs.offsetHeight : 0;
  new IntersectionObserver(function (entries) {
    var e = entries[0];
    var gone = !e.isIntersecting && e.boundingClientRect.top < top;
    btn.classList.toggle('show', gone);
    btn.tabIndex = gone ? 0 : -1;
  }, { rootMargin: '-' + top + 'px 0px 0px 0px' }).observe(bar);
})();

// Book video pages: a spot shows its picture until pressed, then loads YouTube's privacy-enhanced player
// (youtube-nocookie.com, rel=0: suggestions only from the channel). Nothing loads from YouTube before that.
(function () {
  document.querySelectorAll('button.yt[data-yt]').forEach(function (b) {
    b.addEventListener('click', function () {
      var f = document.createElement('iframe');
      f.className = 'yt';
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(b.dataset.yt) + '?autoplay=1&rel=0&playsinline=1';
      f.title = b.getAttribute('aria-label') || 'Video';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      b.replaceWith(f);
      f.focus();
    });
  });
})();
