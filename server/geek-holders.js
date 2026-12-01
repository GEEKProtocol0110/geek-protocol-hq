// Public KRC-20 holder snapshot, pinned to the original GEEK deployment.
// The indexer's top 100 includes its black-hole address. Keep that row visible
// and clearly labeled; use minted supply, never mislabel it as circulating.
import { GEEK_DEPLOYMENT as GEEK } from './geek-deployment.js';
import { readTopWalletJson, validTopWalletAddress, SNAPSHOT_TTL_MS } from './top-wallets.js';

export const GEEK_HOLDERS_URL = 'https://api.kasplex.org/v1/krc20/token/GEEK';
export const GEEK_BURN_ADDRESS = 'kaspa:qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqkx9awp4e';
const raw = value => typeof value === 'string' && /^(?:0|[1-9][0-9]{0,19})$/.test(value);

export function parseGeekHolders(payload, now = Date.now()) {
  const t = payload?.result?.[0];
  if (payload?.message !== 'successful' || payload.result.length !== 1 || !t ||
      t.tick !== GEEK.ticker || t.hashRev !== GEEK.deploymentHash || t.to !== GEEK.deployer ||
      t.dec !== String(GEEK.decimals) || t.max !== GEEK.maxRaw ||
      !['deployed', 'finished'].includes(t.state)) throw new Error('GEEK_HOLDERS_INVALID:deployment');
  if (!raw(t.minted) || !raw(t.burned) || BigInt(t.minted) <= 0n || BigInt(t.minted) > BigInt(GEEK.maxRaw) || BigInt(t.burned) > BigInt(t.minted)) throw new Error('GEEK_HOLDERS_INVALID:supply');
  if (typeof t.holderTotal !== 'string' || !/^[1-9][0-9]{0,8}$/.test(t.holderTotal)) throw new Error('GEEK_HOLDERS_INVALID:count');
  const holderTotal = Number(t.holderTotal);
  if (!Array.isArray(t.holder) || t.holder.length !== Math.min(holderTotal, 100)) throw new Error('GEEK_HOLDERS_INVALID:count');
  const seen = new Set(); let previous = BigInt(t.minted), sum = 0n;
  const rows = t.holder.map(h => {
    if (!validTopWalletAddress(h?.address) || seen.has(h.address) || !raw(h.amount)) throw new Error('GEEK_HOLDERS_INVALID:row');
    const amount = BigInt(h.amount);
    if (amount <= 0n || amount > previous) throw new Error('GEEK_HOLDERS_INVALID:order');
    sum += amount; previous = amount; seen.add(h.address);
    return [h.address, h.amount]; // Keep all eight decimal places exact, including large balances.
  });
  if (sum > BigInt(t.minted) - BigInt(t.burned)) throw new Error('GEEK_HOLDERS_INVALID:total');
  return {
    asset: 'geek', source: 'api.kasplex.org', origin: 'api.kasplex.org',
    fetchedAt: new Date(now).toISOString(), snapshotAt: new Date(now).toISOString(),
    timestampKind: 'fetched', mintedRaw: t.minted, holderTotal, rows,
    labels: seen.has(GEEK_BURN_ADDRESS) ? { [GEEK_BURN_ADDRESS]: 'Burn address (unspendable)' } : {},
    labelsAvailable: true
  };
}

export function createGeekHolders(fetchImpl = fetch, now = Date.now) {
  let good, fetchedAt = 0, retryAfter = 0, pending;
  const refresh = async () => parseGeekHolders(await readTopWalletJson(fetchImpl, GEEK_HOLDERS_URL, 100_000), now());
  return {
    async latest() {
      if (good && now() - fetchedAt < SNAPSHOT_TTL_MS) return { data: good, stale: false };
      if (now() < retryAfter) {
        if (good) return { data: good, stale: true };
        throw new Error('GEEK_HOLDERS_UNAVAILABLE');
      }
      pending ||= refresh().then(data => { good = data; fetchedAt = now(); return data; }).finally(() => { pending = undefined; });
      try { return { data: await pending, stale: false }; }
      catch (error) {
        retryAfter = now() + 60_000;
        if (good) return { data: good, stale: true };
        throw error;
      }
    }
  };
}
