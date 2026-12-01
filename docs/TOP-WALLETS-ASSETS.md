# GEEK holders and Bitcoin access on Top Wallets

Task: ECO-010. Source candidate based on main `5054ed8d557fcebc29ad674fc95dd7569a6c860c` (PR #339). Not merged or deployed.

The founder requested GEEK holders alongside the existing top 10,000 Kaspa addresses and suggested Bitcoin. The page now starts on **GEEK holders**, offers an independently initialized Kaspa panel, and links **Bitcoin · Top 100 ↗** to an explicitly external public ranking. Footer discovery and shared navigation stay as released in #335–337. Native Bitcoin rows remain a follow-up; no subscription, provider key, billing change or database storage was added.

## GEEK contract and interpretation

- Fixed upstream `https://api.kasplex.org/v1/krc20/token/GEEK`; server-side fetch only, 6-second request deadline, redirects refused, 100 KB body cap. The existing 30-second widget function budget is sufficient.
- Check the original deployment hash, deployer, ticker, maximum and eight decimals against `server/geek-deployment.js`. Refuse other token identities, unsynced/error responses, malformed/partial rankings, duplicate or checksum-invalid addresses, noncanonical raw amounts, unordered balances and impossible totals.
- The maintained Kasplex implementation (`kasplex/go-krc20d`, `api/v1token.go`) caps `holder` at 100 rows. The live response validated here has 100 entries and `holderTotal` 149; the UI explicitly distinguishes supplied rows from the indexer's reported address count. Search does not claim to cover omitted holders.
- The provider includes its black-hole address in that ranking. Preserve its position and mark **Burn address (unspendable)** rather than inventing an owner or silently changing rank coverage. This label is fixed code, not untrusted provider metadata.
- Raw amounts stay decimal strings across JSON; BigInt conversion preserves eight decimal places, including balances above JavaScript's safe integer range. Percentages use **minted GEEK**, including burned units, not maximum supply or the provider's smaller `totalSupply`. The current provider's top 100 sum exceeds `totalSupply` because it includes the black-hole balance; using that as a circulating denominator would be misleading.
- The API does not supply a ranking snapshot timestamp. Display **Fetched**, never pretend token `mtsMod` is the ranking time. Public CDN cache is hourly; an hourly in-memory cache coalesces requests, retains a marked last-good result on error and backs off for 60 seconds. A cold failure returns 503/no-store. This is an instance-local fallback, not durable recovery or a claim of one request globally per hour.
- Exactly one service query is accepted: `/api/widget/?service=top-geek-wallets` (the preexisting slashless route also works). Duplicate, extra, differently encoded and case-varied queries return 400/no-store before upstream work. Existing Kaspa/markets/download routing is preserved.

## Bitcoin evidence and limit

The public ChainQuery rich-list page describes the largest 100 single-address balances and a weekly snapshot. The page is discoverable and readable through web retrieval; a direct executor request to its JSON endpoint returned 401 `Missing Authorization header`. Blockchair's documented public rich-list endpoint returned 430 with an IP usage/access error. A third provider's own API documentation explicitly reports a frozen September snapshot. None was presented as a working native live feed. The selected UI links to `https://chainquery.com/lists/rich-list`, labels it external, opens it only on a user click and explains its provider-controlled schedule. No page scraping, copied balance table, guessed owner labels or silent paid fallback is used.

Reference sources inspected November 30, 2026 (Detroit):

- https://api.kasplex.org/v1/krc20/token/GEEK — live schema and holder response.
- https://github.com/kasplex/go-krc20d/blob/main/api/v1token.go — top-100 cap and `TotalSupply`/black-hole accounting.
- https://chainquery.com/lists/rich-list — external Bitcoin destination and methodology.
- https://github.com/Blockchair/Blockchair.Support/blob/master/API_DOCUMENTATION_EN.md — documented Bitcoin ranking API; access did not succeed here.
- https://www.coinboss.com/api-docs/reference/btc-rich-list — provider's explicit stale-data notice, not used as a feed.

## Client behavior and verification

GEEK is loaded first; Kaspa loads only when selected. Each panel initializes once, so switching retains its own search/page position without duplicate listeners or cross-asset data races. Loading errors are scoped to that panel. Search/copy keep full public addresses; explorer links are built only from validated addresses, and DOM output remains text-only. No new analytics, account data or background polling. Asset buttons wrap on phones; long precise token balances wrap within the existing column. The skip link follows the selected table.

Focused behavior/security verification: **42/42 tests pass** (`tests/top-wallets.test.js` plus nine new GEEK tests), covering token identity, precision, totals, burn representation, size/error handling, hourly cache/concurrency/backoff, exact queries, lazy switching/failure isolation, search/copy and external-link labeling. Existing skip-link source assertion was updated for the new selector hook; its behavior is covered by the switching test. Live parser check accepted all 100 supplied rows and separately retained 149 reported addresses. Full local verification passed: 1,121 application-suite tests (zero failures/skips), plus the separate 18 offline signer checks, every remaining `verify` component and the directory check, including 341 security assertions. The suite ran with required isolated Redis 7.2.5 and test concurrency two. Exact published-head checks are pending. No rendered-browser, physical-phone, independent review or production acceptance is claimed.

All existing economic, private-ranked-bank and owner-MFA holds remain separate.
