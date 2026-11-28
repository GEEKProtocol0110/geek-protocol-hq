# HQ analytics and game paths — UX-037

## Problem and change

The November 28 report only measured an older subset of HQ. The Games hub and board games lack both the script and route permission; several newer discovery pages are also omitted. Low `/play/` counts cannot establish that homepage visitors abandoned all games. This correction cannot recreate missing historical traffic or promise more visitors.

From main `814461e`, add script coverage and strict route permission to 49 public pages. Exclude sign-in, support forms, legal/privacy pages, operations and unknown paths. Keep production host checks, beforeSend payload reconstruction, query/fragment removal, DNT/GPC and the same-origin provider endpoint. Preserve the whitepaper generator so a rebuild retains coverage.

The homepage now offers Chess, Memory Grid and All games directly beside its existing first-step area. The daily quiz and beginner lesson remain primary. Links work without JavaScript, wrap on narrow screens and have 44px targets and visible keyboard focus.

Only three coarse counters are added: Home path selected (five choices), Quiz started and Quiz saved (fixed mode/category). Starts follow successful new-run confirmation; saves require a confirmed finish and completed round. Resume/render/failure do not count, and repeated save confirmations are deduplicated in page memory. Provider failure cannot interrupt gameplay. No persistent tracking state or economic/account changes. Board-page visits remain page views, not proof of board play. The privacy notice describes the counters.

## Verification and release

Source checks, published PR/head and hosted results are recorded below as completed. Live baseline browser inspection verified the existing Daily deep link and Server ready state without performing a wallet operation. Candidate browser and physical-device acceptance are distinct.

After release compare page views, homepage choices and confirmed quiz starts/saves over the same interval. Treat custom events as approximate activity counters, not unique people or a linked user funnel. Old versus new page totals have different coverage. Reporting depends on the account analytics entitlement and browser blocking; no plan/billing settings change.

Source validation passed: 1,011 application tests with required isolated Redis 7.2.17/concurrency two, plus 18 offline signer tests (1,029 total), zero failures/skips. All remaining verify components passed: questions/audit, collection/archive, economy stress, 340 security assertions, repository, continuity, site, whitepaper and directory. All three dependency audits report zero vulnerabilities. Generated page formatting was normalized with site:write, then site/whitepaper checks passed. Exact published head, hosted checks and release result are maintained in the PR review record.


## Release evidence — November 28, 2026

- [PR #328](https://github.com/GEEKProtocol0110/geek-protocol-hq/pull/328) published head `bc33118b811a50d0c64955ab6464512bfbb88cf8`, tree `3adce55aba3aa19e59eaa7d5ade36bf82e871540`, exactly matches locally verified commit `421be08`. Security verification [46164705706](https://github.com/GEEKProtocol0110/geek-protocol-hq/actions/runs/46164705706) and both Vercel build statuses passed.
- Squash merge `712697fea21dfc6f358541c726f5fbc2b71e29a0`; production `dpl_N2os6g9e6WUgDVV6ZUJLQdZPSt6J` READY on that merge with `geekprotocol.xyz` and `www.geekprotocol.xyz`.
- Canonical HTTP 200 body comparisons match all 49 opted-in pages plus `/assets/analytics.js`, `/assets/home.css`, `/play/assets/game.js` and `/privacy/`; analytics SDK endpoint returns 200.
- Desktop preview displays shortcuts and opens a playable Chess board. Production browser verifies new shortcuts and the Chess destination without overwriting its existing saved game. Physical-phone acceptance remains separate.
- Vercel aggregate_events returned one `Home path selected` event from the live release check. That verifies ingestion of this test click; it does not establish organic conversion or future traffic growth. Quiz counters have source regression evidence, not a production run created for this release.
- This follow-up changes continuity documentation only; hosted results for that exact documentation head are retained in its PR. All runtime bytes remain the verified #328 release.
