import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { clientFixture, json } from './helpers/client-fixture.js';
import {
  TOP_WALLET_SOURCES, SNAPSHOT_TTL_MS, cleanLabel, createTopWallets, exactTopWalletsQuery, widgetServiceRoute, foldLookalikes, impersonatingLabel, publishableLabel, LABEL_ALLOW_LIST,
  parseAddressNames, parseCoinSupply, parseTopAddresses, topWalletsHandler, validTopWalletAddress
} from '../server/top-wallets.js';
import { isValidKaspaMainnetAddress } from '../server/kaspa-address.js';

// Synthetic, checksum-valid mainnet addresses (cashaddr polymod as in server/kaspa-address.js).
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', GEN = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];
const polymod = values => { let c = 1n; for (const v of values) { const top = c >> 35n; c = ((c & 0x07ffffffffn) << 5n) ^ BigInt(v); GEN.forEach((g, i) => { if ((top >> BigInt(i)) & 1n) c ^= g; }); } return c ^ 1n; };
const address = (n, kind = 'q', length = 61) => {
  let x = BigInt(n) * 2654435761n + 97n, data = kind;
  while (data.length < length - 8) { x = (x * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); data += CHARSET[Number(x >> 59n)]; }
  const values = [...'kaspa'].map(c => c.charCodeAt(0) & 31).concat(0, [...data].map(c => CHARSET.indexOf(c)), Array(8).fill(0));
  const sum = polymod(values);
  return 'kaspa:' + data + Array.from({ length: 8 }, (_, i) => CHARSET[Number((sum >> BigInt(5 * (7 - i))) & 31n)]).join('');
};
const ADDRS = Array.from({ length: 10000 }, (_, i) => address(i, i % 50 === 7 ? 'p' : 'q', i % 3 ? 61 : 63));
const NOW = Date.UTC(2026, 10, 30, 1, 30);
const topPayload = (timestamp = NOW - 30 * 60000, mutate) => {
  const ranking = ADDRS.map((a, rank) => ({ rank, address: a, amount: rank ? 1_000_000 - rank * 90 : 2_000_000_000 }));
  mutate?.(ranking);
  return [{ timestamp, ranking }];
};
const namesPayload = () => [{ address: ADDRS[0], name: 'Example Exchange Cold Wallet' }, { address: ADDRS[3], name: '  Dev\u0000 <b>Fund</b>\u202e ' }, { address: address(20001), name: 'Not ranked' }];
const supplyPayload = () => ({ circulatingSupply: '2783574939450536146', maxSupply: '2870403560500000000' });

test('synthetic fixture addresses pass the repository checksum validator', () => {
  for (const a of [ADDRS[0], ADDRS[1], ADDRS[7]]) assert.equal(isValidKaspaMainnetAddress(a), true, a);
  assert.deepEqual(new Set(ADDRS.map(a => a.length)), new Set([67, 69]));
});

test('the ranking parser keeps exactly 10,000 ordered, unique, checksum-valid rows in rank order', () => {
  const shuffled = topPayload(); shuffled[0].ranking.reverse();
  const parsed = parseTopAddresses(shuffled, NOW);
  assert.equal(parsed.rows.length, 10000); assert.deepEqual(parsed.rows[0], [ADDRS[0], 2_000_000_000]); assert.deepEqual(parsed.rows[9999][0], ADDRS[9999]);
  assert.equal(parsed.snapshotAt, NOW - 30 * 60000);
});

test('the ranking parser rejects malformed snapshots instead of publishing partial data', () => {
  const bad = {
    count: topPayload(undefined, r => r.pop()), rankDuplicate: topPayload(undefined, r => { r[5].rank = 4; }),
    rankRange: topPayload(undefined, r => { r[5].rank = 10000; }), checksum: topPayload(undefined, r => { r[2].address = r[2].address.slice(0, -1) + (r[2].address.endsWith('q') ? 'p' : 'q'); }),
    markup: topPayload(undefined, r => { r[2].address = 'kaspa:<img src=x onerror=alert(1)>'; }), testnet: topPayload(undefined, r => { r[2].address = r[2].address.replace('kaspa:', 'kaspatest:'); }),
    duplicateAddress: topPayload(undefined, r => { r[9].address = r[8].address; r[9].amount = r[8].amount; }),
    fraction: topPayload(undefined, r => { r[9999].amount = 1.5; }), string: topPayload(undefined, r => { r[9999].amount = '5'; }),
    negative: topPayload(undefined, r => { r[9999].amount = -1; }), overMax: topPayload(undefined, r => { r[0].amount = 30_000_000_000; }),
    order: topPayload(undefined, r => { r[100].amount = 1_500_000; }), future: topPayload(NOW + 3600000), ancient: topPayload(0),
    notArray: { ranking: [] }, empty: []
  };
  for (const [name, payload] of Object.entries(bad)) assert.throws(() => parseTopAddresses(payload, NOW), /TOP_WALLETS_INVALID/, name);
});

test('labels are sanitized text for ranked addresses only, first label wins', () => {
  const ranked = new Set(ADDRS);
  const labels = parseAddressNames([...namesPayload(), { address: ADDRS[0], name: 'Second label' }, { address: ADDRS[4], name: '' }, { address: ADDRS[5], name: 'x'.repeat(81) }, { address: ADDRS[6], name: 42 }, null], ranked);
  assert.deepEqual(labels, { [ADDRS[0]]: 'Example Exchange Cold Wallet', [ADDRS[3]]: 'Dev bFund/b' });
  assert.equal(cleanLabel('\u200bA\u2066B'), 'AB');
  assert.throws(() => parseAddressNames({}, ranked), /TOP_WALLETS_INVALID/);
});

