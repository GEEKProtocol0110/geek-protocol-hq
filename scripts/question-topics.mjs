import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { categoryFiles } from '../server/question-categories.js';
import { categoryNames, evaluateBankReadiness } from '../server/question-bank-readiness.js';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const topicGradingHash = q => digest([q.prompt, q.options, q.correctIndex]);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export const scopedTopicKey = (category, topic) => `${category}/${topic}`;

// Maintenance only: classification never alters a bank, selects a run, promotes a
// draft or treats a legacy publisher's generic category as a reviewed topic.
export function buildTopicCoverage(banks, taxonomy, assignments) {
  const ids = Object.keys(categoryFiles);
  assert.equal(taxonomy.schema, 1); assert.equal(assignments.schema, 1);
  assert.match(taxonomy.version, /^1\.\d+$/);
  assert.equal(assignments.version, taxonomy.version, 'Taxonomy and ledger versions must agree');
  assert.ok(typeof assignments.reviewerRole === 'string' && assignments.reviewerRole.length >= 25);
  assert.equal(taxonomy.crossCategoryPolicy?.automaticMoves, false);
  assert.equal(taxonomy.crossCategoryPolicy?.classifyByIdPrefix, false);
  assert.equal(taxonomy.runtimeEnabled, false);
  assert.equal(taxonomy.proposedPracticeMinimum, 20);
  assert.ok(validDate(taxonomy.reviewedAt) && validDate(assignments.reviewedAt));
  assert.ok(taxonomy.reviewedAt <= assignments.reviewedAt);
  assert.deepEqual(taxonomy.categories.map(c => c.id), ids, 'Taxonomy must retain all eight main categories in order');
  const known = new Map();
  for (const c of taxonomy.categories) {
    assert.ok(c.topics.length >= 4 && c.topics.length <= 6, c.id);
    assert.equal(new Set(c.topics.map(t => t.id)).size, c.topics.length, 'Duplicate topic');
    for (const t of c.topics) {
      assert.match(t.id, /^[a-z]+(?:-[a-z]+)*$/);
      assert.ok(typeof t.name === 'string' && t.name.trim());
      assert.ok(typeof t.scope === 'string' && t.scope.length >= 20);
    }
    known.set(c.id, new Set(c.topics.map(t => t.id)));
    assert.ok(Array.isArray(c.classificationRules) && c.classificationRules.length > 0, 'Written tie-break guidance required');
    const rules = new Set();
    for (const rule of c.classificationRules) {
      assert.match(rule.id, /^[a-z]+(?:-[a-z]+)*$/);
      assert.ok(!rules.has(rule.id), 'Duplicate category rule'); rules.add(rule.id);
      assert.ok(typeof rule.guidance === 'string' && rule.guidance.length >= 40);
      assert.ok(Array.isArray(rule.topicIds) && rule.topicIds.length > 0);
      assert.ok(rule.topicIds.every(id => known.get(c.id).has(id)), 'Rule references an unknown topic');
    }
  }
  const readiness = evaluateBankReadiness(banks, assignments.reviewedAt);
  const byCategory = new Map(ids.map(c => [c, new Map(banks[c].map(q => [q.id, q]))]));
  assert.ok(Array.isArray(assignments.records));
  const seen = new Set(), tagged = new Map(ids.map(c => [c, []]));
  const empty = Object.fromEntries(ids.map(c => [c, []]));
  for (const record of assignments.records) {
    assert.ok(known.get(record.category)?.has(record.topic), 'Unknown category/topic');
    const key = `${record.category}:${record.id}`;
    assert.ok(!seen.has(key), 'Duplicate primary topic assignment'); seen.add(key);
    const q = byCategory.get(record.category).get(record.id);
    assert.ok(q, 'Assignments must reference active rows, never retired or missing IDs');
    assert.equal(record.gradingHash, topicGradingHash(q), `Stale topic assignment: ${record.id}`);
    assert.ok(typeof record.reason === 'string' && record.reason.trim().length >= 25, 'An objective-specific reason is required');
    assert.ok(validDate(record.classifiedAt) && record.classifiedAt <= assignments.reviewedAt, 'Invalid classification date');
    // Reuse the full existing readiness predicate, including dates, practice-only,
    // canonical identity, explanations, sources, unique options and difficulty.
    const sourceQualified = evaluateBankReadiness({ ...empty, [record.category]: [q] }, assignments.reviewedAt).reviewed === 1;
    tagged.get(record.category).push({ record, q, sourceQualified });
  }
  const categories = taxonomy.categories.map(c => {
    const rows = banks[c.id], selected = tagged.get(c.id);
    const legacy = new Map();
    for (const q of rows) {
      const label = q.subcategory || q.topic || q.category || '(missing)';
      legacy.set(label, (legacy.get(label) || 0) + 1);
    }
    const topics = c.topics.map(t => {
      const grouped = selected.filter(x => x.record.topic === t.id);
      const concepts = new Set(grouped.map(x => x.q.conceptId || x.q.id));
      const qualified = new Set(grouped.filter(x => x.sourceQualified).map(x => x.q.conceptId || x.q.id));
      const qualifiedByConcept = new Map(grouped.filter(x => x.sourceQualified).map(x => [x.q.conceptId || x.q.id, x.q]));
      const qualifiedDifficulty = { easy: 0, medium: 0, hard: 0 };
      for (const q of qualifiedByConcept.values()) qualifiedDifficulty[q.difficulty] += 1;
      return { ...t, key: scopedTopicKey(c.id, t.id), topicTaggedRows: grouped.length, topicTaggedConcepts: concepts.size,
        sourceQualifiedTaggedConcepts: qualified.size, sourceQualifiedDifficulty: qualifiedDifficulty,
        meetsProposedPracticeMinimum: qualified.size >= taxonomy.proposedPracticeMinimum,
        practiceSelectable: false };
    });
    const unassigned = rows.filter(q => !seen.has(`${c.id}:${q.id}`));
    return { id: c.id, name: categoryNames[c.id], activeRows: rows.length,
      sourceQualifiedRows: readiness.categories.find(r => r.id === c.id).reviewed,
      topicTaggedRows: selected.length, unassignedRows: unassigned.length,
      legacyLabels: [...legacy].sort(([a], [b]) => order(a, b)).map(([label, count]) => ({ label, count })),
      nextTopicReview: unassigned.map(q => q.id).sort(order).slice(0, 12), topics };
  });
  return { schema: 1, method: 'manual-objective-topics-v1', asOf: assignments.reviewedAt,
    taxonomyVersion: taxonomy.version, assignmentVersion: assignments.version,
    corpusHash: digest(banks), taxonomyHash: digest(taxonomy), assignmentsHash: digest(assignments),
    runtimeEnabled: false, automaticClassification: false, factualAuditComplete: false,
    proposedPracticeMinimum: taxonomy.proposedPracticeMinimum,
    interpretation: 'Topic classification is not factual approval. Generic legacy labels are inventory only. Counts use the existing source-readiness rules as of the review date. No topic filter or ranked-selection change is enabled.',
    totals: { activeRows: readiness.active, sourceQualifiedRows: readiness.reviewed,
      topicTaggedRows: assignments.records.length,
      unassignedRows: readiness.active - assignments.records.length,
      topics: categories.reduce((n, c) => n + c.topics.length, 0),
      sourceQualifiedTaggedConcepts: categories.reduce((n, c) => n + c.topics.reduce((m, t) => m + t.sourceQualifiedTaggedConcepts, 0), 0) },
    categories };
}

