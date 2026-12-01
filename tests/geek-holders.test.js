import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GEEK_DEPLOYMENT as GEEK } from '../server/geek-deployment.js';
import { GEEK_BURN_ADDRESS, GEEK_HOLDERS_URL, parseGeekHolders, createGeekHolders } from '../server/geek-holders.js';
import { topWalletsHandler, widgetServiceRoute, SNAPSHOT_TTL_MS } from '../server/top-wallets.js';
import { clientFixture, deferred, json } from './helpers/client-fixture.js';

const A = GEEK.deployer, B = 'kaspa:qqhugc9q0xjruc27s65n8w4zknlgz379fpkg2s4n6qavfs4cwc0fyxzder2ad';
const NOW = Date.UTC(2026, 10, 30, 20);
const payload = () => ({ message: 'successful', result: [{
  tick: GEEK.ticker, hashRev: GEEK.deploymentHash, to: GEEK.deployer,
  dec: '8', max: GEEK.maxRaw, state: 'deployed', minted: '191890000000000000', burned: '0', holderTotal: '3',
  holder: [{ address: A, amount: '115867668100000001' }, { address: B, amount: '15000000000000000' }, { address: GEEK_BURN_ADDRESS, amount: '10000000000000000' }]
}] });
const served = () => ({ ok: true, stale: false, ...parseGeekHolders(payload(), NOW) });

test('GEEK pins the original deployment and preserves large eight-decimal balances; burn stays explicit', () => {
  const result = parseGeekHolders(payload(), NOW);
  assert.deepEqual(result.rows[0], [A, '115867668100000001']);
  assert.equal(result.mintedRaw, '191890000000000000');
  assert.equal(result.labels[GEEK_BURN_ADDRESS], 'Burn address (unspendable)');
  assert.equal(result.holderTotal, 3);
  assert.equal(result.timestampKind, 'fetched');
  assert.equal(result.fetchedAt, new Date(NOW).toISOString());
});

test('GEEK rejects other deployments, partial rankings, unsafe amounts, bad addresses and inconsistent totals', () => {
  const mutations = [
    p => { p.message = 'unsynced'; }, p => { p.result.push(p.result[0]); },
    ...['tick', 'hashRev', 'to', 'dec', 'max', 'state'].map(k => p => { p.result[0][k] = 'wrong'; }),
    p => { p.result[0].minted = GEEK.maxRaw + '0'; }, p => { p.result[0].minted = 191890000000000000; },
    p => { p.result[0].burned = '191890000000000001'; }, p => { p.result[0].burned = '150000000000000000'; },
    p => { p.result[0].holderTotal = '149'; }, p => { p.result[0].holderTotal = '03'; },
    p => { p.result[0].holder[1].address = A; }, p => { p.result[0].holder[0].address = A.slice(0, -1) + 'q'; },
    p => { p.result[0].holder[0].address = '<img onerror=alert(1)>'; },
    p => { p.result[0].holder[0].amount = 115867668100000001; },
    ...['1e8', '1.5', '-1', '0', '01', '999999999999999999999'].map(amount => p => { p.result[0].holder[0].amount = amount; }),
    p => { p.result[0].holder.reverse(); }, p => { p.result[0].minted = '1'; }
  ];
  for (const mutate of mutations) { const p = payload(); mutate(p); assert.throws(() => parseGeekHolders(p, NOW), /GEEK_HOLDERS_INVALID/); }
  for (const p of [null, {}, { message: 'successful', result: [] }]) assert.throws(() => parseGeekHolders(p, NOW));
});

test('GEEK shares concurrent fetches, caches hourly, marks last-good stale and backs off without storage', async () => {
  let clock = NOW, calls = 0, down = false;
  const gate = deferred();
  const service = createGeekHolders(async (url, options) => {
    calls++; assert.equal(url, GEEK_HOLDERS_URL); assert.equal(options.redirect, 'error'); assert.ok(options.signal);
    await gate.promise;
    return json(down ? {} : payload());
  }, () => clock);
  const one = service.latest(), two = service.latest(); gate.resolve();
  assert.equal((await one).data, (await two).data); assert.equal(calls, 1);
  clock += SNAPSHOT_TTL_MS - 1; await service.latest(); assert.equal(calls, 1);
  down = true; clock += 2;
  const last = await service.latest(); assert.equal(last.stale, true); assert.equal(last.data.fetchedAt, new Date(NOW).toISOString());
  await service.latest(); assert.equal(calls, 2);
  clock += 60_001; await service.latest(); assert.equal(calls, 3);
  assert.doesNotMatch(readFileSync('server/geek-holders.js', 'utf8'), /redis|process\.env/);
});

