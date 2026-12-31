# Decision register

Generated from the maintained JSON by `npm run continuity:write`. Update the source record, then regenerate. [Start Here](../../START-HERE.md).

Founder direction, earlier product boundaries, implementation choices, proposals and unresolved questions retain distinct labels. Append a superseding record when changing a decision.

## DR-001: HQ is the central project record

**implementation-choice** · 2026-10-15.

Keep the canonical HQ repo as the continuation entry point; index component repos rather than create another competing master.

Basis: Founder requested this repo or a repo to preserve continuity; this is the maintainer's reversible implementation choice.

Evidence: [START-HERE.md](../../START-HERE.md).

## DR-002: Keep the bank-first CCE hold

**founder-direction** · 2026-10-15.

Require 1,000 legitimate source-reviewed concepts in each of eight categories before CCE resumes, plus separately approved economy rules.

Basis: Founder direction retained by PR #111; 500 is the completed intermediate Kaspa milestone.

Evidence: [docs/BANK-FIRST-STORE.md](../../docs/BANK-FIRST-STORE.md).

## DR-003: Contributor amount is not selected

**unresolved** · 2026-10-15.

1 or 5 GEEK are examples only. Do not convert a planning amount into a payable promise.

Basis: Founder requires small rewards; rate, funded budget and qualification are unfinished.

Evidence: [docs/BANK-FIRST-STORE.md](../../docs/BANK-FIRST-STORE.md).

## DR-004: Keep game credits and real settlement separate

**existing-boundary** · 2026-10-15.

Public Alpha credits are internal; treasury settlement and collection ownership remain disabled.

Basis: Existing product and audit boundaries.

Evidence: [docs/ECONOMY-PROTOCOL.md](../../docs/ECONOMY-PROTOCOL.md), [docs/COLLECTIBLE-PROTOCOL.md](../../docs/COLLECTIBLE-PROTOCOL.md).

## DR-005: Preserve the five-tier 500-Geek collection

**superseded** · 2026-10-15.

The edition plan is 500 in Common/Rare/Epic/Legendary/Mythic, separate from question counts.

Basis: Existing founder collection direction and manifest.

Evidence: [docs/GEEK-500-ART-BIBLE.md](../../docs/GEEK-500-ART-BIBLE.md).

## DR-006: Plan for schools and public service over fifty years

**founder-direction** · 2026-10-15.

Preserve school integration, government contracting and public-service/military refresher learning and rewards as a staged long-term ambition.

Basis: Founder request October 15, 2026. No contract, accreditation or implementation is implied.

Evidence: [docs/continuity/VISION-2076.md](../../docs/continuity/VISION-2076.md).

## DR-007: Pilot one learning outcome before institution-wide expansion

**proposal** · 2026-10-15.

Start with a bounded instructor-supported course and measured retention; expand after evidence.

Basis: Maintainer proposal for delivering the founder's long-term direction.

Evidence: [docs/continuity/PILOT-CHARTER.md](../../docs/continuity/PILOT-CHARTER.md).

## DR-008: Keep institutional learning usable without a wallet

**proposal** · 2026-10-15.

Use nonfinancial recognition first in a pilot; evaluate optional funded rewards separately with the institution.

Basis: Maintainer proposal, aligned with the current guest-first learning path; not a final institutional reward policy.

Evidence: [docs/continuity/INSTITUTIONAL-PATH.md](../../docs/continuity/INSTITUTIONAL-PATH.md).

## DR-009: Founding duration needs originals

**unresolved** · 2026-10-15.

Preserve the founder's 23-hour recollection and the earlier assistant kit's approximately 29-hour claim as unresolved; do not certify either.

Basis: Original conversation timestamps and deliverable inventory are not ingested.

Evidence: [docs/continuity/ARCHIVE-GUIDE.md](../../docs/continuity/ARCHIVE-GUIDE.md).

## DR-010: Succession is not yet assigned

**unresolved** · 2026-10-15.

Document the succession process now; the founder must appoint real trusted custodians privately.

Basis: A role description is not an account transfer or legal succession instrument.

Evidence: [docs/continuity/SUCCESSION.md](../../docs/continuity/SUCCESSION.md).

## DR-011: Mirror GEEK deployment tokenomics in GEEKT

**founder-direction** · 2026-10-15.

