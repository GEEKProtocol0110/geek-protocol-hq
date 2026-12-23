# Vendored front-end libraries

Self-hosted copies only (CSP `script-src 'self'; style-src 'self'`). No external CDNs.
Loaded by `/assets/agency-motion.js` on Home, Study, Games hub and Tools.

| File | Library | Version | License | Notes |
| --- | --- | --- | --- | --- |
| `lenis.min.js`, `lenis.css` | [Lenis](https://github.com/darkroomengineering/lenis) | 1.3.32 | MIT (`LICENSE-lenis.txt`) | npm `lenis` dist build; sourceMappingURL comment removed. Desktop fine-pointer only. |
| `swiper-lean.min.js`, `swiper-lean.min.css` | [Swiper](https://github.com/nolimits4web/swiper) | 14.5.0 | MIT (`LICENSE-swiper.txt`) | Lean IIFE built with esbuild from `swiper.mjs` + Navigation, Pagination, Keyboard and A11y modules (global `Swiper`). CSS = core + navigation + pagination + a11y minified CSS. |
| `typed.min.js` | [Typed.js](https://github.com/mattboldt/typed.js) | 2.1.0 | MIT (`LICENSE-typed.txt`) | npm `typed.js@2.1.0` `dist/typed.umd.js`, minified with esbuild. Typed.js 3.x is GPL-3.0, so the last MIT release (2.1.0) is used. Always initialised with `autoInsertCss: false`. |