test('circulating supply converts sompi strings to whole KAS and rejects anything else', () => {
  assert.equal(parseCoinSupply(supplyPayload()), 27835749394);
  for (const bad of [{ circulatingSupply: 2783574939450536146 }, { circulatingSupply: '-1' }, { circulatingSupply: '1e18' }, { circulatingSupply: '9'.repeat(25) }, {}, null]) assert.throws(() => parseCoinSupply(bad), /TOP_WALLETS_INVALID/);
  assert.equal(validTopWalletAddress(ADDRS[1]), true); assert.equal(validTopWalletAddress(' ' + ADDRS[1]), false); assert.equal(validTopWalletAddress(ADDRS[1].toUpperCase()), false);
});

const provider = (routes, clock) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url); assert.equal(options.redirect, 'error'); assert.ok(options.signal);
    const route = routes[url]; if (!route) throw new Error('unexpected ' + url);
    return typeof route === 'function' ? route() : json(route);
  };
  return { calls, service: createTopWallets(fetchImpl, () => clock.now) };
};
const urls = origin => ({ top: origin + '/addresses/top?limit=1', names: origin + '/addresses/names', supply: origin + '/info/coinsupply' });
const [primary, mirror] = TOP_WALLET_SOURCES.map(urls);
const healthy = origin => { const u = urls(origin); return { [u.top]: topPayload(), [u.names]: namesPayload(), [u.supply]: supplyPayload() }; };

test('only the two fixed sources are used; the primary wins and concurrent requests share one refresh', async () => {
  assert.deepEqual(TOP_WALLET_SOURCES, ['https://api.kaspa.org', 'https://api.kaspa.stream']);
  const clock = { now: NOW }, { calls, service } = provider(healthy(TOP_WALLET_SOURCES[0]), clock);
  const [a, b] = await Promise.all([service.latest(), service.latest()]);
  assert.equal(a.data, b.data); assert.equal(calls.length, 3);
  assert.equal(a.data.origin, 'api.kaspa.org'); assert.equal(a.data.source, 'api.kaspa.org'); assert.equal(a.stale, false);
  assert.equal(a.data.rows.length, 10000); assert.equal(a.data.circulatingSupplyKas, 27835749394);
  assert.equal(a.data.labelsAvailable, true); assert.equal(Object.keys(a.data.labels).length, 2);
  assert.equal(a.data.snapshotAt, new Date(NOW - 30 * 60000).toISOString());
  clock.now += SNAPSHOT_TTL_MS - 1; await service.latest(); assert.equal(calls.length, 3, 'cached for an hour');
  clock.now += 2; await service.latest(); assert.equal(calls.length, 6, 'refreshes after an hour');
});

test('each resource falls back to the mirror when the primary fails or returns invalid data', async () => {
  const clock = { now: NOW };
  const routes = { ...healthy(TOP_WALLET_SOURCES[1]), [primary.top]: () => new Response('busy', { status: 503 }),
    [primary.names]: () => { throw new Error('network'); }, [primary.supply]: { circulatingSupply: 'garbage' } };
  const { calls, service } = provider(routes, clock);
  const { data } = await service.latest();
  assert.equal(data.origin, 'api.kaspa.stream'); assert.equal(data.circulatingSupplyKas, 27835749394);
  assert.deepEqual(calls.slice(0, 2), [primary.top, mirror.top]);
  // Labels are taken from the primary source only, never from the mirror.
  assert.equal(calls.includes(mirror.names), false); assert.equal(data.labelsAvailable, false); assert.deepEqual(data.labels, {});
});

test('an oversize or truncated upstream body is rejected and the mirror is used', async () => {
  const clock = { now: NOW }, huge = 'x'.repeat(3_000_001);
  const { service } = provider({ ...healthy(TOP_WALLET_SOURCES[1]), [primary.top]: () => new Response(huge), [primary.names]: () => new Response('[{'), [primary.supply]: supplyPayload() }, clock);
  assert.equal((await service.latest()).data.origin, 'api.kaspa.stream');
});

test('optional labels and supply degrade without inventing data', async () => {
  const clock = { now: NOW }, fail = () => new Response('', { status: 500 });
  const { service } = provider({ [primary.top]: topPayload(), [primary.names]: fail, [primary.supply]: fail, [mirror.supply]: fail }, clock);
  const { data } = await service.latest();
  assert.equal(data.labelsAvailable, false); assert.deepEqual(data.labels, {}); assert.equal(data.circulatingSupplyKas, null);
});

test('a failed refresh keeps serving the last good snapshot, marked stale, and backs off', async () => {
  const clock = { now: NOW }, routes = healthy(TOP_WALLET_SOURCES[0]);
  const { calls, service } = provider(routes, clock);
  const first = await service.latest();
  for (const key of Object.keys(routes)) routes[key] = () => new Response('', { status: 502 });
  Object.assign(routes, { [mirror.top]: routes[primary.top], [mirror.supply]: routes[primary.top] });
  clock.now += SNAPSHOT_TTL_MS + 1;
  const stale = await service.latest();
  assert.equal(stale.data, first.data); assert.equal(stale.stale, true);
  const attempts = calls.length; await service.latest(); assert.equal(calls.length, attempts, 'no retry storm during back-off');
  clock.now += 60_001; await service.latest(); assert.ok(calls.length > attempts);
});

test('a lagging mirror never replaces a newer snapshot, and no data at all is an error', async () => {
  const clock = { now: NOW }, routes = healthy(TOP_WALLET_SOURCES[0]);
  const { service } = provider(routes, clock);
  const first = await service.latest();
  routes[primary.top] = () => new Response('', { status: 500 }); routes[mirror.top] = topPayload(NOW - 5 * 3600000);
  Object.assign(routes, { [mirror.supply]: supplyPayload() });
  clock.now += SNAPSHOT_TTL_MS + 1;
  assert.equal((await service.latest()).data.snapshotAt, first.data.snapshotAt);
  const down = provider({}, { now: NOW });
  await assert.rejects(down.service.latest(), /TOP_WALLETS_UNAVAILABLE/);
});