export function topicCoverageMarkdown(report) {
  const count = value => value.toLocaleString('en-US');
  const lines = [
    '# Eight-category topic coverage', '',
    'Generated by `npm run questions:topics -- --write`. Server-only question/answer text is excluded from this view.', '',
    `As of ${report.asOf} (taxonomy/ledger v${report.taxonomyVersion}): **${count(report.totals.topics)} topics**, **${count(report.totals.topicTaggedRows)} manually classified rows**, **${count(report.totals.unassignedRows)} rows awaiting topic review**. Only ${count(report.totals.sourceQualifiedTaggedConcepts)} classified concepts also meet the existing internal source-readiness rules.`, '',
    'Topic classification does not fact-check or promote drafts. Written tie-break guidance supports manual review; it does not automatically label questions. Legacy labels are not accepted automatically. Existing Study paths and ranked question selection are unchanged. Topic Practice is not enabled; 20 reviewed distinct concepts per topic is a proposed initial capacity threshold, not sufficient editorial acceptance.', '',
    '| Category | Topics | Classified / active rows |', '| --- | --- | ---: |',
    ...report.categories.map(c => `| ${c.name} | ${c.topics.map(t => t.name).join('; ')} | ${count(c.topicTaggedRows)} / ${count(c.activeRows)} |`), '',
    '| Category / topic | Classified rows | Source-qualified concepts | Easy | Medium | Hard |', '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...report.categories.flatMap(c => c.topics.map(t => `| ${c.name} / ${t.name} | ${t.topicTaggedRows} | ${t.sourceQualifiedTaggedConcepts} | ${t.sourceQualifiedDifficulty.easy} | ${t.sourceQualifiedDifficulty.medium} | ${t.sourceQualifiedDifficulty.hard} |`)), '',
    'Review scope, overlap rules, readiness boundaries and the staged rollout are in [QUESTION-SUBCATEGORIES.md](QUESTION-SUBCATEGORIES.md).', ''
  ];
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.ok(process.argv.slice(2).every(arg => arg === '--write'), 'Usage: node scripts/question-topics.mjs [--write]');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const banks = Object.fromEntries(Object.entries(categoryFiles).map(([c, files]) => [c, files.flatMap(f => read(`server/questions/${f}`).questions)]));
  const report = buildTopicCoverage(banks, read('server/question-audit/topic-taxonomy.json'), read('server/question-audit/topic-assignments.json'));
  const outputs = new Map([
    ['server/question-audit/topic-coverage.json', JSON.stringify(report, null, 2) + '\n'],
    ['docs/QUESTION-TOPIC-COVERAGE.md', topicCoverageMarkdown(report)]
  ]);
  for (const [path, text] of outputs) {
    if (process.argv.includes('--write')) writeFileSync(path, text);
    else assert.equal(readFileSync(path, 'utf8'), text, `Stale topic coverage: ${path}; run npm run questions:topics -- --write`);
  }
  console.log(JSON.stringify({ ...report.totals, runtimeEnabled: false, automaticClassification: false }));
}
