#!/usr/bin/env python3
"""Nepal Information Hub - public data sources harvester.

Reads scrapers/sources.json and, for each source:
  links      crawls the page (and sub-pages to `depth`) and downloads every data file it links to
             (xlsx, xls, csv, pdf, zip, doc/docx, json, ods)
  tables     saves every HTML table on the page(s) as a dataset
  auto       tries the site's CKAN open-data API first, then links + tables
  nrb_forex  NRB foreign exchange API (www.nrb.org.np/api/forex/v1/rates), all days since `start`
  worldbank  World Bank WDI API for Nepal (key indicators, all years)

Output (read by the admin dashboard > Data > Online sources, and the user page Research & Publications > Data library):
  data/sources/catalog.json            what was found: sources, status, files, tables, datasets
  data/sources/files/<id>/<file>       downloaded files (only new or changed ones are fetched again)
  data/sources/tables/<id>/<n>.json    HTML tables  {title, page, cols, rows}
  data/sources/datasets/<id>.json      dashboard-ready datasets {id, title, group, period, cols, keys, rows, source, unit}

Run:  python scrapers/sources_update.py                 all sources
      python scrapers/sources_update.py --only nrb-forex,worldbank
      python scrapers/sources_update.py --group NRB --max-minutes 30
"""
import argparse, datetime as dt, hashlib, io, json, os, re, sys, time
from urllib.parse import urljoin, urlparse, unquote

import requests
from bs4 import BeautifulSoup

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'sources')
FILE_RX = re.compile(r'\.(xlsx|xls|xlsm|csv|pdf|zip|docx?|json|ods)(\?|$)', re.I)
MAX_MB = float(os.environ.get('SOURCES_MAX_MB', '20'))        # skip bigger files (GitHub web limit is 25 MB)
UA = {'User-Agent': 'Mozilla/5.0 (NepalInformationHub data harvester; +https://github.com)', 'Accept-Language': 'en,ne;q=0.8'}
S = requests.Session(); S.headers.update(UA)
INSECURE = set()
WB_PREFIX = {   # World Bank indicator code prefix -> topic (the bulk download carries no topic column)
    'NY': 'National accounts and income', 'NV': 'National accounts and income', 'NE': 'National accounts and income', 'FP': 'Prices and inflation', 'PA': 'Prices and inflation', 'PX': 'Prices and inflation',
    'BX': 'Balance of payments', 'BM': 'Balance of payments', 'BN': 'Balance of payments', 'TX': 'Trade', 'TM': 'Trade', 'TG': 'Trade', 'TT': 'Trade', 'LP': 'Trade',
    'DT': 'External debt', 'FI': 'Financial sector', 'FM': 'Financial sector', 'FR': 'Financial sector', 'FS': 'Financial sector', 'FB': 'Financial sector', 'FX': 'Financial sector', 'CM': 'Financial sector',
    'GC': 'Public finance', 'GB': 'Science and technology', 'IP': 'Science and technology', 'TX.VAL.TECH': 'Science and technology',
    'SP': 'Population', 'SM': 'Population', 'SL': 'Labour and employment', 'SI': 'Poverty and inequality', 'SE': 'Education', 'SH': 'Health', 'SN': 'Health', 'SG': 'Gender',
    'EG': 'Energy', 'EN': 'Environment and climate', 'ER': 'Environment and climate', 'AG': 'Agriculture and rural development', 'IT': 'Infrastructure and digital', 'IS': 'Infrastructure and digital',
    'IC': 'Private sector and business', 'BG': 'Private sector and business', 'ST': 'Tourism', 'VC': 'Governance and security', 'MS': 'Governance and security', 'IQ': 'Governance and security',
    'PV': 'Governance and security', 'RL': 'Governance and security', 'CC': 'Governance and security', 'GE': 'Governance and security', 'RQ': 'Governance and security', 'VA': 'Governance and security', 'SD': 'Population', 'EP': 'Prices and inflation'}
WB_INDICATORS = [
    ('NY.GDP.MKTP.CD', 'GDP (current US$)'), ('NY.GDP.MKTP.KD.ZG', 'GDP growth (annual %)'), ('NY.GDP.PCAP.CD', 'GDP per capita (current US$)'),
    ('NY.GNP.PCAP.CD', 'GNI per capita, Atlas (current US$)'), ('FP.CPI.TOTL.ZG', 'Inflation, consumer prices (annual %)'), ('NY.GDP.DEFL.KD.ZG', 'Inflation, GDP deflator (annual %)'),
    ('SP.POP.TOTL', 'Population, total'), ('SP.POP.GROW', 'Population growth (annual %)'), ('SP.URB.TOTL.IN.ZS', 'Urban population (% of total)'),
    ('BX.TRF.PWKR.DT.GD.ZS', 'Personal remittances received (% of GDP)'), ('BX.TRF.PWKR.CD.DT', 'Personal remittances received (current US$)'),
    ('BX.KLT.DINV.WD.GD.ZS', 'FDI, net inflows (% of GDP)'), ('NE.EXP.GNFS.ZS', 'Exports of goods and services (% of GDP)'), ('NE.IMP.GNFS.ZS', 'Imports of goods and services (% of GDP)'),
    ('BN.CAB.XOKA.GD.ZS', 'Current account balance (% of GDP)'), ('FI.RES.TOTL.MO', 'Total reserves in months of imports'), ('DT.DOD.DECT.GN.ZS', 'External debt stocks (% of GNI)'),
    ('NE.GDI.TOTL.ZS', 'Gross capital formation (% of GDP)'), ('NY.GNS.ICTR.ZS', 'Gross savings (% of GDP)'), ('NV.AGR.TOTL.ZS', 'Agriculture, value added (% of GDP)'),
    ('NV.IND.TOTL.ZS', 'Industry, value added (% of GDP)'), ('NV.SRV.TOTL.ZS', 'Services, value added (% of GDP)'), ('GC.REV.XGRT.GD.ZS', 'Revenue, excluding grants (% of GDP)'),
    ('GC.TAX.TOTL.GD.ZS', 'Tax revenue (% of GDP)'), ('GC.XPN.TOTL.GD.ZS', 'Expense (% of GDP)'), ('GC.DOD.TOTL.GD.ZS', 'Central government debt (% of GDP)'),
    ('FM.LBL.BMNY.GD.ZS', 'Broad money (% of GDP)'), ('FS.AST.PRVT.GD.ZS', 'Domestic credit to private sector (% of GDP)'), ('FR.INR.LEND', 'Lending interest rate (%)'),
    ('FR.INR.DPST', 'Deposit interest rate (%)'), ('FR.INR.RINR', 'Real interest rate (%)'), ('PA.NUS.FCRF', 'Official exchange rate (NPR per US$, average)'),
    ('SL.UEM.TOTL.ZS', 'Unemployment (% of labour force, ILO)'), ('SL.TLF.CACT.ZS', 'Labour force participation rate (%)'), ('SI.POV.NAHC', 'Poverty headcount, national lines (%)'),
    ('SI.POV.GINI', 'Gini index'), ('SP.DYN.LE00.IN', 'Life expectancy at birth (years)'), ('SE.ADT.LITR.ZS', 'Adult literacy rate (%)'), ('EG.ELC.ACCS.ZS', 'Access to electricity (% of population)'),
    ('IT.NET.USER.ZS', 'Individuals using the Internet (%)'), ('IT.CEL.SETS.P2', 'Mobile subscriptions (per 100 people)'), ('FX.OWN.TOTL.ZS', 'Account ownership (% age 15+)'),
    ('SH.XPD.CHEX.GD.ZS', 'Current health expenditure (% of GDP)'), ('SE.XPD.TOTL.GD.ZS', 'Government expenditure on education (% of GDP)'), ('ST.INT.ARVL', 'International tourism arrivals')]


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def get(url, stream=False, timeout=30, **kw):
    host = urlparse(url).netloc
    for attempt in range(3):
        try:
            r = S.get(url, timeout=timeout, stream=stream, verify=host not in INSECURE, **kw)
            if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:      # busy server: wait and try again
                log(f'  {host} answered {r.status_code}, waiting'); time.sleep(8 + attempt * 12); continue
            return r
        except requests.exceptions.SSLError:
            if host in INSECURE:
                raise
            log('  certificate problem on', host, '- retrying without verification'); INSECURE.add(host)
            import urllib3; urllib3.disable_warnings()
        except requests.exceptions.RequestException:
            if attempt == 2:
                raise
            time.sleep(2 + attempt * 3)


def jload(p, d):
    try:
        with open(p, encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return d


def jsave(p, o, compact=True):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + '.tmp', 'w', encoding='utf-8') as fh:
        json.dump(o, fh, ensure_ascii=False, separators=(',', ':') if compact else None, indent=None if compact else 1)
    os.replace(p + '.tmp', p)


def safe_name(url, title=''):
    base = unquote(os.path.basename(urlparse(url).path)) or 'file'
    base = re.sub(r'[^A-Za-z0-9._\- ()]+', '_', base).strip('._ ')[:120] or 'file'
    return base


def page_links(url, html):
    soup = BeautifulSoup(html, 'lxml')
    title = (soup.title.string or '').strip() if soup.title else ''
    files, pages = [], []
    for a in soup.find_all('a', href=True):
        href = a['href'].strip()
        if href.startswith(('mailto:', 'tel:', 'javascript:', '#')):
            continue
        u = urljoin(url, href).split('#')[0]
        text = ' '.join(a.get_text(' ', strip=True).split())[:200]
        (files if FILE_RX.search(u) else pages).append((u, text))
    return soup, title, files, pages


def tables_of(soup, page, title):
    out = []
    for i, t in enumerate(soup.find_all('table')):
        rows = []
        for tr in t.find_all('tr'):
            cells = [' '.join(c.get_text(' ', strip=True).split()) for c in tr.find_all(['th', 'td'])]
            if any(cells):
                rows.append(cells)
        if len(rows) < 2 or max(len(r) for r in rows) < 2:
            continue
        cap = t.find('caption'); prev = t.find_previous(['h1', 'h2', 'h3', 'h4', 'h5', 'strong'])
        name = (cap.get_text(' ', strip=True) if cap else '') or (prev.get_text(' ', strip=True) if prev else '') or f'{title} table {i + 1}'
        width = max(len(r) for r in rows); head = rows[0] + [''] * (width - len(rows[0]))
        cols = [h or f'Column {k + 1}' for k, h in enumerate(head)]
        out.append({'title': name[:200], 'page': page, 'cols': cols, 'rows': [r + [''] * (width - len(r)) for r in rows[1:]]})
    return out


def next_tables(data, page, title, limit=60):
    """Next.js sites put each page's data in <script id="__NEXT_DATA__">: turn every list of records in it into a table."""
    out = []
    def scalar(v):
        return v is None or isinstance(v, (str, int, float, bool))
    def walk(o, path, depth):
        if len(out) >= limit or depth > 8:
            return
        if isinstance(o, list) and len(o) >= 2 and all(isinstance(x, dict) for x in o[:50]):
            keys = []
            for x in o[:200]:
                for k, v in x.items():
                    if scalar(v) and k not in keys:
                        keys.append(k)
            if len(keys) >= 2:
                out.append({'title': f'{title} - {path}'[:200], 'page': page, 'cols': keys[:60], 'rows': [[('' if x.get(k) is None else str(x.get(k))) for k in keys[:60]] for x in o[:20000]]})
            for x in o[:5]:
                walk(x, path, depth + 1)
        elif isinstance(o, dict):
            for k, v in o.items():
                walk(v, f'{path}.{k}' if path else k, depth + 1)
        elif isinstance(o, list):
            for i, x in enumerate(o[:20]):
                walk(x, f'{path}[{i}]', depth + 1)
    walk(data, '', 0)
    return out


