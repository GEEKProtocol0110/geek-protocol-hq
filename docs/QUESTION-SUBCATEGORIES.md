# Topics within the eight categories

BANK-010, December 2, 2026. First source candidate: taxonomy, 32 manually classified existing rows and repeatable coverage checks. No Study/Practice UI or ranked selection change is released by this batch.

The founder asked whether subcategories within the eight existing categories would be wise, then approved organizing the existing corpus. Preserve all eight main categories and use four to six stable topics in each. The complete proposed 44-topic map and actual coverage are in [QUESTION-TOPIC-COVERAGE.md](QUESTION-TOPIC-COVERAGE.md).

## What exists already

The bank already has legacy category/subcategory labels, and Study already has 11 guided topics with 537 concepts. Many imports use broad labels such as History, Technology or Movies; others carry unrelated publisher labels. A broad tag is not enough to identify a learning objective, establish category suitability or certify a fact. The existing Study topics stay intact; the proposed broader grouping must not replace their IDs, progress records or lesson paths.

This batch reads complete stems and options for four existing rows in each main category. Its decisions are **topic classification only**, with an objective-specific reason and SHA-256 of the original prompt/options/correct-index tuple. No new fact checking, review-status promotion, source assertion, replacement identity, difficulty change or retirement is made. Draft and practice-only rows retain those states. Every original question file remains byte-for-byte unchanged; the decisions live in a separate server-only editorial ledger.

## Primary-topic rules

Assign one primary topic according to what answering the question tests. Console, PC, retro era, franchise and publisher can later be secondary filters: those attributes overlap and do not form a clean primary hierarchy. For example:

- A game evolution rule belongs to Gameplay & mechanics; a fictional ranch owner belongs to Characters & worlds.
- An artist credit belongs to Comics / Creators & comic history even when the character is Marvel. A character relationship belongs to the relevant publisher story topic.
- A browser storage-lifetime question belongs to Software & data; a privacy-choice objective belongs to Security & privacy.
- A flight milestone belongs to History / Science & exploration even if it happened in the United States. A U.S. founding-document objective belongs to U.S. history. For general events, use the period topic; use the more specific objective where it applies.
- Identifying a science-fiction film belongs to Film & television; identifying a fictional speaker belongs to Characters & worlds.

Keep uncertain or off-category questions unassigned and refer them to BANK-009. Do not use a catch-all General topic to hide unsuitable content. Categorization is not a factual verdict: for example, a first-role claim or broad cultural-custom claim can have a clear topic while still requiring context and primary-source review. No automatic keyword labeling is included.

## Repeatable checks and review queue

`npm run questions:topics -- --write` regenerates the server-only coverage JSON and aggregate Markdown view. `npm run questions:topics` checks both; it is included in `questions:check` and the existing full CI verify job. Runtime APIs never import these maintenance records.

- `server/question-audit/topic-taxonomy.json`: stable category-scoped topic IDs, names and scope descriptions.
- `server/question-audit/topic-assignments.json`: manually read existing IDs, primary topics, grading hashes and reasons.
- `server/question-audit/topic-coverage.json`: whole-corpus/taxonomy/ledger digests, classified versus unassigned counts, legacy-label inventory and up to 12 next-review IDs per main category. Legacy labels do not automatically create assignments.

Reject duplicate primaries, unknown category/topic pairs, missing or retired IDs, invalid dates and stale wording/grading decisions. Source metadata changes regenerate the report without changing grading. Topic counts and source-qualified topic counts stay separate; the latter reuse the full existing readiness rules, including canonical identity, source/explanation/date/difficulty checks and practice-only exclusion. These are internal records, not independent educational certification.

## Staged rollout

1. Review the 44-topic map and this first 32-row classification batch. Preserve historical data and the existing bank-first audit.
2. Continue bounded topic classification during BANK-009 review. Use the coverage report to identify thin topics and unsuitable imports. Group all 8,427 existing active-file rows deliberately; this batch leaves 8,395 unassigned and does not claim to have classified the bank.
3. Prepare topic selection for Study and unranked Practice, with server-side allowlists and distinct-concept capacity checks. A provisional starting threshold is **20 source-qualified distinct concepts per topic** (four five-question sets). Capacity alone cannot establish factual/editorial acceptance or enable a topic; actual UX, repeat/refresh rules and independent acceptance need their own implementation checks. All `practiceSelectable` values in this maintenance report remain false.
4. Preserve the existing mixed-category ranked behavior while designing any later balancing changes. Do not split ranked leaderboards, alter the selection weights from this taxonomy, or expose question IDs/answer keys through a public catalog. Future topic progress must retain existing Study records and distinguish practice coverage from measured mastery.

The 1,000-reviewed-per-category CCE hold, private-ranked cutover, payouts, token settlement and owner-MFA setup remain separate. This work adds no subscription, AI activation, database schema, player tracking or provider setting.

## Validation

Local validation passes: 13 focused topic/readiness/triage checks (six new topic checks), 18 offline signer checks, all question/audit/catalog/readiness/triage/topic generators, continuity, site, repository, collection/archive, economy, whitepaper, directory and 341 security assertions. All 30 original question files match the base commit bytes exactly. The full application suite is reserved for the existing required hosted CI run; no local full-suite result is claimed. Hosted full CI, merge/deployment, new-topic UI and device acceptance are separate evidence. The first script run reports 44 topics, 32 classified rows, 12 source-qualified classified concepts and 8,395 rows awaiting topic review. It does not change the existing 810 qualifying reviews or Study's 537 concepts.
