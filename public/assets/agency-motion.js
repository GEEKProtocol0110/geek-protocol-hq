/* Geek Protocol agency motion layer (self-hosted, CSP-safe: external 'self' scripts only).
   - Lenis smooth scroll: desktop fine-pointer only, never with reduced motion, never on /christmas/.
   - Swiper featured showcase: [data-gp-showcase] on the homepage.
   - Typed.js accent: [data-gp-typed] keeps its static HTML text as the fallback.
   Vendored libraries live in /assets/vendor/ (Lenis 1.3.32 MIT, Swiper 14.5.0 MIT, Typed.js 2.1.0 MIT). */
(function () {
  'use strict';
  var root = document.documentElement;
  function mq(q) { try { return window.matchMedia(q); } catch (e) { return { matches: false, addEventListener: null }; } }
  var reduce = mq('(prefers-reduced-motion: reduce)');
  var fine = mq('(pointer: fine)');

  /* ---------------- Lenis smooth scroll (desktop only) ---------------- */
  var lenis = null;
  function lenisAllowed() {
    return typeof window.Lenis === 'function' && fine.matches && !reduce.matches &&
      !/^\/christmas(\/|$)/.test(location.pathname);
  }
  function startLenis() {
    if (lenis || !lenisAllowed()) return;
    try {
      lenis = new window.Lenis({
        autoRaf: true,
        anchors: true,
        allowNestedScroll: true,
        lerp: 0.12,
        smoothWheel: true,
        syncTouch: false
      });
      root.classList.add('gp-lenis');
      if (document.hidden) lenis.stop();
    } catch (e) { lenis = null; }
  }
  function stopLenis() {
    if (!lenis) return;
    try { lenis.destroy(); } catch (e) {}
    lenis = null;
    root.classList.remove('gp-lenis');
  }
  function syncLenis() { if (lenisAllowed()) startLenis(); else stopLenis(); }
  document.addEventListener('visibilitychange', function () {
    if (!lenis) return;
    if (document.hidden) lenis.stop(); else lenis.start();
  });
  // Back/forward cache restore: resync.
  window.addEventListener('pageshow', function (e) { if (e.persisted && lenis) lenis.start(); });
  [reduce, fine].forEach(function (m) {
    if (m && m.addEventListener) m.addEventListener('change', syncLenis);
    else if (m && m.addListener) m.addListener(syncLenis);
  });

  /* ---------------- Swiper featured showcase ---------------- */
  function showcase() {
    var el = document.querySelector('[data-gp-showcase]');
    if (!el || typeof window.Swiper !== 'function') return;
    var section = el.closest('.gp-showcase') || el.parentNode;
    var prev = section.querySelector('[data-gp-showcase-prev]');
    var next = section.querySelector('[data-gp-showcase-next]');
    var pager = section.querySelector('[data-gp-showcase-pagination]');
    try {
      var swiper = new window.Swiper(el, {
        slidesPerView: 1.15,
        spaceBetween: 14,
        speed: reduce.matches ? 0 : 480,
        grabCursor: true,
        watchOverflow: true,
        keyboard: { enabled: true, onlyInViewport: true, pageUpDown: false },
        a11y: {
          enabled: true,
          prevSlideMessage: 'Previous featured card',
          nextSlideMessage: 'Next featured card',
          paginationBulletMessage: 'Go to featured card {{index}}',
          slideLabelMessage: '{{index}} of {{slidesLength}}'
        },
        navigation: prev && next ? { prevEl: prev, nextEl: next } : false,
        pagination: pager ? { el: pager, clickable: true } : false,
        breakpoints: {
          640: { slidesPerView: 2.1, spaceBetween: 16 },
          1024: { slidesPerView: 3, spaceBetween: 18 }
        }
      });
      section.classList.add('gp-showcase-ready');
      // Keep keyboard focus visible: when a slide link receives focus, bring it into view.
      el.addEventListener('focusin', function (event) {
        var slide = event.target.closest ? event.target.closest('.swiper-slide') : null;
        if (!slide) return;
        var index = Array.prototype.indexOf.call(slide.parentNode.children, slide);
        if (index >= 0 && !slide.classList.contains('swiper-slide-visible')) swiper.slideTo(index);
      });
      if (reduce.addEventListener) reduce.addEventListener('change', function () { swiper.params.speed = reduce.matches ? 0 : 480; });
    } catch (e) { /* Fallback: native horizontal scroll stays available. */ }
  }

  /* ---------------- Typed.js hero accent ---------------- */
  function typedAccent() {
    var el = document.querySelector('[data-gp-typed]');
    if (!el || typeof window.Typed !== 'function' || reduce.matches) return;
    var text = (el.textContent || '').trim();
    if (!text) return;
    try {
      var typed = new window.Typed(el, {
        strings: [text],
        typeSpeed: 55,
        startDelay: 350,
        showCursor: true,
        cursorChar: '▍',
        loop: false,
        autoInsertCss: false,
        contentType: 'text',
        onComplete: function (self) {
          // Typing finished: stop and hide the blinking cursor via a class (no inline styles, CSP clean).
          var cursor = (self && self.cursor) || (el.parentNode && el.parentNode.querySelector('.typed-cursor'));
          if (cursor) cursor.classList.add('is-typed-done');
        }
      });
      el.setAttribute('data-gp-typed-active', '');
      // Screen readers keep the full static phrase.
      var sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.textContent = text;
      el.parentNode.insertBefore(sr, el.nextSibling);
      el.setAttribute('aria-hidden', 'true');
      if (reduce.addEventListener) reduce.addEventListener('change', function () {
        if (reduce.matches) { try { typed.destroy(); } catch (e) {} el.textContent = text; el.removeAttribute('aria-hidden'); sr.remove(); }
      });
    } catch (e) { el.textContent = text; }
  }

  function start() {
    syncLenis();
    showcase();
    typedAccent();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
