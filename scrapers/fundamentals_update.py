#!/usr/bin/env python3
"""Nepal Information Hub - every listed company from NEPSE (nepalstock.com).

For each listed equity it reads what NEPSE publishes:
  * company profile, shares, paid-up capital, market cap, promoter / public shareholding (security page)
  * every quarterly and annual report: EPS, P/E, profit, paid-up capital, net worth per share, and the report PDFs
  * dividend history: cash %, bonus %, right shares, by fiscal year
and works out today's P/E, P/B, ROE, dividend yield, payout and EPS growth.

Output (waits for review: Admin > Company data review > Approve copies it to data/market/company/ for the website)
  data/market/company_new/SYM.json      one file per company
  data/market/company_new/index.json    list of companies
  data/market/fundamentals_new.json     the latest ratios for all companies
  data/market/reports/SYM/*.pdf     report PDFs, with --pdf (read by Fundamental > Annual reports > Read all reports)
  data/market/fund_probe.json       what NEPSE answered for the first companies (to check field names)

Run
  python scrapers/fundamentals_update.py                    all companies (about 10-15 minutes)
  python scrapers/fundamentals_update.py --limit 5          quick test
  python scrapers/fundamentals_update.py --pdf annual       also download annual-report PDFs (last 3 years) + latest quarterly
  python scrapers/fundamentals_update.py --pdf all --years 5
  python scrapers/fundamentals_update.py --only NABIL,NICA  some companies only
"""
import argparse, datetime as dt, json, os, re, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nepse_update as N   # NEPSE client, NPT clock, json helpers

ROOT = N.ROOT
OUT = os.path.join(ROOT, 'data', 'market')
CO = os.path.join(OUT, 'company_new')     # staging; the reviewed copy is data/market/company/
RPT = os.path.join(OUT, 'reports')
FILE_URLS = ['/api/nots/security/fetchFiles?fileLocation={path}', '/api/nots/application/fetchFiles?fileLocation={path}',
             '/api/nots/fetchFiles?fileLocation={path}', '/api/nots/security/fetchFiles/{enc}', '/api/nots/application/document/{enc}']


def num(v):
    try:
        if isinstance(v, str):
            v = v.replace(',', '').replace('%', '').strip()
        f = float(v)
        return f if f == f else None
    except (TypeError, ValueError):
        return None


def fy_np(fy):
    """'2081-2082' -> '2081/82'"""
    m = re.match(r'^(\d{4})\D+(\d{2,4})$', str(fy or '').strip())
    return f'{m.group(1)}/{m.group(2)[-2:]}' if m else (fy or None)


def as_list(j):
    if isinstance(j, str):            # some answers come back as a Python repr string
        try:
            import ast
            j = ast.literal_eval(j)
        except Exception:
            return []
    return j if isinstance(j, list) else (j.get('content') or [] if isinstance(j, dict) else [])


def report_rows(raw, face, shares_now):
    out = []
    for a in as_list(raw):
        fr = (a or {}).get('fiscalReport') or {}
        if not fr:
            continue
        fy = fr.get('financialYear') or {}; rt = (fr.get('reportTypeMaster') or {}).get('reportName', ''); qm = fr.get('quarterMaster') or {}
        q = {'First': 1, 'Second': 2, 'Third': 3, 'Fourth': 4}.get(str(qm.get('quarterName', '')).split(' ')[0]) if qm else None
        paid = num(fr.get('paidUpCapital')); nw = num(fr.get('netWorthPerShare')); eps = num(fr.get('epsValue'))
        sh = None                       # shares behind this report: NEPSE sometimes stores paid-up in rupees, sometimes the share count
        if paid and shares_now:
            for cand in (paid / (face or 100), paid):
                if 0.4 < cand / shares_now < 1.6:
                    sh = cand; break
        sh = sh or (paid / (face or 100) if paid else shares_now)
        if nw and nw > 5000 and sh:      # total net worth given instead of per share
            nw = nw / sh
        docs = [{'name': os.path.basename(d.get('filePath') or ''), 'path': d.get('filePath'), 'enc': d.get('encryptedId'), 'date': d.get('submittedDate')}
                for d in (a.get('applicationDocumentDetailsList') or []) if d.get('filePath')]
        out.append({'fy': fy_np(fy.get('fyNameNepali')), 'fy_en': fy.get('fyName'), 'fy_end': fy.get('toYear'), 'type': 'annual' if 'annual' in rt.lower() else 'quarterly', 'q': q,
                    'eps': eps, 'pe': num(fr.get('peValue')), 'profit': num(fr.get('profitAmount')), 'paidup': paid, 'nwps': round(nw, 2) if nw else None,
                    'date': docs[0]['date'] if docs else None, 'docs': docs})
    seen, uniq = set(), []                # NEPSE sometimes lists the same report twice
    for r in sorted(out, key=lambda r: (r['fy'] or '', r['type'] == 'annual', r['q'] or 0, r['date'] or ''), reverse=True):
        k = (r['fy'], r['type'], r['q'])
        if k in seen:
            continue
        seen.add(k); uniq.append(r)
    return uniq


