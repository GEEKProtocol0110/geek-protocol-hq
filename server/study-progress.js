import { redis } from './redis.js';
import { playerIdFor } from './session.js';
import { studyBank, studyTopics } from './study-curriculum.js';
import { loadQuestionBank } from './questions.js';
import { studyReview } from './study-review.js';

export const STUDY_PROGRESS_TTL = 60 * 60 * 24 * 180;
export const studyProgressKey = session => `geek:study-progress:${playerIdFor(session)}`;

export const readStudyRecords = async session => {
  const raw = await redis('HGETALL', studyProgressKey(session));
  const entries = Array.isArray(raw) ? Array.from({ length: raw.length / 2 }, (_, i) => [raw[i * 2], raw[i * 2 + 1]]) : Object.entries(raw || {});
  const allowed = new Set(studyBank().map(q => q.conceptId));
  const aliases = new Map();
  for (const bank of new Set(studyTopics.map(t => t.bank || 'kaspa'))) for (const [id, q] of loadQuestionBank(bank).byId) aliases.set(id, q.conceptId);
  const records = {};
  for (const [id, value] of entries) {
    const concept = aliases.get(id) || id;
    if (!allowed.has(concept)) continue;
    try {
      const r = JSON.parse(value);
      // Use the most recent observation, without inventing a combined mastery streak.
      if (Number.isInteger(r.attempts) && r.attempts > 0 && typeof r.lastCorrect === 'boolean'
        && (!records[concept] || Number(r.lastAnsweredAt || 0) > Number(records[concept].lastAnsweredAt || 0))) records[concept] = r;
    } catch { /* Ignore malformed historical records. */ }
  }
  return records;
};

export const studyProgress = (records, now = Date.now()) => {
  const concepts = studyBank().filter(q => records[q.conceptId]).map(q => {
    const r = records[q.conceptId];
    return { id: q.conceptId, topic: studyTopics.find(t => t.category === q.topic).id, prompt: q.prompt, attempts: r.attempts, correctAttempts: r.correctAttempts, lastAnsweredAt: r.lastAnsweredAt, stage: !r.lastCorrect ? 'review' : r.streak >= 2 ? 'confidence' : 'practicing', ...studyReview(r, now) };
  });
  const topics = studyTopics.map(t => {
    const own = concepts.filter(c => c.topic === t.id);
    return { id: t.id, total: studyBank().filter(q => q.topic === t.category).length, explored: own.length, review: own.filter(c => c.stage === 'review').length, due: own.filter(c => c.due).length, confidence: own.filter(c => c.stage === 'confidence').length };
  });
  const next = topics.find(t => t.review) || topics.find(t => t.due) || topics.find(t => t.explored < t.total) || topics.find(t => t.confidence < t.total) || topics[0];
  const reason = next.review ? 'Revisit concepts from your latest incorrect answers.'
    : next.due ? 'Some previously correct concepts are ready for another practice check.'
      : next.explored < next.total ? 'Explore concepts you have not practiced in this topic.'
        : 'Try another practice run to revisit this topic.';
  return { total: studyBank().length, explored: concepts.length, review: concepts.filter(c => c.stage === 'review').length, due: concepts.filter(c => c.due).length, confidence: concepts.filter(c => c.stage === 'confidence').length, topics, concepts, next: { topic: next.id, name: studyTopics.find(t => t.id === next.id).name, review: next.review > 0, reviewDue: !next.review && next.due > 0, reason }, retentionDays: 180, note: 'Practice feedback, not a qualification or proof of mastery. Confidence means correct answers in at least two separate practice runs since the last mistake. Suggested reviews use 1-, 3-, then 7-day gaps; they do not measure retention.' };
};
