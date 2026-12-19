import { holidayById } from './holiday-calendar.js';
import { holidayMark } from './holiday-marks.js';

const boardRoute = () => /^\/games\/[^/]+\//.test(location.pathname);

export const initHolidayTheme = ({ fetchImpl = globalThis.fetch } = {}) => {
  const root = document.documentElement;
  let active = null, timer = null, stopped = false, generation = 0, lastRead = 0, stylesheet = null, applied = null;
  let christmasStylesheet = null;
  const announce = () => document.dispatchEvent(new Event('geek:holiday-change'));
  // Christmas hero art: swap the homepage GIGA image, remembering the original src in a data attribute.
  const CHRISTMAS_HERO = '/assets/giga-kaspa-map-christmas-v1.webp';
  const heroImages = () => [...document.querySelectorAll('.home-giga-link img, img.hq-signal-art')];
  const restoreHero = () => {
    for (const img of heroImages()) {
      if (img.dataset.holidayOriginalSrc === undefined) continue;
      img.setAttribute('src', img.dataset.holidayOriginalSrc);
      delete img.dataset.holidayOriginalSrc;
      if (img.dataset.holidayOriginalSrcset !== undefined) {
        if (img.dataset.holidayOriginalSrcset) img.setAttribute('srcset', img.dataset.holidayOriginalSrcset);
        else img.removeAttribute?.('srcset');
        delete img.dataset.holidayOriginalSrcset;
      }
    }
  };
  const swapHero = () => {
    for (const img of heroImages()) {
      if (img.dataset.holidayOriginalSrc === undefined) {
        img.dataset.holidayOriginalSrc = img.getAttribute('src') || '';
        if (img.getAttribute('srcset')) img.dataset.holidayOriginalSrcset = img.getAttribute('srcset');
      }
      if (img.getAttribute('srcset')) img.removeAttribute?.('srcset');
      img.setAttribute('src', CHRISTMAS_HERO);
    }
  };
  const clear = () => {
    applied = null;
    delete root.dataset.holidayTheme;
    document.querySelectorAll('.holiday-brand-mark, .christmas-tree-link, .holiday-atmosphere, .holiday-greeting, .christmas-lights').forEach(node => node.remove());
    // Unwrap the brand if the Christmas tree link grouped it with a sibling link.
    for (const group of document.querySelectorAll('.christmas-brand-group')) group.replaceWith(...group.children);
    restoreHero();
    announce();
  };
  const playing = () => document.body.classList.contains('is-playing') || Boolean(document.querySelector('[data-screen="quiz"].active'));
  const apply = id => {
    const holiday = holidayById(id);
    if (holiday && applied === holiday.id) return;
    clear();
    // Individual game routes stay undecorated, except for the Christmas header chrome.
    const board = boardRoute();
    if (!holiday || (board && holiday.id !== 'christmas')) return;
    const christmas = holiday.id === 'christmas';
    if (!stylesheet) {
      stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = '/assets/holiday-theme.css';
      document.head.append(stylesheet);
    }
    root.dataset.holidayTheme = holiday.id;
    applied = holiday.id;
    const brand = document.querySelector('.site-header .brand, .game-header .brand, .games-header .geek-game-brand, .games-header .brand');
    if (brand && christmas && location.pathname !== '/christmas/') {
      // The brand is itself a link, so the clickable tree sits beside it as a sibling, grouped for layout.
      const link = document.createElement('a');
      link.className = 'christmas-tree-link';
      link.setAttribute('href', previewHoliday()?.id === 'christmas' ? '/christmas/?holiday=christmas' : '/christmas/');
      link.setAttribute('aria-label', 'Open the Night Before Christmas, Geek Style');
      link.append(holidayMark(holiday.marks?.[0] || 'tree'));
      const group = document.createElement('span');
      group.className = 'christmas-brand-group';
      brand.replaceWith(group);
      group.append(brand, link);
    } else if (brand) {
      const mark = document.createElement('span');
      mark.className = 'holiday-brand-mark';
      mark.append(holidayMark(holiday.marks?.[0] || 'hex'));
      mark.setAttribute('aria-hidden', 'true');
      mark.title = `${holiday.label} at Geek HQ`;
      brand.append(mark);
    }
    const header = document.querySelector('.site-header');
    if (header && !board) {
      const greeting = document.createElement('p');
      greeting.className = 'holiday-greeting';
      greeting.textContent = holiday.greeting;
      header.append(greeting);
    }
    if (christmas && !christmasStylesheet) {
      christmasStylesheet = document.createElement('link');
      christmasStylesheet.rel = 'stylesheet';
      christmasStylesheet.href = '/assets/holiday-christmas.css';
      document.head.append(christmasStylesheet);
    }
    if (christmas) {
      swapHero();
      // Curved string of glass bulbs under each page header (pure elements + CSS classes, no inline styles).
      for (const bar of document.querySelectorAll('.site-header, .game-header, .games-header')) {
        const lights = document.createElement('div');
        lights.className = 'christmas-lights';
        lights.setAttribute('aria-hidden', 'true');
        for (let index = 0; index < 24; index += 1) lights.append(document.createElement('span'));
        bar.append(lights);
      }
    }
    // Game boards stay clean: no snow or edge ornaments on individual game routes.
    if (!playing() && !board) {
      const scene = document.createElement('div');
      scene.className = christmas ? 'holiday-atmosphere holiday-snow' : 'holiday-atmosphere';
      scene.setAttribute('aria-hidden', 'true');
      if (christmas) {
        for (let index = 0; index < 24; index += 1) scene.append(document.createElement('span'));
      } else {
        const kinds = holiday.marks?.length ? holiday.marks : ['hex'];
        for (let index = 0; index < 12; index += 1) {
          const symbol = document.createElement('span');
          symbol.append(holidayMark(kinds[index % kinds.length]));
          scene.append(symbol);
        }
      }
      document.body.append(scene);
    }
    announce();
  };
  // Preview-only override: ?holiday=<id> is honoured only on local and Vercel preview hosts, never on production.
  const previewHoliday = () => {
    const host = String(location.hostname || '').toLowerCase();
    if (!(host === 'localhost' || host === '127.0.0.1' || host.endsWith('.vercel.app'))) return null;
    const id = new URLSearchParams(location.search || '').get('holiday');
    return id ? holidayById(id) : null;
  };
  const refresh = async () => {
    clearTimeout(timer);
    if (stopped || document.hidden || active) return;
    const preview = previewHoliday();
    if (preview) { apply(preview.id); return; }
    const version = generation, controller = new AbortController(); active = controller;
    const timeout = setTimeout(() => controller.abort(), 5000); lastRead = Date.now();
    try {
      const response = await fetchImpl('/api/appearance/', { credentials: 'omit', signal: controller.signal, cache: 'default' });
      const payload = await response.json();
      if (version !== generation || stopped || controller.signal.aborted) return;
      if (!response.ok || payload.ok !== true) throw new Error('Appearance unavailable');
      apply(payload.theme?.id);
    } catch { if (version === generation) clear(); }
    finally {
      clearTimeout(timeout); if (active === controller) active = null;
      if (!stopped && !document.hidden && version === generation) timer = setTimeout(refresh, 60_000);
    }
  };
  const pause = () => { generation += 1; clearTimeout(timer); active?.abort(); active = null; };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else if (Date.now() - lastRead >= 30_000) refresh();
    else { clearTimeout(timer); timer = setTimeout(refresh, Math.max(1000, 60_000 - (Date.now() - lastRead))); }
  });
  window.addEventListener('pagehide', () => { stopped = true; pause(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { stopped = false; refresh(); } });
  refresh();
};