For TN10 rehearsal, mirror the pinned Mainnet maximum of 144 billion, 100,000 per mint, eight decimals and zero premint. Keep a separate test ticker, network and deployment identity.

Basis: Founder questioned the smaller test-supply proposal on October 15; it had not been deployed. Deployment-field parity is separate from wallet approval, rewards and settlement.

Evidence: [docs/TESTNET-ASSET-SETUP.md](../../docs/TESTNET-ASSET-SETUP.md), [docs/testnet/geekt-deploy.json](../../docs/testnet/geekt-deploy.json), [server/mint.js](../../server/mint.js).

## DR-013: Use GIGA/A.C.E. across HQ and revise seasonal decoration

**founder-direction** · 2026-10-16.

Reuse established GIGA and A.C.E. character art across public HQ pages, add more cosmic/coder character and richer per-page holiday decoration, remove the space-animation button, and remove MLK Day and Juneteenth from selectable/automatic themes. Preserve motion preferences and game clarity.

Basis: Founder request October 16, 2026; this visual scope does not resume the separate paused collection-art production draft.

Evidence: [docs/HOLIDAY-THEMES.md](../../docs/HOLIDAY-THEMES.md).

## DR-014: Reduce character prominence while more GIGA/A.C.E. art is pending

**founder-direction** · 2026-10-16.

Dial back the repeated GIGA/A.C.E. art and emphasize space/neon/glitch/coder backgrounds. Remove the new per-page character panels and large home portrait; retain established story contexts. Keep the revised holiday catalog, richer seasonal styling and removed motion button.

Basis: Founder correction October 16 after reviewing PR #131: more character artwork will be supplied later. This supersedes the broad character-prominence choice, not the retained holiday direction.

Evidence: [docs/HOLIDAY-THEMES.md](../../docs/HOLIDAY-THEMES.md). Supersedes DR-013.

## DR-015: Kaspa onboarding ecosystem and playful discoveries

**founder-direction** · 2026-10-16.

Position Geek Protocol as a Kaspa onboarding ecosystem built for Proof of Learning. Add modest optional Easter eggs that fit the Grid, preserving the dialed-back character direction and all learning/reward boundaries.

Basis: Founder clarified the ecosystem identity and asked about Easter eggs/fun on October 16, 2026.

Evidence: [docs/GRID-DISCOVERIES.md](../../docs/GRID-DISCOVERIES.md).

## DR-012: 500 character concepts, each with five rarity artworks

**founder-direction** · 2026-10-15.

Plan 500 Geek character concepts with Common, Rare, Epic, Legendary and Mythic artwork for every concept: 2,500 distinct planned images. This corrects the earlier interpretation of 500 total editions. Artwork count does not determine collectible copies per artwork, mint supply or acquisition allocations.

Basis: Founder clarified October 15, 2026: “So you see the direction I went with the 500 geek. 2500 different images.” Three supplied five-tier sets demonstrate the intended structure. Runtime manifest migration remains COLL-001 work. Recovered into main during October 16 PR reconciliation; later fourth-set intake remains preserved in paused PR #120. No art production or runtime migration resumed.

Evidence: [docs/GEEK-500-COLLECTION-STRUCTURE.md](../../docs/GEEK-500-COLLECTION-STRUCTURE.md), [docs/PR-RECONCILIATION.md](../../docs/PR-RECONCILIATION.md), [docs/continuity/pr-reconciliation.json](../../docs/continuity/pr-reconciliation.json). Supersedes DR-005.

## DR-016: Regroup around beta loose ends, preservation and the reviewed learning path

**founder-direction** · 2026-10-16.

Reconcile older PRs and current roadmap first, then close remaining beta evidence and independent backup/provider-recovery evidence, continue reviewed Kaspa content, complete the existing manual Testnet receipt pilot and inspect ecosystem components. Preserve paused art and all economic/security holds.

Basis: Founder asked to regroup around the roadmap and loose ends, then approved the proposed roadmap-housekeeping/PR-reconciliation step on October 16. This does not authorize a new wallet, mainnet settlement, art production, recruitment or provider cutover.

Evidence: [docs/ROADMAP-CHECKPOINT.md](../../docs/ROADMAP-CHECKPOINT.md), [docs/PR-RECONCILIATION.md](../../docs/PR-RECONCILIATION.md).

