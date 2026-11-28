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
