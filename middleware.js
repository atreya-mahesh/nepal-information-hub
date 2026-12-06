/* Nepal Information Hub - Vercel Routing Middleware: keeps the published data files for the website itself.
   A request for /data/... is served only when it comes from a page of this site (the browser says so with
   Sec-Fetch-Site or Referer), and never to scraping tools or AI crawlers. This stops copy-scripts and bots;
   a determined person can still read what their own browser shows, which no website can prevent.
   If the live site ever stops loading data after a change, delete this file and push again. */
export const config = { matcher: ['/data/:path*', '/api/:path*'] };

const BAD_UA = /(python|requests|urllib|aiohttp|httpx|scrapy|curl|wget|go-http|java\/|okhttp|axios|node-fetch|undici|libwww|perl|ruby|php|postman|insomnia|httpclient|headless|phantom|selenium|puppeteer|playwright|bot\b|bot\/|spider|crawl|scrape|gptbot|ccbot|claudebot|anthropic|bytespider|perplexity|amazonbot|diffbot|semrush|ahrefs|mj12|dotbot|petalbot)/i;

export default function middleware(request) {
  const h = request.headers, ua = h.get('user-agent') || '', url = new URL(request.url);
  const sk = process.env.SHEET_KEY;   // the sector Google Sheets (Apps Script) read the reviewed data with this key
  if (sk && sk.length >= 12 && h.get('x-nih-key') === sk && url.pathname.startsWith('/data/market/')) return;
  // the sheets' scripts and the admin portal call /api/sheets with a key; the function itself checks the key
  if (url.pathname === '/api/sheets' && (h.get('x-nih-key') || h.get('x-lab-admin'))) return;
  const deny = why => new Response(JSON.stringify({ok: false, error: 'Not available'}), {status: 403, headers: {'content-type': 'application/json', 'cache-control': 'no-store', 'x-nih-deny': why}});
  if (!ua || BAD_UA.test(ua)) return deny('agent');
  const site = h.get('sec-fetch-site');
  let ref = ''; try { ref = new URL(h.get('referer') || '').host; } catch (e) {}
  const fromHere = site === 'same-origin' || site === 'same-site' || ref === url.host;
  if (!fromHere) return deny('origin');
  // nothing returned: the request continues to the file or function
}