## DR-017: Refresh all page metadata and prioritize device access, GEEKT and A.C.E. readiness

**founder-direction** · 2026-10-17.

Update HQ page/link metadata, investigate Amazon Silk enrollment, preserve a path for growing reviewed question content and plan A.C.E. as part of the product and operational automation. Complete the existing GEEKT pilot; existing proof, publication and Mainnet settlement holds remain applicable.

Basis: Founder request October 17: two essential suggestions and five system improvements; confirmed Amazon Silk on the family tablet. This establishes product direction, not completed device pairing, a model service or automatic token signing.

Evidence: [docs/PLATFORM-NEXT-STEPS.md](../../docs/PLATFORM-NEXT-STEPS.md), [docs/site-pages.json](../../docs/site-pages.json).

## DR-018: Implement nearby same-player approval without inventing family roles

**implementation-choice** · 2026-10-17.

Implement a passkey-approved same-player tablet session with fresh proof, bounded single-use requests, explicit same-player consent and revocation. Parent/child relationships, email recovery, ACE model provisioning and autonomous settlement remain separate.

Basis: Founder Make it so on October 17 authorizes work on the two-essential/five-system roadmap. This implementation shares the existing player explicitly; it does not establish parental authority or grant a tablet fresh account-management proof.

Evidence: [docs/TRUSTED-DEVICE-ACCESS.md](../../docs/TRUSTED-DEVICE-ACCESS.md), [docs/PLATFORM-NEXT-STEPS.md](../../docs/PLATFORM-NEXT-STEPS.md).

## DR-019: Simplify login after the device-access usability regression

**founder-direction** · 2026-10-17.

Prioritize returning Sign in and guest play. Keep new-player saving, device linking, wallet message proof and access management optional and closed. Reuse the validated account-status response for session display rather than competing client checks; retain all server proof and account records.

Basis: Founder October 17: Now login is even more confusing. This corrects presentation and state coordination; no new authentication provider or recovery authority is added.

Evidence: [public/sign-in/index.html](../../public/sign-in/index.html), [public/sign-in/assets/passkeys.js](../../public/sign-in/assets/passkeys.js), [tests/passkey-client.test.js](../../tests/passkey-client.test.js).

## DR-020: Reward hidden-word discoveries and verified tasks with career XP

**founder-direction** · 2026-10-17.

Expand optional discoveries into five hidden words, a rewarded challenge list and one-time career XP claims. Existing toy terminal commands stay cosmetic; token settlement and all CCE holds remain unchanged. Use stable player-bound claims, server eligibility and atomic XP/receipt writes.

Basis: Founder October 17 asks to type hidden words for rewards, five words around the site, a rewarded challenge list and XP for completed tasks. Maintainer selects 25 XP per word plus a 75 XP set bonus, and two small scored-game milestones.

Evidence: [docs/REWARDED-CHALLENGES.md](../../docs/REWARDED-CHALLENGES.md), [docs/GRID-DISCOVERIES.md](../../docs/GRID-DISCOVERIES.md). Supersedes DR-015.

## DR-021: Offer accessible next goals and deep game-style mastery tracks

**founder-direction** · 2026-10-17.

Expand achievements and rewarded challenges into Bronze-to-Diamond career paths, category specialization, skill/mode/Gauntlet goals, mastery emblems, three saved tracked paths and a shared authoritative catalog. Keep a short recommended view for casual players and an optional searchable catalog for dedicated completionists. Preserve lifetime progress, prior receipts and all token/CCE holds.

Basis: Founder October 17 requests a modern game-style breadth/depth system using Call of Duty and Xbox achievements as examples, with goals for regular and expert players. Maintainer selects 18 five-tier paths, modest once-only XP, 18 emblems and honest new-counter start dates; no external platform integration or certification is claimed.

Evidence: [docs/CAREER-MASTERY.md](../../docs/CAREER-MASTERY.md), [docs/REWARDED-CHALLENGES.md](../../docs/REWARDED-CHALLENGES.md).

## DR-022: Advance the saved-player, GEEKT, ACE, capacity and reviewed-content roadmap

**founder-direction** · 2026-10-17.

Continue all five roadmap paths with concrete implementation and evidence: preserve saved-player access, prepare the manual GEEKT rehearsal, implement bounded lesson-grounded ACE with authored fallback and read-only readiness, measure capacity/recovery, and add distinct source-reviewed Kaspa content. Device acceptance, wallet approval, model/budget activation and provider restoration retain their separate real-world prerequisites.