def try_ckan(base):
    api = base.rstrip('/') + '/api/3/action/'
    try:
        r = get(api + 'package_search?rows=1', timeout=25)
        if r.status_code != 200 or not r.headers.get('content-type', '').startswith('application/json') or not r.json().get('success'):
            return None
    except Exception:
        return None
    files, start = [], 0
    while start < 5000:
        j = get(api + f'package_search?rows=100&start={start}', timeout=60).json()['result']
        for p in j['results']:
            for res in p.get('resources', []):
                if res.get('url'):
                    files.append((res['url'], f"{p.get('title', '')} - {res.get('name') or res.get('format') or ''}".strip(' -')))
        start += 100
        if start >= j['count']:
            break
    log(f'  CKAN portal: {len(files)} resources')
    return files


class Harvest:
    def __init__(self, cat, deadline):
        self.cat, self.deadline = cat, deadline
        self.items = {x['url']: x for x in cat.get('items', [])}

    def download(self, src, url, title, page):
        it = self.items.get(url)
        try:
            h = S.head(url, timeout=25, allow_redirects=True, verify=urlparse(url).netloc not in INSECURE)
            size = int(h.headers.get('content-length') or 0); stamp = h.headers.get('etag') or h.headers.get('last-modified') or ''
        except Exception:
            size, stamp = 0, ''
        if it and it.get('path') and os.path.exists(os.path.join(ROOT, it['path'])) and (stamp and it.get('stamp') == stamp or not stamp and it.get('size') == size and size):
            it['seen'] = TODAY; return it, False
        if size and size > MAX_MB * 1e6:
            rec = {'src': src['id'], 'url': url, 'title': title, 'page': page, 'ext': FILE_RX.search(url).group(1).lower(), 'size': size, 'path': None,
                   'note': f'larger than {MAX_MB:g} MB, linked only', 'first': (it or {}).get('first', TODAY), 'seen': TODAY}
            self.items[url] = rec; return rec, False
        r = get(url, timeout=120)
        if r.status_code != 200:
            raise IOError(f'HTTP {r.status_code}')
        data = r.content
        if len(data) > MAX_MB * 1e6:
            raise IOError('too large')
        sha = hashlib.sha1(data).hexdigest()
        if it and it.get('sha') == sha and it.get('path') and os.path.exists(os.path.join(ROOT, it['path'])):
            it.update(seen=TODAY, stamp=stamp); return it, False
        name = safe_name(url); rel = os.path.join('data', 'sources', 'files', src['id'], name)
        if it and it.get('path') and it['path'] != rel.replace(os.sep, '/'):
            rel = it['path']
        k = 1
        while not it and os.path.exists(os.path.join(ROOT, rel)):
            stem, ext = os.path.splitext(name); rel = os.path.join('data', 'sources', 'files', src['id'], f'{stem}-{k}{ext}'); k += 1
        os.makedirs(os.path.dirname(os.path.join(ROOT, rel)), exist_ok=True)
        with open(os.path.join(ROOT, rel), 'wb') as fh:
            fh.write(data)
        rec = {'src': src['id'], 'url': url, 'title': title or name, 'page': page, 'ext': FILE_RX.search(url).group(1).lower(), 'size': len(data), 'sha': sha,
               'stamp': stamp, 'path': rel.replace(os.sep, '/'), 'first': (it or {}).get('first', TODAY), 'updated': TODAY, 'seen': TODAY}
        self.items[url] = rec; return rec, True

    def crawl(self, src):
        depth, follow = int(src.get('depth', 1)), re.compile(src['follow'], re.I) if src.get('follow') else None
        inc = re.compile(src['include'], re.I) if src.get('include') else None
        host = urlparse(src['url']).netloc.replace('www.', '')
        want_tables = src.get('kind') in ('tables', 'auto') or src.get('tables')
        seen, queue, files, tables = set(), [(src['url'], 0)], [], []
        if src.get('kind') in ('auto', 'ckan'):
            ck = try_ckan(src['url'])
            if ck:
                files += [(u, t, src['url']) for u, t in ck]
                if src.get('kind') == 'ckan':
                    queue = []
        while queue and time.time() < self.deadline and len(seen) < int(src.get('max_pages', 120)):
            url, d = queue.pop(0)
            if url in seen:
                continue
            seen.add(url)
            try:
                r = get(url)
            except Exception as e:
                log('  page failed', url, e); continue
            if r.status_code != 200 or 'html' not in r.headers.get('content-type', 'text/html'):
                continue
            soup, title, f, pages = page_links(url, r.text)
            if len(seen) % 10 == 0:
                log(f'  {len(seen)} pages read, {len(files)} file links so far')
            files += [(u, t, url) for u, t in f]
            if inc:
                files += [(u, t, url) for u, t in pages if inc.search(u)]
            if want_tables:
                tables += tables_of(soup, url, title)
            nd = soup.find('script', id='__NEXT_DATA__')
            if nd and nd.string:
                try:
                    props = json.loads(nd.string).get('props', {}).get('pageProps', {})
                    slug = re.sub(r'[^A-Za-z0-9]+', '_', urlparse(url).path.strip('/') or 'home')[:80]
                    jsave(os.path.join(OUT, 'pagedata', src['id'], slug + '.json'), {'page': url, 'title': title, 'pageProps': props})
                    tables += next_tables(props, url, title)
                    self.nextpages = getattr(self, 'nextpages', 0) + 1
                except Exception as e:
                    log('  page data not readable on', url, e)
            if d < depth:
                for u, _ in pages:
                    h2 = urlparse(u).netloc.replace('www.', '')
                    if h2 == host and u not in seen and (not follow or follow.search(u)) and not FILE_RX.search(u):
                        queue.append((u, d + 1))
            time.sleep(0.4)
        uniq = {}
        for u, t, p in files:
            uniq.setdefault(u, (t, p))
        lst = list(uniq.items())
        if src.get('latest'):
            lst = lst[:int(src['latest']) * 3]       # listing pages put the newest first
        return lst[:int(src.get('max_files', 200))], tables, len(seen)

    def run_links(self, src):
        lst, tables, npages = self.crawl(src)
        got = new = 0; errors = []
        keep = int(src['latest']) if src.get('latest') else None
        for u, (t, p) in lst:
            if time.time() > self.deadline:
                errors.append('time budget reached'); break
            if keep and got >= keep:
                break
            try:
                rec, fresh = self.download(src, u, t, p); got += 1; new += fresh
                if got % 20 == 0:
                    log(f'  {got} files checked ({new} new)')
            except Exception as e:
                errors.append(f'{os.path.basename(u)}: {e}')
            time.sleep(0.3)
        tdir = os.path.join(OUT, 'tables', src['id'])
        if tables:
            if os.path.isdir(tdir):
                for f in os.listdir(tdir):
                    os.remove(os.path.join(tdir, f))
            for i, tb in enumerate(tables[:200], 1):
                jsave(os.path.join(tdir, f'{i}.json'), tb)
        res = {'pages': npages, 'files': got, 'new_files': new, 'tables': min(len(tables), 200), 'errors': errors[:20]}
        if getattr(self, 'nextpages', 0):
            res['page_data'] = self.nextpages; self.nextpages = 0
        return res

    def run_forex(self, src):
        p = os.path.join(OUT, 'datasets', src['id'] + '.json'); ds = jload(p, None)
        rows = {r['date']: r for r in (ds or {}).get('rows', [])}
        start = dt.date.fromisoformat(max(rows) if rows else src.get('start', '2015-01-01')); end = dt.date.today(); cur = {}
        while start <= end and time.time() < self.deadline:
            stop = min(start + dt.timedelta(days=89), end); page = 1
            while True:
                j = get(f"{src['url']}?page={page}&per_page=100&from={start}&to={stop}", timeout=60).json()
                for day in (j.get('data') or {}).get('payload') or []:
                    r = rows.setdefault(day['date'], {'date': day['date']})
                    for x in day.get('rates', []):
                        iso = (x.get('currency') or {}).get('iso3'); unit = num((x.get('currency') or {}).get('unit')) or 1
                        if iso:
                            cur[iso] = f"{(x.get('currency') or {}).get('name', iso)} ({unit} unit{'s' if unit > 1 else ''})"
                            r[iso.lower() + '_buy'] = num(x.get('buy')); r[iso.lower() + '_sell'] = num(x.get('sell'))
                pg = j.get('pagination') or {}
                if not pg.get('pages') or page >= pg['pages']:
                    break
                page += 1
            start = stop + dt.timedelta(days=1); time.sleep(0.3)
        cols = [{'k': 'date', 'label': 'Date', 't': 'date', 'key': True}]
        known = {c['k'] for c in (ds or {}).get('cols', [])}
        for iso, nm in sorted(cur.items(), key=lambda kv: (kv[0] not in ('USD', 'EUR', 'GBP', 'INR', 'CNY'), kv[0])):
            cols += [{'k': iso.lower() + '_buy', 'label': f'{nm} buying', 't': 'num'}, {'k': iso.lower() + '_sell', 'label': f'{nm} selling', 't': 'num'}]
        if ds and not cur:
            cols = ds['cols']
        elif ds:
            cols += [c for c in ds['cols'] if c['k'] not in {x['k'] for x in cols}]
        out = {'id': 'forex_daily', 'title': 'Foreign exchange rates (NRB, daily)', 'group': 'External sector', 'period': 'date', 'cols': cols, 'keys': ['date'],
               'rows': [rows[k] for k in sorted(rows)], 'source': 'Nepal Rastra Bank forex API', 'unit': 'NPR', 'updated': TODAY}
        jsave(p, out)
        return {'rows': len(out['rows']), 'datasets': 1, 'last': max(rows) if rows else None}

    def run_nationaldata(self, src):
        """nationaldata.gov.np (NSO): National/Index?tgid=0&tsgid=0&tid=0&year=Y&pageNo=N returns 6 tables per page as HTML.
        Every table becomes one dataset with one row per year, section and indicator. Old years that are done are not fetched again."""
        base = src['url'].rstrip('/'); sdir = os.path.join(OUT, 'state'); stp = os.path.join(sdir, src['id'] + '.json')
        state = jload(stp, {'years_done': []}); store = {}
        ddir = os.path.join(OUT, 'datasets')
        for f in os.listdir(ddir) if os.path.isdir(ddir) else []:              # what earlier runs collected
            if f.startswith('nd_'):
                d = jload(os.path.join(ddir, f), None)
                if d:
                    store[d['id']] = {'title': d['title'], 'group': (d.get('meta') or {}).get('group', ''), 'sub': (d.get('meta') or {}).get('sub', ''), 'rows': {(r['year'], r.get('section', ''), r['indicator']): r for r in d['rows']}}
        def parse(html, year):
            soup = BeautifulSoup(html, 'lxml'); out = []
            for panel in soup.select('div.panel'):
                tb = panel.find('table')
                if not tb or not str(tb.get('id', '')).startswith('Table_'):
                    continue
                tid = tb['id'].split('_', 1)[1]; spans = panel.select('.panel-heading span')
                title = spans[0].get_text(' ', strip=True) if spans else f'Table {tid}'
                yr = None
                for sp in spans[1:]:
                    m = re.search(r'(\d{4})', sp.get_text())
                    if m:
                        yr = m.group(1); break
                if not yr:
                    m = re.search(r'Year:\s*(\d{4})', panel.get_text(' ')); yr = m.group(1) if m else str(year)
                section, rows = '', []
                for tr in tb.find_all('tr'):
                    ths, tds = tr.find_all('th'), tr.find_all('td')
                    if ths and not tds:
                        if ths[0].get('colspan'):
                            section = ths[0].get_text(' ', strip=True)
                        continue
                    if len(tds) < 2:
                        continue
                    label = ' '.join(tds[0].get_text(' ', strip=True).split()); v = num(tds[1].get_text(strip=True))
                    if label and v is not None:
                        rows.append({'year': yr, 'section': section, 'indicator': label, 'value': v, 'unit': tds[2].get_text(' ', strip=True) if len(tds) > 2 else ''})
                out.append((tid, title, rows))
            return out
        def ajax(path):
            """the site's own lists: JSON ([{...}] or {"data": [...]}) or <option> HTML -> [(id, name)]"""
            try:
                r = get(f'{base}/Ajax/{path}', timeout=40)
                if r.status_code != 200:
                    return []
                txt = r.text.strip()
                try:
                    j = json.loads(txt)
                    if isinstance(j, dict):
                        j = next((v for v in j.values() if isinstance(v, list)), [])
                    out = []
                    for x in j:
                        if isinstance(x, dict):
                            idv = next((x[k] for k in x if re.search(r'(^value$|^id$|id$)', k, re.I) and str(x[k]).strip().lstrip('-').isdigit()), None)
                            nm = next((str(x[k]) for k in x if isinstance(x[k], str) and not str(x[k]).strip().isdigit() and re.search(r'text|name|title|year', k, re.I)), None)
                            if nm is None:
                                nm = next((str(v) for v in x.values() if isinstance(v, str) and v.strip() and not v.strip().isdigit()), str(idv))
                            if idv is not None:
                                out.append((int(idv), nm))
                        elif str(x).strip().isdigit():
                            out.append((int(x), str(x)))
                    return out
                except ValueError:
                    soup = BeautifulSoup(txt, 'lxml')
                    return [(int(o['value']), o.get_text(strip=True)) for o in soup.find_all('option') if str(o.get('value', '')).strip().isdigit() and int(o['value']) > 0]
            except Exception as e:
                log('  ajax failed', path, e); return []
        def years_of(tg, ts):
            ys = ajax(f'GetYearHavingDataForNationalLevel?templateGroupId={tg}&templateSubGroupId={ts}&templateId=0')
            out = sorted({int(re.search(r'\d{4}', n).group(0)) if re.search(r'\d{4}', n) else i for i, n in ys if 1990 <= (int(re.search(r'\d{4}', n).group(0)) if re.search(r'\d{4}', n) else i) <= 2100}, reverse=True)
            return out
        def crawl(tg, ts, year, label):
            seen, n, got = set(), 1, 0
            while n <= int(src.get('max_pages', 400)) and time.time() < self.deadline:
                r = get(f'{base}/National/Index?tgid={tg}&tsgid={ts}&tid=0&year={year}&tempTitle=&pageNo={n}', timeout=60)
                items = parse(r.text, year) if r.status_code == 200 else []
                ids = {t for t, _, _ in items}
                if not items or ids <= seen:
                    break
                seen |= ids
                for tid, title, rows in items:
                    d = store.setdefault('nd_' + tid, {'title': title, 'rows': {}})
                    d['title'] = title; d.setdefault('group', label[0]); d.setdefault('sub', label[1])
                    for row in rows:
                        d['rows'][(row['year'], row['section'], row['indicator'])] = row
                    got += len(rows)
                n += 1; time.sleep(0.3)
            return len(seen), got, n - 1
        # template groups: from the home page's selector, else try ids 1..40
        groups = []
        try:
            home = BeautifulSoup(get(base + '/', timeout=40).text, 'lxml')
            for sel in home.find_all('select'):
                if re.search(r'group', ' '.join([str(sel.get('id', '')), str(sel.get('name', '')), str(sel.get('onchange', ''))]), re.I) and not re.search(r'sub', str(sel.get('id', '')), re.I):
                    groups = [(int(o['value']), o.get_text(strip=True)) for o in sel.find_all('option') if str(o.get('value', '')).isdigit() and int(o['value']) > 0]
                    if groups:
                        break
        except Exception as e:
            log('  home page not read:', e)
        if not groups:
            empty = 0
            for g in range(1, 41):
                subs = ajax(f'GetTemplateSubGroupListForNationalLevel?templateGroupId={g}')
                if subs:
                    groups.append((g, f'Group {g}')); empty = 0
                else:
                    empty += 1
                    if empty >= 6:
                        break
        log(f'  {len(groups)} template groups')
        pages = rows_got = 0; this_year = dt.date.today().year
        for g, gname in groups:
            subs = ajax(f'GetTemplateSubGroupListForNationalLevel?templateGroupId={g}') or [(0, '')]
            for s_id, sname in subs:
                ys = years_of(g, s_id) or [0]
                for y in ys:
                    if time.time() > self.deadline:
                        break
                    key = f'{g}-{s_id}-{y}'
                    if key in state['years_done'] and y and y < this_year - 2:
                        continue
                    t, got, pgs = crawl(g, s_id, y, (gname, sname)); pages += pgs; rows_got += got
                    if pgs and time.time() < self.deadline:
                        state['years_done'] = sorted(set(state['years_done']) | {key})
                log(f'  {gname} / {sname or "-"}: {len(ys)} years, {len(store)} tables so far')
        if not groups:                              # old way: everything, latest year
            t, rows_got, pages = crawl(0, 0, 0, ('National Data Portal', ''))
        jsave(stp, state)
        for did, d in store.items():
            rows = sorted(d['rows'].values(), key=lambda r: (str(r['year']), r['section'], r['indicator']))
            jsave(os.path.join(ddir, did + '.json'), {'id': did, 'title': d['title'], 'group': 'NSO: ' + (d.get('group') or 'National Data Portal'), 'meta': {'group': d.get('group', ''), 'sub': d.get('sub', '')}, 'note': d.get('sub', ''), 'period': 'year-cat',
                'cols': [{'k': 'year', 'label': 'Year', 't': 'text', 'key': True}, {'k': 'section', 'label': 'Section', 't': 'text', 'key': True}, {'k': 'indicator', 'label': 'Indicator', 't': 'text', 'key': True}, {'k': 'value', 'label': 'Value', 't': 'num'}, {'k': 'unit', 'label': 'Unit', 't': 'text'}],
                'keys': ['year', 'section', 'indicator'], 'rows': rows, 'source': f"National Statistics Office, National Data Portal ({base}), table {did[3:]}", 'unit': '', 'updated': TODAY})
        return {'datasets': len(store), 'pages': pages, 'rows': rows_got, 'years_done': len(state['years_done'])}

    # ---------- international open-data APIs (Nepal only) ----------
    def _long_ds(self, did, title, group, rows, source, extra_keys=(), note=''):
        """year x indicator (x dimensions) long table: one dashboard dataset (period year-cat)"""
        cols = [{'k': 'year', 'label': 'Year', 't': 'text', 'key': True}] + [{'k': k, 'label': l, 't': 'text', 'key': True} for k, l in extra_keys] + [{'k': 'value', 'label': 'Value', 't': 'num'}, {'k': 'unit', 'label': 'Unit', 't': 'text'}]
        rows = sorted(rows, key=lambda r: tuple(str(r.get(c['k'], '')) for c in cols[:len(extra_keys) + 1]))
        jsave(os.path.join(OUT, 'datasets', did + '.json'), {'id': did, 'title': title, 'group': group, 'period': 'year-cat', 'cols': cols, 'keys': [c['k'] for c in cols if c.get('key')], 'rows': rows, 'source': source, 'unit': '', 'note': note, 'updated': TODAY})

    def run_wb_bulk(self, src):
        """data.worldbank.org/country/nepal 'Download CSV': every World Bank indicator for Nepal, split by topic"""
        import zipfile, csv
        r = get(src.get('download', 'https://api.worldbank.org/v2/en/country/NPL?downloadformat=csv'), timeout=180)
        if r.status_code != 200:
            raise IOError(f'HTTP {r.status_code}')
        z = zipfile.ZipFile(io.BytesIO(r.content)); names = z.namelist()
        dname = next(n for n in names if n.startswith('API_') and n.endswith('.csv'))
        mname = next((n for n in names if 'Metadata_Indicator' in n), None)
        topic = {}
        if mname:
            for row in csv.DictReader(io.StringIO(z.read(mname).decode('utf-8-sig', 'replace'))):
                topic[row.get('INDICATOR_CODE')] = (row.get('SOURCE_NOTE') or '', (row.get('SOURCE_ORGANIZATION') or '')[:200], row.get('TOPIC') or '')
        lines = z.read(dname).decode('utf-8-sig', 'replace').splitlines()
        hdr_i = next(i for i, l in enumerate(lines) if l.startswith('"Country Name"'))
        rd = csv.reader(lines[hdr_i:]); hdr = next(rd); years = [(i, h) for i, h in enumerate(hdr) if h.strip().isdigit()]
        by_topic = {}; n_ind = 0
        for row in rd:
            if len(row) < 4:
                continue
            name, code = row[2], row[3]; vals = [(y, num(row[i])) for i, y in years if i < len(row) and num(row[i]) is not None]
            if not vals:
                continue
            n_ind += 1; tp = (topic.get(code, ('', '', ''))[2] or '').split(';')[0].strip() or WB_PREFIX.get(code.split('.')[0], WB_PREFIX.get(code[:2], 'Other indicators'))
            unit = (re.search(r'\(([^()]*)\)\s*$', name) or [None, ''])[1]
            by_topic.setdefault(tp, []).extend({'year': y, 'indicator': name, 'value': v, 'unit': unit} for y, v in vals)
        ddir = os.path.join(OUT, 'datasets')
        for f in os.listdir(ddir) if os.path.isdir(ddir) else []:     # drop topics from an earlier run, so nothing is listed twice
            if f.startswith('wb_') and f.endswith('.json'):
                os.remove(os.path.join(ddir, f))
        for tp, rows in by_topic.items():
            slug = re.sub(r'[^a-z0-9]+', '_', tp.lower()).strip('_')[:40]
            self._long_ds('wb_' + slug, f'World Bank: {tp} (Nepal)', 'World Bank (Nepal)', rows, 'World Bank, World Development Indicators and other WB databases (data.worldbank.org/country/nepal)', [('indicator', 'Indicator')])
        return {'datasets': len(by_topic), 'indicators': n_ind, 'rows': sum(len(v) for v in by_topic.values())}

    def run_imf(self, src):
        """IMF DataMapper API (World Economic Outlook and other IMF datasets): all indicators for Nepal, incl. projections"""
        base = src.get('api', 'https://www.imf.org/external/datamapper/api/v1')
        meta = get(base + '/indicators', timeout=60).json().get('indicators', {})
        rows, n = [], 0
        for code, m in meta.items():
            if time.time() > self.deadline or not code:
                break
            try:
                j = get(f'{base}/{code}/NPL', timeout=40).json()
                vals = (j.get('values') or {}).get(code, {}).get('NPL') or {}
            except Exception:
                continue
            if vals:
                n += 1
                rows += [{'year': y, 'indicator': (m.get('label') or code).strip(), 'dataset': m.get('dataset') or '', 'value': num(v), 'unit': m.get('unit') or ''} for y, v in vals.items() if num(v) is not None]
            time.sleep(0.15)
        this = dt.date.today().year
        self._long_ds('imf_npl', 'IMF DataMapper: Nepal (WEO and other IMF data)', 'IMF (Nepal)', rows, 'International Monetary Fund, DataMapper API (imf.org/external/datamapper)', [('indicator', 'Indicator'), ('dataset', 'IMF dataset')], note=f'Years after {this - 1} are IMF projections.')
        return {'datasets': 1, 'indicators': n, 'rows': len(rows)}

    def run_who(self, src):
        """WHO Global Health Observatory OData API: every indicator that has values for Nepal (resumes where it stopped)"""
        base = src.get('api', 'https://ghoapi.azureedge.net/api'); stp = os.path.join(OUT, 'state', src['id'] + '.json')
        state = jload(stp, {'done': [], 'empty': []}); dp = os.path.join(OUT, 'datasets', 'who_gho.json')
        old = jload(dp, {'rows': []}); keep = {(r['year'], r['indicator'], r.get('group', ''), r.get('dim', '')): r for r in old.get('rows', [])}
        inds = get(base + '/Indicator', timeout=90).json().get('value', [])
        fresh_cut = (dt.date.today() - dt.timedelta(days=int(src.get('refresh_days', 30)))).isoformat()
        done = {d['code']: d['day'] for d in state.get('done', [])}; empty = set(state.get('empty', [])); n = 0
        for ind in inds:
            code, name = ind.get('IndicatorCode'), (ind.get('IndicatorName') or '').strip()
            if time.time() > self.deadline:
                break
            if not code or code in empty or done.get(code, '') >= fresh_cut:
                continue
            try:
                vals = get(f"{base}/{code}?$filter=SpatialDim eq 'NPL'", timeout=60).json().get('value', [])
            except Exception:
                continue
            if not vals:
                empty.add(code); continue
            n += 1
            for v in vals:
                y = str(v.get('TimeDim') or v.get('TimeDimensionValue') or '')[:4]; val = v.get('NumericValue')
                if not y or val is None:
                    continue
                dims = ' · '.join(str(v.get(k)).replace('SEX_', '').replace('AGEGROUP_', '').replace('RESIDENCEAREATYPE_', '') for k in ('Dim1', 'Dim2', 'Dim3') if v.get(k))
                keep[(y, name, code, dims)] = {'year': y, 'indicator': name, 'group': code, 'dim': dims, 'value': val, 'unit': ''}
            done[code] = TODAY; time.sleep(0.1)
            if (len(done) + len(empty)) % 100 == 0:
                log(f'  WHO: {len(done) + len(empty)} of {len(inds)} indicators checked, {len(done)} with Nepal data')
        jsave(stp, {'done': [{'code': k, 'day': v} for k, v in done.items()], 'empty': sorted(empty)})
        self._long_ds('who_gho', 'WHO Global Health Observatory: Nepal', 'WHO (Nepal)', list(keep.values()), 'World Health Organization, Global Health Observatory (ghoapi.azureedge.net)', [('indicator', 'Indicator'), ('group', 'WHO code'), ('dim', 'Breakdown (sex, age, area)')])
        return {'datasets': 1, 'indicators': len({r['indicator'] for r in keep.values()}), 'new_indicators': n, 'rows': len(keep), 'left': max(0, len(inds) - len(done) - len(empty))}

    def run_wto(self, src):
        """WTO Timeseries API (api.wto.org): needs a free subscription key from apiportal.wto.org in the WTO_API_KEY environment variable or data/wto_key.txt"""
        key = os.environ.get('WTO_API_KEY') or (open(os.path.join(ROOT, 'data', 'wto_key.txt')).read().strip() if os.path.exists(os.path.join(ROOT, 'data', 'wto_key.txt')) else '')
        if not key:
            raise RuntimeError('No WTO API key. Get a free key at https://apiportal.wto.org (Timeseries API) and save it in data/wto_key.txt')
        base = 'https://api.wto.org/timeseries/v1'; H = {'Ocp-Apim-Subscription-Key': key}
        inds = src.get('indicators') or [x['code'] for x in get(base + '/indicators?lang=1', headers=H, timeout=60).json()]
        rows, n = [], 0
        for code in inds:
            if time.time() > self.deadline:
                break
            try:
                j = get(f'{base}/data?i={code}&r=524&p=default&ps=all&fmt=json&mode=full&lang=1&max=100000', headers=H, timeout=90).json()
            except Exception:
                continue
            ds = j.get('Dataset') or []
            if ds:
                n += 1
            for v in ds:
                part = v.get('PartnerEconomy') or ''; prod = v.get('ProductOrSector') or ''
                rows.append({'year': str(v.get('Year')), 'indicator': v.get('Indicator') or code, 'partner': part if part != 'World' else '', 'product': prod if prod not in ('All products', 'Total services') else '', 'value': v.get('Value'), 'unit': v.get('Unit') or ''})
            time.sleep(0.4)
        self._long_ds('wto_npl', 'WTO: Nepal trade and tariffs', 'WTO (Nepal)', rows, 'World Trade Organization, Timeseries API (api.wto.org)', [('indicator', 'Indicator'), ('partner', 'Partner'), ('product', 'Product / sector')])
        return {'datasets': 1, 'indicators': n, 'rows': len(rows)}

    def run_mof_dash(self, src):
        """data.mof.gov.np (ASP.NET page methods, POST JSON -> {"d": "<json>"}): MoF dashboard indicators.
        Every run adds the latest values, so the dataset becomes a time series."""
        base = src['url'].rstrip('/'); host = urlparse(base).netloc
        def call(method, body=None):
            r = S.post(f'{base}/Default.aspx/{method}', json=body or {}, timeout=60, verify=host not in INSECURE,
                       headers={'Content-Type': 'application/json; charset=utf-8', 'X-Requested-With': 'XMLHttpRequest', 'Referer': base + '/'})
            if r.status_code != 200:
                raise IOError(f'{method}: HTTP {r.status_code}')
            d = r.json().get('d')
            return json.loads(d) if isinstance(d, str) else d
        try:
            items = call('GetSpecialIndicators')
        except requests.exceptions.SSLError:
            INSECURE.add(host); import urllib3; urllib3.disable_warnings(); items = call('GetSpecialIndicators')
        dp = os.path.join(OUT, 'datasets', 'mof_dashboard.json'); old = jload(dp, {'rows': []})
        keep = {(r['asof'], r['code'], r['indicator'], r.get('unit', '')): r for r in old.get('rows', [])}
        def day(x):
            for f in ('%d %b %Y', '%d %B %Y', '%Y-%m-%d', '%m/%d/%Y'):
                try:
                    return dt.datetime.strptime(x.strip(), f).date().isoformat()
                except Exception:
                    pass
            return TODAY
        for it in items or []:
            vtxt = str(it.get('V') or '').strip(); m = re.match(r'^\s*([-+]?[\d,]*\.?\d+)\s*(.*)$', vtxt)
            val = num(m.group(1)) if m else None; unit = (m.group(2).strip() if m else '') or ''
            row = {'asof': day(str(it.get('ID') or '')), 'group': str(it.get('N') or '').strip(), 'code': str(it.get('C') or ''), 'indicator': str(it.get('T') or '').strip(),
                   'value': val, 'unit': unit, 'change_pct': num(str(it.get('PC') or '').replace('%', '')), 'remark': str(it.get('R') or '').strip()}
            if row['indicator'] and val is not None:
                keep[(row['asof'], row['code'], row['indicator'], unit)] = row
        extra = {}
        for meth in src.get('more_methods', ['GetIndicatorValuesFR']):           # kept as raw JSON until its request format is known
            try:
                extra[meth] = call(meth)
            except Exception as e:
                extra[meth] = {'error': str(e)[:200]}
        jsave(os.path.join(OUT, 'pagedata', src['id'], 'raw.json'), {'fetched': TODAY, 'GetSpecialIndicators': items, **extra})
        rows = sorted(keep.values(), key=lambda r: (r['asof'], r['code']))
        jsave(dp, {'id': 'mof_dashboard', 'title': 'MoF economic dashboard indicators (data.mof.gov.np)', 'group': 'Ministry of Finance', 'period': 'date-cat',
                   'cols': [{'k': 'asof', 'label': 'As of', 't': 'date', 'key': True}, {'k': 'code', 'label': 'Code', 't': 'text', 'key': True}, {'k': 'indicator', 'label': 'Indicator', 't': 'text', 'key': True},
                            {'k': 'unit', 'label': 'Unit', 't': 'text', 'key': True}, {'k': 'value', 'label': 'Value', 't': 'num'}, {'k': 'change_pct', 'label': 'Change (%)', 't': 'num'},
                            {'k': 'group', 'label': 'Group', 't': 'text'}, {'k': 'remark', 'label': 'Remark', 't': 'text'}],
                   'keys': ['asof', 'code', 'indicator', 'unit'], 'rows': rows, 'source': 'Ministry of Finance, Economic dashboard (data.mof.gov.np)', 'unit': 'Rs billion unless stated', 'updated': TODAY,
                   'note': 'Change (%) is as MoF reports it (vs. annual target or the same period last year, see Group).'})
        return {'datasets': 1, 'indicators': len({r['indicator'] for r in rows}), 'rows': len(rows), 'extra': {k: ('ok' if not isinstance(v, dict) or 'error' not in v else v['error']) for k, v in extra.items()}}

    def run_census(self, src):
        """National Population and Housing Census 2021 (censusresults.nsonepal.gov.np + its API censusapi.cbs.gov.np):
        headline numbers, map tables by province / district, and every file the Downloads pages list."""
        site = src['url'].rstrip('/'); api = src.get('api', 'https://censusapi.cbs.gov.np/api/v1').rstrip('/')
        out = {'datasets': 0, 'tables': 0, 'files': 0, 'new_files': 0, 'names_only': 0}
        jget = lambda u: get(u, timeout=60, headers={'Accept': 'application/json', 'Referer': site + '/'}).json()
        # 1. headline: 2021 vs 2011
        try:
            d = jget(api + '/population/highlight').get('data') or {}
            rows = []
            def pair(name, obj, unit=''):
                v = ((obj or {}).get('series') or {}).get('data') or []
                for y, x in zip(('2021', '2011'), v):
                    if num(x) is not None:
                        rows.append({'year': y, 'indicator': name + (f' ({unit})' if unit else ''), 'value': num(x)})
            pair('Total population', d.get('rateTotal'), 'persons'); pair('Sex ratio', d.get('sex_ratio_percentage'), 'males per 100 females')
            pair('Population density', d.get('density_growth_percentage'), 'persons per sq. km'); pair('Annual growth rate', d.get('growth_rate_percentage'), '%')
            for k, n in (('male', 'Male population (persons)'), ('female', 'Female population (persons)')):
                if num(d.get(k)) is not None:
                    rows.append({'year': '2021', 'indicator': n, 'value': num(d.get(k))})
            if rows:
                self._long_ds('census_highlight', 'Census 2021: population at a glance', 'NSO: Census 2021', rows, 'National Statistics Office, National Population and Housing Census 2021 (censusapi.cbs.gov.np)'); out['datasets'] += 1
        except Exception as e:
            out.setdefault('errors', []).append(f'highlight: {e}'[:160])
        # 2. map tables (province / district); more categories can be added in sources.json "maps": [["population","pop_size"], ...]
        def flat(j):
            best = []
            def walk(x):
                nonlocal best
                if isinstance(x, list) and x and all(isinstance(i, dict) for i in x[:5]) and len(x) > len(best):
                    best = x
                if isinstance(x, dict):
                    for v in x.values():
                        walk(v)
                elif isinstance(x, list):
                    for v in x[:50]:
                        walk(v)
            walk(j)
            recs = [(i.get('properties') if isinstance(i.get('properties'), dict) else i) for i in best]
            cols = []
            for rr in recs:
                for k, v in rr.items():
                    if k not in cols and not isinstance(v, (dict, list)) and not re.search(r'geom|coordinates|^id$|_id$|color', k, re.I):
                        cols.append(k)
            return cols, [[rr.get(c, '') for c in cols] for rr in recs]
        for cat, typ in src.get('maps', [['population', 'pop_size']]):
            for lvl in src.get('levels', ['province', 'district']):
                if time.time() > self.deadline:
                    break
                try:
                    cols, rows = flat(jget(f'{api}/map?level={lvl}&category={cat}&type={typ}'))
                    if len(rows) >= 2 and len(cols) >= 2:
                        jsave(os.path.join(OUT, 'tables', src['id'], f'map_{cat}_{typ}_{lvl}.json'), {'title': f'Census 2021: {cat.replace("_", " ")} – {typ.replace("_", " ")} by {lvl}', 'page': site, 'cols': [str(c) for c in cols], 'rows': rows})
                        out['tables'] += 1
                except Exception as e:
                    out.setdefault('errors', []).append(f'map {cat}/{typ}/{lvl}: {e}'[:160])
        # 3. Downloads pages: Next.js page data (build id from the home page) -> file links
        try:
            html = get(site + '/', timeout=60).text; bid = re.search(r'"buildId"\s*:\s*"([^"]+)"', html)
            names = {}
            for cat in src.get('downloads', ['national', 'thematic', 'provincial/1', 'ward', 'caste-ethnicity', 'disability', 'urban-rural', 'household-results', 'community', 'child-statistics-report', 'dalit-statistics-report', 'degurba-report', 'census-dataset']):
                for typ in ('data', 'report'):
                    if time.time() > self.deadline:
                        break
                    page = f'{site}/downloads/{cat}?type={typ}'; texts = []
                    if bid:
                        r_ = get(f'{site}/_next/data/{bid.group(1)}/en/downloads/{cat}.json?type={typ}', timeout=60)
                        if r_.status_code == 200:
                            texts.append(r_.text)
                    r2 = get(page, timeout=60)
                    if r2.status_code == 200:
                        texts.append(r2.text)
                    blob = '\n'.join(texts).replace('\\/', '/').replace('\\u002F', '/')
                    links = set(re.findall(r'https?://[^"\'\s<>\\]+?\.(?:xlsx|xls|csv|pdf|zip)', blob, re.I)) | {urljoin(site + '/', x) for x in re.findall(r'["\'](/[^"\'\s<>]+?\.(?:xlsx|xls|csv|pdf|zip))["\']', blob, re.I)}
                    for u in sorted(links):
                        if time.time() > self.deadline:
                            break
                        try:
                            rec, fresh = self.download(src, u, unquote(u.rsplit('/', 1)[-1]), page); out['files'] += 1; out['new_files'] += fresh
                        except Exception as e:
                            out.setdefault('errors', []).append(f'{u}: {e}'[:160])
                    for n in re.findall(r'"([^"/\\]{3,160}\.(?:xlsx|xls|csv|pdf|zip))"', blob, re.I):
                        names.setdefault(n, page)
                    if typ == 'report' and cat == 'census-dataset':
                        break
            if names:
                jsave(os.path.join(OUT, 'pagedata', src['id'], 'file_names.json'), {'note': 'File names seen on the Downloads pages; set "file_base" in sources.json once the download address is known.', 'build': bid.group(1) if bid else None, 'names': names})
                out['names_only'] = len(names)
                base = src.get('file_base')
                if base:
                    for n, page in names.items():
                        if time.time() > self.deadline:
                            break
                        try:
                            rec, fresh = self.download(src, base.rstrip('/') + '/' + requests.utils.quote(n), n, page); out['files'] += 1; out['new_files'] += fresh
                        except Exception as e:
                            out.setdefault('errors', []).append(f'{n}: {e}'[:120])
        except Exception as e:
            out.setdefault('errors', []).append(f'downloads: {e}'[:160])
        return out

    def run_prices(self, src):
        """Price histories published as HTML tables (NOC fuel prices, FENEGOSIDA gold & silver): every table with a date
        column and numeric columns becomes rows of one accumulating dataset (date x item). Pages with a year / month
        form are submitted for the recent years. Optional "today" regexes read the headline rates off a page."""
        did = src['dataset']; dp = os.path.join(OUT, 'datasets', did + '.json'); old = jload(dp, {'rows': []})
        keep = {(r_['date'], r_['item']): r_ for r_ in old.get('rows', [])}; n0 = len(keep); pages_ok = 0; errs = []
        full = old.get('full_crawl') or ''; do_forms = not full or full < (dt.date.today() - dt.timedelta(days=30)).isoformat()   # month-by-month history: first run, then monthly
        DATE_RX = re.compile(r'^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*$|^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s*$')
        MON = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}
        def day(v):
            v = str(v or '').strip(); m = DATE_RX.match(v)
            if m:
                y, mo, d = (m.group(1), m.group(2), m.group(3)) if m.group(1) else (m.group(6), m.group(5), m.group(4))
                return f'{int(y):04d}-{int(mo):02d}-{int(d):02d}'
            m = re.match(r'^\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})', v) or re.match(r'^\s*([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})', v)
            if m:
                a, b, y = m.groups(); mo = MON.get((b if a.isdigit() else a)[:3].lower()); d = a if a.isdigit() else b
                if mo:
                    return f'{int(y):04d}-{mo:02d}-{int(d):02d}'
            return None
        def eat(tables, label, extra=''):
            got = 0
            for t in tables:
                cols, rows = t['cols'], t['rows']
                di = next((i for i, c in enumerate(cols) if re.search(r'date|मिति|effective|from|day', c, re.I) and sum(bool(day(r_[i])) for r_ in rows[:30]) >= min(3, len(rows))), None)
                if di is None:
                    di = next((i for i in range(len(cols)) if rows and sum(bool(day(r_[i])) for r_ in rows[:30]) >= max(1, min(len(rows), 30) * 0.7)), None)
                if di is None:
                    continue
                numc = [i for i in range(len(cols)) if i != di and sum(num(r_[i]) is not None for r_ in rows[:30]) >= max(1, min(len(rows), 30) * 0.6)]
                for r_ in rows:
                    d = day(r_[di])
                    if not d:
                        continue
                    for i in numc:
                        v = num(r_[i])
                        if v is not None and v > 0:
                            item = ' · '.join(x for x in (label, extra, cols[i].strip()) if x)
                            keep[(d, item)] = {'date': d, 'item': item, 'value': v}; got += 1
            return got
        for pg in src.get('pages', []):
            if time.time() > self.deadline:
                break
            url, label = pg['url'], pg.get('label', '')
            try:
                r0 = get(url, timeout=60); html = r0.text; soup = BeautifulSoup(html, 'lxml'); got = eat(tables_of(soup, url, label), label)
                # year / month forms (history pages)
                for form in (soup.find_all('form')[:3] if do_forms else []):
                    sels = form.find_all('select')
                    if not sels:
                        continue
                    def opts(sel):
                        return [o.get('value') or o.get_text(strip=True) for o in sel.find_all('option') if (o.get('value') or o.get_text(strip=True))]
                    ysel = next((x for x in sels if sum(bool(re.match(r'^(19|20)\d{2}$', o)) for o in opts(x)) >= 2), None)
                    msel = next((x for x in sels if x is not ysel and 10 <= len(opts(x)) <= 13), None)
                    if not ysel:
                        continue
                    years = sorted({o for o in opts(ysel) if re.match(r'^(19|20)\d{2}$', o)})[-int(src.get('years', 3)):]
                    months = opts(msel) if msel else [None]
                    base = {i.get('name'): i.get('value', '') for i in form.find_all('input') if i.get('name') and i.get('type') not in ('submit', 'button')}
                    action = urljoin(url, form.get('action') or url); method = (form.get('method') or 'get').lower()
                    for y in years:
                        for mo in months:
                            if time.time() > self.deadline:
                                break
                            data = dict(base); data[ysel.get('name') or 'year'] = y
                            if mo is not None:
                                data[msel.get('name') or 'month'] = mo
                            try:
                                rr = S.post(action, data=data, timeout=60, verify=urlparse(action).netloc not in INSECURE, headers={'Referer': url}) if method == 'post' else get(action, params=data, timeout=60)
                                got += eat(tables_of(BeautifulSoup(rr.text, 'lxml'), url, label), label)
                            except Exception as e:
                                errs.append(f'{url} {y}/{mo}: {e}'[:120])
                            time.sleep(0.3)
                # headline rates written as text ("Fine gold ... per 1 tola ... 1,72,000")
                text = ' '.join(soup.get_text(' ').split())
                for name, rx in pg.get('today', []):
                    m = re.search(rx, text, re.I)
                    if m and num(m.group(m.lastindex or 1)):
                        keep[(TODAY, name)] = {'date': TODAY, 'item': name, 'value': num(m.group(m.lastindex or 1))}; got += 1
                pages_ok += 1 if got else 0
                if not got:
                    errs.append(f'{url}: no price table found (the page may load its data with JavaScript)')
            except Exception as e:
                errs.append(f'{url}: {e}'[:160])
        rows = sorted(keep.values(), key=lambda r_: (r_['date'], r_['item']))
        if rows:
            jsave(dp, {'id': did, 'title': src.get('title', did), 'group': src.get('group', 'Prices'), 'period': 'date-cat',
                       'cols': [{'k': 'date', 'label': 'Date', 't': 'date', 'key': True}, {'k': 'item', 'label': 'Item', 't': 'text', 'key': True}, {'k': 'value', 'label': src.get('value_label', 'Price (Rs)'), 't': 'num'}],
                       'keys': ['date', 'item'], 'rows': rows, 'source': src.get('source', src.get('name', '')), 'unit': src.get('unit', 'Rs'), 'updated': TODAY,
                       'note': src.get('note', 'Collected from the official website; each run keeps earlier days.'), 'full_crawl': TODAY if do_forms else full})
        return {'datasets': 1 if rows else 0, 'rows': len(rows), 'new_rows': len(rows) - n0, 'pages_with_data': pages_ok, **({'errors': errs[:6]} if errs else {})}

    def run_fedan(self, src):
        """FEDAN average remittance buying rate: fedan.com.np/exchange-rates/history?date=YYYY-MM-DD (10 AM and 2 PM
        tables). Fetches every day after the last one stored (history starts 28 Sep 2026)."""
        dp = os.path.join(OUT, 'datasets', src.get('dataset', 'fedan_rates') + '.json'); old = jload(dp, {'rows': []})
        keep = {(r_['date'], r_['item']): r_ for r_ in old.get('rows', [])}; n0 = len(keep)
        have = sorted({r_['date'] for r_ in old.get('rows', [])})
        d = dt.date.fromisoformat(have[-1]) - dt.timedelta(days=2) if have else dt.date.fromisoformat(src.get('start', '2026-09-28'))
        end = dt.date.today(); days = 0; errs = []
        while d <= end and time.time() < self.deadline:
            ds_ = d.isoformat()
            try:
                soup = BeautifulSoup(get(f"{src['url'].rstrip('/')}/exchange-rates/history", params={'date': ds_}, timeout=60).text, 'lxml')
                for t in soup.find_all('table'):
                    hdr = t.find_previous(string=re.compile(r'\d{1,2}\s*(AM|PM)', re.I)); slot = re.search(r'\d{1,2}(:\d{2})?\s*(AM|PM)', hdr or '', re.I)
                    when = re.search(r'([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{2,4})', hdr or ''); rd = ds_
                    if when:
                        mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].index(when.group(1).lower()[:3]) + 1 if when.group(1).lower()[:3] in 'janfebmaraprmayjunjulaugsepoctnovdec' else None
                        y = int(when.group(3)); y = y + 2000 if y < 100 else y
                        if mo:
                            rd = f'{y:04d}-{mo:02d}-{int(when.group(2)):02d}'
                    for tr in t.find_all('tr'):
                        td = [' '.join(c.get_text(' ', strip=True).split()) for c in tr.find_all('td')]
                        if len(td) < 3:
                            continue
                        code = (re.match(r'([A-Z]{3})', td[0]) or [None, td[0][:20]])[1]; unit = num(td[1]) or 1; rate = num(td[2])
                        if rate:
                            item = f"{code} buying{' (' + slot.group(0).upper() + ')' if slot else ''}"
                            keep[(rd, item)] = {'date': rd, 'item': item, 'value': round(rate / unit, 4)}
                days += 1
            except Exception as e:
                errs.append(f'{ds_}: {e}'[:120])
            d += dt.timedelta(days=1); time.sleep(0.3)
        rows = sorted(keep.values(), key=lambda r_: (r_['date'], r_['item']))
        if rows:
            jsave(dp, {'id': src.get('dataset', 'fedan_rates'), 'title': 'Remittance exchange rate (FEDAN average buying rate)', 'group': src.get('group', 'Prices'), 'period': 'date-cat',
                       'cols': [{'k': 'date', 'label': 'Date', 't': 'date', 'key': True}, {'k': 'item', 'label': 'Currency / time', 't': 'text', 'key': True}, {'k': 'value', 'label': 'NPR per unit', 't': 'num'}],
                       'keys': ['date', 'item'], 'rows': rows, 'source': 'Foreign Exchange and Money Dealers Association of Nepal (fedan.com.np)', 'unit': 'NPR', 'updated': TODAY,
                       'note': 'Average buying rate for remittance, published at 10 AM and 2 PM; history from 28 Sep 2026.'})
        return {'datasets': 1 if rows else 0, 'rows': len(rows), 'new_rows': len(rows) - n0, 'days_read': days, **({'errors': errs[:5]} if errs else {})}

    def run_fenegosida(self, src):
        """FENEGOSIDA gold & silver: api.fenegosida.org/api/website/v1/Dashboard/datewisehistory?date=YYYY-MM-DD.
        First run goes back src['years'] years; later runs only fetch the days after the last one stored."""
        api = src.get('api', 'https://api.fenegosida.org/api/website/v1').rstrip('/')
        dp = os.path.join(OUT, 'datasets', src.get('dataset', 'gold_silver') + '.json'); old = jload(dp, {'rows': []})
        keep = {(r_['date'], r_['item']): r_ for r_ in old.get('rows', [])}; n0 = len(keep)
        have = sorted({r_['date'] for r_ in old.get('rows', [])}); end = dt.date.today()
        d = dt.date.fromisoformat(have[-1]) - dt.timedelta(days=2) if have else end - dt.timedelta(days=int(365 * float(src.get('years', 3))))
        def name(t):
            t = str(t or ''); metal = 'Fine gold' if 'छापावाल' in t else 'Tejabi gold' if 'तेजाबी' in t else 'Silver' if 'चाँदी' in t or 'चांदी' in t else t.split('(')[0].strip()
            unit = 'per 10 g' if ('१०' in t or '10' in t) and ('ग्राम' in t or 'gram' in t.lower()) else 'per tola' if 'तोला' in t or 'tola' in t.lower() else ''
            return f'{metal} ({unit})' if unit else metal
        days = empty = 0; errs = []; hdr = {'Accept': 'application/json', 'Referer': 'https://www.fenegosida.org/', 'Origin': 'https://www.fenegosida.org'}
        while d <= end and time.time() < self.deadline:
            ds_ = d.isoformat()
            try:
                r0 = get(f'{api}/Dashboard/datewisehistory', params={'date': ds_}, timeout=40, headers=hdr)
                j = r0.json() if r0.status_code == 200 else []
                items = j if isinstance(j, list) else (j.get('data') or j.get('result') or []) if isinstance(j, dict) else []
                for it in items:
                    v = num(it.get('baseRatePerGram') or it.get('rate') or it.get('price')); day_ = str(it.get('todayDate') or ds_)[:10]
                    if v:
                        nm = name(it.get('rateType')); keep[(day_, nm)] = {'date': day_, 'item': nm, 'value': v}
                days += 1; empty += 0 if items else 1
            except Exception as e:
                errs.append(f'{ds_}: {e}'[:120])
                if len(errs) > 20:
                    break
            d += dt.timedelta(days=1); time.sleep(0.15)
        rows = sorted(keep.values(), key=lambda r_: (r_['date'], r_['item']))
        if rows:
            jsave(dp, {'id': src.get('dataset', 'gold_silver'), 'title': 'Gold and silver prices (FENEGOSIDA)', 'group': 'Prices', 'period': 'date-cat',
                       'cols': [{'k': 'date', 'label': 'Date', 't': 'date', 'key': True}, {'k': 'item', 'label': 'Item', 't': 'text', 'key': True}, {'k': 'value', 'label': 'Price (Rs)', 't': 'num'}],
                       'keys': ['date', 'item'], 'rows': rows, 'source': "Federation of Nepal Gold and Silver Dealers' Association (fenegosida.org)", 'unit': 'Rs', 'updated': TODAY,
                       'note': 'Daily rates: fine (hallmark, छापावाल) gold and silver, per tola and per 10 grams. Days without trading have no rate.'})
        return {'datasets': 1 if rows else 0, 'rows': len(rows), 'new_rows': len(rows) - n0, 'days_read': days, 'days_without_rate': empty, **({'errors': errs[:5]} if errs else {})}

    def run_noc(self, src):
        """Nepal Oil Corporation (noc.org.np, a Next.js site over a JSON API at noc.org.np/api). The fuel list comes from
        the API; the price endpoints are found by trying the usual paths (or set "endpoints" in sources.json), and every
        JSON list of records with a date and a price becomes rows of the fuel_prices dataset."""
        api = src.get('api', 'https://noc.org.np/api').rstrip('/'); hdr = {'Accept': 'application/json', 'Referer': 'https://www.noc.org.np/'}
        dp = os.path.join(OUT, 'datasets', src.get('dataset', 'fuel_prices') + '.json'); old = jload(dp, {'rows': []})
        keep = {(r_['date'], r_['item']): r_ for r_ in old.get('rows', [])}; n0 = len(keep)
        st_p = os.path.join(OUT, 'state', 'noc.json'); st = jload(st_p, {}); tried, worked, errs = 0, [], []
        def jget(path):
            nonlocal tried
            tried += 1; r0 = get(path if path.startswith('http') else f'{api}/{path}', timeout=40, headers=hdr)
            if r0.status_code != 200 or 'json' not in r0.headers.get('content-type', ''):
                return None
            return r0.json()
        DATE = re.compile(r'^(\d{4})-(\d{2})-(\d{2})')
        def eat(j, fuel_label=''):
            got = 0
            def walk(x, ctx):
                nonlocal got
                if isinstance(x, list):
                    for v in x:
                        walk(v, ctx)
                elif isinstance(x, dict):
                    lab = ctx
                    for k in ('fuel_name', 'fuel', 'name', 'product', 'title'):
                        v = x.get(k)
                        if isinstance(v, dict):
                            v = v.get('name')
                        if isinstance(v, str) and v.strip() and not DATE.match(v):
                            lab = (ctx + ' · ' if ctx and k not in ('fuel_name', 'fuel', 'product') else '') + re.sub(r'\s*/\s*(ltr|litre|kl|cylinder.*)$', '', v.strip(), flags=re.I)
                            break
                    dkey = next((k for k in ('effective_date', 'effective_from', 'date', 'price_date', 'applied_date', 'from_date', 'start_date', 'updated_at', 'created_at') if isinstance(x.get(k), str) and DATE.match(x[k])), None)
                    nums = {k: num(v) for k, v in x.items() if isinstance(v, (int, float, str)) and re.search(r'price|rate|amount|value|cost', k, re.I) and num(v)}
                    if dkey and nums:
                        d = DATE.match(x[dkey]).group(0)
                        for k, v in nums.items():
                            item = ' · '.join(t for t in (fuel_label or lab, x.get('depot') if isinstance(x.get('depot'), str) else (x.get('depot') or {}).get('name') if isinstance(x.get('depot'), dict) else None, x.get('location') if isinstance(x.get('location'), str) else None, '' if len(nums) == 1 else k.replace('_', ' ')) if t)
                            keep[(d, item)] = {'date': d, 'item': item or 'Fuel', 'value': v}; got += 1
                    for k, v in x.items():
                        if isinstance(v, (list, dict)):
                            walk(v, lab)
            walk(j, '')
            return got
        fuels = []
        for path in src.get('fuel_paths', ['fuels', 'fuel-types', 'fuel', 'fuels?status=active']):
            try:
                j = jget(path)
                lst = (j or {}).get('data') if isinstance(j, dict) else j
                if isinstance(lst, list) and lst and isinstance(lst[0], dict) and 'slug' in lst[0]:
                    fuels = lst; worked.append(path); break
            except Exception as e:
                errs.append(f'{path}: {e}'[:100])
        cand = src.get('endpoints') or st.get('endpoints') or []
        if not cand:   # probe the usual REST shapes once and remember the ones that answer with prices
            gen = ['retail-prices', 'prices', 'fuel-prices', 'depot-prices', 'retail-price', 'fuel-price']
            for f in fuels[:12]:
                sl, fid = f.get('slug'), f.get('id')
                gen += [f'fuel-prices/{sl}', f'fuels/{sl}', f'fuels/{sl}/prices', f'fuel-prices?fuel={sl}', f'fuel-prices?fuel_id={fid}', f'prices?fuel={sl}', f'retail-prices?fuel={sl}', f'fuel-price-histories?fuel_id={fid}']
            cand = gen
        found = []
        for path in cand:
            if time.time() > self.deadline:
                break
            try:
                j = jget(path)
                if j is None:
                    continue
                fl = next((re.sub(r'\s*/.*$', '', f.get('name', '')) for f in fuels if f.get('slug') and f['slug'] in path), '')
                g = eat(j, fl)
                if g:
                    found.append(path); worked.append(path)
            except Exception as e:
                errs.append(f'{path}: {e}'[:100])
            time.sleep(0.2)
        if found:
            st['endpoints'] = found; jsave(st_p, st)
        rows = sorted(keep.values(), key=lambda r_: (r_['date'], r_['item']))
        if rows:
            jsave(dp, {'id': src.get('dataset', 'fuel_prices'), 'title': 'Fuel prices (Nepal Oil Corporation)', 'group': 'Prices', 'period': 'date-cat',
                       'cols': [{'k': 'date', 'label': 'Date', 't': 'date', 'key': True}, {'k': 'item', 'label': 'Fuel / depot', 't': 'text', 'key': True}, {'k': 'value', 'label': 'Price (Rs)', 't': 'num'}],
                       'keys': ['date', 'item'], 'rows': rows, 'source': 'Nepal Oil Corporation (noc.org.np)', 'unit': 'Rs per litre / cylinder', 'updated': TODAY,
                       'note': 'Retail prices by fuel and depot, from the date each price took effect.'})
        jsave(os.path.join(OUT, 'pagedata', src['id'], 'probe.json'), {'fuels': [f.get('slug') for f in fuels], 'worked': worked, 'tried': tried, 'errors': errs[:20]})
        return {'datasets': 1 if rows else 0, 'rows': len(rows), 'new_rows': len(rows) - n0, 'fuels': len(fuels), 'endpoints_with_prices': found[:6], 'requests': tried, **({'errors': errs[:4]} if errs else {})}

    def run_worldbank(self, src):
        years, cols, done = {}, [{'k': 'year', 'label': 'Year', 't': 'text', 'key': True}], 0
        for code, label in WB_INDICATORS:
            if time.time() > self.deadline:
                break
            try:
                j = get(f"{src['url']}/{code}?format=json&per_page=200", timeout=60).json()
                if not isinstance(j, list) or len(j) < 2 or not j[1]:
                    continue
                k = re.sub(r'[^a-z0-9]+', '_', code.lower()); cols.append({'k': k, 'label': label, 't': 'num'}); done += 1
                for x in j[1]:
                    if x.get('value') is not None:
                        years.setdefault(x['date'], {'year': x['date']})[k] = x['value']
            except Exception as e:
                log('  WB', code, e)
            time.sleep(0.2)
        out = {'id': 'wb_wdi', 'title': 'World Development Indicators: Nepal (World Bank)', 'group': 'World Bank', 'period': 'year', 'cols': cols, 'keys': ['year'],
               'rows': [years[y] for y in sorted(years)], 'source': 'World Bank, World Development Indicators (api.worldbank.org)', 'unit': '', 'updated': TODAY}
        jsave(os.path.join(OUT, 'datasets', src['id'] + '.json'), out)
        return {'indicators': done, 'rows': len(out['rows']), 'datasets': 1}


