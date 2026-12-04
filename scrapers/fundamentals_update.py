#!/usr/bin/env python3
"""Nepal Information Hub - company fundamentals from NEPSE (nepalstock.com).

For every listed equity it reads the company's latest quarterly report figures that NEPSE publishes with the
security (EPS, net worth / book value per share, profit, paid-up capital, dividends where given), adds today's
price, and works out P/E, P/B, ROE and dividend yield. Result:

  data/market/fundamentals.json   {"asof": "...", "rows": [{symbol, sector, ltp, eps, bvps, pe, pb, roe, dps, dy, ...}]}
  data/market/fund_probe.json     what NEPSE answered for the first companies (to check the fields)

The dashboard (Stock market > Fundamental) uses it automatically. Run every few weeks, or after quarterly reports:
  python scrapers/fundamentals_update.py            all companies
  python scrapers/fundamentals_update.py --limit 5  quick test with 5 companies
"""
import argparse, datetime as dt, json, os, re, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nepse_update as N   # NEPSE client, NPT clock, json helpers

ROOT = N.ROOT
OUT = os.path.join(ROOT, 'data', 'market')
PATHS = ['/api/nots/application/reports/{id}', '/api/nots/security/{id}', '/api/nots/application/dividend/{id}', '/api/nots/security/dividend/{id}', '/api/nots/company/{id}/reports']
KEYS = {   # field -> key pattern (NEPSE spells the same thing in several ways)
    'eps': r'^(eps|epsvalue|eps_value|earningpershare|annualizedeps)$',
    'pe': r'^(pe|pevalue|pe_value|peratio|priceearningratio)$',
    'bvps': r'^(networthpershare|net_worth_per_share|bookvalue|bookvaluepershare|bvps|networth)$',
    'profit': r'^(netprofit|profitamount|net_profit|profit)$',
    'paidup': r'^(paidupcapital|paid_up_capital|paidupvalue)$',
    'shares': r'^(stocklistedshares|listedshares|listed_shares|totallistedshares)$',
    'cash_div': r'^(cashdividend|cash_dividend|cashdividendpercentage)$',
    'bonus': r'^(bonusshare|bonus_share|bonuspercentage|stockdividend)$',
    'fy': r'^(fiscalyear|fiscal_year|fy|financialyear)$',
    'quarter': r'^(quarter|quartername|fiscalquarter|reporttype)$'}
KRE = {k: re.compile(v, re.I) for k, v in KEYS.items()}


def num(v):
    try:
        if isinstance(v, str):
            v = v.replace(',', '').replace('%', '').strip()
        f = float(v)
        return f if f == f else None
    except (TypeError, ValueError):
        return None


def records(j):
    """every dict in the answer that carries at least one of the wanted fields"""
    out = []
    def walk(x, depth=0):
        if depth > 6:
            return
        if isinstance(x, dict):
            hit = {}
            for k, v in x.items():
                for f, rx in KRE.items():
                    if rx.match(str(k).replace(' ', '')) and f not in hit:
                        hit[f] = v if f in ('fy', 'quarter') else num(v)
            if any(hit.get(f) is not None for f in ('eps', 'bvps', 'pe', 'profit', 'paidup', 'shares', 'cash_div', 'bonus')):
                out.append(hit)
            for v in x.values():
                walk(v, depth + 1)
        elif isinstance(x, list):
            for v in x:
                walk(v, depth + 1)
    walk(j)
    return out


