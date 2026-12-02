import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { categoryFiles } from '../server/question-categories.js';
import { buildTopicCoverage, topicCoverageMarkdown, topicGradingHash } from '../scripts/question-topics.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const taxonomy = () => read('server/question-audit/topic-taxonomy.json');
const bank = () => Object.fromEntries(Object.keys(categoryFiles).map(c => [c, []]));
const question = (id = 'fixture-1') => ({ id, conceptId: id, category: 'Kaspa', subcategory: 'Kaspa',
  prompt: 'Which synthetic answer belongs to this fixture?', options: ['Alpha', 'Beta', 'Gamma', 'Delta'], correctIndex: 0,
  source: 'https://example.test/evidence', funFact: 'An original explanatory fixture sentence.',
  reviewStatus: 'source-checked', reviewedAt: '2026-12-01', difficulty: 'easy' });
const assignment = q => ({ category: 'kaspa', id: q.id, topic: 'wallets-security', gradingHash: topicGradingHash(q), reason: 'The synthetic classification explicitly tests the selected topic objective.' });
const ledger = records => ({ schema: 1, reviewedAt: '2026-12-02', records });

test('topics cover the existing eight categories without changing bank objects, grading or generic-label classification', () => {
  const banks = bank(), q = question(), broad = question('fixture-2'); banks.kaspa = [q, broad];
  broad.prompt = 'Which different synthetic objective belongs to this broad label?';
  const before = JSON.stringify(banks), assignments = ledger([assignment(q)]);
  const report = buildTopicCoverage(banks, taxonomy(), assignments);
  assert.equal(JSON.stringify(banks), before);
  assert.equal(report.totals.topics, 44); assert.equal(report.totals.topicTaggedRows, 1); assert.equal(report.totals.unassignedRows, 1);
  assert.equal(report.totals.sourceQualifiedRows, 2); assert.equal(report.totals.sourceQualifiedTaggedConcepts, 1);
  assert.deepEqual(report.categories[0].nextTopicReview, ['fixture-2']);
  assert.deepEqual(report.categories[0].legacyLabels, [{ label: 'Kaspa', count: 2 }]);
  for (const c of report.categories) for (const t of c.topics) assert.equal(t.practiceSelectable, false);
  assert.equal(report.runtimeEnabled, false); assert.equal(report.automaticClassification, false);
});

test('source readiness stays independent: topic tagging never promotes drafts, practice-only, aliased or future-dated rows', () => {
  for (const mutate of [q => { q.reviewStatus = 'draft-needs-human-review'; }, q => { q.practiceOnly = true; },
    q => { q.conceptId = 'historical-other-id'; }, q => { q.reviewedAt = '2027-01-01'; },
    q => { q.source = ''; }, q => { q.funFact = ''; }, q => { q.options[3] = q.options[2]; }]) {
    const banks = bank(), q = question(); mutate(q); banks.kaspa = [q];
    const report = buildTopicCoverage(banks, taxonomy(), ledger([assignment(q)]));
    assert.equal(report.totals.topicTaggedRows, 1); assert.equal(report.totals.sourceQualifiedTaggedConcepts, 0);
  }
});

test('grading or wording changes invalidate an earlier topic decision; source metadata changes refresh coverage', () => {
  const banks = bank(), q = question(); banks.kaspa = [q]; const records = ledger([assignment(q)]);
  for (const mutate of [q => { q.prompt += ' Changed objective'; }, q => { q.options.reverse(); }, q => { q.correctIndex = 1; }]) {
    const changed = structuredClone(banks); mutate(changed.kaspa[0]);
    assert.throws(() => buildTopicCoverage(changed, taxonomy(), records), /Stale topic assignment/);
  }
  const original = buildTopicCoverage(banks, taxonomy(), records); q.reviewStatus = 'draft';
  const changed = buildTopicCoverage(banks, taxonomy(), records);
  assert.notEqual(changed.corpusHash, original.corpusHash); assert.equal(changed.totals.sourceQualifiedTaggedConcepts, 0);
});

test('unknown topics, duplicate primaries, missing/retired IDs and malformed taxonomies fail closed', () => {
  const q = question(), banks = bank(); banks.kaspa = [q];
  for (const rows of [[assignment(q), assignment(q)], [{ ...assignment(q), id: 'retired-or-missing' }],
    [{ ...assignment(q), category: 'history' }], [{ ...assignment(q), topic: 'nonexistent' }], [{ ...assignment(q), reason: '' }]]) {
    assert.throws(() => buildTopicCoverage(banks, taxonomy(), ledger(rows)));
  }
  for (const mutate of [t => { t.categories.pop(); }, t => { t.categories[0].topics.pop(); t.categories[0].topics.pop(); t.categories[0].topics.pop(); },
    t => { t.categories[0].topics[1].id = t.categories[0].topics[0].id; }, t => { t.runtimeEnabled = true; },
    t => { t.reviewedAt = '2026-02-30'; }, t => { t.proposedPracticeMinimum = 1; }]) {
    const t = taxonomy(); mutate(t); assert.throws(() => buildTopicCoverage(banks, t, ledger([assignment(q)])));
  }
});

test('a capacity count alone cannot turn topic Practice on, and the next review list stays bounded', () => {
  const banks = bank(); banks.kaspa = Array.from({ length: 40 }, (_, i) => ({ ...question(`fixture-${String(i).padStart(2, '0')}`), prompt: `Which synthetic objective number ${i} belongs here?` }));
  const report = buildTopicCoverage(banks, taxonomy(), ledger(banks.kaspa.slice(0, 20).map(assignment)));
  const topic = report.categories[0].topics.find(t => t.id === 'wallets-security');
  assert.equal(topic.meetsProposedPracticeMinimum, true); assert.equal(topic.practiceSelectable, false);
  assert.equal(report.categories[0].nextTopicReview.length, 12);
  assert.equal(report.totals.unassignedRows, 20);
});

test('the committed 32-row batch covers every category, has no stale decisions and emits only aggregate public documentation', () => {
  const banks = Object.fromEntries(Object.entries(categoryFiles).map(([c, files]) => [c, files.flatMap(f => read(`server/questions/${f}`).questions)]));
  const before = JSON.stringify(banks), t = taxonomy(), assignments = read('server/question-audit/topic-assignments.json');
  const report = buildTopicCoverage(banks, t, assignments);
  assert.deepEqual(read('server/question-audit/topic-coverage.json'), report);
  assert.equal(report.totals.topicTaggedRows, 32); assert.equal(report.totals.activeRows, Object.values(banks).reduce((n, rows) => n + rows.length, 0));
  assert.equal(report.totals.sourceQualifiedTaggedConcepts, 12);
  for (const c of report.categories) assert.equal(c.topicTaggedRows, 4);
  assert.equal(JSON.stringify(banks), before);
  const markdown = topicCoverageMarkdown(report);
  assert.equal(readFileSync('docs/QUESTION-TOPIC-COVERAGE.md', 'utf8'), markdown);
  for (const c of Object.values(banks)) for (const q of c) {
    assert.equal(markdown.includes(q.id), false, `No question ID in public coverage view: ${q.id}`);
    assert.equal(markdown.includes(q.prompt), false, `No prompt in public coverage view: ${q.id}`);
  }
  assert.equal(JSON.stringify(report).includes('correctIndex'), false);
  assert.equal(JSON.stringify(report).includes('options'), false);
});
