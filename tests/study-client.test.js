import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientFixture, json, deferred } from './helpers/client-fixture.js';
import { studyCatalog } from '../server/study-curriculum.js';

const source = readFileSync(new URL('../public/study/assets/study.js', import.meta.url), 'utf8');
const progress = () => ({ total: 10, explored: 2, review: 0, due: 1, confidence: 0,
  topics: [{ id: 'origins', total: 10, explored: 2, review: 0, due: 1, confidence: 0 }],
  concepts: [{ topic: 'origins', prompt: 'Synthetic practiced concept', stage: 'practicing', attempts: 1, due: true }],
  next: { topic: 'origins', name: 'Where Kaspa began', review: false, reviewDue: true, reason: 'Some previously correct concepts are ready for another practice check.' } });

const page = async (intercept = () => undefined) => {
  const requests = [], sessionStorage = new Map([['geek-study-active-v1', JSON.stringify('a'.repeat(40))]]);
  const ui = clientFixture(async (path, options) => {
    const body = options.body && JSON.parse(options.body); requests.push({ path, body });
    const replacement = intercept(path, body); if (replacement !== undefined) return replacement;
    if (path === '/api/session/') return json({ ok: true });
    if (!body) { const catalog = studyCatalog(); return json({ ok: true, ...catalog, topics: [catalog.topics[0]] }); }
    if (body.action === 'progress') return json({ ok: true, progress: progress() });
    if (body.action === 'start') return json({ ok: true, run: { id: 'b'.repeat(40), status: 'question', topic: 'origins', level: 'mixed', review: true, reviewDue: true, number: 1, total: 1 },
      topic: { name: 'Where Kaspa began' }, question: { prompt: 'Synthetic question', token: 'token', options: ['One', 'Two', 'Three', 'Four'] }, progress: progress() });
    throw new Error(`Unexpected ${body.action}`);
  }, { location: { search: '?topic=origins&review=due' } });
  ui.window.sessionStorage = { getItem: key => sessionStorage.get(key), setItem: (key, value) => sessionStorage.set(key, value), removeItem: key => sessionStorage.delete(key) };
  ui.window.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  ui.run(source.replace('  boot();', '  globalThis.startup = boot(); globalThis.reloadProgress = loadProgress;'));
  await ui.context.startup;
  return { ...ui, requests };
};

test('Study due links explain the suggestion and focus the review button without starting or resuming', async () => {
  const ui = await page();
  assert.equal(ui.requests.some(r => ['start', 'resume', 'answer'].includes(r.body?.action)), false);
  assert.equal(ui.document.activeElement, ui.node('[data-review-due]'));
  assert.equal(ui.node('[data-review-due]').hidden, false);
  assert.equal(ui.node('[data-review-due]').textContent, 'Review 1 due concept →');
  assert.match(ui.node('[data-next-reason]').textContent, /previously correct/);
  assert.match(ui.node('[data-due-note]').textContent, /not a retention score/);
  await ui.node('[data-continue]').emit('click');
  assert.equal(ui.document.activeElement, ui.node('[data-review-due]'));
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 0);
});

test('explicit due-review click makes one bounded start request and identifies its practice mode', async () => {
  const waiting = deferred(); let wait = false;
  const ui = await page((path, body) => wait && path === '/api/session/' ? waiting.promise : undefined);
  wait = true;
  const first = ui.node('[data-review-due]').emit('click');
  assert.equal(ui.node('[data-review-due]').disabled, true);
  await ui.node('[data-review-due]').emit('click');
  waiting.resolve(json({ ok: true })); await first;
  const starts = ui.requests.filter(r => r.body?.action === 'start');
  assert.equal(starts.length, 1);
  assert.deepEqual(starts[0].body, { action: 'start', topic: 'origins', level: 'foundations', reviewDue: true });
  assert.match(ui.node('[data-step]').textContent, /Scheduled practice review/);
  assert.equal(ui.node('[data-review-due]').disabled, false);
});

test('failed progress refresh clears stale due controls and recommendations, then recovers', async () => {
  let failed = false;
  const ui = await page((path, body) => failed && body?.action === 'progress' ? json({ ok: false, error: 'Unavailable' }, 503) : undefined);
  failed = true; await ui.context.reloadProgress();
  assert.equal(ui.node('[data-review-due]').hidden, true);
  assert.equal(ui.node('[data-due-note]').hidden, true);
  assert.equal(ui.node('[data-continue]').hidden, true);
  assert.equal(ui.node('[data-next-reason]').textContent, '');
  assert.equal(ui.node('[data-topics]').querySelector('.topic-progress').textContent, 'Progress unavailable');
  assert.equal(ui.node('[data-progress-retry]').hidden, false);
  failed = false; await ui.context.reloadProgress();
  assert.equal(ui.node('[data-review-due]').hidden, false);
  assert.equal(ui.node('[data-continue]').hidden, false);
});

test('a stale due suggestion offers a fresh progress read instead of repeating the empty start', async () => {
  const ui = await page((path, body) => body?.action === 'start' ? json({ ok: false, code: 'STUDY_REVIEW_EMPTY', error: 'No concepts are due. Reload progress, or choose ordinary practice.' }, 400) : undefined);
  await ui.node('[data-review-due]').emit('click');
  assert.match(ui.node('[data-error-text]').textContent, /ordinary practice/);
  await ui.node('[data-retry]').emit('click');
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 1);
  assert.ok(ui.requests.filter(r => r.body?.action === 'progress').length >= 2);
});
