(() => {
  // Same-origin only: the server caches one hourly snapshot; browsers never call api.kaspa.org.
  // Trailing slash matches the site's trailingSlash setting, so there is no 308 hop.
  const ENDPOINT = '/api/widget/?service=top-wallets';
  const COUNT = 10000, PAGE = 100;
  const ADDRESS = /^kaspa:[qp][qpzry9x8gf2tvdw0s3jn54khce6mua7l]{60,62}$/;
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  const formatKas = amount => whole.format(amount);
  const RAW = /^(?:0|[1-9][0-9]{0,19})$/;
  const formatGeek = amount => {
    const value = BigInt(amount), fraction = String(value % 100000000n).padStart(8, '0').replace(/0+$/, '');
    return whole.format(value / 100000000n) + (fraction ? '.' + fraction : '');
  };
  const geekShare = (amount, supply) => {
    const scaled = BigInt(amount) * 1000000n / BigInt(supply);
    return scaled === 0n ? '<0.0001%' : (Number(scaled) / 10000).toFixed(4) + '%';
  };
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
  const validGeekSnapshot = data => {
    if (!data || data.ok !== true || data.asset !== 'geek' || !RAW.test(data.mintedRaw) || typeof data.mintedRaw !== 'string' ||
        BigInt(data.mintedRaw) <= 0n || BigInt(data.mintedRaw) > 14400000000000000000n ||
        !Number.isSafeInteger(data.holderTotal) || data.holderTotal <= 0 || !Number.isFinite(Date.parse(data.fetchedAt)) ||
        !Array.isArray(data.rows) || data.rows.length !== Math.min(100, data.holderTotal) ||
        !data.labels || typeof data.labels !== 'object' || Array.isArray(data.labels)) return false;
    const seen = new Set(); let previous = BigInt(data.mintedRaw), total = 0n;
    return data.rows.every(row => {
      if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' || !ADDRESS.test(row[0]) || seen.has(row[0]) || typeof row[1] !== 'string' || !RAW.test(row[1])) return false;
      const amount = BigInt(row[1]);
      if (amount <= 0n || amount > previous) return false;
      previous = amount; total += amount; seen.add(row[0]);
      return total <= BigInt(data.mintedRaw);
    });
  };
  const normalizeQuery = value => String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  // A pasted on-screen form ("kaspa:qpz2…uk5a", "qpz2v…uk5a", "...") matches by its start and end.
  const ELLIPSIS = /…|\.{3}/;
  const matcher = query => {
    if (!ELLIPSIS.test(query)) return address => address.includes(query);
    const [head, ...rest] = query.split(ELLIPSIS), tail = rest.join('');
    if (rest.length !== 1) return () => false;
    return address => (!head || address.startsWith(head) || address.startsWith('kaspa:' + head)) && address.endsWith(tail) && head.length + tail.length < address.length;
  };
  const filterRows = (rows, query) => {
    const q = normalizeQuery(query);
    const indexed = rows.map((row, index) => ({ rank: index + 1, address: row[0], amount: row[1] }));
    if (!q) return indexed;
    const match = matcher(q);
    return indexed.filter(r => match(r.address));
  };
  const pageCount = total => Math.max(1, Math.ceil(total / PAGE));
  // Display only; the link, its title, aria-label and Copy always use the full address.
  // Phones and tablets drop the shared "kaspa:" prefix.
  const shortAddress = address => address.slice(6, 11) + '…' + address.slice(-5);
  const mediumAddress = address => address.slice(0, 20) + '…' + address.slice(-10);
  const COPY_RESET_MS = 2000;
  const formatSnapshot = date => date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

  const init = async ({ root, fetchImpl = fetch, clipboard, asset = 'kaspa' } = {}) => {
    const geek = asset === 'geek';
    const find = name => root.querySelector(`[data-wallets-${name}]`);
    const body = find('body'), status = find('status'), search = find('search'), pager = find('pager'), label = find('page'), time = find('time');
    const announce = find('announce'), scroller = find('scroll'), clear = find('clear');
    const buttons = { first: find('first'), prev: find('prev'), next: find('next'), last: find('last') };
    const node = (tag, text, className) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (className) el.className = className;
      return el;
    };
    let data;
    try {
      const response = await fetchImpl(geek ? '/api/widget/?service=top-geek-wallets' : ENDPOINT, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('unavailable');
      data = await response.json();
      if (!(geek ? validGeekSnapshot(data) : validSnapshot(data))) throw new Error('invalid');
    } catch {
      status.textContent = 'The top wallets snapshot is temporarily unavailable. Try again in a few minutes.';
      return { ok: false };
    }
    const labels = data.labels, supply = geek ? data.mintedRaw : data.circulatingSupplyKas;
    let matches = filterRows(data.rows, ''), page = 1;
    const resets = new WeakMap();
    const copy = async (address, button, rank) => {
      let message;
      try {
        const writer = clipboard || globalThis.navigator?.clipboard;
        if (!writer?.writeText) throw new Error('no clipboard');
        await writer.writeText(address);
        button.textContent = 'Copied'; button.dataset.state = 'copied'; message = `Copied the address ranked ${rank}.`;
      } catch { button.textContent = 'Copy failed'; button.dataset.state = 'failed'; message = `Could not copy the address ranked ${rank}.`; }
      if (announce) announce.textContent = message;
      clearTimeout(resets.get(button));
      resets.set(button, setTimeout(() => { button.textContent = 'Copy'; delete button.dataset.state; if (announce && announce.textContent === message) announce.textContent = ''; }, COPY_RESET_MS));
    };
    const render = () => {
      const pages = pageCount(matches.length);
      page = Math.min(Math.max(1, page), pages);
      const rows = matches.slice((page - 1) * PAGE, page * PAGE);
      body.replaceChildren(...rows.map(row => {
        const tr = node('tr');
        const cell = node('td', undefined, 'wallets-address');
        const wrap = node('div', undefined, 'wallets-address-cell');
        const link = node('a');
        link.append(node('span', shortAddress(row.address), 'wallets-address-short'), node('span', mediumAddress(row.address), 'wallets-address-medium'), node('span', row.address, 'wallets-address-full'));
        link.href = 'https://explorer.kaspa.org/addresses/' + row.address;
        link.target = '_blank'; link.rel = 'noopener noreferrer';
        link.title = row.address; link.setAttribute('aria-label', row.address + ' in the Kaspa explorer (opens in a new tab)');
        const button = node('button', 'Copy', 'wallets-copy');
        button.type = 'button'; button.setAttribute('aria-label', 'Copy address ranked ' + row.rank);
        button.addEventListener('click', () => copy(row.address, button, row.rank));
        wrap.append(link, button); cell.append(wrap);
        const name = Object.hasOwn(labels, row.address) && typeof labels[row.address] === 'string' ? labels[row.address] : '';
        // Phones hide the Label column and show the label under the address instead.
        if (name) cell.append(node('div', name, 'wallets-inline-label'));
        const balance = node('td', geek ? formatGeek(row.amount) : formatKas(row.amount), 'wallets-number');
        if (geek) balance.classList.toggle('wallets-token-balance', true);
        tr.append(node('td', String(row.rank), 'wallets-number'), cell, balance, node('td', geek ? geekShare(row.amount, supply) : formatShare(row.amount, supply), 'wallets-number'), node('td', name || '—', name ? 'wallets-label' : 'wallets-unlabeled'));
        return tr;
      }));
      pager.hidden = matches.length <= PAGE;
      label.textContent = `Page ${page} of ${pages}`;
      buttons.first.disabled = buttons.prev.disabled = page <= 1;
      buttons.next.disabled = buttons.last.disabled = page >= pages;
      const query = normalizeQuery(search.value);
      status.textContent = query
        ? (matches.length ? `${whole.format(matches.length)} matching ${matches.length === 1 ? 'address' : 'addresses'}.` : `No address in the ${geek ? 'published GEEK holder list' : 'top 10,000'} matches that search.`)
        : `Showing ranks ${whole.format((page - 1) * PAGE + 1)}–${whole.format(Math.min(page * PAGE, matches.length))} of ${whole.format(matches.length)}.${geek ? ` ${whole.format(data.holderTotal)} addresses reported by the indexer; only its top ${data.rows.length} are available here.` : ''}`;
    };
    // Page changes bring the top of the table back into view (instantly under reduced motion).
    const go = (next, from) => {
      page = next; render();
      if (scroller) scroller.scrollTop = 0;
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      status.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      // A pager button that just became disabled drops focus; hand it to the table region instead.
      if (from?.disabled) (scroller || from.closest?.('[data-top-wallets]'))?.focus?.({ preventScroll: true });
    };
    buttons.first.addEventListener('click', () => go(1, buttons.first));
    buttons.prev.addEventListener('click', () => go(page - 1, buttons.prev));
    buttons.next.addEventListener('click', () => go(page + 1, buttons.next));
    buttons.last.addEventListener('click', () => go(pageCount(matches.length), buttons.last));
    const update = () => { matches = filterRows(data.rows, search.value); page = 1; if (clear) clear.hidden = !search.value; render(); };
    search.addEventListener('input', update);
    clear?.addEventListener('click', () => { search.value = ''; update(); search.focus(); });
    search.disabled = false;
    const snapshot = new Date(geek ? data.fetchedAt : data.snapshotAt);
    time.setAttribute('datetime', snapshot.toISOString());
    time.textContent = formatSnapshot(snapshot) + (data.stale ? ' (latest refresh failed; showing the last good snapshot)' : '');
    render();
    return { ok: true, render, go };
  };

  // Each panel initializes at most once, on demand. Switching retains search/page
  // state and cannot attach duplicate listeners or mix one asset's rows with another.
  const initPage = ({ root, fetchImpl = fetch } = {}) => {
    const buttons = [...root.querySelectorAll('[data-wallets-asset]')];
    const panels = [...root.querySelectorAll('[data-wallets-panel]')];
    const initialized = new Map();
    const select = asset => {
      if (!['geek', 'kaspa'].includes(asset)) return;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.walletsAsset === asset));
      for (const panel of panels) panel.hidden = panel.dataset.walletsPanel !== asset;
      const skip = document.querySelector('[data-wallets-skip]');
      if (skip) skip.setAttribute('href', asset === 'geek' ? '#wallets-table' : '#wallets-table-kaspa');
      const panel = panels.find(p => p.dataset.walletsPanel === asset);
      if (panel && !initialized.has(asset)) initialized.set(asset, init({ root: panel, asset, fetchImpl }));
      return initialized.get(asset);
    };
    for (const button of buttons) button.addEventListener('click', () => select(button.dataset.walletsAsset));
    return { select, ready: select('geek') };
  };
  window.GeekTopWallets = { init, initPage, validSnapshot, validGeekSnapshot, formatGeek, geekShare, filterRows, formatKas, formatShare, pageCount, shortAddress, mediumAddress, formatSnapshot, ENDPOINT, PAGE, COPY_RESET_MS };
  const root = document.querySelector('[data-top-wallets]');
  if (root && root.tagName) document.addEventListener('DOMContentLoaded', () => initPage({ root }));
})();
