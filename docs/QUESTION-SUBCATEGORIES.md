# Topics within the eight categories

BANK-010. The initial 44-topic structure and 32-row classification batch merged in [#344](https://github.com/GEEKProtocol0110/geek-protocol-hq/pull/344) at `3189d922dccc5091de431a5cee9a4eafe9fd8fcb`. This December 8 follow-up candidate clarifies manual filing rules and adds 51 classifications. No Study/Practice UI or ranked selection change is included.

The founder asked whether subcategories within the eight existing categories would be wise, then approved organizing the existing corpus. Preserve all eight main categories and use four to six stable topics in each. The complete 44-topic map and actual coverage are in [QUESTION-TOPIC-COVERAGE.md](QUESTION-TOPIC-COVERAGE.md).

## What exists already

The bank already has legacy category/subcategory labels, and Study already has 11 guided topics with 537 concepts. Many imports use broad labels such as History, Technology or Movies; others carry unrelated publisher labels. A broad tag is not enough to identify a learning objective, establish category suitability or certify a fact. The existing Study topics stay intact; the proposed broader grouping must not replace their IDs, progress records or lesson paths.

The initial batch read complete stems and options for four existing rows in each main category. The December 8 batch reads 51 more (four per category plus 19 wallet-key and recovery objectives), for 83 total. The original 32 category/topic/hash/reason decisions are preserved exactly. Each record now retains its actual classification date, and the ledger/taxonomy are versioned together at 1.1. Decisions remain **topic classification only**, with an objective-specific reason and SHA-256 of the original prompt/options/correct-index tuple. No new fact checking, review-status promotion, source assertion, replacement identity, difficulty change or retirement is made. Draft and practice-only rows retain those states. Every original question file remains byte-for-byte unchanged; the decisions live in a separate server-only editorial ledger.

## Primary-topic rules

Assign one primary topic according to what answering the question tests. Console, PC, retro era, franchise and publisher can later be secondary filters: those attributes overlap and do not form a clean primary hierarchy. For example:

- A game evolution rule belongs to Gameplay & mechanics; a fictional ranch owner belongs to Characters & worlds.
- An artist credit belongs to Comics / Creators & comic history even when the character is Marvel. A character relationship belongs to the relevant publisher story topic.
- A browser storage-lifetime question belongs to Software & data; a privacy-choice objective belongs to Security & privacy.
- A flight milestone belongs to History / Science & exploration even if it happened in the United States. A U.S. founding-document objective belongs to U.S. history. For general events, use the period topic; use the more specific objective where it applies.
- Identifying a science-fiction film belongs to Film & television; identifying a fictional speaker belongs to Characters & worlds.

Keep uncertain or off-category questions unassigned and refer them to BANK-009. Do not use a catch-all General topic to hide unsuitable content. Categorization is not a factual verdict: for example, a first-role claim or broad cultural-custom claim can have a clear topic while still requiring context and primary-source review. No automatic keyword labeling is included.

## Overlap rules in version 1.1

The category-scoped `classificationRules` in the taxonomy are written guidance for a human reviewer, not an automatic classifier. The December 3/4 Geek Bot handoff on [#225](https://github.com/GEEKProtocol0110/geek-protocol-hq/issues/225) reports Question Bot's overlap findings and confirms the first 32 assignments fit. Its full off-repository tie-break proposal is not attached there. The rules below are this maintainer's explicit implementation addressing those reported findings, for review in the follow-up PR.

| Overlap | Filing rule |
| --- | --- |
| History themes, U.S. and periods | Science/exploration and civilian/social-change objectives take their specific topic; a battle-command objective stays conflict history. U.S. history covers founding documents, national institutions and national civic policy, not every event with a U.S. location. Remaining general events use before 1500, 1500–1799 and 1800 onward. Modern world includes non-war political/economic/everyday events. These are editorial filing boundaries. |
| Movies people versus craft | A contributor identity or actor-to-character casting relationship goes to Cast & filmmakers, including voice performers and composers. A technique, technical term, song or other musical work goes to Filmcraft & music. Plot motivation stays Stories & characters. |
| Pop culture celebrity versus work | A music work takes Music & performers; a show, episode or in-world television objective takes Television & streaming, even when its imported label says Celebrities. Other entertainer biography/career objectives take Celebrities & entertainment. |
| Main-category edges | Use the registered active bank, not an ID prefix or publisher label. Classifying a voice credit already in Movies does not move it into Pop culture because its ID starts with that legacy prefix. Suspected duplicates, unsuitable objectives and uncertain main-category fit remain BANK-009 review; no automatic moves or retirements. |
| Shared local topic slugs | Topic IDs remain local to their category. Reports now provide unique `category/topic` keys; existing slugs and all 44 names are preserved. |

Comics creator credits take priority over publisher/medium, game-world questions take priority over incidental console mentions, and Kaspa independent-node verification is separated from application-facing builder tools. Storage behavior and protective privacy boundaries stay distinct in Technology. Exact guidance and allowed topic references are checked in the taxonomy.

## Repeatable checks and review queue

`npm run questions:topics -- --write` regenerates the server-only coverage JSON and aggregate Markdown view. `npm run questions:topics` checks both; it is included in `questions:check` and the existing full CI verify job. Runtime APIs never import these maintenance records.

- `server/question-audit/topic-taxonomy.json`: stable category-scoped topic IDs, names, scope descriptions and written tie-break guidance.
- `server/question-audit/topic-assignments.json`: manually read existing IDs, primary topics, grading hashes, reasons and classification dates, with an explicit maintainer review role.
- `server/question-audit/topic-coverage.json`: whole-corpus/taxonomy/ledger digests, classified versus unassigned counts, legacy-label inventory and up to 12 next-review IDs per main category. Legacy labels do not automatically create assignments.

Reject duplicate primaries, unknown category/topic pairs, missing or retired IDs, invalid or future classification dates, mismatched ledger/taxonomy versions, invalid rule references and stale wording/grading decisions. Source metadata changes regenerate the report without changing grading. Topic counts and source-qualified topic counts stay separate; the latter reuse the full existing readiness rules, including canonical identity, source/explanation/date/difficulty checks and practice-only exclusion. These are internal records, not independent educational certification.

## Staged rollout

1. Preserve the merged 44-topic map and 32 initial decisions. Review the version 1.1 overlap rules and the 51-row December 8 batch; retain the existing bank-first factual audit.
2. Continue bounded topic classification during BANK-009 review. Use the coverage report to identify thin topics and unsuitable imports. Group all 8,427 existing active-file rows deliberately; the current candidate leaves 8,344 unassigned and does not claim to have classified the bank.
3. Prepare topic selection for Study and unranked Practice, with server-side allowlists and distinct-concept capacity checks. A provisional starting threshold is **20 source-qualified distinct concepts per topic** (four five-question sets). Capacity alone cannot establish factual/editorial acceptance or enable a topic; actual UX, repeat/refresh rules and independent acceptance need their own implementation checks. Wallets & security now has 20 source-qualified classified concepts, meeting this proposed quantity threshold; it does not establish beginner-tier capacity, a completed semantic/factual review or UI acceptance. All `practiceSelectable` values in this maintenance report remain false.
4. Preserve the existing mixed-category ranked behavior while designing any later balancing changes. Do not split ranked leaderboards, alter the selection weights from this taxonomy, or expose question IDs/answer keys through a public catalog. Future topic progress must retain existing Study records and distinguish practice coverage from measured mastery.

The 1,000-reviewed-per-category CCE hold, private-ranked cutover, payouts, token settlement and owner-MFA setup remain separate. This work adds no subscription, AI activation, database schema, player tracking or provider setting.

## Validation

Initial #344 verification and release are recorded in that PR. The December 8 focused topic/readiness/triage checks pass 16/16, including preservation of the initial 32 decisions and the wallet capacity gate remaining off. Current coverage is 44 topics, 83 classified rows, 47 source-qualified classified concepts and 8,344 unassigned rows. All 30 question files, 810 qualifying reviews, existing Study paths/progress and runtime selection remain unchanged. Supporting local and exact-head hosted results are recorded in [the follow-up review record](TOPIC-REVIEW-2026-12-08.md) and its PR. No local full-suite, new-topic UI, independent review of the new batch, merge or deployment result is inferred from these source checks.