def num(v):
    try:
        return float(str(v).replace(',', ''))
    except (TypeError, ValueError):
        return None


TODAY = dt.date.today().isoformat()

# ---------------------------------------------------------------- ZIP files: open them and turn the data inside into datasets
COUNTRY_RX = re.compile(r'^(location|country|country ?name|countries|spatialdim|area|ref_area|geo|parentlocation|location ?name|reporter|economy)$', re.I)
YEAR_RX = re.compile(r'^(year|years|period|time|time ?period|date|timedim|ref_period)$', re.I)
VALUE_RX = re.compile(r'^(value|factvaluenumeric|numeric|obs_value|display ?value|amount|rate|number)$', re.I)
SKIP_COL_RX = re.compile(r'(code|comment|footnote|note|flag|isLatest|language|date ?modified|low|high|^id$|url|source)', re.I)


SHEET_EXT = ('.csv', '.txt', '.tsv', '.xlsx', '.xlsm', '.xls', '.ods')
DOC_EXT = ('.pdf', '.doc', '.docx', '.ppt', '.pptx', '.rtf', '.odt', '.json', '.xml', '.png', '.jpg', '.jpeg')


def _sheets_from_bytes(name, data):
    """-> [(sheet name, rows)] for a CSV / Excel / ODS file (all sheets)."""
    low = name.lower()
    if low.endswith(('.csv', '.txt', '.tsv')):
        import csv
        txt = None
        for enc in ('utf-8-sig', 'utf-16', 'latin-1'):
            try:
                txt = data.decode(enc); break
            except Exception:
                pass
        if not txt or not txt.strip():
            return []
        try:
            dialect = csv.Sniffer().sniff(txt[:5000], delimiters=',;\t|')
        except Exception:
            dialect = csv.excel
        return [('', [r for r in csv.reader(io.StringIO(txt), dialect) if any(str(c).strip() for c in r)])]
    if low.endswith(('.xlsx', '.xlsm')):
        try:
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True); out = []
            for ws in wb.worksheets:
                rows = []
                for row in ws.iter_rows(values_only=True):
                    if any(c not in (None, '') for c in row):
                        rows.append(['' if c is None else c for c in row])
                    if len(rows) > 100000:
                        break
                out.append((ws.title, rows))
            return out
        except ImportError:
            pass
    if low.endswith(('.xls', '.xlsx', '.xlsm', '.ods')):
        try:
            import pandas as pd
            book = pd.read_excel(io.BytesIO(data), sheet_name=None, header=None)
            return [(str(k), [['' if (isinstance(v, float) and v != v) else v for v in r] for r in df.values.tolist() if any(str(v).strip() not in ('', 'nan') for v in r)]) for k, df in book.items()]
        except Exception as e:
            log('  could not read', name, '-', type(e).__name__, str(e)[:80], '(pip install pandas xlrd openpyxl)')
    return []


