(() => {
  'use strict';
  // Only explicit player clicks share fixed public entry points, never current-page queries or results.
  const paths = new Set(['/games/', '/play/', '/memory/']);
  document.addEventListener('click', async event => {
    if (event.defaultPrevented) return;
    const button = event.target?.closest?.('button[data-share-game]');
    if (!button || button.disabled || !paths.has(button.dataset.shareGame)) return;
    const status = document.getElementById(button.getAttribute('aria-describedby'));
    if (!status) return;
    const url = 'https://www.geekprotocol.xyz' + button.dataset.shareGame;
    const data = { title: 'Geek Protocol', text: 'Try a free game on Geek Protocol.', url };
    button.disabled = true;
    status.textContent = '';
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(data);
        status.textContent = 'Game link shared.';
      } else if (typeof navigator.clipboard?.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Game link copied.';
      } else {
        status.textContent = 'Copy this game link: ' + url;
      }
    } catch (error) {
      status.textContent = error?.name === 'AbortError' ? 'Sharing canceled.' : 'Copy this game link: ' + url;
    } finally {
      button.disabled = false;
    }
  });
})();
