import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientFixture, deferred, aborted, json } from './helpers/client-fixture.js';
const source = readFileSync(new URL('../public/play/assets/game.js', import.meta.url), 'utf8');
const id = 'a'.repeat(40), key = 'geek_hq_ranked_run_v1';
const profile = { xp: 60, balance: 0, bestRound: 0, bestScore: 0, totalRuns: 0, progression: { level: 1, prestige: 0 } };
const state = (status = 'question') => ({ ok: true, profile, run: { id, mode: 'daily', category: 'kaspa', round: 1, completedRound: status === 'question' ? 0 : 1, questionIndex: 0, questionCount: 5, maxRounds: 1, correct: 1, streak: 1, totalScore: status === 'question' ? 0 : 1500, roundScore: 1500, startBalance: 0, fees: 0, rewards: 0, status, answeredReview: [{ prompt: 'A graded question', selected: 'One', answer: 'One', correct: true, sourceState: 'Reviewed' }] }, question: status === 'question' ? { token: 'synthetic-token', number: 1, prompt: 'A learning question', options: ['One', 'Two', 'Three', 'Four'], topic: 'Kaspa', difficulty: 'easy', sourceState: 'SOURCE-REVIEWED', expiresAt: Date.now() + 15000, serverNow: Date.now(), durationMs: 15000 } : null,
  result: { correct: true, answer: 'One', correctIndex: 0, streak: 1, scoreAdded: 1500 }, roundResult: status === 'between-rounds' ? { correct: 1, answered: 5, roundScore: 1500, xpEarned: 60, reward: 0, label: 'DAILY SIGNAL' } : null });
const page = async (intercept = () => undefined, saved = null) => {
  const storage = new Map(saved ? [[key, saved]] : []), requests = [], tracked = [];
  const ui = clientFixture(async (path, options = {}) => {
    const body = options.body && JSON.parse(options.body); requests.push({ path, body });
    const response = intercept(path, options, body); if (response !== undefined) return response;
    if (path.startsWith('/api/leaderboard')) return json({ entries: [] });
    if (path === '/api/session') return json({ ok: true });
    if (!body) return json({ profile });
    return json(state());
  }, { localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } });
  ui.window.location = { search: '?mode=daily' }; ui.window.GEEK_QUESTION_COUNTS = { kaspa: 100 };
  ui.window.GeekAnalytics = { track: (name, data) => tracked.push({ name, ...data }) };
  ui.window.scrollTo = () => {}; ui.window.confirm = () => true;
  ui.window.setTimeout = ui.context.setTimeout; ui.window.clearTimeout = ui.context.clearTimeout;
  ui.window.setInterval = () => 1; ui.window.clearInterval = () => {};
  const screens = ['start', 'quiz', 'result', 'complete'].map(name => { const n = ui.node(`[data-screen="${name}"]`); const classes = new Set(); n.classList = { toggle(k, value) { value ? classes.add(k) : classes.delete(k); }, contains: k => classes.has(k) }; return n; });
  const all = ui.document.querySelectorAll;
  ui.document.querySelectorAll = selector => selector === '.screen' ? screens : all(selector);
  const answers = ui.node('[data-answers]'); let markup = '', buttons = [];
  Object.defineProperty(answers, 'innerHTML', { get: () => markup, set: value => { markup = value; buttons = [...value.matchAll(/data-answer="(\d)"/g)].map(match => { const button = ui.make('button'); button.dataset.answer = match[1]; button.classList.add = () => {}; return button; }); } });
  answers.querySelectorAll = selector => selector === '.answer' ? buttons : [];
  ui.run(source.replace('  initialize();\n})();', '  globalThis.actions = { startNewRun, answerQuestion, nextQuestion, reconnectRun, finishRun }; globalThis.startup = initialize();\n})();'));
  await ui.context.startup; return { ...ui, requests, storage, tracked };
};

test('quiz counters follow successful writes, omit private state and deduplicate saved confirmations', async () => {
  const ui = await page((path, options, body) => body?.action === 'finish' ? json({ ...state('finished'), leaderboard: { entries: [] } }) : undefined);
  assert.deepEqual(ui.tracked, []);
  await ui.context.actions.startNewRun();
  assert.deepEqual(ui.tracked, [{ name: 'Quiz started', mode: 'daily', category: 'kaspa' }]);
  await ui.context.actions.finishRun(true); await ui.context.actions.finishRun(true);
  assert.deepEqual(ui.tracked, [{ name: 'Quiz started', mode: 'daily', category: 'kaspa' }, { name: 'Quiz saved', mode: 'daily', category: 'kaspa' }]);
  const recovered = await page(path => path.includes('runId=') ? json(state('between-rounds')) : undefined, id);
  await recovered.context.actions.reconnectRun(); assert.deepEqual(recovered.tracked, []);
});

test('failed starts are not play counts and an analytics outage cannot interrupt a confirmed game', async () => {
  const lost = await page((path, options, body) => body?.action === 'start' ? Promise.reject(new Error('Reply lost')) : undefined);
  await lost.context.actions.startNewRun(); assert.deepEqual(lost.tracked, []);
  const ui = await page(); ui.window.GeekAnalytics.track = () => { throw Error('Provider unavailable'); };
  await ui.context.actions.startNewRun();
  assert.equal(ui.node('[data-question]').textContent, 'A learning question');
  assert.equal(ui.node('[data-ranked-recovery]').hidden, true);
});