def _rows_from_member(z, name):
    sh = _sheets_from_bytes(name, z.read(name))
    return sh[0][1] if sh else None


def _clean_sheet(rows):
    """find the header row of a messy government sheet; -> (header, body) or None"""
    rows = [[('' if c is None else (str(c).strip() if not isinstance(c, (int, float)) else c)) for c in r] for r in rows]
    if len(rows) < 3:
        return None
    w = max(len(r) for r in rows); rows = [r + [''] * (w - len(r)) for r in rows]
    keep = [i for i in range(w) if any(str(r[i]).strip() for r in rows)]; rows = [[r[i] for i in keep] for r in rows]
    if len(keep) < 2:
        return None
    isnum = lambda v: isinstance(v, (int, float)) or num(v) is not None
    best, bi = -1, None
    for i in range(min(15, len(rows) - 1)):
        r, nxt = rows[i], rows[i + 1: i + 4]
        filled = sum(1 for c in r if str(c).strip()); texty = sum(1 for c in r if str(c).strip() and not isnum(c))
        numbelow = sum(1 for x in nxt for c in x if isnum(c) and str(c).strip())
        score = texty * 2 + filled + min(numbelow, 10)
        if filled >= max(2, len(keep) * 0.4) and numbelow and score > best:
            best, bi = score, i
    if bi is None:
        return None
    hdr = [str(c).strip() or f'Column {k + 1}' for k, c in enumerate(rows[bi])]
    if bi > 0 and sum(1 for c in rows[bi - 1] if str(c).strip()) >= 2:   # two-row header: join the upper part
        up, last_ = [], ''
        for c in rows[bi - 1]:
            last_ = str(c).strip() or last_; up.append(last_)
        hdr = [(f'{u} · {h}' if u and u != h and not h.startswith(u) else h) for u, h in zip(up, hdr)]
    body, blank = [], 0
    for r in rows[bi + 1:]:
        if not any(str(c).strip() for c in r):
            blank += 1
            if blank >= 2:
                break
            continue
        blank = 0; body.append(r)
        if len(body) >= 3000:
            break
    if len(body) < 2:
        return None
    return hdr[:40], [[(round(c, 6) if isinstance(c, float) else c) for c in r[:40]] for r in body]


