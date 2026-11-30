import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientFixture, json } from './helpers/client-fixture.js';

const source = readFileSync(new URL('../public/profile/assets/profile.js', import.meta.url), 'utf8');
const tick = () => new Promise(setImmediate);

test("My HQ on a deleted account's device says the account was deleted instead of starting a guest", async () => {
  const calls = [], events = [];
  const ui = clientFixture(async (path, options = {}) => {
    calls.push({ path, method: options.method });
    if (path === '/api/session') return json({ ok: false, code: 'ACCOUNT_DELETED', error: 'This Geek account was deleted and cannot be signed in to or linked again. Start a new guest profile to keep playing.' }, 410);
    return assert.fail(`no profile reads after a deleted reply: ${path}`);
  });
  ui.document.dispatchEvent = event => { events.push(event.type); };
  ui.window.GeekProfile = {}; ui.context.GeekProfile = ui.window.GeekProfile;
  for (const selector of ['[data-profile-state]', '[data-study-note]', '[data-name-status]']) ui.node(selector);
  ui.run(source); await tick(); await tick();
  assert.equal(ui.node('[data-profile-state]').textContent, 'This Geek account was deleted');
  assert.match(ui.node('[data-study-note]').textContent, /account was deleted.*Refresh this page to start a new guest profile/);
  assert.ok(events.includes('geek:signed-out')); assert.ok(events.includes('geek:account-deleted'));
  assert.deepEqual(calls.map(c => c.path), ['/api/session']);
});

test('My HQ keeps the reconnect wording for other session failures', async () => {
  const events = [];
  const ui = clientFixture(async path => path === '/api/session' ? json({ ok: false, error: 'Service busy.' }, 503) : assert.fail(path));
  ui.document.dispatchEvent = event => { events.push(event.type); };
  ui.window.GeekProfile = {}; ui.context.GeekProfile = ui.window.GeekProfile;
  for (const selector of ['[data-profile-state]', '[data-study-note]']) ui.node(selector);
  ui.run(source); await tick(); await tick();
  assert.match(ui.node('[data-study-note]').textContent, /Service busy\. Refresh this page to reconnect/);
  assert.ok(!events.includes('geek:account-deleted'));
});