def dividend_rows(raw):
    out = []
    for a in as_list(raw):
        dn = ((a or {}).get('companyNews') or {}).get('dividendsNotice') or (a or {}).get('dividendsNotice') or {}
        if not dn:
            continue
        fy = dn.get('financialYear') or {}
        out.append({'fy': fy_np(fy.get('fyNameNepali')), 'cash': num(dn.get('cashDividend')) or 0, 'bonus': num(dn.get('bonusShare')) or 0, 'right': num(dn.get('rightShare')) or 0,
                    'date': ((a.get('companyNews') or {}).get('addedDate') or '')[:10] or None, 'headline': ((a.get('companyNews') or {}).get('newsHeadline') or '').strip()})
    seen, uniq = set(), []
    for r in sorted(out, key=lambda r: (r['fy'] or '', r['date'] or ''), reverse=True):
        if r['fy'] in seen:
            continue
        seen.add(r['fy']); uniq.append(r)
    return uniq


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--limit', type=int, default=0, help='only the first N companies (test)')
    ap.add_argument('--only', default='', help='comma-separated symbols')
    ap.add_argument('--pdf', choices=['none', 'annual', 'all'], default='none', help='download report PDFs: annual reports (+ latest quarterly) or every report')
    ap.add_argument('--years', type=int, default=3, help='with --pdf: how many fiscal years back')
    ap.add_argument('--sleep', type=float, default=0.25)
    a = ap.parse_args()
    S = {'c': N.client(), 'refresh': 0, 'fail': 0}   # NEPSE's login token runs out after a few minutes: make a new one and try again
    s = S['c']
    comp = s.session.get('/api/nots/company/list').json()
    eq = [c for c in comp if str(c.get('status', 'A')).upper() == 'A' and re.search(r'equ', str(c.get('instrumentType') or 'Equity'), re.I)]
    eq = [c for c in eq if not re.search(r'mutual|debenture|bond|promoter', str(c.get('sectorName', '')) + ' ' + str(c.get('companyName', '')), re.I)]
    if a.only:
        want = {x.strip().upper() for x in a.only.split(',') if x.strip()}
        eq = [c for c in eq if str(c.get('symbol', '')).upper() in want]
    if a.limit:
        eq = eq[:a.limit]
    ltp = {}
    try:
        for x in s.get_today_price():
            p = num(x.get('closePrice') or x.get('lastUpdatedPrice'))
            if x.get('symbol') and p:
                ltp[x['symbol']] = {'ltp': p, 'prev': num(x.get('previousDayClosePrice')), 'date': x.get('businessDate')}
    except Exception as e:
        N.log('price list failed:', e)
    N.log(f'{len(eq)} companies, {len(ltp)} prices')
    os.makedirs(CO, exist_ok=True)
    probe, rows, index, file_url, t0 = {}, [], [], None, time.time()
    skipped = 0
    pdf_n = pdf_fail = 0; today = dt.datetime.now(N.NPT).date().isoformat()
    for i, c in enumerate(eq, 1):
        sym, cid = c.get('symbol'), c.get('id')
        def get(path, post=False):
            for attempt in range(4):
                try:
                    c = S['c']; r = c.session.post(path, which_payload='stock-live') if post else c.session.get(path)
                    time.sleep(a.sleep)
                    if r.status_code == 200:
                        return r.json()
                    if r.status_code == 404:
                        return None
                except Exception:
                    pass
                time.sleep(3 * (attempt + 1))            # refused or timed out: new token, slower, try again
                try:
                    S['c'] = N.client(); S['refresh'] += 1
                except Exception:
                    pass
            S['fail'] += 1
            return None
        sec = get(f'/api/nots/security/{cid}', post=True) or {}
        rep = get(f'/api/nots/application/reports/{cid}')
        div = get(f'/api/nots/application/dividend/{cid}')
        if len(probe) < 2:
            probe[sym] = {'security': sec, 'reports': str(rep)[:6000], 'dividend': str(div)[:4000]}
        if not sec and rep is None and div is None:      # NEPSE gave nothing: keep what was saved before
            skipped += 1; continue
        se = sec.get('security') or {}; cp = se.get('companyId') or {}; dt_ = sec.get('securityDailyTradeDto') or {}
        face = num(se.get('faceValue')) or 100; shares = num(sec.get('stockListedShares'))
        px = ltp.get(sym) or {}; price = px.get('ltp') or num(dt_.get('closePrice') or dt_.get('lastTradedPrice'))
        reps = report_rows(rep, face, shares); divs = dividend_rows(div)
        # ---- report PDFs ----
        if a.pdf != 'none' and reps:
            fys = sorted({r['fy'] for r in reps if r['fy']}, reverse=True)[:a.years]
            pick = [r for r in reps if r['fy'] in fys and (a.pdf == 'all' or r['type'] == 'annual')]
            if a.pdf == 'annual':
                lq = next((r for r in reps if r['type'] == 'quarterly'), None)
                if lq and lq not in pick:
                    pick.append(lq)
            for r in pick:
                for d in r['docs']:
                    fn = re.sub(r'[^\w.-]+', '_', f"{r['fy'].replace('/', '-')}_{'AR' if r['type'] == 'annual' else 'Q' + str(r['q'] or '')}_{d['name']}")[:150]
                    if not fn.lower().endswith('.pdf'):
                        fn += '.pdf'
                    dest = os.path.join(RPT, sym, fn)
                    if os.path.exists(dest) and os.path.getsize(dest) > 1000:
                        d['local'] = f'data/market/reports/{sym}/{fn}'; continue
                    for pat in ([file_url] if file_url else FILE_URLS):
                        try:
                            url = pat.format(path=requests_quote(d['path']), enc=d['enc'])
                            resp = S['c'].session.get(url)
                            if resp.status_code == 200 and resp.content[:5] == b'%PDF-':
                                os.makedirs(os.path.dirname(dest), exist_ok=True)
                                with open(dest, 'wb') as fh:
                                    fh.write(resp.content)
                                d['local'] = f'data/market/reports/{sym}/{fn}'; file_url = pat; pdf_n += 1
                                break
                        except Exception:
                            pass
                        time.sleep(a.sleep)
                    else:
                        pdf_fail += 1
                    if pdf_fail >= 6 and not file_url:
                        N.log('report PDFs: NEPSE did not give the files at any known address; skipping PDFs.'); a.pdf = 'none'; break
                if a.pdf == 'none':
                    break
        # ---- ratios from the latest report ----
        last = reps[0] if reps else {}
        ann = [r for r in reps if r['type'] == 'annual' or r['q'] == 4]
        same_q = next((r for r in reps[1:] if r['q'] == last.get('q') and r['type'] == last.get('type')), None)
        eps, nwps = last.get('eps'), last.get('nwps')
        cash = divs[0]['cash'] if divs else None; dps = cash / 100 * face if cash is not None else None
        ann_eps = ann[0]['eps'] if ann else None
        co = {'symbol': sym, 'id': cid, 'name': cp.get('companyName') or c.get('companyName'), 'sector': (cp.get('sectorMaster') or {}).get('sectorDescription') or c.get('sectorName'),
              'regulator': (cp.get('sectorMaster') or {}).get('regulatoryBody'), 'website': cp.get('companyWebsite'), 'email': cp.get('email'), 'listing': se.get('listingDate'),
              'face': face, 'group': (se.get('shareGroupId') or {}).get('name'), 'shares': shares, 'paidup': num(sec.get('paidUpCapital')), 'mcap': num(sec.get('marketCapitalization')),
              'promoter_pct': num(sec.get('promoterPercentage')), 'public_pct': num(sec.get('publicPercentage')), 'promoter_sh': num(sec.get('promoterShares')), 'public_sh': num(sec.get('publicShares')),
              'price': {'ltp': price, 'prev': px.get('prev') or num(dt_.get('previousClose')), 'hi52': num(dt_.get('fiftyTwoWeekHigh')), 'lo52': num(dt_.get('fiftyTwoWeekLow')), 'date': px.get('date') or dt_.get('businessDate')},
              'reports': reps, 'dividends': divs, 'nepse_url': f'https://www.nepalstock.com/company/detail/{cid}', 'updated': today}
        if file_url:
            co['file_url'] = 'https://www.nepalstock.com' + file_url.split('{')[0]
        N.jsave(os.path.join(CO, f'{sym}.json'), co)
        row = {'asof': today, 'symbol': sym, 'name': co['name'], 'sector': co['sector'], 'ltp': price, 'eps': eps, 'bvps': nwps,
               'pe': round(price / eps, 2) if price and eps and eps > 0 else None, 'pb': round(price / nwps, 2) if price and nwps and nwps > 0 else None,
               'roe': round(eps / nwps, 4) if eps is not None and nwps and nwps > 0 else None, 'dps': dps, 'dy': round(dps / price, 4) if dps and price else None,
               'payout': round(dps / ann_eps, 4) if dps is not None and ann_eps and ann_eps > 0 else None,
               'eps_growth': round(eps / same_q['eps'] - 1, 4) if same_q and eps is not None and same_q.get('eps') and same_q['eps'] > 0 else None,
               'mcap': co['mcap'], 'shares': shares, 'promoter_pct': co['promoter_pct'], 'fy': last.get('fy'), 'quarter': last.get('q'), 'report': last.get('type'),
               'paidup': co.get('paidup') or last.get('paidup'), 'profit': last.get('profit')}
        row['graham'] = round((22.5 * eps * nwps) ** 0.5, 2) if eps and nwps and eps > 0 and nwps > 0 else None
        row['graham_disc'] = round(price / row['graham'] - 1, 4) if row['graham'] and price else None
        rows.append(row)
        index.append({'symbol': sym, 'name': co['name'], 'sector': co['sector'], 'reports': len(reps), 'pdfs': sum(1 for r in reps for d in r['docs'] if d.get('local'))})
        if i % 25 == 0:
            N.log(f'{i}/{len(eq)} companies ({time.time() - t0:.0f}s){f", {pdf_n} PDFs" if a.pdf != "none" else ""}')
    N.jsave(os.path.join(OUT, 'fund_probe.json'), {'file_url': file_url, 'answers': probe})
    if rows:
        if a.only or a.limit:              # partial run: keep the other companies already saved
            old = N.jload(os.path.join(OUT, 'fundamentals_new.json'), {})
            keep = {r['symbol']: r for r in (old.get('rows') or [])}; keep.update({r['symbol']: r for r in rows}); rows = list(keep.values())
            oi = N.jload(os.path.join(CO, 'index.json'), {})
            ki = {r['symbol']: r for r in (oi.get('companies') or [])}; ki.update({r['symbol']: r for r in index}); index = list(ki.values())
        N.jsave(os.path.join(OUT, 'fundamentals_new.json'), {'asof': today, 'source': 'nepalstock.com (company reports)', 'rows': rows})
        N.jsave(os.path.join(CO, 'index.json'), {'updated': today, 'companies': sorted(index, key=lambda r: r['symbol'])})
        if a.pdf != 'none' or os.path.isdir(RPT):
            lst = {}
            for sym in sorted(os.listdir(RPT)) if os.path.isdir(RPT) else []:
                if not os.path.isdir(os.path.join(RPT, sym)):
                    continue
                fs = sorted(f for f in os.listdir(os.path.join(RPT, sym)) if f.lower().endswith('.pdf'))
                if fs:
                    lst[sym] = [f'data/market/reports/{sym}/{f}' for f in fs]
            N.jsave(os.path.join(RPT, 'index.json'), {'updated': today, 'files': lst})
    if skipped:
        N.log(f'{skipped} companies got no answer from NEPSE this time (their earlier data is kept)')
    if S['refresh'] or S['fail']:
        N.log(f'NEPSE connection renewed {S["refresh"]} times; {S["fail"]} requests still failed' + (' (run again later to fill them)' if S['fail'] else ''))
    N.log(f'companies: {len(rows)} of {len(eq)} saved -> data/market/company_new/ (review and approve in Admin > Company data review)')
    if a.pdf != 'none' or pdf_n:
        N.log(f'report PDFs: {pdf_n} downloaded, {pdf_fail} failed -> data/market/reports/' + ('' if file_url else '  (no working file address found: send data/market/fund_probe.json)'))
    return 0


def requests_quote(p):
    from urllib.parse import quote
    return quote(p or '', safe='/')


if __name__ == '__main__':
    sys.exit(main())