const capture = () => { const res = { headers: {}, code: 0, body: undefined, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.code = n; return this; }, json(v) { this.body = v; return this; }, end() { return this; } }; return res; };

test('the public handler is GET-only, CDN-cached for an hour, and never fabricates a ranking', async () => {
  let contacted = false;
  const post = capture(); await topWalletsHandler({ latest() { contacted = true; } })({ method: 'POST' }, post);
  assert.equal(post.code, 405); assert.equal(contacted, false);
  const data = { source: 'api.kaspa.org', rows: [] };
  const canonical = { method: 'GET', url: '/api/widget?service=top-wallets', query: { service: 'top-wallets' } };
  const ok = capture(); await topWalletsHandler({ latest: async () => ({ data, stale: false }) })(canonical, ok);
  assert.equal(ok.code, 200); assert.equal(ok.body.ok, true); assert.equal(ok.body.stale, false);
  assert.equal(ok.headers['Cache-Control'], 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600');
  const stale = capture(); await topWalletsHandler({ latest: async () => ({ data, stale: true }) })(canonical, stale);
  assert.match(stale.headers['Cache-Control'], /s-maxage=300/);
  const down = capture(); await topWalletsHandler({ latest: async () => { throw new Error('down'); } })(canonical, down);
  assert.equal(down.code, 503); assert.deepEqual(down.body, { ok: false, available: false }); assert.equal(down.headers['Cache-Control'], 'no-store');
  const route = readFileSync('api/widget.js', 'utf8');
  assert.match(route, /route === 'top-wallets'\) return topWallets\(req, res\)/);
  assert.doesNotMatch(readFileSync('server/top-wallets.js', 'utf8'), /redis/i, 'no storage use');
});

// ---- Client ----
const clientSource = readFileSync('public/top-wallets/assets/top-wallets.js', 'utf8');
const served = async () => { const { data } = await provider(healthy(TOP_WALLET_SOURCES[0]), { now: NOW }).service.latest(); return JSON.parse(JSON.stringify({ ok: true, stale: false, ...data })); };
const mount = (fetchImpl, extra) => {
  const f = clientFixture(fetchImpl, extra);
  f.run(clientSource);
  const root = f.make('main'); root.dataset.topWallets = '';
  const part = (name, tag = 'div') => { const el = f.make(tag); el.dataset['wallets' + name[0].toUpperCase() + name.slice(1)] = ''; root.append(el); return el; };
  const els = { body: part('body', 'tbody'), status: part('status', 'p'), search: part('search', 'input'), pager: part('pager', 'nav'), page: part('page', 'span'), time: part('time', 'time'),
    first: part('first', 'button'), prev: part('prev', 'button'), next: part('next', 'button'), last: part('last', 'button'),
    announce: part('announce', 'p'), scroll: part('scroll', 'div'), clear: part('clear', 'button') };
  return { f, root, els, api: f.window.GeekTopWallets };
};

test('the client fetches only the same-origin endpoint and renders 100 text-only rows per page', async () => {
  const data = await served(); data.labels[ADDRS[1]] = '<img src=x onerror=alert(1)>';
  const seen = [];
  const { root, els, api } = mount(async (url, options) => { seen.push([url, options.credentials]); return json(data); });
  const copied = [];
  const view = await api.init({ root, fetchImpl: async (url, options) => { seen.push([url, options.credentials]); return json(data); }, clipboard: { writeText: async t => copied.push(t) } });
  assert.equal(view.ok, true);
  assert.deepEqual(seen, [['/api/widget/?service=top-wallets', 'same-origin']]);
  assert.equal(els.body.children.length, 100);
  const [rank, cell, balance, share, label] = els.body.children[0].children;
  assert.equal(rank.textContent, '1'); assert.equal(balance.textContent, '2,000,000,000'); assert.equal(share.textContent, '7.1850%');
  assert.equal(label.textContent, 'Example Exchange Cold Wallet');
  const [link, copy] = cell.children[0].children;
  assert.deepEqual(link.children.map(c => c.textContent), [ADDRS[0].slice(6, 11) + '…' + ADDRS[0].slice(-5), ADDRS[0].slice(0, 20) + '…' + ADDRS[0].slice(-10), ADDRS[0]]); assert.equal(link.href, 'https://explorer.kaspa.org/addresses/' + ADDRS[0]); assert.equal(link.rel, 'noopener noreferrer');
  await copy.emit('click'); assert.deepEqual(copied, [ADDRS[0]]); assert.equal(copy.textContent, 'Copied');
  assert.equal(els.body.children[1].children[4].textContent, '<img src=x onerror=alert(1)>', 'labels are text, never markup');
  assert.equal(els.body.children[1].children[4].innerHTML, '');
  assert.equal(els.body.children[2].children[4].textContent, '—');
  assert.equal(els.pager.hidden, false); assert.equal(els.page.textContent, 'Page 1 of 100'); assert.equal(els.prev.disabled, true);
  await els.last.emit('click');
  assert.equal(els.page.textContent, 'Page 100 of 100'); assert.equal(els.body.children.at(-1).children[0].textContent, '10000');
  assert.match(els.status.textContent, /Showing ranks 9,901–10,000 of 10,000/);
  assert.equal(els.time.getAttribute('datetime'), data.snapshotAt);
});