Basis: Founder October 17 asks what is next, then approves all that. This does not invent a model spending amount, grant autonomous administrator/signing authority, bypass Daily eligibility or remove existing holds.

Evidence: [docs/PLAYER-READINESS-2026-10-17.md](../../docs/PLAYER-READINESS-2026-10-17.md), [docs/ACE-TUTOR.md](../../docs/ACE-TUTOR.md), [docs/PERFORMANCE-BASELINE.md](../../docs/PERFORMANCE-BASELINE.md).

## DR-023: Prioritize a finite proof run before further expansion

**founder-direction** · 2026-10-18.

Make the next release about demonstrating the existing learning and reward-receipt path, closing launch blockers and recording acceptance. Keep question growth and optional features from indefinitely expanding that scope. Public Alpha, full free-beta acceptance, testnet transfer proof, paid-model activation and Mainnet settlement remain distinct.

Basis: Founder October 18 Detroit: continue building, wrap this up and turn it on; improvement never stops but proving must be the start. This prioritizes implementation and proof, without fabricating device/wallet/provider evidence or overturning the bank-first CCE and economic holds.

Evidence: [docs/FIRST-PROOF-LAUNCH.md](../../docs/FIRST-PROOF-LAUNCH.md), [docs/FREE-BETA-READINESS.md](../../docs/FREE-BETA-READINESS.md).

## DR-024: Automate the testnet reward path after the first transfer proof

**founder-direction** · 2026-10-18.

Move from the proven manual receipt workflow to one-time owner test enrollment, automatic eligible Daily admission and a separately hosted scheduled TN10 signing/reconciliation service. Use a dedicated bounded testnet wallet, persistent replay locks and immutable signed transaction journals. This direction authorizes testnet automation; it does not open Mainnet, CCE or collectible settlement.

Basis: Founder October 18: Lol Manual pilot. This all needs to be automatic. The manual transfer is the baseline proof, not the finished player experience.

Evidence: [docs/AUTOMATIC-GEEKT-REWARDS.md](../../docs/AUTOMATIC-GEEKT-REWARDS.md), [docs/GEEKT-FIRST-PAYOUT-2026-10-18.md](../../docs/GEEKT-FIRST-PAYOUT-2026-10-18.md). Supersedes DR-023.

## DR-025: Use wallet-first sign-in and backend reward handling

**founder-direction** · 2026-10-24.

Present one wallet connect-and-sign-in action, retain optional saved-access recovery, and handle eligible reward destination selection, admission, payment retries and receipts on the server. Do not require players to use owner enrollment forms, transaction hashes or provider dashboards. Keep verified ownership, bounded TN10 approval and Mainnet settlement holds.

Basis: Founder October 24: This is too difficult for users. They need to log in with a wallet and everything else be taken care of on our end. This supersedes the passkey-first presentation in DR-019, without treating a connected address as authentication or granting public Mainnet payouts.

Evidence: [docs/WALLET-FIRST-ONBOARDING.md](../../docs/WALLET-FIRST-ONBOARDING.md), [public/sign-in/index.html](../../public/sign-in/index.html), [public/assets/wallet.js](../../public/assets/wallet.js), [server/testnet-automatic.js](../../server/testnet-automatic.js). Supersedes DR-019.

## DR-026: Separate Geek account access from saved receiving addresses

**founder-direction** · 2026-10-24.

Use a Geek account with passkey authentication as the main sign-in path. Let the account save separate Mainnet and Testnet-10 receiving addresses from any Kaspa wallet, without connecting the wallet app or claiming ownership from an address. Require fresh account confirmation for changes; keep existing wallet recovery optional, bounded TN10 approval, immutable payment recipients and all settlement holds.

Basis: Founder October 24 proposes any Kaspa wallet: enter an address and save it to the account, then approves implementation after account access and address confirmation are explained. This supersedes wallet-first presentation in DR-025.

Evidence: [docs/ACCOUNT-RECEIVING-ADDRESSES.md](../../docs/ACCOUNT-RECEIVING-ADDRESSES.md), [server/reward-addresses.js](../../server/reward-addresses.js), [public/assets/receiving-address.js](../../public/assets/receiving-address.js), [server/testnet-automatic.js](../../server/testnet-automatic.js). Supersedes DR-025.

