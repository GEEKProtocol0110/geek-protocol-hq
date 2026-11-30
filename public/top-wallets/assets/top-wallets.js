(() => {
  // Same-origin only: the server caches one hourly snapshot; browsers never call api.kaspa.org.
  const ENDPOINT = '/api/widget?service=top-wallets';
  const COUNT = 10000, PAGE = 100;
  const ADDRESS = /^kaspa:[qp][qpzry9x8gf2tvdw0s3jn54khce6mua7l]{60,62}$/;
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  const formatKas = amount => whole.format(amount);
  const formatShare = (amount, supply) => {
    if (!Number.isFinite(supply) || supply <= 0) return '—';
    const share = amount / supply * 100;
    return share >= 0.0001 ? share.toFixed(4) + '%' : '<0.0001%';
  };
  // Re-check the served snapshot: never render anything the server should have rejected.
  const validSnapshot = data => {
    if (!data || data.ok !== true || !Array.isArray(data.rows) || data.rows.length !== COUNT || !Number.isFinite(Date.parse(data.snapshotAt))) return false;
    if (data.circulatingSupplyKas !== null && !(Number.isSafeInteger(data.circulatingSupplyKas) && data.circulatingSupplyKas > 0)) return false;
    if (!data.labels || typeof data.labels !== 'object' || Array.isArray(data.labels)) return false;
    return data.rows.every(row => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && ADDRESS.test(row[0]) && Number.isSafeInteger(row[1]) && row[1] >= 0);
  };
  const normalizeQuery = value => String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  const filterRows = (rows, query) => {
    const q = normalizeQuery(query);
    const indexed = rows.map((row, index) => ({ rank: index + 1, address: row[0], amount: row[1] }));
    return q ? indexed.filter(r => r.address.includes(q)) : indexed;
  };
  const pageCount = total => Math.max(1, Math.ceil(total / PAGE));

  const init = async ({ root, fetchImpl = fetch, clipboard } = {}) => {
    const find = name => root.querySelector(`[data-wallets-${name}]`);
    const body = find('body'), status = find('status'), search = find('search'), pager = find('pager'), label = find('page'), time = find('time');
    const buttons = { first: find('first'), prev: find('prev'), next: find('next'), last: find('last') };
    const node = (tag, text, className) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (className) el.className = className;
      return el;
    };
    let data;
    try {
      const response = await fetchImpl(ENDPOINT, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('unavailable');
      data = await response.json();
      if (!validSnapshot(data)) throw new Error('invalid');
    } catch {
      status.textContent = 'The top wallets snapshot is temporarily unavailable. Try again in a few minutes.';
      return { ok: false };
    }
    const labels = data.labels, supply = data.circulatingSupplyKas;
    let matches = filterRows(data.rows, ''), page = 1;
    const copy = async (address, button) => {
      try {
        const writer = clipboard || globalThis.navigator?.clipboard;
        if (!writer?.writeText) throw new Error('no clipboard');
        await writer.writeText(address);
        button.textContent = 'Copied';
      } catch { button.textContent = 'Copy failed'; }
    };
    const render = () => {
      const pages = pageCount(matches.length);
      page = Math.min(Math.max(1, page), pages);
      const rows = matches.slice((page - 1) * PAGE, page * PAGE);
      body.replaceChildren(...rows.map(row => {
        const tr = node('tr');
        const cell = node('td', undefined, 'wallets-address');
        const link = node('a', row.address);
        link.href = 'https://explorer.kaspa.org/addresses/' + row.address;
        link.target = '_blank'; link.rel = 'noopener noreferrer';
        const button = node('button', 'Copy', 'wallets-copy');
        button.type = 'button'; button.setAttribute('aria-label', 'Copy address ranked ' + row.rank);
        button.addEventListener('click', () => copy(row.address, button));
        cell.append(link, button);
        const name = Object.hasOwn(labels, row.address) && typeof labels[row.address] === 'string' ? labels[row.address] : '';
        tr.append(node('td', String(row.rank)), cell, node('td', formatKas(row.amount), 'wallets-number'), node('td', formatShare(row.amount, supply), 'wallets-number'), node('td', name || '—', name ? 'wallets-label' : 'wallets-unlabeled'));
        return tr;
      }));
      pager.hidden = matches.length <= PAGE;
      label.textContent = `Page ${page} of ${pages}`;
      buttons.first.disabled = buttons.prev.disabled = page <= 1;
      buttons.next.disabled = buttons.last.disabled = page >= pages;
      const query = normalizeQuery(search.value);
      status.textContent = query
        ? (matches.length ? `${whole.format(matches.length)} matching ${matches.length === 1 ? 'address' : 'addresses'}.` : 'No address in the top 10,000 matches that search.')
        : `Showing ranks ${whole.format((page - 1) * PAGE + 1)}–${whole.format(Math.min(page * PAGE, matches.length))} of ${whole.format(matches.length)}.`;
    };
    const go = next => { page = next; render(); };
    buttons.first.addEventListener('click', () => go(1));
    buttons.prev.addEventListener('click', () => go(page - 1));
    buttons.next.addEventListener('click', () => go(page + 1));
    buttons.last.addEventListener('click', () => go(pageCount(matches.length)));
    search.addEventListener('input', () => { matches = filterRows(data.rows, search.value); page = 1; render(); });
    search.disabled = false;
    const snapshot = new Date(data.snapshotAt);
    time.setAttribute('datetime', snapshot.toISOString());
    time.textContent = snapshot.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) + (data.stale ? ' (latest refresh failed; showing the last good snapshot)' : '');
    render();
    return { ok: true, render, go };
  };

  window.GeekTopWallets = { init, validSnapshot, filterRows, formatKas, formatShare, pageCount, ENDPOINT, PAGE };
  const root = document.querySelector('[data-top-wallets]');
  if (root && root.tagName) document.addEventListener('DOMContentLoaded', () => init({ root }));
})();