def sheet_outputs(name, data, title, src_id, group, page, file_path, tag):
    """one spreadsheet (bytes) -> datasets / tables written to data/sources; returns how many"""
    made = 0
    for k, (sheet, rows) in enumerate(_sheets_from_bytes(name, data)):
        cl = _clean_sheet(rows)
        if not cl:
            continue
        hdr, body = cl
        t = title + (f' · {sheet}' if sheet and sheet.lower() not in ('sheet1', 'sheet 1', '') else '')
        t = t[:1].upper() + t[1:]
        key = hashlib.sha1(f'{tag}|{name}|{sheet}'.encode()).hexdigest()[:10]
        dset, _ = _to_dataset([hdr] + body, t)
        if dset and len({r['year'] for r in dset['rows']}) >= 3:
            jsave(os.path.join(OUT, 'datasets', f'xls_{key}.json'), {'id': f'xls_{key}', 'title': t[:140], 'group': group, 'period': 'year-cat',
                  'cols': [{'k': 'year', 'label': 'Year', 't': 'text', 'key': True}, {'k': 'indicator', 'label': 'Indicator', 't': 'text', 'key': True}, {'k': 'value', 'label': 'Value', 't': 'num'}],
                  'keys': ['year', 'indicator'], 'rows': dset['rows'], 'source': f'{title} ({page or file_path})', 'unit': '', 'note': f'From the spreadsheet {os.path.basename(name)}.', 'file': file_path, 'updated': TODAY})
        else:
            jsave(os.path.join(OUT, 'tables', src_id, f'xls_{key}.json'), {'title': t[:160], 'page': page or '', 'file': file_path, 'kind': 'excel',
                  'cols': [str(h) for h in hdr], 'rows': [[('' if c is None else c) for c in r] for r in body]})
        made += 1
    return made


