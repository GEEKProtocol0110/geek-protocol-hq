const DAY = 24 * 60 * 60 * 1000;

// Suggested practice intervals, not a retention assessment or mastery standard.
// Reuse the existing latest answer and separate-run streak; no new learner data.
export const studyReview = (record, now = Date.now()) => {
  if (record?.lastCorrect !== true || !Number.isSafeInteger(record.lastAnsweredAt)
    || record.lastAnsweredAt <= 0 || record.lastAnsweredAt > now) return { nextReviewAt: null, due: false };
  const streak = Number.isSafeInteger(record.streak) && record.streak > 0 ? record.streak : 1;
  const days = streak >= 3 ? 7 : streak === 2 ? 3 : 1;
  const nextReviewAt = record.lastAnsweredAt + days * DAY;
  return { nextReviewAt, due: nextReviewAt <= now };
};