test('a lost start reply stores only a recovery pointer and reconnects without a second start', async () => {
  const ui = await page((path, options, body) => body?.action === 'start' ? Promise.reject(new TypeError('Reply lost')) : path.includes('resume=1') ? json(state()) : undefined);
  await ui.context.actions.startNewRun(); assert.equal(ui.storage.get(key), 'pending');
  assert.equal(ui.node('[data-ranked-recovery]').hidden, false); assert.equal(ui.node('[data-start]').disabled, true);
  assert.equal(ui.document.activeElement, ui.node('[data-ranked-recovery]'));
  await ui.context.actions.reconnectRun(); assert.equal(ui.storage.get(key), id);
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 1);
  assert.equal(ui.node('[data-question]').textContent, 'A learning question');
});

test('an unconfirmed answer locks writes; read-only reconnect offers a manual next action', async () => {
  const ui = await page((path, options, body) => body?.action === 'answer' ? Promise.reject(new TypeError('Reply lost')) : path.includes('runId=') ? json(state('awaiting-next')) : undefined);
  await ui.context.actions.startNewRun(); await ui.context.actions.answerQuestion(0); await ui.context.actions.answerQuestion(1);
  assert.equal(ui.requests.filter(r => r.body?.action === 'answer').length, 1);
  await ui.context.actions.reconnectRun(); assert.equal(ui.node('[data-ranked-next]').hidden, false);
  assert.match(ui.node('[data-feedback]').textContent, /Your answer was correct/);
  assert.equal(ui.requests.filter(r => r.body?.action === 'next').length, 0);
});

test('recovered round review and finish preserve one score and a saved-progress destination', async () => {
  const ui = await page((path, options, body) => path.includes('runId=') ? json(state('between-rounds')) : body?.action === 'finish' ? json({ ...state('finished'), leaderboard: { entries: [] } }) : undefined, id);
  await ui.context.actions.reconnectRun(); assert.match(ui.node('[data-round-review]').innerHTML, /A graded question/);
  assert.equal(ui.document.activeElement, ui.node('[data-result-title]'));
  await ui.context.actions.finishRun(true); assert.equal(ui.node('[data-final-score]').textContent, '1,500'); assert.equal(ui.storage.has(key), false);
  assert.equal(ui.document.activeElement, ui.node('[data-complete-title]'));
});

test('an expired saved run enables a new run after the server confirms it is absent', async () => {
  const ui = await page(path => path.includes('runId=') ? json({ error: 'Run expired.' }, 404) : undefined, id);
  await ui.context.actions.reconnectRun(); assert.equal(ui.storage.has(key), false); assert.equal(ui.node('[data-start]').disabled, false);
  await ui.context.actions.startNewRun(); assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 1);
});

test('repeated next and reconnect clicks do not duplicate pending requests', async () => {
  const next = deferred();
  const ui = await page((path, options, body) => body?.action === 'next' ? next.promise : path.includes('runId=') ? json(state('awaiting-next')) : undefined, id);
  await ui.context.actions.reconnectRun(); const pending = ui.context.actions.nextQuestion();
  await ui.context.actions.nextQuestion(); await ui.context.actions.reconnectRun();
  assert.equal(ui.requests.filter(r => r.body?.action === 'next').length, 1);
  next.resolve(json(state())); await pending;
});

test('a stalled answer response body times out and offers recovery without repeating its mutation', async () => {
  const ui = await page((path, options, body) => body?.action === 'answer' ? { ok: true, json: () => aborted(options.signal) } : undefined);
  await ui.context.actions.startNewRun(); const pending = ui.context.actions.answerQuestion(0); await new Promise(resolve => setImmediate(resolve)); ui.expire(); await pending;
  assert.match(ui.node('[data-ranked-recovery-status]').textContent, /too long/);
  assert.equal(ui.requests.filter(r => r.body?.action === 'answer').length, 1);
});

test('saved and recovered runs link to their matching mode and category without starting another game', async () => {
  const payload = state('between-rounds'); payload.run.category = 'technology'; payload.run.mode = 'speed';
  const ui = await page(path => path.includes('runId=') ? json(payload) : undefined, id);
  // Add the shipped links before reconnecting to a different game context.
  const board = ui.node('[data-public-board-link]');
  await ui.context.actions.reconnectRun();
  assert.equal(board.href, '/leaderboard/?source=hq&mode=speed&category=technology');
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 0);
  const html = readFileSync(new URL('../public/play/index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/data-public-board-link/g) || []).length, 2);
  assert.match(html, /id="result-title" tabindex="-1"/);
  assert.match(html, /id="complete-title" tabindex="-1"/);
  assert.match(html, /Keep learning →/);
});


test('an answer is visibly selected before a delayed reply and is cleared only after grading', async () => {
  const waiting = deferred();
  const ui = await page((path, options, body) => body?.action === 'answer' ? waiting.promise : undefined);
  await ui.context.actions.startNewRun();
  const buttons = ui.node('[data-answers]').querySelectorAll('.answer');
  const pending = ui.context.actions.answerQuestion(1);
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
  assert.ok(buttons.every(b => b.disabled));
  await ui.context.actions.answerQuestion(0);
  assert.equal(ui.requests.filter(r => r.body?.action === 'answer').length, 1);
  waiting.resolve(json(state())); await pending;
  assert.ok(buttons.every(b => b.getAttribute('aria-pressed') === 'false'));
});

test('choosing another quiz after Daily opens Speed setup without starting a new run', async () => {
  const ui = await page((path, options, body) => body?.action === 'finish' ? json({ ...state('finished'), leaderboard: { entries: [] } }) : undefined);
  await ui.context.actions.startNewRun(); await ui.context.actions.finishRun(true);
  await ui.node('[data-new-run]').emit('click');
  assert.match(ui.node('[data-selected-mode]').textContent, /Speed Signal/);
  assert.equal(ui.node('#timed-games').open, true);
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').length, 1);
  await ui.context.actions.startNewRun();
  assert.equal(ui.requests.filter(r => r.body?.action === 'start').at(-1).body.mode, 'speed');
});