def extract_sheets(items, groups):
    """every downloaded Excel / CSV file -> datasets or tables (once per file version)"""
    st_p = os.path.join(OUT, 'state', 'sheets.json'); state = jload(st_p, {}); made = 0
    for it in items:
        path = it.get('path') or ''
        if not path or not path.lower().endswith(SHEET_EXT) or state.get(path) == it.get('sha'):
            continue
        full = os.path.join(ROOT, path)
        if not os.path.exists(full):
            continue
        try:
            with open(full, 'rb') as fh:
                made += sheet_outputs(path, fh.read(), it.get('title') or os.path.basename(path), it.get('src') or 'other', groups.get(it.get('src'), 'Other'), it.get('url'), path, path)
        except Exception as e:
            log('  sheet failed:', path, e)
        state[path] = it.get('sha')
    jsave(st_p, state); log(f'spreadsheets: {made} datasets / tables extracted')
    return made


def _to_dataset(rows, title):
    """long or wide table -> (dataset dict, None) or (None, table dict). Keeps Nepal rows when there is a country column."""
    if not rows or len(rows) < 2:
        return None, None
    hdr = [str(h).strip() for h in rows[0]]; body = [r + [''] * (len(hdr) - len(r)) for r in rows[1:]]
    cands = [i for i, h in enumerate(hdr) if COUNTRY_RX.match(h)]
    ci = next((i for i in cands if any(re.search(r'\b(nepal|npl)\b', str(r[i]), re.I) for r in body)), cands[0] if cands else None)
    if ci is not None:
        nep = [r for r in body if re.search(r'\b(nepal|npl)\b', str(r[ci]), re.I)]
        if not nep:
            return None, None                                  # a file about other countries only
        body = nep
    isyear = lambda v: bool(re.match(r'^\s*(19|20)\d{2}(\s*[-/]\s*(19|20)?\d{2})?\s*$', str(v)))
    yi = next((i for i, h in enumerate(hdr) if YEAR_RX.match(h) and sum(isyear(r[i]) for r in body[:200]) > len(body[:200]) * 0.6), None)
    wide = [i for i, h in enumerate(hdr) if isyear(h)]
    rows_out = []
    if yi is not None:
        vi = next((i for i, h in enumerate(hdr) if VALUE_RX.match(h)), None)
        if vi is None:
            nums = [i for i in range(len(hdr)) if i != yi and sum(num(r[i]) is not None for r in body[:200]) > len(body[:200]) * 0.8]
            vi = nums[-1] if nums else None
        if vi is None:
            return None, {'title': title, 'cols': hdr, 'rows': [[str(c) for c in r] for r in body[:3000]]}
        cats = [i for i in range(len(hdr)) if i not in (yi, vi) and i not in cands and not SKIP_COL_RX.search(hdr[i]) and (re.search(r'indicator|series|measure', hdr[i], re.I) and len({r[i] for r in body}) <= 400 or 1 < len({r[i] for r in body}) <= 80)]
        for r in body:
            v = num(r[vi])
            if v is not None:
                rows_out.append({'year': str(r[yi]).strip()[:9], 'indicator': ' · '.join(str(r[i]).strip() for i in cats if str(r[i]).strip()) or hdr[vi], 'value': v})
    elif len(wide) >= 3:                                       # years across the columns
        lab = [i for i in range(len(hdr)) if i not in wide and i not in cands and not SKIP_COL_RX.search(hdr[i])]
        for r in body:
            name = ' · '.join(str(r[i]).strip() for i in lab if str(r[i]).strip()) or title
            for i in wide:
                v = num(r[i])
                if v is not None:
                    rows_out.append({'year': hdr[i][:9], 'indicator': name, 'value': v})
    else:
        return None, {'title': title, 'cols': hdr, 'rows': [[str(c) for c in r] for r in body[:3000]]}
    if not rows_out:
        return None, None
    keep = {}
    for x in rows_out:
        keep[(x['year'], x['indicator'])] = x
    return {'rows': sorted(keep.values(), key=lambda x: (x['indicator'], x['year']))}, None


