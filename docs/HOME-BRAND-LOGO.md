# Homepage brand logo — UX-038

The founder identified the homepage constellation as resembling a pentagram and asked for the GP logo in that area. The homepage now uses the existing official `geek-protocol-logo-v2.png` (GIGA) instead of `neon-constellation.svg`. Original artwork bytes are unchanged.

The logo has full opacity, its original square proportions, a black circular backing and a restrained cyan edge. Existing stars/space decoration and homepage quiz, lesson and game shortcuts remain. The decorative image stays hidden from assistive technology; the existing responsive rule continues to omit the right-side visual on narrow screens. No layout or gameplay behavior changes.

DR-042 records this explicit homepage direction without restarting a broader character-art rollout. The old constellation asset remains available for historical references but is no longer loaded by the homepage.

Validation: focused homepage behavior, site metadata/links, continuity generation/check and whitespace checks. No new tests for this asset-reference/CSS-only change; the existing home tests cover the primary routes. Exact source/tree, hosted checks, rendered preview and final production evidence are retained in the associated PR review record. Actual-phone appearance remains separate.
