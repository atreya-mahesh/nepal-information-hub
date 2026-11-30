#!/usr/bin/env python3
"""Nepal Information Hub - daily economic / market news.

Reads the RSS feeds (Nepali English-language papers + Google News searches about NEPSE, NRB and the economy),
keeps the items that match the economy keywords, and stores them by month:

  data/news/YYYY-MM.json   {"month": "2026-11", "rows": [{date, doc_id, title, source, type, lang, url, text}]}
  data/news/index.json     {"updated": ..., "months": [...], "count": N, "last_date": ...}

The dashboard (Stock market > News & sentiment, Fear & Greed) loads these files, scores the tone and compares
day / week / month / year. Feeds and keywords can be changed in scrapers/news_feeds.json.

Run:  python scrapers/news_update.py                 today's feeds
      python scrapers/news_update.py --backfill 400  also fill the last 400 days from Google News, month by month
"""
import argparse, datetime as dt, email.utils, hashlib, html, json, os, re, sys, time
import xml.etree.ElementTree as ET
from urllib.parse import quote_plus

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'news')
CFG = os.path.join(ROOT, 'scrapers', 'news_feeds.json')
NPT = dt.timezone(dt.timedelta(hours=5, minutes=45))
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'}
DEFAULT = {
    'feeds': ['https://english.onlinekhabar.com/feed', 'https://kathmandupost.com/rss', 'https://english.nepalnews.com/rss',
              'https://myrepublica.nagariknetwork.com/rss', 'https://risingnepaldaily.com/rss'],
    'google_news': ['NEPSE', 'Nepal stock market', 'Nepal Rastra Bank', 'Nepal economy', 'Nepal remittance', 'Nepal inflation',
                    'Nepal budget', 'Nepal bank interest rate', 'SEBON Nepal', 'Nepal hydropower'],
    'keywords': 'economy, economic, nepse, stock, share, bank, nrb, rastra bank, inflation, remittance, budget, tax, revenue, trade, export, import, '
                'investment, interest rate, liquidity, loan, credit, gdp, hydropower, tourism, price, dividend, insurance, finance, fiscal, monetary, '
                'debt, customs, sebon, ipo, market',
    'keep_text': 1200}


def log(*a):
    print(dt.datetime.now().strftime('%H:%M:%S'), *a, flush=True)


def jload(p, d):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return d


def jsave(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True); tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, p)


def clean(s):
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))
    return re.sub(r'\s+', ' ', s).strip()


def pdate(s):
    if not s:
        return None
    try:
        d = email.utils.parsedate_to_datetime(s)
    except Exception:
        try:
            d = dt.datetime.fromisoformat(s.strip().replace('Z', '+00:00'))
        except Exception:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(NPT).date().isoformat()


def items(xml_text):
    """(title, link, text, date, source) from RSS 2.0 or Atom"""
    xml_text = re.sub(r'^[^<]+', '', xml_text)
    root = ET.fromstring(xml_text.encode('utf-8'))
    strip = lambda t: t.split('}')[-1]
    chan = ''
    for el in root.iter():
        if strip(el.tag) == 'title':
            chan = clean(el.text); break
    out = []
    for it in root.iter():
        if strip(it.tag) not in ('item', 'entry'):
            continue
        g = {}
        for ch in it:
            k = strip(ch.tag)
            if k == 'link' and ch.get('href'):
                g.setdefault('link', ch.get('href'))
            elif k not in g:
                g[k] = ch.text or ''
        title = clean(g.get('title')); src = clean(g.get('source')) or chan
        if g.get('source') is not None and ' - ' in title and title.endswith(' - ' + src):
            title = title[: -len(' - ' + src)]
        out.append((title, (g.get('link') or '').strip(), clean(g.get('description') or g.get('summary') or g.get('content') or g.get('encoded')),
                    pdate(g.get('pubDate') or g.get('published') or g.get('updated') or g.get('date')), src))
    return out


