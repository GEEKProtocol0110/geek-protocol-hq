import { createCryptoMarkets, marketHandler } from '../server/crypto-markets.js';
import { createWidgetDownloads, releasesUrl } from '../server/widget-download.js';
import { createTopWallets, topWalletsHandler, widgetServiceRoute } from '../server/top-wallets.js';
import { createGeekHolders } from '../server/geek-holders.js';

const downloads = createWidgetDownloads();
const cryptoMarkets = marketHandler(createCryptoMarkets());
const topWallets = topWalletsHandler(createTopWallets());
const geekHolders = topWalletsHandler(createGeekHolders(), 'top-geek-wallets');
export default async function handler(req, res) {
  const route = widgetServiceRoute(req);
  if (route === 'duplicate') {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(400).json({ ok: false, error: 'Use a single service parameter.' });
  }
  if (route === 'markets') return cryptoMarkets(req, res);
  if (route === 'top-wallets') return topWallets(req, res);
  if (route === 'top-geek-wallets') return geekHolders(req, res);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET'); return res.status(405).end();
  }
  const download = req.query?.download === '1';
  try {
    const release = await downloads.latest();
    if (download) {
      const bytes = await downloads.download(release);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="kaspa-live-widget-v${release.version}.apk"`);
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
      return res.status(200).end(bytes);
    }
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    return res.status(200).json({ version: release.version, size: release.size, sha256: release.sha256, release: release.release });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    if (download) { res.setHeader('Location', releasesUrl); return res.status(302).end(); }
    return res.status(503).json({ available: false });
  }
}