test('address search keeps global ranks, ignores case and spaces, and reports no match', async () => {
  const data = await served();
  const { root, els, api } = mount(async () => json(data));
  await api.init({ root, fetchImpl: async () => json(data) });
  els.search.value = '  ' + ADDRS[4321].slice(10, 30).toUpperCase() + ' ';
  await els.search.emit('input');
  assert.equal(els.body.children.length, 1); assert.equal(els.body.children[0].children[0].textContent, '4322');
  assert.equal(els.pager.hidden, true); assert.match(els.status.textContent, /1 matching address/);
  els.search.value = 'kaspa:zzzzzzzz'; await els.search.emit('input');
  assert.equal(els.body.children.length, 0); assert.match(els.status.textContent, /No address in the top 10,000/);
});

test('the client refuses invalid or unavailable data and shows a plain message', async () => {
  const good = await served();
  const variants = [
    () => new Response('', { status: 503 }),
    () => json({ ...good, rows: good.rows.slice(1) }),
    () => json({ ...good, rows: good.rows.map((r, i) => i === 3 ? ['javascript:alert(1)', r[1]] : r) }),
    () => json({ ...good, rows: good.rows.map((r, i) => i === 3 ? [r[0], 1.5] : r) }),
    () => json({ ...good, circulatingSupplyKas: 'lots' }),
    () => json({ ...good, labels: [] }),
    () => { throw new Error('offline'); }
  ];
  for (const [i, respond] of variants.entries()) {
    const { root, els, api } = mount(respond);
    const view = await api.init({ root, fetchImpl: async () => respond() });
    assert.equal(view.ok, false, String(i)); assert.equal(els.body.children.length, 0);
    assert.match(els.status.textContent, /temporarily unavailable/);
  }
  const { api } = mount(async () => json(good));
  assert.equal(api.formatShare(5, null), '—'); assert.equal(api.formatShare(1, 27835749394), '<0.0001%');
  assert.equal(api.formatKas(290070), '290,070');
  const noSupply = mount(async () => json({ ...good, circulatingSupplyKas: null }));
  assert.equal((await noSupply.api.init({ root: noSupply.root, fetchImpl: async () => json({ ...good, circulatingSupplyKas: null }) })).ok, true);
  assert.equal(noSupply.els.body.children[0].children[3].textContent, '—');
});

// ---- Page and links ----
const html = readFileSync('public/top-wallets/index.html', 'utf8');
const htmlFiles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? htmlFiles(`${dir}/${e.name}`) : e.name.endsWith('.html') ? [`${dir}/${e.name}`] : []);

test('the page carries the disclaimer, credits the source and uses only same-origin scripts', () => {
  for (const phrase of ['per <em>address</em>, not per person or organization', 'A missing label says nothing about who owns an address', 'not verified by Geek Protocol', 'whole KAS (rounded down)', 'may lag the network by about an hour', 'https://api.kaspa.org/', 'experimental']) assert.ok(html.includes(phrase), phrase);
  assert.doesNotMatch(html, /USD|\$[0-9]/, 'no fiat values in v1');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const [, attrs, inline] of scripts) { assert.match(attrs, /src="\/(?:assets|top-wallets\/assets)\//); assert.equal(inline.trim(), ''); }
  assert.doesNotMatch(html, /kaspa:q[a-z0-9]{20,}/, 'no addresses are hard-coded in the page');
  assert.doesNotMatch(html, /community-reviewed/i, 'labels are not described as reviewed');
});

test('top wallets is linked from shared footers only, never from a navigation menu', () => {
  let footers = 0;
  for (const file of htmlFiles('public')) {
    const page = readFileSync(file, 'utf8');
    for (const nav of page.matchAll(/<nav\b[^>]*class="main-nav"[\s\S]*?<\/nav>/g)) assert.doesNotMatch(nav[0], /top-wallets/, file);
    const header = page.match(/<header\b[\s\S]*?<\/header>/)?.[0] || '';
    assert.doesNotMatch(header, /top-wallets/, file);
    const footer = page.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] || '';
    if (/href="\/support\/"/.test(footer) && /class="site-footer"/.test(footer)) { assert.match(footer, /<a href="\/top-wallets\/">Top wallets<\/a><a href="\/support\/">/, file); footers++; }
  }
  assert.equal(footers, 19);
});

// ---- Security Bot LOW-1..3 (PR #335 review) ----
test('LOW-1: only the exact canonical query is served; anything else is a 400 with no upstream work', async () => {
  let calls = 0;
  const handler = topWalletsHandler({ latest: async () => { calls++; return { data: { rows: [] }, stale: false }; } });
  const req = (url, query) => ({ method: 'GET', url, query });
  const bad = [
    req('/api/widget?service=top-wallets&x=1', { service: 'top-wallets', x: '1' }),
    req('/api/widget?x=1&service=top-wallets', { service: 'top-wallets', x: '1' }),
    req('/api/widget?service=top-wallets&service=top-wallets', { service: ['top-wallets', 'top-wallets'] }),
    req('/api/widget?service=top%2Dwallets', { service: 'top-wallets' }),
    req('/api/widget?service=top-wallets&', { service: 'top-wallets' }),
    req('/api/widget?service=top-wallets#x', { service: 'top-wallets' }),
    req('/api/widget?service=TOP-WALLETS', { service: 'TOP-WALLETS' }),
    req('/api/widget?service=top-wallets', { service: 'top-wallets', cb: '1' }),
    req('/api/widget', { service: 'top-wallets' }),
    { method: 'GET', query: { service: 'top-wallets' } }
  ];
  for (const r of bad) {
    const res = capture(); await handler(r, res);
    assert.equal(res.code, 400, r.url); assert.equal(res.body.ok, false); assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(exactTopWalletsQuery(r), false, r.url);
  }
  assert.equal(calls, 0, 'rejected queries never reach the snapshot service or upstream');
  const good = capture(); await handler(req('/api/widget?service=top-wallets', { service: 'top-wallets' }), good);
  assert.equal(good.code, 200); assert.equal(calls, 1);
  // The browser requests exactly the canonical URL.
  assert.match(clientSource, /const ENDPOINT = '\/api\/widget\/\?service=top-wallets';/);
});