def gnews(q, after=None, before=None):
    if after:
        q = f'{q} after:{after} before:{before}'
    return f'https://news.google.com/rss/search?q={quote_plus(q)}&hl=en-NP&gl=NP&ceid=NP:en'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--backfill', type=int, default=0, help='also search Google News month by month for the last N days')
    a = ap.parse_args()
    cfg = {**DEFAULT, **jload(CFG, {})}
    kws = [k.strip().lower() for k in cfg['keywords'].split(',') if k.strip()]
    kre = re.compile(r'(?<![a-z])(' + '|'.join(re.escape(k) for k in kws) + r')', re.I) if kws else None
    ix = jload(os.path.join(OUT, 'index.json'), {'months': []})
    months = {m: jload(os.path.join(OUT, m + '.json'), {'month': m, 'rows': []}) for m in ix.get('months', [])}
    seen = set(); seen_t = set()
    for mo in months.values():
        for r in mo['rows']:
            seen.add(r.get('url')); seen_t.add((r.get('title') or '').lower())
    today = dt.datetime.now(NPT).date()
    urls = [(f, 'feed') for f in cfg['feeds']] + [(gnews(q), 'google') for q in cfg['google_news']]
    if a.backfill:
        end = today; start = today - dt.timedelta(days=a.backfill); d = start
        while d < end:
            nxt = min(end + dt.timedelta(days=1), (d.replace(day=1) + dt.timedelta(days=32)).replace(day=1))
            for q in cfg['google_news']:
                urls.append((gnews(q, d.isoformat(), nxt.isoformat()), 'google'))
            d = nxt
    added, skipped, errs, per = 0, 0, [], {}
    for n, (u, kind) in enumerate(urls, 1):
        try:
            r = requests.get(u, headers=UA, timeout=30)
            r.raise_for_status(); got = 0
            for title, link, text, date, src in items(r.text):
                if not title:
                    continue
                if kind == 'feed' and kre and not kre.search(title + ' ' + text):
                    skipped += 1; continue
                if (link and link in seen) or title.lower() in seen_t:
                    continue
                date = date or today.isoformat()
                if date > today.isoformat():
                    date = today.isoformat()
                seen.add(link); seen_t.add(title.lower())
                if kind == 'google' and (not text or text.lower().startswith(title.lower()[:30])):
                    text = title                                  # Google News gives only the headline and source
                row = {'date': date, 'doc_id': 'N' + date.replace('-', '')[2:] + '-' + hashlib.md5((link or title).encode()).hexdigest()[:6].upper(),
                       'title': title, 'source': src or kind, 'type': 'News', 'lang': 'ne' if re.search('[ऀ-ॿ]', title + text) else 'en',
                       'url': link or None, 'text': (text or title)[: int(cfg.get('keep_text', 1200))]}
                m = date[:7]; months.setdefault(m, {'month': m, 'rows': []})['rows'].append(row)
                added += 1; got += 1; per[src or kind] = per.get(src or kind, 0) + 1
            if n % 20 == 0:
                log(f'{n}/{len(urls)} feeds read, {added} new items')
        except Exception as e:
            errs.append(f'{u[:70]}: {str(e)[:80]}')
        time.sleep(0.4 if kind == 'google' else 0.1)
    total = 0
    for m, mo in months.items():
        mo['rows'].sort(key=lambda r: (r['date'], r['doc_id'])); total += len(mo['rows'])
        jsave(os.path.join(OUT, m + '.json'), mo)
    ms = sorted(months)
    last = max((r['date'] for mo in months.values() for r in mo['rows']), default=None)
    jsave(os.path.join(OUT, 'index.json'), {'updated': dt.datetime.now(NPT).isoformat(timespec='minutes'), 'months': ms, 'count': total, 'last_date': last})
    log(f'news: {added} new items ({skipped} off-topic skipped), {total} stored, latest {last}')
    for s, c in sorted(per.items(), key=lambda x: -x[1])[:10]:
        log(f'   {c:4d}  {s}')
    for e in errs[:8]:
        log('   problem:', e)
    return 0


if __name__ == '__main__':
    sys.exit(main())