## DR-027: Authorize one fresh TN10 test with explicit duplicate-payment risk acceptance

**founder-direction** · 2026-10-25.

For the specifically approved unresolved one-GEEKT test only, retain the original signed receipt and all earning locks, permanently stop its service retries, and atomically create one fresh same-recipient 1-GEEKT TN10 attempt within the existing daily/recipient/capacity limits. Preserve a durable one-time authorization/lineage marker; prohibit chained fresh attempts and never treat retirement as chain cancellation. Mainnet/public rewards and all other holds remain unchanged.

Basis: Founder October 25 asks to skip and try again, then answers Yeah after the exact one-GEEKT same-recipient fresh test and the possibility that both payments could arrive are explained. This authorizes this bounded exception; it does not authorize unrelated address-history disclosure, journal deletion or general duplicate payments.

Evidence: [docs/ONE-FRESH-GEEKT-TEST.md](../../docs/ONE-FRESH-GEEKT-TEST.md), [server/testnet-fresh-test.js](../../server/testnet-fresh-test.js), [tests/testnet-automatic.test.js](../../tests/testnet-automatic.test.js).

## DR-028: Retain the free database plan with manual exports for now

**founder-direction** · 2026-10-25.

Keep automatic daily database backups disabled and retain the free plan for now. Preserve the downloaded manual export and create fresh exports before major updates and after important payout tests. Local recovery verification is separate from managed-provider restore and complete application recovery; this choice does not establish automated retention or a recovery-time guarantee.

Basis: Founder October 25 reports that daily backups require pay-as-you-go or a monthly plan, accepts staying on the free plan, and supplies the downloaded manual RDB export for isolated verification.

Evidence: [docs/BACKUP-RECOVERY.md](../../docs/BACKUP-RECOVERY.md), [docs/continuity/WORKLOG.md](../../docs/continuity/WORKLOG.md).

## DR-029: Audit the whole bank for duplicates and question quality

**founder-direction** · 2026-10-27.

Prioritize systematic review across every category for duplicate facts, broken or strange wording, missing context, category fit, answer/distractor correctness, sources, licensing and difficulty. Keep screening distinct from item-by-item primary-source review; preserve historical keys and permit counts to fall when unsuitable drafts are retired. Kaspa growth and the 1,000-reviewed-per-category CCE gate remain.

Basis: Founder October 27 asks to update the roadmap, pick up the work and audit the question bank really well because other categories may share the duplication and strange-instance problems seen in Kaspa.

Evidence: [docs/QUESTION-BANK-AUDIT-2026-10-27.md](../../docs/QUESTION-BANK-AUDIT-2026-10-27.md), [docs/ROADMAP-CHECKPOINT.md](../../docs/ROADMAP-CHECKPOINT.md).

## DR-030: Use bounded Technology review without a blanket science purge

**implementation-choice** · 2026-10-28.

Apply BANK-009 to a risk-selected Technology sample. Retire unrelated clinical/film objectives and malformed option sets; keep engineering, computing and instrument-application objectives with item-level primary evidence. Do not infer that all basic science or instrument anatomy is off-category, and do not transfer unverified facts into another active category. Corrections use new identities with old grading/aliases preserved.

Basis: DR-029 and the maintained next action authorize thorough category/context and factual review. This is the maintainer’s scoped implementation choice, not a new founder taxonomy approval or full-bank certification.

Evidence: [docs/TECHNOLOGY-QUESTION-REVIEW-2026-10-28.md](../../docs/TECHNOLOGY-QUESTION-REVIEW-2026-10-28.md), [server/question-audit/technology-2026-10-28.json](../../server/question-audit/technology-2026-10-28.json).

## DR-031: Create the whitepaper and center the question timer behind glass answers

**founder-direction** · 2026-11-02.

Draft a full whitepaper alongside the existing litepaper. Move the live Play timer to the center behind four translucent answer panels, preserving game authority and accessibility. Draft preparation does not approve release, economic activation or private-bank cutover.

Basis: Founder November 2 asks for the first whitepaper and a timer directly in the middle of the four answers, behind glass-like panels.

Evidence: [docs/WHITEPAPER.md](../../docs/WHITEPAPER.md), [docs/WHITEPAPER-TIMER-REVIEW-2026-11-02.md](../../docs/WHITEPAPER-TIMER-REVIEW-2026-11-02.md).

