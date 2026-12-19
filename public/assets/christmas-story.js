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
  let classicActive = false;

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

  // On desktop the whole spread can fit on screen: never scroll away from the top (which would tuck the header
  // under the viewport) when the Prev / dots / Next bar is already fully visible.
  const fitsOnScreen = () => window.scrollY === 0 && controls.getBoundingClientRect().bottom <= window.innerHeight;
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
      if (window.scrollY > top && !fitsOnScreen()) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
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
  prev.addEventListener('click', () => { if (!classicActive) go(current - 1); });
  next.addEventListener('click', () => { if (!classicActive) go(current + 1); });
  dots.forEach((dot, i) => dot.addEventListener('click', () => { if (i <= maxReached) go(i); }));

  document.addEventListener('keydown', event => {
    if (classicActive) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.key === 'ArrowRight') { event.preventDefault(); go(current + 1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); go(current - 1); }
  });

  let startX = 0, startY = 0, tracking = false;
  book.addEventListener('touchstart', event => {
    if (classicActive) return;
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

  // ---- Book II: the classic 1823 original (7 spreads, freely flippable once the Geek edition is finished) ----
  const classicBook = document.querySelector('[data-classic-book]');
  const classicSpreads = classicBook ? [...classicBook.querySelectorAll('[data-classic-spread]')] : [];
  const classicDotsWrap = document.querySelector('[data-classic-dots]');
  const geekDotsWrap = document.querySelector('[data-geek-dots]');
  const classicDots = [...document.querySelectorAll('[data-classic-dot]')];
  const classicLast = classicSpreads.length;
  let classicCurrent = 1;
  let classicBusy = false;

  const setHash = hash => history.replaceState(null, '', location.pathname + location.search + hash);
  const scrollToBook = () => {
    const top = (classicActive ? classicBook : book).getBoundingClientRect().top + window.scrollY - 84;
    if (window.scrollY > top && !fitsOnScreen()) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  };

  const renderClassic = (index, focus) => {
    classicSpreads.forEach((spread, i) => {
      spread.hidden = i + 1 !== index;
      spread.classList.remove('turn-forward', 'turn-back');
    });
    classicDots.forEach((dot, i) => {
      if (i + 1 === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    prev.disabled = index === 1;
    next.disabled = index === classicLast;
    indicator.textContent = 'Classic · Page ' + index + ' of ' + classicLast;
    if (focus) {
      const target = classicSpreads[index - 1].querySelector('.classic-stanza');
      if (target) { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
    }
  };

  const goClassic = (index, focus = true) => {
    index = Math.max(1, Math.min(classicLast, index));
    if (index === classicCurrent || classicBusy) return;
    const forward = index > classicCurrent;
    const outgoing = classicSpreads[classicCurrent - 1];
    const finish = () => {
      classicCurrent = index;
      renderClassic(classicCurrent, focus);
      classicBusy = false;
      setHash('#classic-' + classicCurrent);
      scrollToBook();
    };
    if (reduceMotion.matches) { finish(); return; }
    classicBusy = true;
    outgoing.classList.add(forward ? 'turn-out-forward' : 'turn-out-back');
    window.setTimeout(() => {
      outgoing.classList.remove('turn-out-forward', 'turn-out-back');
      finish();
      const incoming = classicSpreads[classicCurrent - 1];
      incoming.classList.add(forward ? 'turn-forward' : 'turn-back');
      window.setTimeout(() => incoming.classList.remove('turn-forward', 'turn-back'), 520);
    }, 220);
  };

  const showClassic = (index = 1, updateHash = true) => {
    if (!classicBook || classicActive || busy) return;
    classicActive = true;
    document.body.classList.add('classic-mode');
    classicCurrent = Math.max(1, Math.min(classicLast, index));
    renderClassic(classicCurrent, false);
    if (geekDotsWrap) geekDotsWrap.hidden = true;
    if (classicDotsWrap) classicDotsWrap.hidden = false;
    if (hint) hint.textContent = 'Swipe or use ← → arrow keys to turn the pages.';
    if (updateHash) setHash('#classic-' + classicCurrent);
    scrollToBook();
    const title = document.getElementById('classic-title');
    if (title) title.focus({ preventScroll: true });
  };

  const showGeek = (updateHash = true) => {
    if (!classicActive) return;
    classicActive = false;
    document.body.classList.remove('classic-mode');
    current = last;
    maxReached = Math.max(maxReached, last);
    render(current, false);
    if (geekDotsWrap) geekDotsWrap.hidden = false;
    if (classicDotsWrap) classicDotsWrap.hidden = true;
    if (hint) hint.textContent = 'Swipe or use ← → arrow keys to turn the pages. Pages unlock as you read.';
    if (updateHash) setHash('#page-' + last);
    scrollToBook();
    const button = document.querySelector('[data-classic-open]');
    if (button) button.focus({ preventScroll: true });
  };

  if (classicBook) {
    document.querySelectorAll('[data-classic-open]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); showClassic(1); }));
    document.querySelectorAll('[data-classic-back]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); showGeek(); }));
    classicDots.forEach((dot, i) => dot.addEventListener('click', () => { if (classicActive) goClassic(i + 1); }));
    prev.addEventListener('click', () => { if (classicActive) goClassic(classicCurrent - 1); });
    next.addEventListener('click', () => { if (classicActive) goClassic(classicCurrent + 1); });
    document.addEventListener('keydown', event => {
      if (!classicActive || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowRight') { event.preventDefault(); goClassic(classicCurrent + 1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); goClassic(classicCurrent - 1); }
    });
    let cStartX = 0, cStartY = 0, cTracking = false;
    classicBook.addEventListener('touchstart', event => {
      if (event.touches.length !== 1) { cTracking = false; return; }
      cStartX = event.touches[0].clientX; cStartY = event.touches[0].clientY; cTracking = true;
    }, { passive: true });
    classicBook.addEventListener('touchend', event => {
      if (!cTracking || !classicActive) return;
      cTracking = false;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - cStartX, dy = touch.clientY - cStartY;
      if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      goClassic(dx < 0 ? classicCurrent + 1 : classicCurrent - 1, false);
    }, { passive: true });
    // Deep link: #classic-N opens Book II only for readers who finished the Geek edition.
    const deep = /^#classic-([1-7])$/.exec(location.hash || '');
    if (deep && completed()) {
      current = last;
      render(current, false);
      showClassic(Number(deep[1]), false);
    }
  }
})();
