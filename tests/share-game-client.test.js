import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/assets/share-game.js', import.meta.url), 'utf8');
function page(navigator = {}, path = '/memory/') {
  let click;
  const status = { textContent: '' };
  const button = { disabled: false, dataset: { shareGame: path }, getAttribute: () => 'share-status' };
  const document = { addEventListener: (name, fn) => { if (name === 'click') click = fn; }, getElementById: id => id === 'share-status' ? status : null };
  vm.runInNewContext(source, { document, navigator, location: { href: 'https://www.geekprotocol.xyz/play/?wallet=private&run=secret#answer' } });
  return { button, status, click: (extra = {}) => click({ target: { closest: () => button }, ...extra }) };
}
test('native sharing requires a click and includes only a fixed public route', async () => {
  const sent = [];
  const ui = page({ share: async data => sent.push(JSON.parse(JSON.stringify(data))) }, '/play/');
  assert.equal(sent.length, 0);
  await ui.click();
  assert.deepEqual(sent, [{ title: 'Geek Protocol', text: 'Try a free game on Geek Protocol.', url: 'https://www.geekprotocol.xyz/play/' }]);
  assert.equal(ui.button.disabled, false);
  for (const path of ['/ops/', '/play/?run=private', 'https://other.test/', '/games/#private']) {
    const blocked = page({ share: async () => assert.fail('Private/unlisted data must not be shared') }, path);
    await blocked.click();
    assert.equal(blocked.status.textContent, '');
  }
  await ui.click({ defaultPrevented: true }); assert.equal(sent.length, 1);
});
test('pending shares suppress repeated clicks and cancellation does not write to clipboard', async () => {
  let release, count = 0;
  const ui = page({ share: () => { count++; return new Promise(resolve => { release = resolve; }); } });
  const pending = ui.click();
  assert.equal(ui.button.disabled, true); await ui.click(); assert.equal(count, 1);
  release(); await pending; assert.equal(ui.button.disabled, false);
  const canceled = page({ share: async () => { throw Object.assign(new Error('Canceled'), { name: 'AbortError' }); }, clipboard: { writeText: () => assert.fail('Cancellation must not copy') } });
  await canceled.click(); assert.equal(canceled.status.textContent, 'Sharing canceled.'); assert.equal(canceled.button.disabled, false);
});
test('clipboard fallback and failures leave a manual public link without interrupting play', async () => {
  const copied = [];
  const ui = page({ clipboard: { writeText: async value => copied.push(value) } }, '/games/');
  await ui.click(); assert.deepEqual(copied, ['https://www.geekprotocol.xyz/games/']); assert.equal(ui.status.textContent, 'Game link copied.');
  for (const navigator of [{}, { share: async () => { throw Error('Unavailable'); } }, { clipboard: { writeText: async () => { throw Error('Denied'); } } }]) {
    const fallback = page(navigator);
    await fallback.click(); assert.equal(fallback.status.textContent, 'Copy this game link: https://www.geekprotocol.xyz/memory/'); assert.equal(fallback.button.disabled, false);
  }
});
