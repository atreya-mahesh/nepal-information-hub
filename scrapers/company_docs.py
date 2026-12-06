#!/usr/bin/env python3
"""Nepal Information Hub - documents from company websites and admin-added links.

Reads the list kept in Admin > Company sites & documents (data/market/docs/registry.json):
  * each company website: looks through the home page and its report / investor / download pages for PDF links
    (annual report, quarterly report, actuarial report, AGM, dividend...) and lists what it finds
  * each document link the admin added (for example a Nepal Insurance Authority publication PDF): downloads it and,
    when the admin ticked "tables for the Insurance page", takes the tables out of the PDF

Everything waits for review in Admin > Company sites & documents before it reaches the website.
  data/market/docs/index.json          found documents and extracted tables, with their review status
  data/market/docs/files/<id>.pdf      downloaded documents
  data/market/docs/tables/<id>/<n>.json  tables taken out of a PDF  {title, page, cols, rows}

Run:  python scrapers/company_docs.py              (needs: pip install pdfplumber  for tables)
      python scrapers/company_docs.py --only NABIL
"""
import argparse, datetime as dt, hashlib, html, json, os, re, sys, time
from urllib.parse import urljoin, urlparse

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
OUT = os.path.join(DATA, 'market', 'docs')
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'}
PAGE_HINT = re.compile(r'report|investor|financial|download|publication|actuar|disclos|notice|agm|quarter|annual|सूचना|प्रतिवेदन|वित्तीय', re.I)
TYPES = [('actuarial', r'actuar|बीमाङ्की|valuation report'), ('annual', r'annual\s*report|वार्षिक\s*प्रतिवेदन|annual'), ('quarterly', r'quarter|unaudited|q[1-4]\b|त्रैमासिक|ashwin|poush|chaitra|asar|asadh'),
         ('agm', r'\bagm\b|general meeting|साधारण\s*सभा'), ('dividend', r'dividend|लाभांश|bonus'), ('stats', r'statistic|indicator|तथ्याङ्क')]


def log(*a):
    print(dt.datetime.now().strftime('%H:%M:%S'), *a, flush=True)


def jload(p, d):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return d


def jsave(p, o):
    os.makedirs(os.path.dirname(p), exist_ok=True); t = p + '.tmp'
    with open(t, 'w', encoding='utf-8') as f:
        json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(t, p)


def kind_of(text):
    for k, rx in TYPES:
        if re.search(rx, text or '', re.I):
            return k
    return 'other'


def links(base, text):
    out = []
    for m in re.finditer(r'<a\b[^>]*href=["\']([^"\'#]+)["\'][^>]*>(.*?)</a>', text, re.I | re.S):
        href, label = m.group(1).strip(), html.unescape(re.sub(r'<[^>]+>', ' ', m.group(2)))
        out.append((urljoin(base, href), re.sub(r'\s+', ' ', label).strip()))
    return out


def crawl_site(site, max_pages=14):
    """PDF links on the home page and on its report-like pages (one level)"""
    if not re.match(r'^https?://', site):
        site = 'https://' + site
    host = urlparse(site).netloc.replace('www.', '')
    seen, pdfs, queue = set(), {}, [site]
    while queue and len(seen) < max_pages:
        u = queue.pop(0)
        if u in seen:
            continue
        seen.add(u)
        try:
            r = requests.get(u, headers=UA, timeout=25)
            if r.status_code != 200 or 'html' not in r.headers.get('content-type', ''):
                continue
        except Exception:
            continue
        for href, label in links(u, r.text):
            p = urlparse(href)
            if p.netloc and host not in p.netloc.replace('www.', ''):
                continue
            if re.search(r'\.pdf(\?|$)', href, re.I):
                pdfs.setdefault(href, label or os.path.basename(p.path))
            elif len(seen) + len(queue) < max_pages * 2 and u == site and PAGE_HINT.search(href + ' ' + label):
                queue.append(href)
        time.sleep(0.3)
    return pdfs


