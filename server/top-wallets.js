// Kaspa top wallets (public, read-only). The 10,000-address ranking comes from
// the community Kaspa REST API (experimental endpoint, hourly snapshots), with
// api.kaspa.stream as a mirror. No storage: one validated snapshot is kept in
// memory per instance and the CDN caches the single public response for an
// hour, so browsers never contact the upstream API.
import { isValidKaspaMainnetAddress } from './kaspa-address.js';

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
export const cleanLabel = value => {
  if (typeof value !== 'string') return '';
  const text = value.normalize('NFKC').replace(INVISIBLE, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  return text.length >= 1 && text.length <= 80 && /[\p{L}\p{N}]/u.test(text) ? text : '';
};

// Look-alike folding for the impersonation filter only (never displayed): NFKC, strip
// accents, lower-case, then map common Cyrillic/Greek/Latin confusables and digit swaps.
const CONFUSABLES = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'з': '3', 'і': 'i', 'ї': 'i', 'ј': 'j', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ѕ': 's', 'ԁ': 'd', 'ɡ': 'g', 'һ': 'h', 'ӏ': 'l', 'ԛ': 'q', 'ԝ': 'w', 'ү': 'y', 'ɢ': 'g', 'ʀ': 'r',
  'α': 'a', 'β': 'b', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'γ': 'y', 'ω': 'w', 'ϲ': 'c', 'ϳ': 'j',
  'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ʜ': 'h', 'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p', 'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z',
  'ı': 'i', 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ß': 'ss', 'ɩ': 'i', 'ǀ': 'l', '|': 'l',
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '9': 'g', '@': 'a', '$': 's', '€': 'e'
};
export const foldLookalikes = value => [...String(value).normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()]
  .map(c => CONFUSABLES[c] ?? c).join('');
const BLOCKED_WORDS = ['geek', 'giga', 'official', 'airdrop', 'claim', 'reward'];
const DOMAIN_LIKE = /https?:|:\/\/|\bwww\b|[\p{L}\p{N}-](?:\.|\s*\(dot\)\s*|\s*\[dot\]\s*)\p{L}{2,24}(?![\p{L}])/iu;
// LOW-3: hide labels that could impersonate this site, promise rewards or point elsewhere.
export const impersonatingLabel = label => {
  const folded = foldLookalikes(label);
  const letters = folded.replace(/[^a-z]/g, '');
  // Digit swaps fold to letters, so also check the plain lower-cased text for domains like "v1.io".
  return BLOCKED_WORDS.some(word => letters.includes(word)) || DOMAIN_LIKE.test(folded) || DOMAIN_LIKE.test(String(label).normalize('NFKC').toLowerCase());
};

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
    if (!name || impersonatingLabel(name) || !addresses.has(address) || Object.hasOwn(labels, address) || !validTopWalletAddress(address)) continue;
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

const readJson = async (fetchImpl, url, limit) => {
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
    try { return { value: parse(await readJson(fetchImpl, origin + path, limit)), origin }; } catch { /* next source */ }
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
export const exactTopWalletsQuery = req => {
  const url = String(req?.url || '');
  const mark = url.indexOf('?');
  if (mark < 0 || url.slice(mark + 1) !== TOP_WALLETS_QUERY) return false;
  const query = req.query || {};
  return Object.keys(query).length === 1 && query.service === 'top-wallets';
};

export function topWalletsHandler(service) {
  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).end(); }
    if (!exactTopWalletsQuery(req)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: 'Use /api/widget?service=top-wallets with no other parameters.' });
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