test('LOW-2: invisible, format, private-use and filler characters are stripped; blank-looking labels are dropped', () => {
  const invisible = ['\u2060', '\u2061', '\u2062', '\u2063', '\u2064', '\u00ad', '\u061c', '\u034f', '\ufe00', '\ufe0f', '\u{e0041}', '\u{e007f}', '\u{e0100}', '\u200b', '\u200d', '\u202e', '\u2066', '\ufeff', '\ue000', '\u{f0000}', '\u0007', '\u0085', '\u180e', '\u17b4', '\u2800'];
  for (const c of invisible) assert.equal(cleanLabel(`Ka${c}spa`), 'Kaspa', 'U+' + c.codePointAt(0).toString(16));
  for (const blank of ['\u3164', '\u115f', '\u1160', '\uffa0', '\u2060\u200b', '\u{e0041}\u{e0042}', '\u2800\u2800', '\ufe0f', '  ', '!!', '—', '<>']) assert.equal(cleanLabel(blank), '', JSON.stringify(blank));
  assert.equal(cleanLabel('ｋａｓｐａ　pool'), 'kaspa pool', 'NFKC and wide spaces');
  assert.equal(cleanLabel('Pool 7'), 'Pool 7'); assert.equal(cleanLabel('火币'), '火币');
});

test('LOW-3: look-alike folding catches impersonation, reward and link labels; ordinary labels survive', () => {
  assert.equal(foldLookalikes('Gееk'), 'geek', 'Cyrillic е');
  assert.equal(foldLookalikes('ΟFFΙCΙΑL'), 'official', 'Greek capitals');
  assert.equal(foldLookalikes('Géek'), 'geek', 'accents');
  for (const label of ['Geek Protocol Treasury', 'Gееk Treasury', 'GEEK', 'G3EK fund', 'g e e k', 'G.E.E.K', 'ɢɪɢᴀ', 'Giga vault', 'ⓖⓘⓖⓐ', 'Official Kaspa', 'ОFFICIAL', 'Airdrop', '$PPKAS Airdrop', 'Free claim', 'Rewards pool', 'r3ward', 'https://x.test', 'http:evil', 'www site', 'geekprotocol.xyz', 'kaspa(dot)com', 'kaspa [dot] org', 'v1.io', 'go to evil.app now'])
    assert.equal(impersonatingLabel(label), true, label);
  for (const label of ['Bybit', 'KuCoin', 'MEXC', 'Kraken', 'Binance Pool', 'Kaspa Dev Fund', 'DAGKnight Fund', 'Burn Address', 'Entity X', 'Unknown exchange', 'Version 1.5', 'F2Pool'])
    assert.equal(impersonatingLabel(label), false, label);
  const ranked = new Set(ADDRS);
  const labels = parseAddressNames([
    { address: ADDRS[0], name: 'Gееk Protocol Treasury' }, { address: ADDRS[1], name: 'Official airdrop' }, { address: ADDRS[2], name: 'claim at kas.example' },
    { address: ADDRS[3], name: '\u3164' }, { address: ADDRS[4], name: 'KuCoin' }, { address: ADDRS[4], name: 'Second' }
  ], ranked);
  assert.deepEqual(labels, { [ADDRS[4]]: 'KuCoin' }, 'dropped labels are skipped and the first remaining label wins');
});

test('LOW-3: labels never come from the mirror, even when the primary names list is down', async () => {
  const clock = { now: NOW }, calls = [];
  const routes = { ...healthy(TOP_WALLET_SOURCES[0]), ...healthy(TOP_WALLET_SOURCES[1]) };
  routes[primary.names] = () => new Response('', { status: 503 });
  routes[mirror.names] = [{ address: ADDRS[0], name: 'Mirror label' }];
  const service = createTopWallets(async url => { calls.push(url); const r = routes[url]; return typeof r === 'function' ? r() : json(r); }, () => clock.now);
  const { data } = await service.latest();
  assert.equal(calls.includes(mirror.names), false);
  assert.deepEqual(data.labels, {}); assert.equal(data.labelsAvailable, false);
  // A later primary outage keeps the last good primary labels rather than taking the mirror's.
  routes[primary.names] = namesPayload(); clock.now += SNAPSHOT_TTL_MS + 1;
  assert.equal((await service.latest()).data.labels[ADDRS[0]], 'Example Exchange Cold Wallet');
  routes[primary.names] = () => new Response('', { status: 503 }); clock.now += SNAPSHOT_TTL_MS + 1;
  assert.equal((await service.latest()).data.labels[ADDRS[0]], 'Example Exchange Cold Wallet');
});

test('LOW-3r: 1 and | read as both i and l; Unicode confusables, Latin-extended and obfuscated dots are caught', () => {
  assert.equal(foldLookalikes('c1aim'), 'claim'); assert.equal(foldLookalikes('officia1'), 'official');
  for (const label of ['c1aim', 'officia1', 'offic1al', 'C|aim', 'Officia|', 'GIGA', 'c|aim reward', 'Ꮐeek', 'ԍеек', 'gԑԑk', 'ꞡeek', 'ɠeek', 'ǥeek', 'ɢeek', 'Ｇｅｅｋ', 'ǤEEK', 'Ꭺirdrop',
    'example[.]com', 'example(.)com', 'example . com', 't . me', 'example。com', 'example｡com', 'example{.}com', 'kaspa dot com', 'kaspa ( dot ) org', 't.me/x'])
    assert.equal(publishableLabel(cleanLabel(label)), false, label);
});

