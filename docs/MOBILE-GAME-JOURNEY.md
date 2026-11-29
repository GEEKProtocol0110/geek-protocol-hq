# Phone entry and post-game journey — UX-040

The founder approved phone polish, clickable GIGA artwork and review of replay, next-game and sharing options after the GIGA map release.

## Final behavior

- GIGA links to /games/ with a visible caption, accessible name and focus indicator. Its click reuses the existing fixed games choice; no new analytics category or collector.
- Phone hero spacing is tighter, the headline can scale down at narrow widths, quick-game buttons wrap and the return/account links have actual 44px inline-flex targets. The selected GIGA image and primary quiz/lesson order are unchanged.
- A saved quiz offers another-game navigation and a share button. Choosing another quiz after Daily opens Speed setup without a new start request; other modes retain their selection. The Daily allowance and server authority are untouched.
- Memory Grid completion offers explicit reshuffle, another game, the existing lesson and sharing. Reshuffle uses its established start function and resets only this page's board.
- Board-game results retain replay, arena/hub navigation and review. Their added share action publishes only the public Games hub. The modal can scroll on short screens.

## Sharing boundary

public/assets/share-game.js handles explicit clicks only. The three allowed destinations are https://www.geekprotocol.xyz/games/, /play/ and /memory/. Payloads contain a fixed title, invitation and public URL; no current location, query, fragment, score, player identity, wallet or board state. Native Web Share is used when available; otherwise clipboard is attempted. Cancellation never writes to clipboard. Other failures expose the public link for manual copying. Pending clicks are suppressed, and sharing failure cannot change gameplay.

## Evidence and limits

The workspace became unavailable during continuation. Source was prepared through GitHub and the existing generated BACKLOG template was reproduced byte-for-byte before extending it. A synthetic in-memory share check confirms explicit triggering and rejection of a query-bearing route. New hosted regressions cover native/clipboard/manual paths, cancellation, pending-click suppression, accessible GIGA and Daily-to-Speed setup.

The associated PR records exact source/tree, hosted test and generator results, Preview checks and final deployment separately. No local full-suite execution, actual phone rendering, OS share-sheet delivery or organic conversion improvement is claimed by source preparation.