## DR-032: Use isolated provider feeds for Geek News

**implementation-choice** · 2026-11-06.

Provide Geek News with one selected TradingView cross-origin iframe at a time. Fixed configurations reproduce the current official bootstrap iframe format, retain attribution and canonical public page URI, and send no account or query-string data. Keep local scripts and account-origin policies; permit the provider frame only under /news/. Preserve direct sources and explain data delays. No paid API account, AI reporting or trading flow is introduced.

Basis: Founder November 6 requests Geek News with live markets, crypto world news and futures. Futures are interpreted as separately labeled crypto perpetual derivatives.

Evidence: [docs/GEEK-NEWS.md](../../docs/GEEK-NEWS.md), [public/news/assets/news.js](../../public/news/assets/news.js), [tests/geek-news.test.js](../../tests/geek-news.test.js), [vercel.json](../../vercel.json).

## DR-033: Provide native top-100 crypto rankings

**implementation-choice** · 2026-11-06.

Use a fixed public CoinGecko market-cap endpoint through the existing widget function to provide exactly 100 native searchable USD rows. Cache snapshots for five minutes and show unavailable on invalid/partial/provider failure; retain attribution, fetch-time limits, no account data and no background polling. TradingView frames continue for other feeds. This replaces the no-news-API portion of DR-032 for crypto rankings only.

Basis: Founder requests more crypto markets, like the top 100. Direct testing of the legacy crypto screener returned no matches.

Evidence: [docs/GEEK-NEWS.md](../../docs/GEEK-NEWS.md), [server/crypto-markets.js](../../server/crypto-markets.js), [public/news/assets/crypto100.js](../../public/news/assets/crypto100.js), [tests/crypto100.test.js](../../tests/crypto100.test.js). Supersedes DR-032.

## DR-034: Pause A.C.E. while continuing game work

**founder-direction** · 2026-11-09.

Pause A.C.E. development and live AI activation until the founder explicitly resumes it. Continue the approved strategy/puzzle games.

Basis: Founder directed Pause ACE and then approved all nine proposed strategy/puzzle games.

Evidence: [docs/STRATEGY-PUZZLE-GAMES.md](../../docs/STRATEGY-PUZZLE-GAMES.md).

## DR-035: Drive holiday appearance from one priority catalog

**implementation-choice** · 2026-11-13.

Keep Appearance Off by default. Resolve automatic windows in America/Detroit by priority, then shortest window, then id. Add the verified Kaspa and crypto decoration windows, end Halloween's automatic window on October 30, and keep Satoshi's April 5 date manual-only. Add Geek Protocol's Birthday as June 21–23, priority 90, using the deployment hash already pinned in server/geek-deployment.js. Do not recolor the existing twelve holidays or enable a production mode from this change.

Basis: Reviewed holiday-theme plan against main 01e79787. On November 13, 2026 the founder named the KRC-20 deploy, June 22 in America/Detroit, as the Geek Protocol birthday.

Evidence: [docs/HOLIDAY-THEMES.md](../../docs/HOLIDAY-THEMES.md), [public/assets/holiday-calendar.js](../../public/assets/holiday-calendar.js), [tests/appearance.test.js](../../tests/appearance.test.js).

## DR-036: Draw holiday ornaments as in-repo Geek strokes

**implementation-choice** · 2026-11-13.

Replace public unicode ornaments with static SVG marks from the repo, and apply distinct catalog color tokens to every holiday, including the original twelve. Keep greetings factual, decorations off game boards, and Appearance Off until the founder saves a mode.

Basis: November 13, 2026 founder request for a more Geek holiday look, after the catalog draft. This supersedes only the do-not-recolor limit in DR-035.

Evidence: [docs/HOLIDAY-THEMES.md](../../docs/HOLIDAY-THEMES.md), [public/assets/holiday-marks.js](../../public/assets/holiday-marks.js), [public/assets/holiday-theme.css](../../public/assets/holiday-theme.css). Supersedes DR-035.

## DR-037: Port the GEEKT payout worker toward mainnet GEEK while settlement stays off

**implementation-choice** · 2026-11-12.

