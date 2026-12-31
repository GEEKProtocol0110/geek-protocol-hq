# Suggested Study reviews

LEARN-001 — December 30, 2026

Status: internally verified source candidate, prepared for review. Not merged, deployed, independently reviewed or pilot-accepted. Exact candidate commit and hosted checks belong in the pull request record.

## Problem and behavior

The founder's future-of-learning direction calls for individualized teaching and evidence of usable knowledge. Current HQ already provides authored A.C.E. lessons, source-linked feedback, canonical concept records, saved mistakes and separate-run confidence. It does not suggest when to revisit a previously correct concept. Building a competing progress store would duplicate those foundations.

This bounded first step adds an optional due-practice path using the existing latest correct-answer time and streak. Review is suggested after one, three or seven days as the correct-run streak grows. The schedule is a provisional product rule, not a validated memory model, an independent retention assessment or an accreditation standard. Existing confidence labels remain practice signals. Repeated exposure to the same question can improve recognition without demonstrating transfer; a future outcome pilot needs fresh held-out tasks and its own approval and evaluation design.

Progress recommendations choose saved mistakes first, due concepts next, and then new topic coverage. Study offers a separate button for up to five due concepts, ordered by the oldest suggested review. Ordinary practice and exact missed-run review retain their current behavior. Progress links focus the appropriate control without starting or answering a run. Learners may choose another topic or ordinary practice at any time.

## Scope and authority

The December 30 discussion and follow-up requests authorize continuing the learning blueprint toward a reviewable change. The implementation choice is to improve authored Study scheduling within existing private feedback. It does not interpret that direction as selecting a remote model, accepting new cost or data-processing terms, activating live AI, appointing pilot staff, recruiting learners, accepting school partnerships, or releasing production. DR-034/DR-041's remote tutor pause and ACE-001 activation prerequisites remain.

No record schema migration, new learner event, analytics event, retention extension on reads, model integration, question-bank change or financial activation is part of this candidate. The existing 180-day feedback retention and 24-hour run retention remain. No public chain record or new institution-facing learner collection is added. CCE targets, contributor amounts, private-ranked isolation, settlement and collection ownership remain as recorded.

## Implementation

- `server/study-review.js`: pure schedule calculation; invalid or future answer times do not create due reviews.
- `server/study-progress.js`: derived due counts, times and readable recommendation reasons; no database write.
- `server/study-curriculum.js`: explicit due selection from the existing reviewed canonical bank, separate from saved mistakes and normal practice.
- `server/study.js`: validates mutually exclusive review selectors and retains existing server grading, session ownership, deletion guards and atomic answer commit.
- Study and Profile clients: explain due suggestions, present explicit controls, preserve no-auto-start links, and clear stale controls when a progress refresh fails.

No question content, answer key, source-review status, economic flag or authentication control is changed. The test fixture gains simple class matching to execute the shipped Study client; it is not a real browser or physical-device rendering test.

## Validation record

Final focused verification: 79 tests passed, zero failures or skips, covering schedule boundaries, malformed/future times, selection scope/order/cap, mistake priority, private caller isolation, response answer privacy, duplicate submissions and rescheduling, no progress write on reads, explicit browser controls, deep links, busy state and progress-outage recovery. Existing Study grading, review, concurrency, content and Profile regressions are included.

Broader local verification passed: 1,148 application tests with required isolated Redis 7.2.5 and concurrency two, plus 18 separate offline signer checks, all with zero failures/skips. All remaining repository verify components and the directory check passed, including 341 security assertions. The final focused 79-test run also covers empty-due recovery and clearing stale topic hints. Hosted checks remain pending at this source checkpoint. Real learner retention, independent assessment, production delivery, real-browser appearance and actual-phone acceptance are not established by these local checks.

## Next decision

Inspect the candidate's exact diff and checks, review the UI on a phone-sized viewport and an actual phone, and decide whether to release the practice suggestion. Before any learner-outcome study, use the existing [pilot charter](continuity/PILOT-CHARTER.md) to appoint the accountable owner, approve assessments and consent/privacy arrangements, set success/stop rules, and define handling of missing follow-ups. The proposed adult Kaspa/digital-safety pilot has not begun.
