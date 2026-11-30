# Preserve unused wallet proofs on invalid request origins (AUTH-008)

The November 29 Geek Bot handoff retained a LOW finding after #333: wallet challenge creation consumed a fresh passkey grant before validating the request origin. Source review also found that wallet verification consumed its challenge before validating that request's origin.

## Change

`server/identity.js` now resolves and validates the request origin at entry to both challenge creation and verification, before consuming either one-time record. Invalid Origin, Host, forwarded metadata or fetch-site metadata retains its established refusal code while leaving the unused proof available for a legitimate request.

A request from a different, independently allowed origin still consumes and rejects a challenge issued on the original origin. Invalid signatures, wrong-session proofs, expired proofs, replay protection, deletion checks and atomic binding comparisons keep their existing behavior. No origin is added to the allowlist and no credential lifetime is extended. API session checks and rate limits still run before these service functions.

## Evidence

Two new shipped-handler regressions in `tests/passkeys.test.js` use cryptographic passkey/wallet proofs and real isolated Redis:

- A passkey-only player's fresh grant survives five invalid-origin/header combinations, creates no wallet challenge, and then authorizes one valid first link.
- An issued wallet challenge survives two invalid request-origin/header combinations, then accepts its original signed proof exactly once.

Both tests fail against unchanged main `4a8a016c870b2d84641fc62ac4fcf1b9412db916` because the unused Redis record is deleted. Both pass after the ordering fix. The focused passkey, wallet, exact-origin and account-deletion suites pass 81/81. The existing allowed-origin mismatch regression continues to pass, including the consumed-challenge assertion.

Full local verification passes: 1032 application tests with required isolated Redis 7.2.5/concurrency two, plus nine Testnet and nine Mainnet offline signer tests (1050 total), zero failures/skips. All remaining verify components and directory checks pass, including 341 security assertions. Initial security-check failure was a stale source-string assertion after moving origin validation; it now checks early validation and exact origin comparison. Hosted exact-head, independent review and physical-device acceptance remain separate. Exact published-head results are recorded in the associated PR and maintained task. These synthetic checks do not establish actual-phone acceptance or independent review. Broader profile/game/economy deletion guards remain a separate follow-up; payouts and all existing economic holds remain disabled.
