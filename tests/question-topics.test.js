import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { categoryFiles } from '../server/question-categories.js';
import { buildTopicCoverage, topicCoverageMarkdown, topicGradingHash } from '../scripts/question-topics.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const taxonomy = () => read('server/question-audit/topic-taxonomy.json');
const bank = () => Object.fromEntries(Object.keys(categoryFiles).map(c => [c, []]));
const question = (id = 'fixture-1') => ({ id, conceptId: id, category: 'Kaspa', subcategory: 'Kaspa',
  prompt: 'Which synthetic answer belongs to this fixture?', options: ['Alpha', 'Beta', 'Gamma', 'Delta'], correctIndex: 0,
  source: 'https://example.test/evidence', funFact: 'An original explanatory fixture sentence.',
  reviewStatus: 'source-checked', reviewedAt: '2026-12-01', difficulty: 'easy' });
const assignment = q => ({ category: 'kaspa', id: q.id, topic: 'wallets-security', gradingHash: topicGradingHash(q), reason: 'The synthetic classification explicitly tests the selected topic objective.', classifiedAt: '2026-12-08' });
const ledger = records => ({ schema: 1, version: '1.1', reviewedAt: '2026-12-08', reviewerRole: 'Maintainer performing objective classification only', records });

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
  assert.deepEqual(topic.sourceQualifiedDifficulty, { easy: 20, medium: 0, hard: 0 });
  assert.equal(report.categories[0].nextTopicReview.length, 12);
  assert.equal(report.totals.unassignedRows, 20);
});

test('the committed classification batches cover every category, have no stale decisions and emit only aggregate public documentation', () => {
  const banks = Object.fromEntries(Object.entries(categoryFiles).map(([c, files]) => [c, files.flatMap(f => read(`server/questions/${f}`).questions)]));
  const before = JSON.stringify(banks), t = taxonomy(), assignments = read('server/question-audit/topic-assignments.json');
  const report = buildTopicCoverage(banks, t, assignments);
  assert.deepEqual(read('server/question-audit/topic-coverage.json'), report);
  assert.equal(report.totals.topicTaggedRows, 83); assert.equal(report.totals.activeRows, Object.values(banks).reduce((n, rows) => n + rows.length, 0));
  assert.equal(report.totals.sourceQualifiedTaggedConcepts, 47);
  for (const c of report.categories) assert.equal(c.topicTaggedRows, c.id === 'kaspa' ? 27 : 8);
  const keys = report.categories.flatMap(c => c.topics.map(t => t.key));
  assert.equal(new Set(keys).size, 44, 'Repeated local slugs remain uniquely category-scoped');
  assert.ok(keys.includes('video-games/characters-worlds')); assert.ok(keys.includes('science-fiction/characters-worlds'));
  const wallet = report.categories[0].topics.find(t => t.id === 'wallets-security');
  assert.equal(wallet.sourceQualifiedTaggedConcepts, 20); assert.equal(wallet.meetsProposedPracticeMinimum, true);
  assert.equal(Object.values(wallet.sourceQualifiedDifficulty).reduce((sum, count) => sum + count, 0), 20);
  assert.equal(wallet.practiceSelectable, false);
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

test('the original 32 manual decisions retain their exact category, topic, grading hash and reasons', () => {
  const records = read('server/question-audit/topic-assignments.json').records;
  const original = records.filter(r => r.classifiedAt === '2026-12-02');
  assert.equal(original.length, 32); assert.equal(records.filter(r => r.classifiedAt === '2026-12-08').length, 51);
  const digest = createHash('sha256').update(JSON.stringify(original.map(r => [r.category, r.id, r.topic, r.gradingHash, r.reason]))).digest('hex');
  assert.equal(digest, '3254edac66ddaa19485380cc8c2aeb437d1fbd2baef759b9660ca9a01b4bc97c');
});

test('dated/versioned decisions and written guidance reject invalid provenance or implicit category moves', () => {
  const q = question(), banks = bank(); banks.kaspa = [q];
  for (const mutate of [r => { delete r.classifiedAt; }, r => { r.classifiedAt = '2026-12-09'; }, r => { r.classifiedAt = '2026-02-30'; }]) {
    const r = assignment(q); mutate(r); assert.throws(() => buildTopicCoverage(banks, taxonomy(), ledger([r])), /classification date/);
  }
  const l = ledger([assignment(q)]); l.version = '1.0';
  assert.throws(() => buildTopicCoverage(banks, taxonomy(), l), /versions must agree/);
  for (const mutate of [t => { t.crossCategoryPolicy.automaticMoves = true; }, t => { t.crossCategoryPolicy.classifyByIdPrefix = true; },
    t => { t.categories[0].classificationRules[0].topicIds = ['not-a-topic']; },
    t => { t.categories[0].classificationRules.push(t.categories[0].classificationRules[0]); },
    t => { t.categories[0].classificationRules = []; }]) {
    const t = taxonomy(); mutate(t); assert.throws(() => buildTopicCoverage(banks, t, ledger([assignment(q)])));
  }
});

test('overlap examples follow explicit manual decisions rather than imported labels, identity prefixes or incidental words', () => {
  const records = read('server/question-audit/topic-assignments.json').records;
  const expected = [
    ['movies', 'POP-N-f9b081c8be26-Rc38649ac9a', 'cast-filmmakers'],
    ['movies', 'MOV-N-82da6aa0f393-Rd4e8f40a52', 'filmcraft-music'],
    ['pop-culture', 'POP-N-2246df0b494b', 'music-performers'],
    ['pop-culture', 'POP-N-678462dad02b', 'television-streaming'],
    ['history', 'HIS-N-3162317504ab-R74ba9dca52', 'modern-conflict'],
    ['history', 'HIST-0051-R59a3297a82', 'modern-conflict'],
    ['comics', 'COM-N-6cb46d5e3dbd', 'creators-history'],
    ['kaspa', 'KASPA-0752', 'mining-nodes'],
    ['video-games', 'VG-0008', 'characters-worlds']
  ];
  for (const [category, id, topic] of expected) assert.equal(records.find(r => r.id === id && r.category === category)?.topic, topic);
  const report = read('server/question-audit/topic-coverage.json');
  assert.equal(report.automaticClassification, false); assert.equal(report.runtimeEnabled, false);
});
