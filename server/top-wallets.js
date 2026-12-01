// Kaspa top wallets (public, read-only). The 10,000-address ranking comes from
// the community Kaspa REST API (experimental endpoint, hourly snapshots), with
// api.kaspa.stream as a mirror. No storage: one validated snapshot is kept in
// memory per instance and the CDN caches the single public response for an
// hour, so browsers never contact the upstream API.
import { isValidKaspaMainnetAddress } from './kaspa-address.js';
import { SKELETON_GROUPS } from './confusables-data.js';

export const TOP_WALLET_SOURCES = Object.freeze(['https://api.kaspa.org', 'https://api.kaspa.stream']);
export const TOP_WALLET_COUNT = 10_000;
export const SNAPSHOT_TTL_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const SOMPI_PER_KAS = 100_000_000n;
const MAX_SUPPLY_KAS = 28_704_035_605; // Kaspa's fixed maximum supply, whole KAS.
const LIMITS = { top: 3_000_000, names: 500_000, supply: 4_000 };
const ADDRESS = /^kaspa:[qp][qpzry9x8gf2tvdw0s3jn54khce6mua7l]{60,62}$/;
const EARLIEST = Date.UTC(2021, 10, 7); // Kaspa mainnet launch.

export const validTopWalletAddress = value => typeof value === 'string' && ADDRESS.test(value) && isValidKaspaMainnetAddress(value);

// Invisible, format, private-use, unassigned and filler characters (LOW-2). Rendering is
// textContent-only; this keeps labels from hiding text or looking blank.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Variation_Selector}\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\uffa0]/gu;
// At most two combining marks per base character, counting precomposed accents (stops "Zalgo").
const MARK_RUN = /(\p{M}{2})\p{M}+/gu;
export const cleanLabel = value => {
  if (typeof value !== 'string') return '';
  const text = value.normalize('NFKD').replace(INVISIBLE, '').replace(MARK_RUN, '$1').normalize('NFC').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  return text.length >= 1 && text.length <= 80 && /[\p{L}\p{N}]/u.test(text) ? text : '';
};

// Look-alike folding for the impersonation filter only (never displayed). A UTS #39
// style skeleton: NFKC, lower-case, map through the generated Unicode confusables table
// (server/confusables-data.js: Cherokee, Armenian, Cyrillic, Greek, Latin-extended…),
// strip accents, map again. The small hand-written map below wins over the table where
// UTS #39's prototype is not the letter people read (ε/ԑ look like e, not ꞓ) and adds
// leetspeak digit/symbol swaps. 1, | and capital I all fold to l, and i and l are then
// treated as one letter, so both readings ("c1aim" = claim, "officia1" = official) match.
const SKELETON = new Map();
for (const [target, points] of Object.entries(SKELETON_GROUPS)) for (const cp of points.split(' ')) SKELETON.set(String.fromCodePoint(parseInt(cp, 36)), target);
const CONFUSABLES = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'з': '3', 'і': 'i', 'ї': 'i', 'ј': 'j', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ѕ': 's', 'ԁ': 'd', 'һ': 'h', 'ӏ': 'l', 'ԛ': 'q', 'ԝ': 'w', 'ү': 'y',
  'α': 'a', 'β': 'b', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'γ': 'y', 'ω': 'w', 'ϲ': 'c', 'ϳ': 'j', 'ı': 'i', 'ɩ': 'i',
  'ε': 'e', 'ԑ': 'e', 'є': 'e', 'ϵ': 'e', 'ꞓ': 'e', 'ɛ': 'e', 'ß': 'ss', 'ø': 'o',
  '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '9': 'g', '@': 'a', '$': 's', '€': 'e'
};
const mapChars = text => [...text].map(c => CONFUSABLES[c] ?? SKELETON.get(c) ?? c).join('');
export const foldLookalikes = value => mapChars(mapChars(String(value).normalize('NFKC').toLowerCase()).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()).toLowerCase();
const letterSkeleton = value => foldLookalikes(value).replace(/[^a-z]/g, '').replace(/i/g, 'l');
const BLOCKED_WORDS = Object.freeze(['geek', 'giga', 'official', 'airdrop', 'claim', 'reward']);
const BLOCKED_SKELETONS = BLOCKED_WORDS.map(letterSkeleton);
// Spaced, bracketed, ideographic and "(dot)" separators all become a plain "." before the domain check.
export const normalizeDots = value => String(value).normalize('NFKC').toLowerCase()
  .replace(/[\u3002\uff0e\uff61\ufe52\u2024\u0701\u0702\ua4f8\u06d4]/g, '.')
  .replace(/\s*(?:[([{<]\s*(?:\.|dot)\s*[)\]}>]|\bdot\b)\s*/g, '.')
  .replace(/\s*\.\s*/g, '.');