test('GEEK rejects oversized, truncated and unavailable upstream responses', async () => {
  for (const response of [new Response('x'.repeat(100_001)), new Response('{'), json(payload(), 429)]) {
    const service = createGeekHolders(async () => response, () => NOW);
    await assert.rejects(service.latest());
    await assert.rejects(service.latest(), /GEEK_HOLDERS_UNAVAILABLE/);
  }
});

const capture = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; }, end() {} });
test('GEEK has one fixed GET URL; alternate encodings, duplicates and extras cannot make extra upstream requests', async () => {
  let calls = 0;
  const handler = topWalletsHandler({ latest: async () => { calls++; return { data: served(), stale: false }; } }, 'top-geek-wallets');
  for (const path of ['/api/widget', '/api/widget/']) {
    const good = { method: 'GET', url: path + '?service=top-geek-wallets', query: { service: 'top-geek-wallets' } };
    assert.equal(widgetServiceRoute(good), 'top-geek-wallets');
    const res = capture(); await handler(good, res); assert.equal(res.code, 200); assert.match(res.headers['Cache-Control'], /s-maxage=3600/);
    for (const [suffix, query] of [
      ['?service=top%2Dgeek-wallets', { service: 'top-geek-wallets' }],
      ['?%73ervice=top-geek-wallets', { service: 'top-geek-wallets' }],
      ['?service=TOP-GEEK-WALLETS', { service: 'TOP-GEEK-WALLETS' }],
      ['?service=top-geek-wallets&x=1', { service: 'top-geek-wallets', x: '1' }],
      ['?service=top-geek-wallets&', { service: 'top-geek-wallets' }]
    ]) {
      const req = { method: 'GET', url: path + suffix, query };
      assert.equal(widgetServiceRoute(req), 'top-geek-wallets');
      const res = capture(); await handler(req, res); assert.equal(res.code, 400); assert.equal(res.headers['Cache-Control'], 'no-store');
    }
    assert.equal(widgetServiceRoute({ url: path + '?service=top-geek-wallets&service=markets', query: { service: ['top-geek-wallets', 'markets'] } }), 'duplicate');
    const post = capture(); await handler({ ...good, method: 'POST' }, post); assert.equal(post.code, 405);
  }
  assert.equal(calls, 2);
  const res = capture(); await topWalletsHandler({ latest: async () => { throw Error('down'); } }, 'top-geek-wallets')({ method: 'GET', url: '/api/widget/?service=top-geek-wallets', query: { service: 'top-geek-wallets' } }, res);
  assert.equal(res.code, 503); assert.equal(res.headers['Cache-Control'], 'no-store');
});

const source = readFileSync('public/top-wallets/assets/top-wallets.js', 'utf8');
const panel = (f, asset) => {
  const root = f.make('section'); root.dataset.walletsPanel = asset;
  const els = {};
  for (const name of ['body', 'status', 'search', 'pager', 'page', 'time', 'announce', 'scroll', 'clear', 'first', 'prev', 'next', 'last']) {
    const el = f.make(name === 'body' ? 'tbody' : 'div'); el.dataset['wallets' + name[0].toUpperCase() + name.slice(1)] = ''; root.append(el); els[name] = el;
  }
  return { root, els };
};
test('GEEK renders precise token amounts and minted percentages with full-address search and copy', async () => {
  const f = clientFixture(); f.run(source); const { root, els } = panel(f, 'geek'), api = f.window.GeekTopWallets;
  const urls = [], copied = [];
  const result = await api.init({ root, asset: 'geek', fetchImpl: async u => { urls.push(u); return json(served()); }, clipboard: { writeText: async a => copied.push(a) } });
  assert.equal(result.ok, true); assert.deepEqual(urls, ['/api/widget/?service=top-geek-wallets']);
  assert.equal(els.body.children[0].children[2].textContent, '1,158,676,681.00000001');
  assert.equal(els.body.children[0].children[3].textContent, '60.3823%');
  assert.equal(els.body.children[2].children[4].textContent, 'Burn address (unspendable)');
  assert.match(els.status.textContent, /3 addresses reported/);
  assert.equal(els.pager.hidden, true);
  await els.body.children[0].children[1].children[0].children[1].emit('click'); assert.deepEqual(copied, [A]);
  els.search.value = B; await els.search.emit('input'); assert.equal(els.body.children.length, 1); assert.equal(els.body.children[0].children[0].textContent, '2');
  assert.equal(api.formatGeek('1'), '0.00000001'); assert.equal(api.formatGeek('100000000'), '1');
});

