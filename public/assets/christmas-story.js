// /christmas/ interactive storybook: Cover + 12 pages, with gated progression and a Page 12 keepsake.
// Without JS every spread stays visible and readable. Uses CSS classes and the hidden attribute only (no inline styles).
(() => {
  const book = document.querySelector('[data-book]');
  if (!book) return;
  const spreads = [...book.querySelectorAll('[data-spread]')];
  const controls = document.querySelector('[data-book-controls]');
  const hint = document.querySelector('[data-book-hint]');
  const indicator = document.querySelector('[data-book-indicator]');
  const prev = document.querySelector('[data-book-prev]');
  const next = document.querySelector('[data-book-next]');
  const dots = [...document.querySelectorAll('[data-book-dot]')];
  const keepsake = document.querySelector('[data-keepsake]');
  const burst = document.querySelector('[data-keepsake-burst]');
  const copyButton = document.querySelector('[data-keepsake-copy]');
  const copyStatus = document.querySelector('[data-keepsake-status]');
  const last = spreads.length - 1;
  const STORE_KEY = 'gp_geekmas_book_complete';
  const KEEPSAKE_NOTE = '🎄 Night Before Geekmas Keepsake ✦ I read ’Twas the Night Before Christmas — Geek Style, all the way to the morning star. All Hope. No Hype. geekprotocol.xyz/christmas/';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let maxReached = 0;
  let busy = false;

  const completed = () => { try { return Boolean(localStorage.getItem(STORE_KEY)); } catch { return false; } };
  const saveComplete = () => { try { if (!localStorage.getItem(STORE_KEY)) localStorage.setItem(STORE_KEY, '1'); } catch { /* private browsing: the keepsake still shows for this visit */ } };
  if (completed()) maxReached = last;

  const label = index => (index === 0 ? 'Cover' : 'Page ' + index + ' of ' + last);

  const render = (index, focus) => {
    spreads.forEach((spread, i) => {
      spread.hidden = i !== index;
      spread.classList.remove('turn-forward', 'turn-back');
    });
    dots.forEach((dot, i) => {
      if (i === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
      const locked = i > maxReached;
      dot.disabled = locked;
      if (locked) { dot.setAttribute('aria-disabled', 'true'); dot.classList.add('is-locked'); }
      else { dot.removeAttribute('aria-disabled'); dot.classList.remove('is-locked'); }
    });
    prev.disabled = index === 0;
    next.disabled = index === last;
    indicator.textContent = label(index);
    if (focus) {
      const target = spreads[index].querySelector('h1, .christmas-stanza');
      if (target) { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
    }
  };

  const celebrate = () => {
    if (!burst || reduceMotion.matches) return;
    burst.classList.remove('is-bursting');
    void burst.offsetWidth;
    burst.classList.add('is-bursting');
    window.setTimeout(() => burst.classList.remove('is-bursting'), 1800);
  };

  const reach = index => {
    if (index <= maxReached) return;
    maxReached = index;
    if (index === last) {
      const first = !completed();
      saveComplete();
      if (keepsake) keepsake.classList.add('is-unlocked');
      if (first) celebrate();
    }
  };

  const go = (index, focus = true) => {
    index = Math.max(0, Math.min(last, index));
    if (index === current || busy) return;
    if (index > maxReached + 1) return; // no skipping ahead
    const forward = index > current;
    const outgoing = spreads[current];
    const finish = () => {
      current = index;
      reach(current);
      render(current, focus);
      busy = false;
      const base = location.pathname + location.search;
      history.replaceState(null, '', current === 0 ? base : base + '#page-' + current);
      const top = book.getBoundingClientRect().top + window.scrollY - 84;
      if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    };
    if (reduceMotion.matches) { finish(); return; }
    busy = true;
    outgoing.classList.add(forward ? 'turn-out-forward' : 'turn-out-back');
    window.setTimeout(() => {
      outgoing.classList.remove('turn-out-forward', 'turn-out-back');
      finish();
      const incoming = spreads[current];
      incoming.classList.add(forward ? 'turn-forward' : 'turn-back');
      window.setTimeout(() => incoming.classList.remove('turn-forward', 'turn-back'), 520);
    }, 220);
  };

  document.body.classList.add('book-ready');
  controls.hidden = false;
  if (hint) hint.hidden = false;
  if (completed() && keepsake) keepsake.classList.add('is-unlocked');
  render(current, false);

  document.querySelector('[data-book-open]')?.addEventListener('click', () => go(1));
  prev.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  dots.forEach((dot, i) => dot.addEventListener('click', () => { if (i <= maxReached) go(i); }));

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.key === 'ArrowRight') { event.preventDefault(); go(current + 1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); go(current - 1); }
  });

  let startX = 0, startY = 0, tracking = false;
  book.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) { tracking = false; return; }
    startX = event.touches[0].clientX; startY = event.touches[0].clientY; tracking = true;
  }, { passive: true });
  book.addEventListener('touchend', event => {
    if (!tracking) return;
    tracking = false;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - startX, dy = touch.clientY - startY;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (dx < 0) go(current + 1, false);
    else if (current - 1 <= maxReached) go(current - 1, false);
  }, { passive: true });

  copyButton?.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(KEEPSAKE_NOTE); ok = true; } catch { ok = false; }
    if (copyStatus) copyStatus.textContent = ok ? 'Copied!' : 'Copy isn’t available here. The note: ' + KEEPSAKE_NOTE;
    if (ok) {
      copyButton.textContent = 'Copied!';
      window.setTimeout(() => { copyButton.textContent = 'Copy keepsake note'; }, 1800);
    }
  });
})();