test('LOW-3r: the exact-match allow-list shows known legitimate names; spoofs of them and blocked words never pass', () => {
  for (const name of ['Gate.io', 'Kaspa.stream donation', 'Kaspa.News donation', 'SoloPool.org']) {
    assert.ok(LABEL_ALLOW_LIST.includes(name)); assert.equal(impersonatingLabel(name), true, `${name} trips the domain rule`);
    assert.equal(publishableLabel(cleanLabel(name)), true, name);
  }
  for (const spoof of ['Gаte.io', 'Gate.іo', 'Ꮐate.io', 'gate.io', 'Gate.io ', 'Gate.io claim', 'Gate[.]io', 'Kaspa.stream donatіon', 'Kaspa.stream donation reward', 'SoloPooI.org'])
    assert.equal(publishableLabel(spoof), false, JSON.stringify(spoof));
  assert.equal(publishableLabel(cleanLabel(' Gate.io\u200b ')), true, 'exact match is after cleanLabel');
  for (const name of LABEL_ALLOW_LIST) for (const word of ['geek', 'giga', 'official', 'airdrop', 'claim', 'reward'])
    assert.equal(foldLookalikes(name).replace(/[^a-z]/g, '').replace(/i/g, 'l').includes(word.replace(/i/g, 'l')), false, `${name} / ${word}`);
  const labels = parseAddressNames([{ address: ADDRS[0], name: 'Gate.io' }, { address: ADDRS[1], name: 'Gаte.io' }, { address: ADDRS[2], name: 'Kaspa.stream donation' }], new Set(ADDRS));
  assert.deepEqual(labels, { [ADDRS[0]]: 'Gate.io', [ADDRS[2]]: 'Kaspa.stream donation' });
});

test('LOW-3r: combining marks are capped at two per base character (Zalgo)', () => {
  const zalgo = 'K' + '\u0301\u0302\u0303\u0304\u0305\u0306\u0307'.repeat(10) + 'aspa';
  const cleaned = cleanLabel(zalgo);
  assert.equal(cleaned.normalize('NFD'), 'K\u0301\u0302aspa');
  assert.equal(cleanLabel('Zé\u0301\u0302\u0303n').normalize('NFD'), 'Ze\u0301\u0301n', 'precomposed accents count toward the cap');
  assert.equal(cleanLabel('Tiếng Việt'), 'Tiếng Việt', 'two-mark letters are untouched');
  assert.ok(![...cleanLabel('a' + '\u0300'.repeat(50)).normalize('NFD').matchAll(/\p{M}{3,}/gu)].length);
});

// ---- UX fixes (Nov 30 acceptance run) ----
const css = readFileSync('public/top-wallets/assets/top-wallets.css', 'utf8');

test('UX: the trailing-slash endpoint (no 308 hop) passes the exact-query check; extras are still refused', async () => {
  const handler = topWalletsHandler({ async latest() { return { data: await served(), stale: false }; } });
  const req = (url, query) => ({ method: 'GET', url, query });
  assert.equal(exactTopWalletsQuery(req('/api/widget/?service=top-wallets', { service: 'top-wallets' })), true);
  assert.equal(exactTopWalletsQuery(req('/api/widget?service=top-wallets', { service: 'top-wallets' })), true);
  for (const bad of [req('/api/widget/?service=top-wallets&x=1', { service: 'top-wallets', x: '1' }), req('/api/widget/?x=1&service=top-wallets', { service: 'top-wallets', x: '1' }),
    req('/api/widget/?service=top-wallets&', { service: 'top-wallets' }), req('/api/widget/', { service: 'top-wallets' }), req('/api/widget/?service=TOP-WALLETS', { service: 'TOP-WALLETS' })]) {
    assert.equal(exactTopWalletsQuery(bad), false, bad.url);
    const res = capture(); await handler(bad, res); assert.equal(res.code, 400, bad.url);
  }
  const good = capture(); await handler(req('/api/widget/?service=top-wallets', { service: 'top-wallets' }), good); assert.equal(good.code, 200);
});

test('UX: addresses are shortened for display only; link, title, aria-label and Copy keep the full address', async () => {
  const data = await served(), copied = [];
  const { root, els, api, f } = mount(async () => json(data));
  await api.init({ root, fetchImpl: async () => json(data), clipboard: { writeText: async t => copied.push(t) } });
  assert.equal(api.shortAddress(ADDRS[7]), ADDRS[7].slice(6, 11) + '…' + ADDRS[7].slice(-5));
  const wrap = els.body.children[7].children[1].children[0];
  assert.equal(wrap.className, 'wallets-address-cell');
  const [link, copy] = wrap.children;
  assert.equal(link.href, 'https://explorer.kaspa.org/addresses/' + ADDRS[7]); assert.equal(link.title, ADDRS[7]);
  assert.equal(link.getAttribute('aria-label'), ADDRS[7] + ' in the Kaspa explorer (opens in a new tab)');
  assert.deepEqual(link.children.map(c => c.className), ['wallets-address-short', 'wallets-address-medium', 'wallets-address-full']);
  // Copy announces through the live region and resets after about two seconds.
  await copy.emit('click');
  assert.deepEqual(copied, [ADDRS[7]]); assert.equal(copy.textContent, 'Copied'); assert.equal(els.announce.textContent, 'Copied the address ranked 8.');
  assert.equal(copy.dataset.state, 'copied'); assert.equal(copy.getAttribute('aria-label'), 'Copy address ranked 8', 'icon-sized Copy keeps its accessible name');
  assert.equal(api.COPY_RESET_MS, 2000); f.expire(2000);
  assert.equal(copy.textContent, 'Copy'); assert.equal(els.announce.textContent, ''); assert.equal(copy.dataset.state, undefined);
  const failing = mount(async () => json(data));
  await failing.api.init({ root: failing.root, fetchImpl: async () => json(data), clipboard: { writeText: async () => { throw new Error('denied'); } } });
  const failCopy = failing.els.body.children[0].children[1].children[0].children[1];
  await failCopy.emit('click'); assert.equal(failCopy.textContent, 'Copy failed'); assert.equal(failing.els.announce.textContent, 'Could not copy the address ranked 1.');
});

