import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Regression checks for the Nov 29 production UX/UI audit fixes (visual/CSS scope only).
const read = (path) => readFileSync(path, 'utf8');
const styles = read('public/assets/styles.css');
const finish = read('public/assets/site-finish.css');
const holiday = read('public/assets/holiday-theme.css');
const game = read('public/play/assets/game.css');
const wallet = read('public/assets/wallet.css');
const profileCss = read('public/profile/assets/profile.css');

const channel = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => { const n = hex.replace('#', ''); const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('skip link keeps ink on cyan even where page link colours load later', () => {
  assert.match(styles, /body a\.skip-link,\s*body a\.skip-link:is\(:visited, :hover, :focus, :focus-visible\) \{ background: var\(--cyan\); color: var\(--ink\); \}/);
  for (const [file, rule] of [['public/kaspa/directory/assets/directory.css', '.directory-page a{'], ['public/about/assets/about.css', '.about-page a{'], ['public/media/assets/media.css', '.media-page a{']]) {
    assert.ok(read(file).includes(rule), `${file} still uses a (0,1,1) page link rule that body a.skip-link (0,1,2) outranks`);
  }
  assert.ok(contrast('#10171c', '#70e6dc') >= 4.5);
});

test('the More menu panel stacks above the holiday greeting ribbon', () => {
  const greeting = Number(holiday.match(/\.holiday-greeting\{[^}]*z-index:(\d+)/)[1]);
  const panel = Number(styles.match(/\.nav-more-panel \{ position: absolute; z-index: (\d+);/)[1]);
  assert.ok(panel > greeting, `panel z-index ${panel} must exceed greeting ${greeting}`);
});

test('/play/ scores panel: label size, palette links and two-column layout', () => {
  assert.match(game, /\.welcome-page \.welcome-panel-content \.community-leaderboard h2\{[^}]*font-size:\.75rem/);
  assert.match(game, /\.community-leaderboard>div a\{color:var\(--cyan\)/);
  assert.match(wallet, /\.wallet-panel__safety a\{color:#70e6dc/);
  assert.match(game, /#game-standings \.ladder\{max-width:none;justify-self:stretch[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.match(game, /#game-standings \.community-leaderboard\{grid-column:2/);
  assert.match(game, /@media\(max-width:980px\)\{#game-standings \.ladder\{grid-template-columns:minmax\(0,1fr\)/);
  for (const bg of ['#080c0c', '#0d1211', '#152127']) assert.ok(contrast('#70e6dc', bg) >= 4.5);
});

test('muted labels on dark panels and light sections meet 4.5:1', () => {
  assert.doesNotMatch(game + profileCss + wallet, /color:#(65716c|66736d|68736f|68756f|69756f|6e7975|6f7b76|6f7c76)\b/);
  for (const bg of ['#0d1211', '#131e22', '#0b100f', '#252727', '#080c0c']) assert.ok(contrast('#8d9995', bg) >= 4.5, `#8d9995 on ${bg}`);
  assert.ok(contrast('#4f5a55', '#eef2ec') >= 4.5);
  assert.ok(contrast('#2a5f5b', '#ffd299') >= 4.5);
  assert.ok(contrast('#2a5f5b', '#eef2ec') >= 4.5);
});

test('raised labels no longer render below 12px in the audited rules', () => {
  for (const rule of ['.ladder-head{', '.community-leaderboard li small{', '.profile-link>span{', '.ranked-profile-note{']) {
    const body = game.slice(game.indexOf(rule)).split('}')[0];
    assert.match(body, /font-size:\.75rem/, rule);
  }
  assert.match(profileCss, /\.career-stats span\{[^}]*font-size:\.75rem/);
  assert.match(styles, /\.footer-copy \{[^}]*font-size: \.75rem|\.footer-copy\{[^}]*font-size:\.75rem/);
});

test('leaderboards quote confusing stored names such as "You" without changing data', () => {
  const files = ['public/play/assets/game.js', 'public/profile/assets/dashboard.js', 'public/leaderboard/leaderboard.js'];
  for (const file of files) {
    const source = read(file);
    const helper = source.match(/const isConfusingBoardName = \(name\) => ([^\n]+);\n/);
    assert.ok(helper, `${file} defines the display-only helper`);
    const isConfusing = new Function('name', `return ${helper[1]};`);
    for (const name of ['You', ' you ', 'ME', 'Yourself', 'myself']) assert.equal(isConfusing(name), true, name);
    for (const name of ['Youssef', 'GeekT', 'Guest Geek', '', null, 'You2']) assert.equal(isConfusing(name), false, String(name));
    assert.match(source, /isConfusingBoardName\(entry\.name\)/);
  }
  assert.match(read('public/play/assets/game.js'), /class="board-name-quoted"[^`]*“\$\{escapeHtml\(String\(entry\.name\)\.trim\(\)\)\}”/);
});

test('secondary headers share the main navigation set and brand tile', () => {
  const links = ['/study/', '/games/', '/news/', '/profile/', '/leaderboard/', '/sign-in/'];
  for (const file of ['public/leaderboard/index.html', 'public/games/index.html', 'public/games/ace/index.html']) {
    const nav = read(file).match(/<header class="(?:leaders-nav|games-header|arena-header)">[\s\S]*?<nav aria-label="Main navigation">([\s\S]*?)<\/nav>/);
    assert.ok(nav, `${file} has a main navigation header`);
    assert.deepEqual([...nav[1].matchAll(/href="([^"]+)"/g)].map((m) => m[1]), links, file);
  }
  const ace = read('public/games/ace/index.html');
  assert.match(ace, /class="arena-brand"[^>]*><img src="\/assets\/app\/giga-icon-192\.png"/);
  assert.doesNotMatch(ace, /giga-apple-touch\.png" alt="" width="40"/);
  assert.match(finish, /body :is\(\.leaders-nav,\.games-header,\.arena-header\) nav a\{/);
});

test('404 Home is a styled primary button and the games hero lede has no blur halo', () => {
  assert.match(read('public/404.html'), /<a class="button button-primary" href="\/">Home<\/a>/);
  assert.match(read('public/assets/legal-page.css'), /\.legal-page a\.button-primary,\.legal-page a\.button-primary:hover\{color:var\(--ink\)\}/);
  assert.ok(contrast('#10171c', '#f6c643') >= 4.5);
  assert.match(read('public/assets/kaspa-matrix.css'), /html\.kaspa-matrix-on \.arcade-hub \.games-hero \.games-lede\{text-shadow:none\}/);
});
