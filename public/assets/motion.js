/* Geek Protocol lightweight motion helper.
   Self-hosted, zero-dependency, CSP-safe (external 'self' script, no inline code).
   Progressive enhancement: content is only ever hidden when <html> carries
   .gp-motion, which this script adds before first paint and only when the
   visitor has not asked for reduced motion. Without JS, on error, or with
   reduced motion, every element stays fully visible. */
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = null;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (e) { return; }
  if (!reduce || reduce.matches) return;
  root.classList.add('gp-motion');

  // Safety net: if setup never finishes, reveal everything.
  var failsafe = window.setTimeout(function () { root.classList.add('gp-motion-done'); }, 4000);

  var HERO = {
    'home-onboarding': ['.hero-copy > *', '.hero-visual'],
    'study': ['.study-intro > :not(.space-canvas, [aria-hidden="true"])'],
    'arcade-hub': ['.hub-intro > *', '.games-hero .hero-copy > *', '.games-hero .hub-board-scene']
  };
  var REVEAL = {
    'home-onboarding': ['.home-launchpad > a', '.gp-showcase', '.home-project-documents', '.home-first-steps', '.home-main > .welcome-panel', '.welcome-cards > a'],
    'study': ['.learning-progress', '.study-browse > .study-section-head'],
    'arcade-hub': ['.hub-ace-desk', '.hub-library-heading', '.game-section-head', '.game-card', '.games-beyond']
  };

  function pageKey() {
    var b = document.body;
    if (!b) return null;
    if (b.classList.contains('home-onboarding')) return 'home-onboarding';
    if (b.classList.contains('arcade-hub')) return 'arcade-hub';
    if (b.querySelector('.study-main')) return 'study';
    return null;
  }

  function pick(selectors) {
    var out = [];
    (selectors || []).forEach(function (sel) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) { if (out.indexOf(el) < 0) out.push(el); });
    });
    return out;
  }

  function hero(key) {
    pick(HERO[key]).forEach(function (el) { el.classList.add('gp-enter'); });
  }

  function reveal(key) {
    var items = pick(REVEAL[key]);
    if (!items.length) return;
    if (typeof IntersectionObserver !== 'function') {
      items.forEach(function (el) { el.classList.add('gp-reveal', 'gp-in'); });
      return;
    }
    var vh = window.innerHeight || root.clientHeight;
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('gp-in');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    items = items.filter(function (el) { var d = el.closest('details'); return !(d && !d.open) && !el.closest('[hidden]'); });
    items.forEach(function (el) {
      // Anything already on screen (or anchor-scrolled past) is never hidden.
      if (el.getBoundingClientRect().top < vh * 0.94) return;
      el.classList.add('gp-reveal');
      observer.observe(el);
    });
    // Keyboard users jumping to a hidden section see it at once.
    document.addEventListener('focusin', function (event) {
      var host = event.target && event.target.closest ? event.target.closest('.gp-reveal') : null;
      if (host) host.classList.add('gp-in');
    });
  }

  function studyTopics() {
    var host = document.querySelector('[data-topics]');
    if (!host || typeof MutationObserver !== 'function') return;
    function tag() {
      var cards = host.querySelectorAll('.study-topic');
      Array.prototype.forEach.call(cards, function (card) { card.classList.add('gp-stagger'); });
    }
    tag();
    new MutationObserver(tag).observe(host, { childList: true });
  }

  function start() {
    try {
      var key = pageKey();
      if (key && !reduce.matches) {
        hero(key);
        reveal(key);
        if (key === 'study') studyTopics();
      }
    } catch (e) {
      root.classList.add('gp-motion-done');
    } finally {
      window.clearTimeout(failsafe);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  // If the visitor turns on reduced motion later, drop all motion state.
  var onChange = function () { if (reduce.matches) root.classList.remove('gp-motion'); };
  if (reduce.addEventListener) reduce.addEventListener('change', onChange);
  else if (reduce.addListener) reduce.addListener(onChange);
})();

// Game pages (/games/<game>/) do not load site.js, so start the holiday theme here for the Christmas header chrome.
if (/^\/games\/[^/]+\//.test(location.pathname)) {
  import('/assets/holiday-theme.js').then(function (module) { module.initHolidayTheme(); }).catch(function () {});
}