test('UX: paging returns to the top of the table, instantly under reduced motion; search clear and time zone', async () => {
  const data = await served();
  for (const reduce of [false, true]) {
    const { root, els, api } = mount(async () => json(data), { matchMedia: q => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)' }) });
    await api.init({ root, fetchImpl: async () => json(data) });
    els.scroll.scrollTop = 4000;
    await els.next.emit('click');
    assert.equal(els.body.children[0].children[0].textContent, '101');
    assert.equal(els.scroll.scrollTop, 0);
    assert.deepEqual({ ...els.status.scrolled }, { block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }
  const { root, els, api } = mount(async () => json(data));
  await api.init({ root, fetchImpl: async () => json(data) });
  assert.equal(els.status.scrolled, undefined, 'the first render does not move the page');
  els.search.value = ADDRS[12].slice(-8); await els.search.emit('input');
  assert.equal(els.clear.hidden, false); assert.equal(els.body.children.length, 1);
  assert.equal(els.status.scrolled, undefined, 'typing does not scroll');
  await els.clear.emit('click');
  assert.equal(els.search.value, ''); assert.equal(els.clear.hidden, true); assert.equal(els.body.children.length, 100);
  assert.match(els.time.textContent, /\b(?:[A-Z]{2,5}|GMT[+-]\d{1,2}(?::\d\d)?|UTC)$/, 'snapshot time carries a zone label');
  assert.match(api.formatSnapshot(new Date(Date.UTC(2026, 10, 30, 4, 37))), /\d{4}.*\d:\d\d/);
});

test('UX: page markup and styles fix alignment, sticky headers, skip link, contrast and stable widths', () => {
  assert.match(html, /<a class="skip-link" href="#wallets-table" data-wallets-skip>Skip to the top wallets table<\/a>/);
  assert.match(html, /<div class="wallets-scroll" id="wallets-table" tabindex="0" role="region"/);
  assert.match(html, /<th scope="col" class="wallets-number">Balance \(KAS\)<\/th><th scope="col" class="wallets-number"><span class="wallets-wide">% of circulating<\/span><span class="wallets-narrow">% supply<\/span><\/th>/);
  assert.match(html, /<colgroup>(?:<col class="wallets-col-[a-z]+" \/>){5}<\/colgroup>/);
  assert.match(html, /role="status" aria-live="polite" data-wallets-announce/);
  assert.match(html, /<button type="button" class="wallets-clear" aria-label="Clear search" data-wallets-clear hidden>×<\/button>/);
  // MED-2: the numeric rule must outrank the generic left alignment (0,2,0 > 0,1,1).
  assert.match(css, /\.wallets-table \.wallets-number\{text-align:right/);
  assert.match(css, /\.wallets-table\{[^}]*table-layout:fixed[^}]*font-variant-numeric:tabular-nums/);
  // Sticky headers need the scroll box to scroll vertically too.
  assert.match(css, /\.wallets-scroll\{max-height:[^;]+;overflow:auto/); assert.match(css, /\.wallets-table th\{position:sticky;top:0/);
  assert.match(css, /::-webkit-search-cancel-button\{[^}]*display:none/);
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const dash = css.match(/\.wallets-unlabeled\{color:(#[0-9a-f]{6})\}/)[1];
  assert.ok((lum(dash) + 0.05) / (lum('#080b0b') + 0.05) >= 4.5, `unlabeled dash ${dash} meets 4.5:1`);
});

// ---- Follow-up (PR #337 retest) ----
test('MED-A: phones fit Rank, Address, Balance and %; Label moves under the address; Copy is an icon', async () => {
  const phone = css.match(/@media \(max-width:700px\)\{([\s\S]*?)\n\}/)[1];
  assert.match(phone, /\.wallets-table th:last-child,\.wallets-table td:last-child\{display:none\}/);
  assert.match(phone, /\.wallets-inline-label\{display:block\}/);
  assert.match(phone, /\.wallets-copy\{width:1\.9rem;min-width:1\.9rem;height:1\.9rem;padding:0;font-size:0/);
  const rem = name => Number(phone.match(new RegExp(`\\.wallets-col-${name}\\{width:([\\d.]+)rem\\}`))[1]);
  const total = rem('rank') + rem('address') + rem('balance') + rem('share');
  assert.ok(total * 16 <= 360 - 2 * 8 - 2, `phone columns (${total}rem) fit a 360px screen`);
  assert.ok(Math.abs(Number(phone.match(/\.wallets-table\{min-width:([\d.]+)rem/)[1]) - total) < 0.001, 'min-width matches the column sum, so only narrower screens scroll');
  assert.match(css, /\.wallets-address-cell\{[^}]*justify-content:flex-start/);
  const data = await served();
  const { root, els, api } = mount(async () => json(data));
  await api.init({ root, fetchImpl: async () => json(data) });
  const [labelled, plain] = [els.body.children[0].children[1], els.body.children[2].children[1]];
  assert.equal(labelled.children[1].className, 'wallets-inline-label'); assert.equal(labelled.children[1].textContent, 'Example Exchange Cold Wallet');
  assert.equal(plain.children.length, 1, 'no inline label when there is none');
});

test('LOW-B: address breakpoints show each form only where it fits, with the full form from 1240px', () => {
  assert.match(css, /@media \(min-width:900px\)\{[^\n]*\.wallets-address-cell a\{width:31ch\}[^\n]*\.wallets-address-medium\{display:inline\}/);
  assert.match(css, /@media \(min-width:1240px\)\{\.wallets-col-address\{width:40rem\}[^\n]*\.wallets-address-cell a\{width:69ch\}[^\n]*\.wallets-address-full\{display:inline\}/);
  assert.match(css, /\.wallets-address-cell a\{[^}]*width:11ch/);
});

test('LOW-A: pasting the on-screen shortened form finds the address', async () => {
  const data = await served();
  const { api } = mount(async () => json(data));
  const target = data.rows[42][0];
  for (const shown of [api.shortAddress(target), api.mediumAddress(target), ' ' + api.mediumAddress(target).toUpperCase() + ' ', target.slice(0, 14) + '...' + target.slice(-6)]) {
    const hits = api.filterRows(data.rows, shown);
    assert.ok(hits.some(r => r.rank === 43), shown); assert.ok(hits.length <= 3, `${shown} is specific`);
  }
  assert.equal(api.filterRows(data.rows, 'zzzz…zzzz').length, 0);
  assert.equal(api.filterRows(data.rows, 'a…b…c').length, 0, 'two ellipses never match');
  assert.equal(api.filterRows(data.rows, target.slice(10, 30)).length, 1, 'plain substring search unchanged');
});

test('LOW-C: a pager button that becomes disabled hands focus to the table region', async () => {
  const data = await served();
  const { root, els, api, f } = mount(async () => json(data));
  await api.init({ root, fetchImpl: async () => json(data) });
  els.last.focus(); await els.last.emit('click');
  assert.equal(els.last.disabled, true); assert.equal(f.document.activeElement, els.scroll);
  els.next.focus(); await els.prev.emit('click');
  assert.equal(f.document.activeElement, els.next, 'focus stays put when the pressed button is still enabled');
  els.first.focus(); await els.first.emit('click');
  assert.equal(els.first.disabled, true); assert.equal(f.document.activeElement, els.scroll);
});

test('LOW-E: every non-canonical way of naming top-wallets gets 400 no-store on both paths; other services keep their routes', async () => {
  const { default: widget } = await import('../api/widget.js');
  const req = (url, query) => ({ method: 'GET', url, query });
  const cases = [
    ['?service=top%2Dwallets', { service: 'top-wallets' }, 'top-wallets'],
    ['?service=top-wallet%73', { service: 'top-wallets' }, 'top-wallets'],
    ['?%73ervice=top-wallets', { service: 'top-wallets' }, 'top-wallets'],
    ['?service=top%252Dwallets', { service: 'top%2Dwallets' }, 'top-wallets'],
    ['?service=Top-wallets', { service: 'Top-wallets' }, 'top-wallets'],
    ['?service=TOP-WALLETS', { service: 'TOP-WALLETS' }, 'top-wallets'],
    ['?service=+top-wallets', { service: ' top-wallets' }, 'top-wallets'],
    ['?service=top-wallets%20', { service: 'top-wallets ' }, 'top-wallets'],
    ['?SERVICE=top-wallets', { SERVICE: 'top-wallets' }, 'top-wallets'],
    ['?service=top-wallets&x=1', { service: 'top-wallets', x: '1' }, 'top-wallets'],
    ['?service=top-wallets&service=top-wallets', { service: ['top-wallets', 'top-wallets'] }, 'duplicate'],
    ['?service=top-wallets&service=markets', { service: ['top-wallets', 'markets'] }, 'duplicate'],
    ['?service=markets&SERVICE=top-wallets', { service: 'markets', SERVICE: 'top-wallets' }, 'duplicate'],
    ['?service=markets&service=markets', { service: ['markets', 'markets'] }, 'duplicate']
  ];
  for (const path of ['/api/widget', '/api/widget/']) for (const [query, parsed, route] of cases) {
    assert.equal(widgetServiceRoute(req(path + query, parsed)), route, path + query);
    const res = capture(); await widget(req(path + query, parsed), res);
    assert.equal(res.code, 400, path + query); assert.equal(res.headers['Cache-Control'], 'no-store', path + query); assert.equal(res.body.ok, false);
  }
  // Canonical and other services are routed as before (no network is touched here).
  for (const path of ['/api/widget', '/api/widget/']) {
    assert.equal(widgetServiceRoute(req(path + '?service=top-wallets', { service: 'top-wallets' })), 'top-wallets');
    assert.equal(widgetServiceRoute(req(path + '?service=markets', { service: 'markets' })), 'markets');
    assert.equal(widgetServiceRoute(req(path + '?service=markets&x=1', { service: 'markets', x: '1' })), 'markets');
    assert.equal(widgetServiceRoute(req(path, {})), 'downloads');
    assert.equal(widgetServiceRoute(req(path + '?download=1', { download: '1' })), 'downloads');
    assert.equal(widgetServiceRoute(req(path + '?service=crypto-markets', { service: 'crypto-markets' })), 'downloads');
    assert.equal(widgetServiceRoute(req(path + '?service=top-walletsx', { service: 'top-walletsx' })), 'downloads');
  }
  assert.equal(widgetServiceRoute(req('/api/widget?service=%E0%A4%A', { service: '%E0%A4%A' })), 'downloads', 'malformed encoding does not throw');
});