def latest(recs):
    def key(r):
        fy = str(r.get('fy') or ''); q = str(r.get('quarter') or '')
        qn = next((int(c) for c in re.findall(r'\d', q)[:1]), 0) if q else 0
        return (re.sub(r'\D', '', fy)[:8], qn)
    return sorted(recs, key=key)[-1] if recs else {}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--limit', type=int, default=0, help='only the first N companies (test)')
    ap.add_argument('--sleep', type=float, default=0.25)
    a = ap.parse_args()
    s = N.client()
    comp = s.session.get('/api/nots/company/list').json()
    eq = [c for c in comp if str(c.get('status', 'A')).upper() == 'A' and re.search(r'equ', str(c.get('instrumentType') or 'Equity'), re.I)]
    eq = [c for c in eq if not re.search(r'mutual|debenture|bond|promoter', str(c.get('sectorName', '')) + ' ' + str(c.get('companyName', '')), re.I)]
    if a.limit:
        eq = eq[:a.limit]
    ltp = {}
    try:
        for x in s.get_today_price():
            sym = x.get('symbol'); p = num(x.get('closePrice') or x.get('lastUpdatedPrice'))
            if sym and p:
                ltp[sym] = p
    except Exception as e:
        N.log('price list failed:', e)
    N.log(f'{len(eq)} companies, {len(ltp)} prices')
    good_paths, probe, rows, t0 = None, {}, [], time.time()
    for i, c in enumerate(eq, 1):
        sym, cid = c.get('symbol'), c.get('id')
        recs, raw = [], {}
        for p in (good_paths or PATHS):
            path = p.format(id=cid)
            try:
                r = s.session.post(path, which_payload='stock-live') if path.startswith('/api/nots/security/') and path.count('/') == 4 else s.session.get(path)
                if r.status_code != 200:
                    continue
                j = r.json(); got = records(j)
                if len(probe) < 3:
                    raw[path] = j if len(json.dumps(j)) < 20000 else str(j)[:20000]
                if got:
                    recs += [(p, g) for g in got]
            except Exception as e:
                if len(probe) < 3:
                    raw[path] = 'error: ' + str(e)[:200]
            time.sleep(a.sleep)
        if len(probe) < 3:
            probe[sym] = raw
        if recs and good_paths is None and i >= 3:   # after a few companies, ask only the addresses that gave figures
            good_paths = sorted({p for p, _ in recs}) or None
        rr = [g for _, g in recs]
        rep = latest([g for g in rr if g.get('eps') is not None or g.get('bvps') is not None])
        info = {}
        for g in rr:
            for k, v in g.items():
                if v is not None and k not in info:
                    info[k] = v
        price = ltp.get(sym)
        eps, bvps = rep.get('eps', info.get('eps')), rep.get('bvps', info.get('bvps'))
        if bvps and info.get('paidup') and info.get('shares') and bvps > 5000:   # total net worth given, not per share
            bvps = bvps / info['shares']
        cash = info.get('cash_div')
        row = {'asof': dt.datetime.now(N.NPT).date().isoformat(), 'symbol': sym, 'sector': c.get('sectorName'), 'ltp': price,
               'eps': eps, 'bvps': round(bvps, 2) if bvps else None,
               'pe': round(price / eps, 2) if price and eps and eps > 0 else rep.get('pe'),
               'pb': round(price / bvps, 2) if price and bvps and bvps > 0 else None,
               'roe': round(eps / bvps, 4) if eps is not None and bvps and bvps > 0 else None,
               'dps': cash, 'dy': round(cash / price, 4) if cash and price else None,
               'fy': rep.get('fy') or info.get('fy'), 'quarter': rep.get('quarter') or info.get('quarter'),
               'paidup': info.get('paidup'), 'shares': info.get('shares')}
        if any(row[k] is not None for k in ('eps', 'bvps', 'pe')):
            rows.append(row)
        if i % 25 == 0:
            N.log(f'{i}/{len(eq)} companies, {len(rows)} with figures ({time.time() - t0:.0f}s)')
    os.makedirs(OUT, exist_ok=True)
    N.jsave(os.path.join(OUT, 'fund_probe.json'), {'paths_with_figures': good_paths, 'answers': probe})
    if rows:
        N.jsave(os.path.join(OUT, 'fundamentals.json'), {'asof': rows[0]['asof'], 'source': 'nepalstock.com (company reports)', 'rows': rows})
    N.log(f'fundamentals: {len(rows)} of {len(eq)} companies with EPS / book value -> data/market/fundamentals.json')
    if not rows:
        N.log('No figures found. Send data/market/fund_probe.json so the field names can be added.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
