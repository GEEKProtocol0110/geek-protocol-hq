(() => {
  'use strict';
  // Vercel's HTML integration: production pages and a small learning-event allowlist.
  const hosts = new Set(['www.geekprotocol.xyz', 'geekprotocol.xyz']);
  const pages = new Set(["/challenges/", "/christmas/", "/collection/", "/contribute/", "/duel/", "/economy/", "/", "/kaspa/", "/litepaper/", "/lobby/", "/memory/", "/mint/", "/play/", "/play/sources/", "/practice/", "/profile/", "/quest/", "/rewards/", "/royale/", "/security/", "/start/", "/store/", "/study/", "/thanks/", "/tools/", "/tools/kaspa-widget/", "/trade/", "/vault/", "/whitepaper/", "/about/", "/kaspa/directory/", "/leaderboard/", "/media/", "/news/", "/games/", "/games/brain/", "/games/checkers/", "/games/solitaire/", "/games/chess/", "/games/online/", "/games/tic-tac-toe/", "/games/dots/", "/games/battle-geek/", "/games/connect-four/", "/games/reversi/", "/games/codebreaker/", "/games/hanoi/", "/games/sudoku/", "/games/peg-quest/", "/games/ace/"]);
  const canonicalPath = pathname => pathname === '/' ? '/' : pathname.replace(/\/index\.html$/, '/').replace(/\/$/, '') + '/';
  const topics = new Set(['origins', 'blockdag', 'mining', 'emission', 'wallets', 'tokens', 'ecosystem', 'fundamentals', 'web-status', 'browser-privacy', 'exact-values']);
  const levels = new Set(['foundations', 'connections', 'mixed']);
  const homeChoices = new Set(['quiz', 'learn', 'games', 'chess', 'memory']);
  const quizModes = new Set(['daily', 'speed', 'gauntlet']);
  const quizCategories = new Set(['kaspa', 'video-games', 'science-fiction', 'technology', 'movies', 'history', 'comics', 'pop-culture']);
  // Rebuild each payload from fixed categories. Never forward arbitrary properties.
  const learningData = (name, data, path) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (name === 'Home path selected' && path === '/' && homeChoices.has(data.choice)) return { choice: data.choice };
    if ((name === 'Quiz started' || name === 'Quiz saved') && path === '/play/' && quizModes.has(data.mode) && quizCategories.has(data.category)) return { mode: data.mode, category: data.category };
    if (name === 'Lesson walkthrough completed' && path === '/study/' && topics.has(data.topic)) return { topic: data.topic };
    if (name === 'Practice started' || name === 'Practice completed') {
      if (path === '/practice/' && data.mode === 'assisted') return { mode: 'assisted' };
      if (path === '/study/' && data.mode === 'study' && topics.has(data.topic) && levels.has(data.level)) return { mode: 'study', topic: data.topic, level: data.level };
    }
    if (name === 'Free lifeline used' && path === '/practice/' && ['fifty-fifty', 'extra-time'].includes(data.item)) return { item: data.item };
    if ((name === 'Memory Grid started' || name === 'Memory Grid completed') && path === '/memory/' && [4, 6, 8].includes(data.pairs)) return { pairs: data.pairs };
    const surface = { '/': 'home', '/study/': 'study-welcome', '/profile/': 'progress' }[path];
    if (name === 'Giga choice selected' && surface && data.surface === surface && ['start', 'understand', 'practice', 'review'].includes(data.choice)) return { surface, choice: data.choice };
    return null;
  };
  if (!hosts.has(location.hostname) || !pages.has(canonicalPath(location.pathname)) || navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true || document.getElementById('geek-vercel-analytics')) return;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va('beforeSend', event => {
    try {
      if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return null;
      const url = new URL(event.url);
      if (url.protocol !== 'https:' || url.port || url.username || url.password || !hosts.has(url.hostname) || !pages.has(canonicalPath(url.pathname))) return null;
      url.search = ''; url.hash = ''; url.pathname = canonicalPath(url.pathname);
      if (event.type === 'pageview') return { type: 'pageview', url: url.href };
      if (event.type !== 'event') return null;
      const name = event.payload?.name, data = learningData(name, event.payload?.data, url.pathname);
      return data ? { type: 'event', url: url.href, payload: { name, data } } : null;
    } catch { return null; }
  });
  window.GeekAnalytics = Object.freeze({ track(name, data) {
    try {
      if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;
      const clean = learningData(name, data, canonicalPath(location.pathname));
      if (clean) window.va('event', { name, data: clean });
    } catch { /* Analytics must never interrupt a lesson or practice request. */ }
  } });
  if (canonicalPath(location.pathname) === '/') document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const choice = event.target.closest?.('a[data-home-path]')?.dataset.homePath;
    if (homeChoices.has(choice)) window.GeekAnalytics.track('Home path selected', { choice });
  });
  const script = document.createElement('script');
  script.id = 'geek-vercel-analytics';
  script.defer = true;
  script.src = '/_vercel/insights/script.js';
  document.head.append(script);
})();