Reuse the tested CHAIN-004 journaled signer for current KRC-20 GEEK. Pay 100 GEEK for one qualifying Daily and the perfect-round ladder once per finished Gauntlet round, with a temporary 100,000 GEEK daily cap. Keep settlementEligible and withdrawalsEnabled false, and keep both operational flags false. The signing key stays out of the repository and is added later in the Vercel or GitHub secret UI.

Basis: Founder confirmed the reward schedule on 2026-11-12 and asked for a draft port of the tested worker with payouts off.

Evidence: [docs/MAINNET-GEEK-PAYOUT.md](../../docs/MAINNET-GEEK-PAYOUT.md), [server/mainnet-payout.js](../../server/mainnet-payout.js), [workers/mainnet/schedule.mjs](../../workers/mainnet/schedule.mjs).

## DR-038: Bind mainnet Gauntlet GEEK to the graded correct count

**founder-direction** · 2026-11-12.

Pay Gauntlet GEEK as ROUND_CONFIG.reward times the server-graded correct count, using integer max times correctCount divided by 10. One correct answer in round 10 is 1800. The perfect-round maximum is not payable for a smaller count. Zero correct admits no job. Daily remains 100 once. Add temporary 46,400 GEEK player and receiving-address daily caps beside the 100,000 global cap. Keep settlement flags false and require production before admission or signing.

Basis: Founder confirmed the per-correct Gauntlet rule on 2026-11-12 after the flat perfect-round amount was set aside. Security review required the amount to match that job's graded proof.

Evidence: [docs/MAINNET-GEEK-PAYOUT.md](../../docs/MAINNET-GEEK-PAYOUT.md), [workers/mainnet/schedule.mjs](../../workers/mainnet/schedule.mjs), [workers/mainnet/signer.mjs](../../workers/mainnet/signer.mjs), [tests/mainnet-payout.test.js](../../tests/mainnet-payout.test.js). Supersedes DR-037.

## DR-039: Retain bounded local mint references without restoring authority

**implementation-choice** · 2026-11-13.

Supersede the page-memory-only mint receipt implementation with up to 100 browser-local request markers and public transaction references. No keys, raw responses, approvals, queue restoration or confirmation authority may be persisted. Show storage scope and a per-wallet clear action.

Basis: Founder authorized continuing the announced mint receipt history follow-up. Existing non-custodial and economic constraints remain.

Evidence: [docs/MINT-RECEIPT-HISTORY.md](../../docs/MINT-RECEIPT-HISTORY.md), [docs/MINT-PROTOCOL.md](../../docs/MINT-PROTOCOL.md), [tests/mint-client.test.js](../../tests/mint-client.test.js).

## DR-041: Resume A.C.E. only as bounded local board-game practice

**implementation-choice** · 2026-11-16.

Scope the founder’s renewed A.C.E. direction to local computer opponents and browser-local practice continuity across the seven released strategy games. No remote tutor/model activation, new cost, account record, rating or economic enablement. The earlier pause remains applicable outside this local game scope.

Basis: Founder November 16 requests playing only their own side against A.C.E., approves #299, then asks to make #300 special. Saved games and a personal practice desk are the maintainer’s scoped implementation choice. DR-040 is reserved by the separate held existing-bank review candidate.

Evidence: [docs/ACE-GAME-OPPONENTS.md](../../docs/ACE-GAME-OPPONENTS.md), [docs/ARCADE-300.md](../../docs/ARCADE-300.md). Supersedes DR-034.

## DR-042: Use the official logo in the homepage hero

**founder-direction** · 2026-11-28.

Replace the homepage constellation, which the founder identified as resembling a pentagram, with the existing official Geek Protocol logo. Preserve the starry background and the established learning/game paths. This is a scoped homepage brand placement; other character-art production remains separate.

Basis: Founder November 28: Put a GP logo over the star pattern. This supersedes the no-large-home-portrait portion of DR-014 for the official logo placement only.

Evidence: [docs/HOME-BRAND-LOGO.md](../../docs/HOME-BRAND-LOGO.md), [public/index.html](../../public/index.html), [public/assets/home.css](../../public/assets/home.css). Supersedes DR-014.

## DR-043: Use the supplied GIGA map artwork for the homepage

**founder-direction** · 2026-11-28.

Replace the standalone logo hero with the founder-selected neon GIGA holding a map and Kaspa emblem. Prepare a transparent text-free derivative, preserve the original poster, remove the side constellation graphics and circular backing, and retain the existing learning/game paths. Shared navigation/app logos remain the established logo.