const DOMAIN_LIKE = /https?:|:\/\/|\bwww\b|[\p{L}\p{N}-]\.\p{L}{2,24}(?![\p{L}])/iu;
export const blockedWordLabel = label => { const letters = letterSkeleton(label); return BLOCKED_SKELETONS.some(word => letters.includes(word)); };
export const domainLikeLabel = label => DOMAIN_LIKE.test(normalizeDots(label)) || DOMAIN_LIKE.test(normalizeDots(foldLookalikes(label)));
// LOW-3: hide labels that could impersonate this site, promise rewards or point elsewhere.
export const impersonatingLabel = label => blockedWordLabel(label) || domainLikeLabel(label);

// Known legitimate api.kaspa.org labels that only trip the domain rule. Exact match on the
// cleaned label (no folding), so look-alike spoofs ("Gаte.io" with Cyrillic а) still fall to
// the filter, and an entry can never carry a blocked word (checked at load and in tests).
export const LABEL_ALLOW_LIST = Object.freeze(['Gate.io', 'Kaspa.stream donation', 'Kaspa.News donation', 'SoloPool.org']);
for (const name of LABEL_ALLOW_LIST) if (cleanLabel(name) !== name || blockedWordLabel(name)) throw new Error(`TOP_WALLETS_ALLOW_LIST:${name}`);
const ALLOWED = new Set(LABEL_ALLOW_LIST);
export const publishableLabel = label => !!label && !blockedWordLabel(label) && (ALLOWED.has(label) || !domainLikeLabel(label));

export function parseTopAddresses(payload, now = Date.now()) {
  const snapshot = Array.isArray(payload) ? payload[0] : null;
  const ranking = snapshot?.ranking;
  if (!snapshot || !Number.isSafeInteger(snapshot.timestamp) || snapshot.timestamp < EARLIEST || snapshot.timestamp > now + 10 * 60 * 1000) throw new Error('TOP_WALLETS_INVALID:timestamp');
  if (!Array.isArray(ranking) || ranking.length !== TOP_WALLET_COUNT) throw new Error('TOP_WALLETS_INVALID:count');
  const rows = new Array(TOP_WALLET_COUNT), seen = new Set();
  let total = 0;
  for (const row of ranking) {
    const rank = row?.rank, address = row?.address, amount = row?.amount;
    if (!Number.isSafeInteger(rank) || rank < 0 || rank >= TOP_WALLET_COUNT || rows[rank]) throw new Error('TOP_WALLETS_INVALID:rank');
    if (!validTopWalletAddress(address) || seen.has(address)) throw new Error('TOP_WALLETS_INVALID:address');
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_SUPPLY_KAS) throw new Error('TOP_WALLETS_INVALID:amount');
    seen.add(address); rows[rank] = [address, amount]; total += amount;
  }
  for (let i = 1; i < rows.length; i++) if (rows[i][1] > rows[i - 1][1]) throw new Error('TOP_WALLETS_INVALID:order');
  if (total > MAX_SUPPLY_KAS) throw new Error('TOP_WALLETS_INVALID:total');
  return { snapshotAt: snapshot.timestamp, rows };
}

export function parseAddressNames(payload, addresses) {
  if (!Array.isArray(payload) || payload.length > 20_000) throw new Error('TOP_WALLETS_INVALID:names');
  const labels = {};
  for (const entry of payload) {
    const address = entry?.address, name = cleanLabel(entry?.name);
    // Only labels for ranked addresses are published; the first label wins.
    if (!publishableLabel(name) || !addresses.has(address) || Object.hasOwn(labels, address) || !validTopWalletAddress(address)) continue;
    labels[address] = name;
  }
  return labels;
}

export function parseCoinSupply(payload) {
  const raw = payload?.circulatingSupply;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,24}$/.test(raw)) throw new Error('TOP_WALLETS_INVALID:supply');
  const kas = Number(BigInt(raw) / SOMPI_PER_KAS);
  if (!Number.isSafeInteger(kas) || kas <= 0 || kas > MAX_SUPPLY_KAS) throw new Error('TOP_WALLETS_INVALID:supply');
  return kas;
}

export const readTopWalletJson = async (fetchImpl, url, limit) => {
  const response = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': 'GeekProtocol-TopWallets/1' }, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  if (!response.ok || !response.body) { await response.body?.cancel().catch(() => {}); throw new Error('TOP_WALLETS_UPSTREAM'); }
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > limit) throw new Error('TOP_WALLETS_OVERSIZE');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

// Try each fixed source in order; the first valid answer wins.
const firstValid = async (fetchImpl, path, limit, parse, sources = TOP_WALLET_SOURCES) => {
  for (const origin of sources) {
    try { return { value: parse(await readTopWalletJson(fetchImpl, origin + path, limit)), origin }; } catch { /* next source */ }
  }
  throw new Error('TOP_WALLETS_UNAVAILABLE');
};

