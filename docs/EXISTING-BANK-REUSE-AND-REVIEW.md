# Reuse and review the existing Alpha bank

BANK-009, November 30, 2026. Main-based source candidate; not a private-ranked cutover.

DR-040 preserves the founder's November 13 direction from held #286: retain and audit the existing corpus for learning and openly known-question Alpha play. Published questions cannot become confidential retroactively. Future token competition, real private content approval and the 1,000-reviewed-per-category CCE goal keep their separate prerequisites.

The review tools originally lived in #286 on top of held #200. This candidate brings only the existing-bank inventory, tests and full verification workflow onto current main. It does not import the private-ranked runtime, configure a private source or authorize either held branch's release. #286's fake-bank rehearsal remains on that separate branch.

## Inventory and review queue

`npm run questions:triage` checks the generated server-only `server/question-audit/review-queue.json`. Regenerate with `npm run questions:triage -- --write` after an editorial change. `questions:check`, and therefore `verify`, reject a stale queue.

After the November 30 batch:

- 8,427 active-file rows: 8,213 selectable Alpha questions and 214 practice-only drafts.
- 885 source-check tags, of which 810 satisfy the stricter readiness rules.
- 7,542 rows lack a source-check tag; 7,403 are selectable drafts.
- 7,190 further qualifying reviews are needed across eight per-category targets.

The deterministic next batch contains up to 25 existing draft IDs per category, prioritizing clinical wording, superlatives and unit-system scope. It lists IDs and reasons, without question/answer text or private content. These signals do not prove a question wrong, certify an unflagged question or automatically change content. Tagged content and practice-only drafts also retain their separate review obligations.

A reviewer checks the complete question, every distractor, primary evidence, explanation, category, difficulty and neighboring concepts. Correct existing grading can be retained with evidence. A corrected grading identity must be retired lookup-only, with a new identity for any replacement. Semantic duplicates share their surviving concept so older saved IDs also exclude that fact in later rounds. Preserve attribution and historical grading.

## Verification boundary

The CI verify job runs the full `npm run verify` chain, including triage, all application/offline signer checks, question/audit/catalog/readiness, collection/archive, repository, economy, continuity, site and whitepaper checks. Pinned Actions, read-only permissions, required real Redis and all three dependency audits remain; checkout credential persistence is disabled.

Passing a workflow does not itself establish required-check enforcement, independent editing, complete factual/semantic coverage, measured difficulty or device acceptance. No payout, CCE, migration, provider configuration or real private-bank activation is included. See [the first review batch](EXISTING-BANK-REVIEW-2026-11-30.md).