Basis: Founder November 28 supplied 1000004720.jpg and requested this GIGA with the map and Kaspa logo. This supersedes the hero asset choice in DR-042 only; no broad character-art production is resumed.

Evidence: [docs/HOME-GIGA-MAP.md](../../docs/HOME-GIGA-MAP.md), [public/index.html](../../public/index.html), [public/assets/home.css](../../public/assets/home.css). Supersedes DR-042.

## DR-040: Reuse and audit the published bank for Alpha; keep token competition on a private path

**founder-direction** · 2026-11-13.

Retain and audit the existing question corpus for learning and openly known-question Alpha rankings. Build fresh confidential content incrementally for future token-bearing competition; published content is not made secret retroactively. Keep CCE review targets and payout/cutover approval separate.

Basis: Founder questioned unnecessary replacement authoring and explicitly instructed Do it after the reuse/public-Alpha and future-private-competition proposal.

Evidence: [docs/EXISTING-BANK-REUSE-AND-REVIEW.md](../../docs/EXISTING-BANK-REUSE-AND-REVIEW.md), [server/question-audit/review-queue.json](../../server/question-audit/review-queue.json), [server/mainnet-payout.js](../../server/mainnet-payout.js).

## DR-044: Organize topics within the existing eight categories

**founder-direction** · 2026-12-02.

Keep the eight main categories and organize existing questions into four to six topics per category. Prepare topic discovery for Study and unranked Practice while preserving historical grading, existing Study progress and mixed ranked play. Classify topics during the bank review; labels do not certify facts or activate a new mode.

Basis: Founder asked whether subcategories within the eight categories would be wise, then replied Ok to the existing-bank topic organization proposal. The 44-topic map and provisional 20-concept Practice capacity threshold are maintainer implementation choices for review.

Evidence: [docs/QUESTION-SUBCATEGORIES.md](../../docs/QUESTION-SUBCATEGORIES.md), [docs/QUESTION-TOPIC-COVERAGE.md](../../docs/QUESTION-TOPIC-COVERAGE.md).

## DR-045: Resolve primary-topic overlaps through explicit human guidance

**implementation-choice** · 2026-12-08.

Preserve the eight main categories, 44 topic names/local IDs and first 32 decisions. Clarify specific theme/period/U.S. history priorities (including post-1800 non-war events), person-credit versus production-craft objectives, celebrity versus music/TV works and current-bank versus legacy ID-prefix boundaries. Keep rules manual, date each classification and provide category/topic keys. A source-qualified quantity threshold cannot enable Practice or certify content.

Basis: Founder December 8 asks to continue HQ work. This is a scoped follow-up to DR-044 and the overlap findings reported by Geek Bot on #225 December 3/4; the full off-repo proposal was not available, so this wording is a maintainer candidate for review rather than a claimed independently approved rule set.

Evidence: [docs/QUESTION-SUBCATEGORIES.md](../../docs/QUESTION-SUBCATEGORIES.md), [docs/TOPIC-REVIEW-2026-12-08.md](../../docs/TOPIC-REVIEW-2026-12-08.md), [server/question-audit/topic-taxonomy.json](../../server/question-audit/topic-taxonomy.json).

## DR-046: Continue individualized learning through authored Study review suggestions

**implementation-choice** · 2026-12-30.

Implement optional due-practice suggestions and readable next steps using existing private Study records. Use provisional one-/three-/seven-day intervals without asserting measured retention. Preserve ordinary practice, saved mistakes, no-wallet learning and existing controls. DR-034/DR-041 remote tutor pause, ACE-001 model/budget prerequisites and all economic holds remain; no pilot recruitment or production release is implied.

Basis: Founder December 30 describes individualized AI/device learning as the route to worldwide adoption, shares the future-of-learning memo and asks to keep going and continue after a concrete learning blueprint. This bounded authored-Study slice is a maintainer implementation choice within that direction, not a claim of unrestricted remote-AI activation approval.

Evidence: [docs/STUDY-REVIEW-SUGGESTIONS.md](../../docs/STUDY-REVIEW-SUGGESTIONS.md), [docs/STUDY-PROTOCOL.md](../../docs/STUDY-PROTOCOL.md).
