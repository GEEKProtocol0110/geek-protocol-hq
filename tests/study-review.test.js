import test from 'node:test';
import assert from 'node:assert/strict';
import { studyReview } from '../server/study-review.js';
import { studyProgress } from '../server/study-progress.js';
import { studyBank, pickStudyQuestions } from '../server/study-curriculum.js';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 30, 15);
const record = (days, extra = {}) => ({ attempts: 1, correctAttempts: 1, lastCorrect: true, lastAnsweredAt: now - days * DAY, streak: 1, ...extra });

test('suggested Study review is due exactly at the interval and never establishes retention', () => {
  for (const [streak, days] of [[1, 1], [2, 3], [3, 7], [30, 7]]) {
    const r = record(days, { streak });
    assert.deepEqual(studyReview(r, now - 1), { nextReviewAt: now, due: false });
    assert.deepEqual(studyReview(r, now), { nextReviewAt: now, due: true });
  }
  for (const r of [undefined, record(10, { lastCorrect: false }), record(0, { lastAnsweredAt: null }), record(0, { lastAnsweredAt: '1' }), record(0, { lastAnsweredAt: -1 }), record(0, { lastAnsweredAt: Infinity }), record(-1)]) {
    assert.deepEqual(studyReview(r, now), { nextReviewAt: null, due: false });
  }
  assert.equal(studyReview(record(1, { streak: '100' }), now).due, true, 'invalid streak cannot postpone review');
});

test('Study recommends mistakes, then due reviews, then new coverage without mutating saved feedback', () => {
  const pool = studyBank().filter(q => q.topic === 'Wallets & Addresses');
  const records = { [pool[0].conceptId]: record(2) };
  const snapshot = JSON.stringify(records);
  const due = studyProgress(records, now);
  assert.equal(due.due, 1);
  assert.equal(due.next.topic, 'wallets', 'due review precedes unseen topics');
  assert.equal(due.next.reviewDue, true);
  assert.match(due.next.reason, /previously correct/);
  assert.equal(due.concepts[0].stage, 'practicing');
  assert.equal(due.confidence, 0);
  assert.equal(JSON.stringify(records), snapshot);
  records[pool[1].conceptId] = record(0, { lastCorrect: false, streak: 0 });
  const mistakes = studyProgress(records, now);
  assert.equal(mistakes.review, 1); assert.equal(mistakes.due, 1);
  assert.equal(mistakes.next.review, true); assert.equal(mistakes.next.reviewDue, false);
  assert.match(mistakes.next.reason, /incorrect answers/);
  assert.match(studyProgress({}, now).next.reason, /not practiced/);
});

test('due review contains only eligible concepts from its topic, oldest first and capped at five', () => {
  const pool = studyBank().filter(q => q.topic === 'Wallets & Addresses').slice(0, 8);
  const records = Object.fromEntries(pool.map((q, i) => [q.conceptId, record(10 - i)]));
  const elsewhere = studyBank().find(q => q.topic !== 'Wallets & Addresses');
  records[elsewhere.conceptId] = record(90);
  records[pool[6].conceptId] = record(20, { lastCorrect: false });
  records[pool[7].conceptId] = record(0);
  const ids = pickStudyQuestions('wallets', 'foundations', records, false, true, now);
  assert.deepEqual(ids, pool.slice(0, 5).map(q => q.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(pickStudyQuestions('wallets', 'mixed', {}, false, true, now), []);
  assert.throws(() => pickStudyQuestions('wallets', 'mixed', records, true, true, now), /INVALID_REQUEST/);
  const review = pickStudyQuestions('wallets', 'mixed', records, true, false, now);
  assert.deepEqual(review, [pool[6].id], 'saved-mistake semantics remain separate');
});

test('correct practice reschedules a review while a mistake returns to the saved-mistake path', () => {
  const q = studyBank()[0];
  const first = record(1);
  assert.equal(studyProgress({ [q.conceptId]: first }, now).due, 1);
  const correct = { ...first, attempts: 2, correctAttempts: 2, streak: 2, lastAnsweredAt: now };
  const progress = studyProgress({ [q.conceptId]: correct }, now);
  assert.equal(progress.due, 0); assert.equal(progress.confidence, 1);
  assert.equal(progress.concepts[0].nextReviewAt, now + 3 * DAY);
  const wrong = studyProgress({ [q.conceptId]: { ...correct, lastCorrect: false, streak: 0 } }, now);
  assert.equal(wrong.due, 0); assert.equal(wrong.review, 1); assert.equal(wrong.confidence, 0);
  assert.equal(wrong.concepts[0].nextReviewAt, null);
});