def pdf_tables(path, src_url=''):
    try:
        import pdfplumber
    except ImportError:
        log('   tables need pdfplumber: run  pip install pdfplumber'); return None
    out = []
    with pdfplumber.open(path) as pdf:
        for pn, page in enumerate(pdf.pages, 1):
            try:
                tbs = page.extract_tables()
            except Exception:
                continue
            for t in tbs or []:
                rows = [[(c or '').replace('\n', ' ').strip() for c in r] for r in t if r and any((c or '').strip() for c in r)]
                if len(rows) < 3 or max(len(r) for r in rows) < 2:
                    continue
                w = max(len(r) for r in rows); rows = [r + [''] * (w - len(r)) for r in rows]
                head = rows[0] if sum(1 for c in rows[0] if c and not re.fullmatch(r'[\d,.\-()%\s]+', c)) >= w / 2 else [f'Column {i + 1}' for i in range(w)]
                body = rows[1:] if head is rows[0] else rows
                title = next((ln.strip() for ln in (page.extract_text() or '').split('\n')[:4] if len(ln.strip()) > 8), f'Page {pn}')
                out.append({'title': f'{title} (page {pn})'[:200], 'page': src_url, 'pn': pn, 'cols': [h or f'Column {i + 1}' for i, h in enumerate(head)], 'rows': body})
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--only', default='', help='comma-separated symbols for the website scan')
    ap.add_argument('--no-sites', action='store_true', help='skip the company website scan')
    a = ap.parse_args()
    reg = jload(os.path.join(OUT, 'registry.json'), {})      # kept by Admin > Company sites & documents
    sites = dict(reg.get('sites') or {}); sources = reg.get('sources') or []
    cdir = os.path.join(DATA, 'market', 'company')
    for f in sorted(os.listdir(cdir)) if os.path.isdir(cdir) else []:   # websites NEPSE lists, unless the admin set one
        if f.endswith('.json') and f != 'index.json':
            co = jload(os.path.join(cdir, f), {})
            if co.get('website') and co['symbol'] not in sites:
                sites[co['symbol']] = co['website']
    if a.only:
        want = {x.strip().upper() for x in a.only.split(',')}
        sites = {k: v for k, v in sites.items() if k in want}
    ix = jload(os.path.join(OUT, 'index.json'), {'found': {}, 'tables': {}, 'files': {}})
    found_n = new_n = 0
    if not a.no_sites:
        for i, (sym, url) in enumerate(sorted(sites.items()), 1):
            if not url:
                continue
            got = crawl_site(url); have = {d['url']: d for d in ix['found'].get(sym, [])}
            for href, label in got.items():
                if href not in have:
                    have[href] = {'url': href, 'title': label[:200], 'type': kind_of(label + ' ' + href), 'found': dt.date.today().isoformat(), 'status': 'new'}; new_n += 1
            ix['found'][sym] = sorted(have.values(), key=lambda d: d['found'], reverse=True)[:120]; found_n += len(got)
            if i % 20 == 0:
                log(f'{i}/{len(sites)} websites, {new_n} new documents')
        log(f'websites: {len(sites)} looked at, {found_n} PDF links, {new_n} new (review in Admin > Company sites & documents)')
    for s in sources:            # links the admin added
        url = s.get('url'); sid = s.get('id') or hashlib.md5((url or '').encode()).hexdigest()[:10]
        if not url or s.get('kind') == 'upload':
            continue
        dest = os.path.join(OUT, 'files', f'{sid}.pdf')
        try:
            if not os.path.exists(dest):
                r = requests.get(url, headers=UA, timeout=60)
                if r.status_code != 200 or r.content[:5] != b'%PDF-':
                    log(f'   {url}: not a PDF ({r.status_code})'); continue
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, 'wb') as f:
                    f.write(r.content)
            ix['files'][sid] = {'url': url, 'local': f'data/market/docs/files/{sid}.pdf', 'title': s.get('title'), 'size': os.path.getsize(dest)}
            if s.get('tables') and s['tables'] != 'none' and sid not in ix['tables']:
                tbs = pdf_tables(dest, url)
                if tbs is not None:
                    tl = []
                    for n, t in enumerate(tbs, 1):
                        jsave(os.path.join(OUT, 'tables', sid, f'{n}.json'), t)
                        tl.append({'n': n, 'title': t['title'], 'page': t.get('pn'), 'rows': len(t['rows']), 'cols': len(t['cols']), 'path': f'data/market/docs/tables/{sid}/{n}.json', 'status': 'new'})
                    ix['tables'][sid] = {'source': s.get('title') or url, 'target': s['tables'], 'url': url, 'list': tl}
                    log(f'   {s.get("title") or url}: {len(tl)} tables taken out (review them in the admin)')
        except Exception as e:
            log(f'   {url}: {str(e)[:120]}')
    ix['updated'] = dt.datetime.now().isoformat(timespec='minutes')
    jsave(os.path.join(OUT, 'index.json'), ix)
    return 0


if __name__ == '__main__':
    sys.exit(main())