export function createTopWallets(fetchImpl = fetch, now = Date.now) {
  let good = null, fetchedAt = 0, retryAfter = 0, pending;
  const refresh = async () => {
    const top = await firstValid(fetchImpl, '/addresses/top?limit=1', LIMITS.top, payload => parseTopAddresses(payload, now()));
    const addresses = new Set(top.value.rows.map(([address]) => address));
    // Labels and supply are optional: keep the last good value, else publish without them.
    // Worst case stays inside the 30 s function limit: 2 × 6 s for the ranking, then 2 × 6 s for both extras in parallel.
    const [names, supply] = await Promise.all([
      // Labels come from the primary source only; the mirror is trusted for rankings and supply, not names.
      firstValid(fetchImpl, '/addresses/names', LIMITS.names, payload => parseAddressNames(payload, addresses), TOP_WALLET_SOURCES.slice(0, 1))
        .catch(() => ({ value: good?.labelsAvailable ? Object.fromEntries(Object.entries(good.labels).filter(([a]) => addresses.has(a))) : null })),
      firstValid(fetchImpl, '/info/coinsupply', LIMITS.supply, parseCoinSupply)
        .catch(() => ({ value: good?.circulatingSupplyKas ?? null }))
    ]);
    // Never replace a newer snapshot with an older one from a lagging mirror.
    if (good && top.value.snapshotAt < Date.parse(good.snapshotAt)) return good;
    good = {
      source: 'api.kaspa.org', origin: new URL(top.origin).host,
      snapshotAt: new Date(top.value.snapshotAt).toISOString(), fetchedAt: new Date(now()).toISOString(),
      circulatingSupplyKas: supply.value, labelsAvailable: names.value !== null, labels: names.value || {},
      rows: top.value.rows
    };
    return good;
  };
  async function latest() {
    if (good && now() - fetchedAt < SNAPSHOT_TTL_MS) return { data: good, stale: false };
    if (now() < retryAfter) { if (good) return { data: good, stale: true }; throw new Error('TOP_WALLETS_UNAVAILABLE'); }
    pending ||= refresh().then(data => { fetchedAt = now(); return data; }).finally(() => { pending = undefined; });
    try { return { data: await pending, stale: false }; } catch (error) {
      retryAfter = now() + RETRY_MS;
      if (good) return { data: good, stale: true };
      throw error;
    }
  }
  return { latest };
}

export const TOP_WALLETS_QUERY = 'service=top-wallets';
// LOW-1: the CDN keys on the full URL, so only the one canonical query is served.
// Extra, repeated or differently encoded parameters get a small 400 and never reach upstream.
export const exactTopWalletsQuery = (req, service = 'top-wallets') => {
  const url = String(req?.url || '');
  const mark = url.indexOf('?');
  if (mark < 0 || url.slice(mark + 1) !== 'service=' + service) return false;
  const query = req.query || {};
  return Object.keys(query).length === 1 && query.service === service;
};

// LOW-E: routing for /api/widget and /api/widget/. Anything that names the service more than
// once, or whose service value decodes (any case, padding or percent-encoding) to top-wallets,
// goes to the top-wallets handler, which serves only the exact canonical query and otherwise
// answers 400 no-store. Other widget services keep their existing routing.
const decodeRepeatedly = text => {
  let value = String(text);
  for (let i = 0; i < 3; i++) {
    let next;
    try { next = decodeURIComponent(value.replace(/\+/g, ' ')); } catch { break; }
    if (next === value) break;
    value = next;
  }
  return value;
};
const serviceName = value => decodeRepeatedly(value).replace(/\s+/g, '').toLowerCase();
export const widgetServiceRoute = req => {
  const url = String(req?.url || '');
  const mark = url.indexOf('?');
  const raw = mark < 0 ? '' : url.slice(mark + 1);
  const rawValues = [];
  for (const pair of raw ? raw.split('&') : []) {
    const eq = pair.indexOf('=');
    const key = eq < 0 ? pair : pair.slice(0, eq);
    if (serviceName(key) === 'service') rawValues.push(eq < 0 ? '' : pair.slice(eq + 1));
  }
  const query = req?.query && typeof req.query === 'object' ? req.query : {};
  const parsedValues = Object.keys(query).filter(key => serviceName(key) === 'service').flatMap(key => [].concat(query[key]));
  if (rawValues.length > 1 || parsedValues.length > 1) return 'duplicate';
  if ([...rawValues, ...parsedValues].some(value => serviceName(value) === 'top-wallets')) return 'top-wallets';
  if ([...rawValues, ...parsedValues].some(value => serviceName(value) === 'top-geek-wallets')) return 'top-geek-wallets';
  if (query.service === 'markets') return 'markets';
  return 'downloads';
};

export function topWalletsHandler(service, serviceName = 'top-wallets') {
  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).end(); }
    if (!exactTopWalletsQuery(req, serviceName)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: `Use /api/widget?service=${serviceName} with no other parameters.` });
    }
    try {
      const { data, stale } = await service.latest();
      // One public URL, cached by the CDN for an hour; a last-good copy is served while revalidating.
      res.setHeader('Cache-Control', stale ? 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600' : 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600');
      return res.status(200).json({ ok: true, stale, ...data });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Retry-After', '60');
      return res.status(503).json({ ok: false, available: false });
    }
  };
}