test('switching panels loads GEEK first, lazily loads Kaspa once, keeps searches and isolates failures', async () => {
  const seen = [], gate = deferred();
  const fetchImpl = async u => { seen.push(u); if (u.includes('top-geek')) { await gate.promise; return json(served()); } return json({}, 503); };
  const f = clientFixture(fetchImpl); f.run(source);
  const root = f.make('main'), geek = panel(f, 'geek'), kaspa = panel(f, 'kaspa'); root.append(geek.root, kaspa.root);
  for (const asset of ['geek', 'kaspa']) { const button = f.make('button'); button.dataset.walletsAsset = asset; root.append(button); }
  const view = f.window.GeekTopWallets.initPage({ root, fetchImpl });
  assert.equal(geek.root.hidden, false); assert.equal(kaspa.root.hidden, true); assert.equal(seen.length, 1);
  await view.select('kaspa'); assert.equal(kaspa.root.hidden, false); assert.match(kaspa.els.status.textContent, /temporarily unavailable/);
  gate.resolve(); await view.ready;
  assert.equal(geek.root.hidden, true, 'late GEEK response does not change the selected panel');
  await view.select('geek'); geek.els.search.value = B; await geek.els.search.emit('input');
  await view.select('kaspa'); await view.select('geek');
  assert.equal(seen.length, 2); assert.equal(geek.els.search.value, B); assert.equal(geek.els.body.children.length, 1);
  assert.equal(geek.els.search.events.get('input').length, 1, 'no duplicate handlers after switching');
  assert.equal(f.document.querySelector('[data-wallets-skip]').getAttribute('href'), '#wallets-table');
});

test('GEEK client rejects cross-asset, malformed and partial data rather than treating it as empty holdings', async () => {
  const f = clientFixture(); f.run(source); const api = f.window.GeekTopWallets;
  for (const change of [d => { d.asset = 'bitcoin'; }, d => { d.rows.pop(); }, d => { d.rows[0][1] = 1e18; }, d => { d.rows[1][0] = A; }, d => { d.mintedRaw = '1'; }, d => { d.fetchedAt = 'invalid'; }]) {
    const d = served(); change(d); assert.equal(api.validGeekSnapshot(d), false);
  }
  const { root, els } = panel(f, 'geek');
  assert.equal((await api.init({ root, asset: 'geek', fetchImpl: async () => json({}, 503) })).ok, false);
  assert.match(els.status.textContent, /temporarily unavailable/); assert.equal(els.body.children.length, 0);
});

test('Bitcoin is an explicitly external ranking, with no paid feed, fake local rows, tracking or upstream browser calls', () => {
  const html = readFileSync('public/top-wallets/index.html', 'utf8');
  assert.match(html, /href="https:\/\/chainquery.com\/lists\/rich-list" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /Bitcoin opens an external ranking/);
  assert.match(html, /% of minted/); assert.match(html, /not a block timestamp/);
  assert.equal((html.match(/id="wallets-search-geek"/g) || []).length, 1);
  assert.equal((html.match(/id="wallets-search-kaspa"/g) || []).length, 1);
  assert.doesNotMatch(source, /fetchImpl\(['"]https?:|analytics|sendBeacon/);
});