def extract_zips(items_map, groups):
    """every downloaded .zip (any source, zips inside zips too): spreadsheets become datasets / tables, documents
    (PDF, Word, ...) are unpacked into data/sources/files and listed with the source's documents. Once per zip version."""
    import zipfile
    st_p = os.path.join(OUT, 'state', 'zips.json'); state = jload(st_p, {}); made = docs = 0
    def walk(zbytes, it, group, prefix, depth):
        nonlocal made, docs
        try:
            z = zipfile.ZipFile(io.BytesIO(zbytes))
        except Exception as e:
            log('  zip unreadable:', it['path'], prefix, e); return
        for name in z.namelist():
            info = z.getinfo(name); low = name.lower()
            if name.endswith('/') or info.file_size > 80e6 or '__macosx' in low:
                continue
            try:
                data = z.read(name)
            except Exception as e:
                log('  zip member failed:', name, e); continue
            if low.endswith('.zip') and depth < 3:
                walk(data, it, group, prefix + name + '!', depth + 1); continue
            title = re.sub(r'[_\-]+', ' ', os.path.splitext(os.path.basename(name))[0]).strip() or it.get('title') or 'Data'
            if low.endswith(SHEET_EXT):
                made += sheet_outputs(name, data, title, it['src'], group, it.get('url'), it['path'], it['path'] + '|' + prefix + name)
            elif low.endswith(DOC_EXT):
                stem = re.sub(r'[^\w.-]+', '_', os.path.splitext(os.path.basename(it['path']))[0])
                rel = '/'.join(['data', 'sources', 'files', it['src'], stem, re.sub(r'[^\w.-]+', '_', (prefix + name).replace('!', '_'))])
                os.makedirs(os.path.dirname(os.path.join(ROOT, rel)), exist_ok=True)
                with open(os.path.join(ROOT, rel), 'wb') as fh:
                    fh.write(data)
                url = (it.get('url') or it['path']) + '#' + prefix + name
                items_map[url] = {'src': it['src'], 'url': url, 'title': title[:1].upper() + title[1:], 'page': it.get('page'), 'ext': low.rsplit('.', 1)[-1], 'size': len(data),
                                  'sha': hashlib.sha1(data).hexdigest(), 'path': rel, 'first': TODAY, 'updated': TODAY, 'seen': TODAY, 'from_zip': it['path']}
                docs += 1
    for it in list(items_map.values()):
        if (it.get('ext') or '').lower() != 'zip' or not it.get('path'):
            continue
        full = os.path.join(ROOT, it['path'])
        if not os.path.exists(full) or state.get(it['path']) == it.get('sha'):
            continue
        group = 'WHO (Nepal)' if re.match(r'^who', it.get('src') or '', re.I) else groups.get(it.get('src'), 'Other')
        with open(full, 'rb') as fh:
            walk(fh.read(), it, group, '', 0)
        state[it['path']] = it.get('sha')
    jsave(st_p, state); log(f'zip files: {made} datasets / tables and {docs} documents extracted')
    return made


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--only', help='comma-separated source ids'); ap.add_argument('--group'); ap.add_argument('--root')
    ap.add_argument('--max-minutes', type=float, default=float(os.environ.get('SOURCES_MAX_MINUTES', '45')))
    ap.add_argument('--source-minutes', type=float, default=10, help='time limit for one source (default 10)')
    ap.add_argument('--extract-zips', action='store_true', help='only open the ZIP, Excel and CSV files already downloaded (no web requests)')
    a = ap.parse_args()
    global ROOT, OUT
    if a.root:
        ROOT = os.path.abspath(a.root); OUT = os.path.join(ROOT, 'data', 'sources')
    cfg = jload(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json'), {'sources': []})['sources']
    if a.only:
        ids = set(a.only.split(',')); cfg = [s for s in cfg if s['id'] in ids]
    else:
        cfg = [s for s in cfg if not s.get('disabled')]            # "disabled": true skips a source unless named in --only
    if a.group:
        cfg = [s for s in cfg if s.get('group', '').lower() == a.group.lower()]
    all_groups = {s['id']: s.get('group', '') for s in jload(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json'), {'sources': []})['sources']}
    if a.extract_zips and not a.only:
        cfg = []
    cat = jload(os.path.join(OUT, 'catalog.json'), {'sources': [], 'items': []})
    H = Harvest(cat, time.time() + a.max_minutes * 60)
    status = {s['id']: s for s in cat.get('sources', [])}
    def write_catalog():
        all_ids = {x['id'] for x in jload(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json'), {'sources': []})['sources']}
        tables, dsets = [], []
        tdir, ddir = os.path.join(OUT, 'tables'), os.path.join(OUT, 'datasets')
        for sid in sorted(os.listdir(tdir)) if os.path.isdir(tdir) else []:
            for f in sorted(os.listdir(os.path.join(tdir, sid)), key=lambda x: int(x.split('.')[0]) if x.split('.')[0].isdigit() else 0):
                tb = jload(os.path.join(tdir, sid, f), None)
                if tb:
                    tables.append({'src': sid, 'title': tb.get('title'), 'page': tb.get('page'), 'path': f'data/sources/tables/{sid}/{f}', 'rows': len(tb.get('rows', [])), 'cols': len(tb.get('cols', []))})
        for f in sorted(os.listdir(ddir)) if os.path.isdir(ddir) else []:
            d = jload(os.path.join(ddir, f), None)
            if d:
                dsets.append({'src': f[:-5], 'id': d['id'], 'title': d['title'], 'group': d.get('group'), 'rows': len(d.get('rows', [])), 'cols': len(d.get('cols', [])), 'path': f'data/sources/datasets/{f}', 'updated': d.get('updated')})
        out = {'updated': dt.datetime.now().isoformat(timespec='seconds'), 'sources': [status[k] for k in status if k in all_ids],
               'items': sorted(H.items.values(), key=lambda x: (x['src'], x.get('title') or '')), 'tables': tables, 'datasets': dsets}
        jsave(os.path.join(OUT, 'catalog.json'), out)
        return out
    final_deadline = H.deadline
    for src in cfg:
        if time.time() > final_deadline:
            log('time budget reached; the rest runs next time'); break
        log(f"== {src['id']}: {src['url']}")
        H.deadline = min(final_deadline, time.time() + float(src.get('max_minutes', a.source_minutes)) * 60)   # one slow site cannot hold up the rest
        t0 = time.time(); st = {'id': src['id'], 'group': src.get('group', ''), 'name': src['name'], 'url': src['url'], 'kind': src.get('kind', 'links'), 'run': TODAY}
        try:
            kind = src.get('kind', 'links')
            res = H.run_forex(src) if kind == 'nrb_forex' else H.run_worldbank(src) if kind == 'worldbank' else H.run_nationaldata(src) if kind == 'nationaldata' else H.run_wb_bulk(src) if kind == 'wb_bulk' else H.run_imf(src) if kind == 'imf' else H.run_who(src) if kind == 'who' else H.run_wto(src) if kind == 'wto' else H.run_mof_dash(src) if kind == 'mof_dash' else H.run_census(src) if kind == 'census' else H.run_prices(src) if kind == 'prices' else H.run_fedan(src) if kind == 'fedan' else H.run_fenegosida(src) if kind == 'fenegosida' else H.run_noc(src) if kind == 'noc' else H.run_links(src)
            st.update(res, ok=True)
            if time.time() >= H.deadline:
                st.setdefault('errors', []).append('stopped at the time limit for this source; the rest comes next run')
        except Exception as e:
            st.update(ok=False, error=f'{type(e).__name__}: {e}'[:300])
        st['seconds'] = round(time.time() - t0, 1); status[src['id']] = st
        log('  ->', {k: v for k, v in st.items() if k in ('ok', 'files', 'new_files', 'tables', 'rows', 'datasets', 'indicators', 'left', 'years_done', 'page_data', 'extra', 'names_only', 'new_rows', 'pages_with_data', 'days_read', 'days_without_rate', 'fuels', 'endpoints_with_prices', 'requests', 'errors', 'error')})
        write_catalog()                         # saved after every source, so stopping with Ctrl+C keeps what is done
    try:
        extract_zips(H.items, all_groups)
        extract_sheets(list(H.items.values()), all_groups)
    except Exception as e:
        log('zip extraction failed:', e)
    out = write_catalog()
    log(f"catalog: {len(out['items'])} files, {len(out['tables'])} tables, {len(out['datasets'])} datasets")
    return 0


if __name__ == '__main__':
    sys.exit(main())
