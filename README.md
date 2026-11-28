<div align="center">
  <img src="docs/assets/github-hero.svg" alt="Geek Protocol HQ — Proof of Learning on Kaspa" width="100%" />

  <br />

  [![Security verification](https://github.com/GEEKProtocol0110/geek-protocol-hq/actions/workflows/security-verification.yml/badge.svg)](https://github.com/GEEKProtocol0110/geek-protocol-hq/actions/workflows/security-verification.yml)
  [![Production](https://img.shields.io/website?url=https%3A%2F%2Fwww.geekprotocol.xyz&label=production&up_message=online&down_message=offline&style=flat-square)](https://www.geekprotocol.xyz/)
  [![License: MIT](https://img.shields.io/badge/license-MIT-49EACB?style=flat-square)](LICENSE)
  [![Status: Public Alpha](https://img.shields.io/badge/status-public%20alpha-F5C451?style=flat-square)](docs/PROJECT-STATUS.md)

  **A Kaspa onboarding ecosystem built for Proof of Learning.**

  [Live HQ](https://www.geekprotocol.xyz/) · [YouTube](https://www.youtube.com/@GeekProtocol-0110) · [Project facts & FAQ](https://www.geekprotocol.xyz/about/) · [Play](https://www.geekprotocol.xyz/play/) · [Explore the Grid](https://www.geekprotocol.xyz/collection/) · [Security](https://www.geekprotocol.xyz/security/) · [Documentation](docs/README.md)
</div>

---

**Returning to the project or taking over development? [Start Here](START-HERE.md).** The [project record](docs/continuity/README.md) holds current state, next work, decisions, release history, founding assets, component repositories, succession and the [2026–2076 direction](docs/continuity/VISION-2076.md).

The [daily vault](https://www.geekprotocol.xyz/vault/) offers one visible cosmetic seal per UTC day, with a private collection and replay-safe receipts. Login claims award no XP, credits, or tokens.

The October 14 improvements add [private imported-question review](docs/IMPORTED-QUESTION-REVIEW.md), guest-first sign-in with activity return paths, three practical technology lessons, opt-in Royale room discovery, and an [isolated testnet receipt pilot](docs/TESTNET-REWARD-PILOT.md). See [acceptance steps](docs/NEXT-FIVE-ACCEPTANCE.md) for real-device, community and funded-wallet checks still outstanding.

The [production monitor](docs/PRODUCTION-MONITORING.md) adds twenty read-only HTTP probes, a private owner history at `/ops/monitor/`, and independent scheduled GitHub run summaries.

The [economy stress lab](docs/ECONOMY-STRESS.md) adds reproducible credit-path, per-receipt rounding, reserve-depletion and replay checks. The private `/ops/stress/` calculator changes no game rules or balances.

**Current focus:** polish Learn → Study → practice → see progress. Existing extras remain available through Explore; economy accounting foundations are now active. Larger Arena, DAO and launchpad expansions remain on hold. Real purchases and settlement remain disabled.

The [power-up and economy foundation](https://www.geekprotocol.xyz/economy/) restores six planned items, treasury categories, exact 70/30 fee examples, and a private planning journal. It cannot move funds or create spendable GEEK. Try [free assisted practice](https://www.geekprotocol.xyz/practice/) with one 50/50 and one Extra Time use per session. It awards no XP, credits, tokens or ranked entries. Read the [Economy Protocol](docs/ECONOMY-PROTOCOL.md).

**Question bank:** Eight categories with guided Study and reviewed/draft content tracked separately. See [Question Maintenance](docs/QUESTION-MAINTENANCE.md) and the [current project record](docs/continuity/CURRENT-STATE.md) for maintained counts and review limits.

## What is Geek Protocol?

Geek Protocol turns knowledge into a verifiable player journey. Players study Kaspa and practical technology at their own pace through authored lessons, revisit missed concepts, compete in timed trivia, build persistent profiles, join live lobbies, contribute reviewed questions, and interact with the GEEK ecosystem through optional Kaspa wallet proofs and a Kasware mint flow. A.C.E. development and live AI activation remain paused.

The project began as a way to make learning exciting for one child. HQ is the public Alpha where that idea is becoming a transparent, security-first Proof-of-Learning platform on Kaspa.

> **All hope, no hype.** Public claims in this repository distinguish what is live, internally verified, independently audited, and still gated.

## Current status

| System | Status | Boundary |
| --- | --- | --- |
| Public website and information surfaces | **Live** | Production at `www.geekprotocol.xyz` |
| Ranked trivia, lobbies, leaderboards, and profiles | **Public Alpha** | Server-authoritative; Redis required |
| Kaspa identity and account recovery | **Implemented Alpha** | Passkey account access; optional saved receiving addresses and wallet recovery/proofs retain their own checks |
| GEEK fair-mint interface | **Live / non-custodial** | A reviewed queue of up to 100 requests against the pinned deployment; each requires wallet approval |
| Community Content Engine | **Held for banks and economy** | Historical records remain readable; new intake, publication and credits are disabled |
| Alpha GEEK rewards | **Internal ledger only** | No withdrawals, transfers, or promised monetary value |
| 500-Geek collection | **Design and provenance phase** | Ownership and collection minting are disabled |
| Independent security audit | **Not completed** | Required before treasury-controlled value movement |

See the dated [Project Status](docs/PROJECT-STATUS.md) for the release-readiness matrix and open launch gates. The [Full Product Roadmap](docs/PRODUCT-ROADMAP.md) preserves Geek Arena, creator rewards, the proposed 70/30 platform-fee model, community governance, schools, professional development, and open infrastructure with explicit implementation stages.

## Product surfaces

| Surface | Purpose |
| --- | --- |
| **Learn / Study** | Kaspa 101 field guide plus eleven guided Kaspa and practical-technology lessons, three practice levels, and private saved concept feedback |
| **Play** | Ten-round Geek Gauntlet, server-owned Daily/Speed, and free unranked [Memory Grid](https://www.geekprotocol.xyz/memory/) |
| **[Free tools](https://www.geekprotocol.xyz/tools/)** | Geek Mini browser quizzes and supporter sharing, plus Android APK and iPhone Scriptable widget setup with download/copy help |
| **Daily vault** | One visible cosmetic seal per UTC day, private collection, and atomic claim receipts |
| **Challenges** | Shared Weekly Signal and Monthly Circuit with one attempt per UTC period and separate verified standings |
| **Lobbies** | Active seats, shareable rooms, and host-started ten-question shared practice rounds with server-scored standings |
| **Player dashboard** | Levels 1–50, 25 manual prestige ranks, achievements, challenges, verified standings, category records and collectibles |
| **C.C.E.** | Historical submission, review and first-use records; new intake, publication and credits held for reviewed banks and economy |
| **Profile characters** | Free block-style Personal Geek and GIGA robot editor with server-saved skin, hair, face, outfit and accessory choices, plus five launch avatars |
| **Collection** | 500 planned character concepts with five rarity artworks each; mint supply and ownership remain separate/disabled |
| **Mint** | Fail-closed, user-approved GEEK KRC-20 fair-mint interface |
| **Operations** | Private owner workspaces for questions, audit activity, payout reviews and [holiday appearance](docs/HOLIDAY-THEMES.md) |
| **Security** | Public control posture, trust boundaries, and independent-audit gates |

## Geek Games and Android

[Geek Games](https://www.geekprotocol.xyz/games/) includes chess, checkers, solitaire and strategy/puzzle games. [The multiplayer lounge](https://www.geekprotocol.xyz/games/online/) keeps accepted matches without a time deadline and lists up to ten active matches per player. Optional device push alerts require browser permission; phone/OS delivery acceptance remains separate.

Android test build and stable-signing preparation are merged in [#265](https://github.com/GEEKProtocol0110/geek-protocol-hq/pull/265). See [Android setup](android/README.md): owner-controlled protected signing keys and actual domain association remain open. This is not a Play Store release.

## Hall of Thanks

[The Hall of Thanks](https://www.geekprotocol.xyz/thanks/) honors Kaspa, our community, the tools behind HQ and the sources behind its learning content. Its first dedication is preserved in the repository history. [Attribution and maintenance](docs/HALL-OF-THANKS.md). Explore the [Kaspa directory](https://www.geekprotocol.xyz/kaspa/directory/) for public learning resources, wallets, explorers, developer tools and community links. [Directory maintenance](docs/KASPA-DIRECTORY.md).

## Personal Geek character studio

Make a block-style character with skin, hair, face and clothing choices, or keep a custom GIGA robot. Free profile designs save to the existing player account; NFT ownership remains separate.

![Personal Geek and GIGA character examples](docs/assets/personal-geeks-preview.png)

## Architecture at a glance

```mermaid
flowchart LR
    P[Player browser] -->|HTTPS + secure session| A[Vercel API]
    W[Kaspa wallet] -->|User-approved signature or mint| P
    A -->|Atomic state| R[(Redis)]
    A -->|Live deployment verification| K[Kaspa indexer]
    A -->|Pseudonymous evidence| E[(Audit records)]
```

The browser renders the experience but does not own ranked answers, scores, rewards, moderation results, or payout eligibility. Sensitive state transitions are verified and committed by the server. Read the full [Architecture and Trust Boundaries](docs/ARCHITECTURE.md).

## Security posture

Geek Protocol is designed to fail closed around identity, mint verification, ranked play, and any future value movement.

- Answer keys stay outside the browser bundle. Existing repository banks are public/exposed; private-ranked-bank and monthly-season cutover remains held.
- Scores, XP, streaks, rewards, and deadlines are computed by the server.
- Shared lobby rounds use a fixed server clock and one atomic answer per player and question; their practice standings do not award Alpha GEEK or tokens.
- Wallet challenges are random, single-use, short-lived, and bound to the exact HTTPS origin and action.
- The server verifies Kaspa Schnorr signatures and public-key/address correspondence.
- Mint requests are pinned to Kaspa Mainnet and the canonical GEEK deployment.
- An unavailable indexer, deployment mismatch, or exhausted supply blocks mint initiation.
- Payout preferences cannot activate settlement; withdrawals remain disabled.

CI scans the configured public files for known private bank records and checks answer-disclosure and disabled-settlement API transitions against real Redis. See [Release boundary checks and their limits](docs/RELEASE-BOUNDARY-CHECKS.md).
- Security events are private, pseudonymous, and integrity verifiable.
- Every production change runs tests, deterministic manifest checks, and security-control verification.

This repository has **not** completed an independent audit. Read [SECURITY.md](SECURITY.md), the [Threat Model](docs/THREAT-MODEL.md), and the [Independent Audit Scope](docs/AUDIT-SCOPE.md) before making security claims or proposing value-moving code.

## Repository map

```text
api/          Vercel Function entry points
server/       Domain logic, identity, ranking, rewards, and controls
public/       Production pages, client assets, and public manifests
tests/        Integration, mint, collection, and archive tests
scripts/      Deterministic generators and security verification
security/     Machine-readable control and evidence map
docs/         Protocol, architecture, audit, and product documentation
.github/      CI, issue forms, and pull-request standards
```

## Local development

### Requirements

- Node.js 22 or newer
- npm
- An Upstash Redis database for persistent sessions and ranked features

### Setup

```sh
git clone https://github.com/GEEKProtocol0110/geek-protocol-hq.git
cd geek-protocol-hq
npm ci --ignore-scripts
cp .env.example .env.local
npm run verify
```

Vercel serves `public/` and discovers serverless functions in `api/`. Static information pages work without Redis; stateful and ranked surfaces fail closed when their required storage is unavailable.

### Required production configuration

| Variable | Purpose |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | Redis REST endpoint |
| `UPSTASH_REDIS_REST_TOKEN` | Redis REST credential |
| `CCE_ADMIN_TOKEN` | Dedicated question-moderation credential |
| `AUDIT_LOG_SECRET` | HMAC-SHA-256 audit-integrity key |
| `AUDIT_KEY_ID` | Non-secret audit key identifier |
| `AUDIT_ADMIN_TOKEN` | Private audit-export credential |
| `PAYOUT_REVIEW_ADMIN_TOKEN` | Separate payout-review credential |

The [operations dashboard](https://www.geekprotocol.xyz/ops/) brings community moderation, payout-setting risk reviews and read-only audit activity together. A single private owner sign-in opens separate Questions, Audit activity and Payout reviews pages. Permissions and role secrets are checked on the server. See [Operations](docs/OPERATIONS.md) for access and review procedures.

The annotated [.env.example](.env.example) documents optional settings and safe local placeholders. Never commit production credentials.

## Verification

Run the same complete quality gate used for reviewed changes:

```sh
npm run verify
```

The command validates functional tests, the deterministic 500-Geek manifest, all recovered-art hashes, security invariants, and control evidence. CI also checks JavaScript syntax and audits production dependencies at `high` severity.

## Documentation

Start with the [Documentation Index](docs/README.md). Key reviewer material includes:

- [Architecture and Trust Boundaries](docs/ARCHITECTURE.md)
- [Project Status](docs/PROJECT-STATUS.md)
- [Independent Audit Scope](docs/AUDIT-SCOPE.md)
- [Threat Model](docs/THREAT-MODEL.md)
- [Identity Protocol](docs/IDENTITY-PROTOCOL.md)
- [Mint Protocol](docs/MINT-PROTOCOL.md)
- [Payout Risk Controls](docs/PAYOUT-RISK-CONTROLS.md)
- [Collectible Protocol](docs/COLLECTIBLE-PROTOCOL.md)
- [500-Geek Art Bible](docs/GEEK-500-ART-BIBLE.md)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Every change must preserve the project's public Alpha boundaries, pass `npm run verify`, and avoid claims that exceed the available evidence.

Do not report unpatched vulnerabilities in a public issue. Follow [SECURITY.md](SECURITY.md) and use GitHub private vulnerability reporting.

## License

Code in this repository is available under the [MIT License](LICENSE). Geek Protocol names, logos, character artwork, lore, and other brand assets are not granted for reuse by that software license unless separately stated.

---

<div align="center">
  <strong>Level Up. Earn On. Geek Out.™</strong><br />
  Built on Kaspa · Your knowledge is now an asset.
</div>

### Free Geek Duel

Invite a friend or challenge a simulated A.C.E. opponent at [Geek Duel](https://www.geekprotocol.xyz/duel/): friend players ready up together, or start solo with Cadet/Operator/Vanguard difficulty; answer ten shared questions with a server clock, see a final result and agree to a rematch. Saved personal Geeks appear beside room scores. This free Alpha format grants no XP or monetary rewards. [Rules and architecture](docs/DUEL-PROTOCOL.md).

### Quiz Quest: solo campaign

[Quiz Quest](https://www.geekprotocol.xyz/quest/) has four free solo chapters: First Signal explores Kaspa’s origins; Inside the blockDAG teaches parent links, parallel blocks and consensus ordering; Keys to the Grid adds wallet-safety decisions; Value in Motion explains UTXOs, change, fees and accepted transaction evidence. Complete each earlier chapter to unlock the next, then resume from the campaign map. Explore with your selected Geek and GIGA, read A.C.E.’s learning notes, and save progress through six untimed checks per chapter. Each chapter has its own completion badge, saved place and dashboard card. Missed answers remain available for review; replaying preserves the original badge. No ranked XP or token rewards are awarded. [Chapter protocol](docs/QUEST-PROTOCOL.md).

### Player HQ and character studio

Your next chapter, career unlock and achievement goal now share a dashboard entrance. The career roadmap links levels, titles, avatars and earned effects. The upgraded My Geek studio offers starter looks, swatches, extra hair/clothing, front/back views, a portrait crop and explicit Save & equip. Explorer pulse opens at level 5; Prestige crown opens at Prestige 1. Earned effects remain available after a reset.

![My Geek character studio](docs/assets/geek-studio-upgrade.jpg)

[Release scope and verification](docs/PLAYER-HQ-UPGRADE.md) · [Player dashboard](https://www.geekprotocol.xyz/profile/)

### Trivia Royale — free multiplayer Alpha

[Trivia Royale](https://www.geekprotocol.xyz/royale/) implements The Battle of a Hundred Minds: choose a player limit from 2 to 100, invite the crew and start when at least two players are online and ready. The room does not need to be full. Wrong, missing and slowest correct answers eliminate players; exact ties stay together. A shared 15-second question clock, five-second reveal and stable-identity reconnect lead to the Last Mind Standing's visual room-result medal. No XP or monetary rewards. The implementation has local real-Redis 100-client tests; deployment and a real production pilot are pending. [Rules and architecture](docs/ROYALE-PROTOCOL.md).

## Whitepaper

The [published Version 1.0 whitepaper](docs/WHITEPAPER.md) expands the existing litepaper with technical architecture, content integrity, economic boundaries and launch criteria. The web edition at `/whitepaper/` is generated from the same source with `npm run whitepaper:write`; `npm run whitepaper:check` verifies parity and that the PDF edition is present. The PDF at `/whitepaper/Geek-Protocol-Whitepaper.pdf` is built with `python3 scripts/build-whitepaper-pdf.py` (requires reportlab, pypdf and DejaVu fonts).
