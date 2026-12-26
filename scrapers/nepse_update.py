#!/usr/bin/env python3
"""Nepal Information Hub - NEPSE updater (prices, volume, indices, floorsheet / broker data, company list).

Uses the open-source `nepse_scraper` package (github.com/polymorphisma/nepse_scraper) to read nepalstock.com.

Writes the same files the dashboard already reads, so nothing has to be imported by hand:
  data/market/YYYY-MM.json     {"v":1,"fields":[...],"days":{"YYYY-MM-DD":[[sym,o,h,l,c,v,t,vw,pc,tr,pct,hi52,lo52,a120,a180,ltp],...]}}
  data/market/index.json       {"fields":[...],"months":[...],"updated":...}
  data/floorsheet/YYYY-MM-DD.json   {"rows":[[contract,sym,buyer,seller,qty,rate,amount,trades],...]}  (aggregated by stock+buyer+seller)
  data/floorsheet/index.json   list of trading days for the Broker analysis page
  data/floorsheet/brokers.json {"58": "Broker name", ...}
  data/floorsheet/fp/YYYY-MM-DD.json   footprint: volume at each price per stock, split into buy- and sell-initiated
                                       volume with the tick rule (NEPSE does not publish the aggressor side)
  data/floorsheet/holding/SYM.json     broker holding history per stock: daily bought / sold shares and amounts per broker
  data/market/companies.json   {"NABIL": {"name":..., "sector":..., "type":..., "status":...}, ...}

Run:  python scrapers/nepse_update.py               (website repo layout, used by GitHub Actions)
      python scrapers/nepse_update.py --store local (local admin: updates data/market.json read by server.py)
Options: --date YYYY-MM-DD (a past trading day), --floorsheet / --no-floorsheet, --companies
         --backfill N      also load the past N calendar days that are missing (prices; floorsheets if NEPSE still serves them)
         --rebuild-holding rebuild data/floorsheet/holding/ from the floorsheet files already on disk
"""
import argparse, datetime as dt, json, os, re, sys, time
from collections import defaultdict

try:
    from zoneinfo import ZoneInfo
    NPT = ZoneInfo('Asia/Kathmandu')
except Exception:                                   # Python < 3.9
    NPT = dt.timezone(dt.timedelta(hours=5, minutes=45))

FIELDS = ['sym', 'o', 'h', 'l', 'c', 'v', 't', 'vw', 'pc', 'tr', 'pct', 'hi52', 'lo52', 'a120', 'a180', 'ltp']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLOOR_KEEP_DAYS = int(os.environ.get('FLOOR_KEEP_DAYS', '400'))   # daily floorsheet files older than this are removed (holding/ keeps the history)

INDEX_CODES = [  # (regex on NEPSE's index name, code used by the dashboard)
    (r'^nepse', 'NEPSE'), (r'sensitive\s*float', 'SENFLOAT'), (r'^sensitive', 'SENSITIVE'), (r'^float', 'FLOAT'),
    (r'^bank', 'BANKING'), (r'development', 'DEVBANK'), (r'^finance', 'FINANCE'), (r'hotel', 'HOTELS'), (r'hydro', 'HYDROPOWER'),
    (r'investment', 'INVESTMENT'), (r'^life', 'LIFEINSU'), (r'manufactur', 'MANUFACTURE'), (r'micro', 'MICROFINANCE'),
    (r'mutual', 'MUTUAL'), (r'non\s*life', 'NONLIFEINSU'), (r'^others', 'OTHERS'), (r'trading', 'TRADING')]


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def num(v):
    if v is None or v == '':
        return None
    try:
        x = float(str(v).replace(',', ''))
        return int(x) if x.is_integer() and abs(x) < 1e15 else round(x, 4)
    except ValueError:
        return None


def pick(d, *keys):
    for k in keys:
        if k in d and d[k] not in (None, ''):
            x = num(d[k])
            if x is not None:
                return x
    return None


def price_row(d):
    sym = (d.get('symbol') or d.get('stockSymbol') or '').strip().upper()
    if not sym:
        return None
    c = pick(d, 'closePrice', 'lastTradedPrice', 'ltp', 'close')
    if not c:
        return None
    pc = pick(d, 'previousDayClosePrice', 'previousClose', 'previousClosePrice')
    o = pick(d, 'openPrice', 'open') or c
    h = pick(d, 'highPrice', 'high') or max(o, c)
    l = pick(d, 'lowPrice', 'low') or min(o, c)
    pct = pick(d, 'percentageChange', 'perChange')
    if pc and c:
        pct = round((c / pc - 1) * 100, 4)
    return [sym, o, h, l, c,
            pick(d, 'totalTradedQuantity', 'totalTradeQuantity', 'totalTradedQty', 'volume'),
            pick(d, 'totalTradedValue', 'totalTradeValue', 'turnover'),
            pick(d, 'averageTradedPrice', 'averagePrice', 'vwap'), pc,
            pick(d, 'totalTrades', 'noOfTransactions', 'totalTransactions'), pct,
            pick(d, 'fiftyTwoWeekHigh', 'high52Week'), pick(d, 'fiftyTwoWeekLow', 'low52Week'), None, None,
            pick(d, 'lastUpdatedPrice', 'lastTradedPrice', 'closePrice')]


def index_rows(items):
    out = {}
    for d in items or []:
        name = str(d.get('index') or d.get('indexName') or d.get('sindex') or '').strip().lower()
        code = next((c for rx, c in INDEX_CODES if re.search(rx, name)), None)
        c = pick(d, 'currentValue', 'close', 'closingIndex', 'indexValue')
        if not code or not c or code in out:
            continue
        pc = pick(d, 'previousClose', 'previousDayClose')
        out[code] = [code, pc or c, pick(d, 'high') or c, pick(d, 'low') or c, c, None, pick(d, 'turnover', 'totalTurnover'), None, pc, None,
                     pick(d, 'perChange', 'percentageChange'), pick(d, 'fiftyTwoWeekHigh'), pick(d, 'fiftyTwoWeekLow'), None, None, c]
    return list(out.values())


SECTOR_OF = {'Commercial Banks': 'BANKING', 'Development Banks': 'DEVBANK', 'Finance': 'FINANCE', 'Hotels And Tourism': 'HOTELS', 'Hydro Power': 'HYDROPOWER',
             'Investment': 'INVESTMENT', 'Life Insurance': 'LIFEINSU', 'Manufacturing And Processing': 'MANUFACTURE', 'Microfinance': 'MICROFINANCE',
             'Mutual Fund': 'MUTUAL', 'Non Life Insurance': 'NONLIFEINSU', 'Others': 'OTHERS', 'Tradings': 'TRADING'}
IDX_CODES = {c for _, c in INDEX_CODES}


def prev_close_map(date):
    """last stored close of every index before `date` (looks back up to 3 month files)"""
    out = {}; d0 = dt.date.fromisoformat(date)
    for k in range(3):
        y, m = d0.year, d0.month - k
        while m <= 0:
            y -= 1; m += 12
        days = jload(os.path.join(ROOT, 'data', 'market', f'{y:04d}-{m:02d}.json'), {}).get('days', {})
        for d in sorted(days, reverse=True):
            if d >= date:
                continue
            for r in days[d]:
                if r[0] in IDX_CODES and r[0] not in out and r[4]:
                    out[r[0]] = r[4]
        if len(out) >= 4:
            break
    return out


def fix_index_rows(date, stocks, idx, prev=None):
    """index rows: open = previous close, H/L at least O/C; volume/turnover/trades = sum of member stocks (NEPSE: all; sector indices: their sector).
    NEPSE history keeps turnover (Rs) in the volume column, so the NEPSE row does the same."""
    prev = prev if prev is not None else prev_close_map(date)
    sec = {k: v.get('sector') for k, v in jload(os.path.join(ROOT, 'data', 'market', 'companies.json'), {}).get('companies', {}).items()}
    agg = defaultdict(lambda: [0.0, 0.0, 0])
    for r in stocks:
        if r[0] in IDX_CODES:
            continue
        for code in ('NEPSE', SECTOR_OF.get(sec.get(r[0]))):
            if code:
                a_ = agg[code]; a_[0] += r[5] or 0; a_[1] += r[6] or 0; a_[2] += r[9] or 0
    for r in idx:
        c, pct = r[4], r[10]
        pc = prev.get(r[0]) or (round(c / (1 + pct / 100), 4) if c and isinstance(pct, (int, float)) and pct > -100 else None) or r[8]
        if pc:
            r[1] = pc; r[8] = pc
        r[2] = max(x for x in (r[2], r[1], c) if x); r[3] = min(x for x in (r[3], r[1], c) if x)
        if r[0] in agg and r[5] is None:
            v, t, n = agg[r[0]]
            r[5] = round(t, 2) if r[0] == 'NEPSE' else round(v); r[6] = r[6] or round(t, 2); r[9] = n or None
            if v:
                r[7] = round(t / v, 4) if r[0] != 'NEPSE' else None
    return idx


def repair_indices():
    """fix index rows already saved in data/market/*.json (run once with --repair-indices)"""
    d = os.path.join(ROOT, 'data', 'market'); files = sorted(f for f in os.listdir(d) if re.match(r'\d{4}-\d{2}\.json$', f)); n = 0; prev = {}
    for f in files:
        p = os.path.join(d, f); m = jload(p, {})
        for date in sorted(m.get('days', {})):
            rows = m['days'][date]; idx = [r for r in rows if r[0] in IDX_CODES]
            if idx:
                fix_index_rows(date, rows, idx, dict(prev)); n += len(idx)
            for r in idx:
                if r[4]:
                    prev[r[0]] = r[4]
        if m:
            jsave(p, m)
    log('repaired', n, 'index rows in', len(files), 'month files')


def client():
    from nepse_scraper import NepseScraper
    try:
        s = NepseScraper(verify_ssl=True); s.get_market_summary(); return s
    except Exception as e:                              # NEPSE often serves an incomplete certificate chain
        log('SSL verification failed, retrying without it:', type(e).__name__)
        import urllib3; urllib3.disable_warnings()
        return NepseScraper(verify_ssl=False)


def business_date(s, force):
    if force:
        return force
    for fn in ('get_market_summary_history',):
        try:
            h = getattr(s, fn)()
            if h:
                d = sorted(h, key=lambda x: x.get('businessDate', ''))[-1].get('businessDate')
                if d:
                    return d[:10]
        except Exception:
            pass
    return dt.datetime.now(NPT).date().isoformat()


def fetch_prices(s, date, live):
    rows, bdate = [], None
    try:
        raw = s.get_today_price(date)
        rows = [r for r in (price_row(x) for x in raw) if r]
        bdate = next((str(x.get('businessDate'))[:10] for x in raw if x.get('businessDate')), None)
        log('today-price:', len(rows), 'rows for', bdate or date or 'latest')
    except Exception as e:
        log('today-price failed:', e)
    if live and not date:
        try:
            lv = s.call_endpoint('stock_live_api')
            lv = lv.get('content', lv) if isinstance(lv, dict) else lv
            lrows = [r for r in (price_row(x) for x in lv or []) if r]
            if len(lrows) > len(rows) // 2:
                log('live market:', len(lrows), 'rows'); rows = lrows; bdate = dt.datetime.now(NPT).date().isoformat()
        except Exception as e:
            log('live market failed:', e)
    idx = []
    for fn in ('get_nepse_index', 'get_sector_indices'):
        try:
            idx += index_rows(getattr(s, fn)())
        except Exception as e:
            log(fn, 'failed:', e)
    seen = set(); idx = [r for r in idx if not (r[0] in seen or seen.add(r[0]))]
    log('indices:', len(idx))
    return rows, idx, bdate


def fetch_floorsheet(s, date):
    s.register_endpoint('floorsheet_api', '/api/nots/nepse-data/floorsheet', 'POST')
    agg, page, pages, n, ticks = {}, 0, 1, 0, []
    while page < pages and page < 600:
        j = s.call_endpoint('floorsheet_api', params={'page': page, 'size': 500, 'sort': 'contractId,desc', 'businessDate': date})
        fs = j.get('floorsheets', j) if isinstance(j, dict) else {}
        content = fs.get('content', []) if isinstance(fs, dict) else []
        pages = int(fs.get('totalPages', 1) or 1) if isinstance(fs, dict) else 1
        for t in content:
            sym = (t.get('stockSymbol') or t.get('symbol') or '').upper()
            b, sl = num(t.get('buyerMemberId')), num(t.get('sellerMemberId'))
            q, a = num(t.get('contractQuantity')) or 0, num(t.get('contractAmount')) or 0
            k = (sym, b, sl)
            if k not in agg:
                agg[k] = [num(t.get('contractId')), sym, b, sl, 0, 0, 0, 0]
            g = agg[k]; g[4] += q; g[6] += a; g[7] += 1; n += 1
            rate = num(t.get('contractRate')) or (round(a / q, 2) if q else None)
            if rate and q:
                tm = re.search(r'(\d{1,2}):(\d{2})', str(t.get('tradeTime') or t.get('tradedTime') or t.get('time') or ''))
                ticks.append((str(t.get('contractId') or ''), sym, rate, q, int(tm.group(1)) * 60 + int(tm.group(2)) if tm else None))
        page += 1
        if page % 20 == 0:
            log(f'floorsheet page {page}/{pages}')
        time.sleep(0.15)
    rows = []
    for g in agg.values():
        g[5] = round(g[6] / g[4], 2) if g[4] else None; g[6] = round(g[6], 2); rows.append(g)
    log('floorsheet:', n, 'trades ->', len(rows), 'stock/broker pairs')
    return rows, n, ticks


def footprint(ticks):
    """volume at price per stock; buy/sell split by the tick rule (uptick = buyer-initiated, downtick = seller-initiated,
    unchanged = same side as the previous trade). Returns {sym: [[rate, qty, buy_qty, sell_qty, trades], ...]}"""
    by = defaultdict(list)
    for c, sym, rate, q, *_ in ticks:
        by[sym].append((c.zfill(24), rate, q))
    out = {}
    for sym, tl in by.items():
        tl.sort(); lv = {}; prev, side = None, 0
        for _, rate, q in tl:
            if prev is not None and rate > prev:
                side = 1
            elif prev is not None and rate < prev:
                side = -1
            prev = rate
            x = lv.setdefault(rate, [rate, 0, 0, 0, 0]); x[1] += q; x[4] += 1
            if side > 0:
                x[2] += q
            elif side < 0:
                x[3] += q
        out[sym] = [lv[k] for k in sorted(lv)]
    return out


TPO_START, TPO_MIN, TPO_N = 11 * 60, 15, 16         # NEPSE session 11:00-15:00 in 15-minute periods A-P (the chart can merge them to 30 minutes)


def tpo(ticks):
    """market profile per stock: for each 30-minute period [low, high, volume]. Uses the trade time when NEPSE sends it;
    otherwise the contract order is split into 8 equal parts as a stand-in for time ('order')."""
    by = defaultdict(list)
    for c, sym, rate, q, *rest in ticks:
        by[sym].append((c.zfill(24), rate, q, rest[0] if rest else None))
    out = {}
    for sym, tl in by.items():
        tl.sort(); timed = all(x[3] is not None for x in tl); per = [None] * TPO_N; n = len(tl)
        for k, (_, rate, q, mins) in enumerate(tl):
            i = max(0, min(TPO_N - 1, (mins - TPO_START) // TPO_MIN)) if timed else min(TPO_N - 1, k * TPO_N // max(1, n))
            p = per[i]
            if p is None:
                per[i] = [rate, rate, q]
            else:
                p[0] = min(p[0], rate); p[1] = max(p[1], rate); p[2] += q
        out[sym] = {'src': 'time' if timed else 'order', 'p': per}
    return out


def save_footprint(date, ticks):
    if not ticks:
        return
    fp = footprint(ticks); d = os.path.join(ROOT, 'data', 'floorsheet', 'fp')
    jsave(os.path.join(d, date + '.json'), {'v': 3, 'date': date, 'method': 'tick rule', 'cols': ['rate', 'qty', 'buy', 'sell', 'trades'], 'syms': fp, 'tpo': tpo(ticks)})
    ip = os.path.join(d, 'index.json'); ix = sorted(set(jload(ip, [])) | {date}); jsave(ip, ix)
    log('footprint:', len(fp), 'stocks')


def update_holding(date, rows):
    """rows = aggregated floorsheet [contract, sym, buyer, seller, qty, rate, amount, trades]. One file per stock keeps,
    for every day and broker: [day index, bought qty, sold qty, bought amount, sold amount]."""
    per = defaultdict(lambda: defaultdict(lambda: [0, 0, 0.0, 0.0]))
    for r in rows:
        sym, b, sl, q, a = r[1], r[2], r[3], r[4] or 0, r[6] or 0
        if not sym:
            continue
        if b is not None:
            x = per[sym][str(b)]; x[0] += q; x[2] += a
        if sl is not None:
            x = per[sym][str(sl)]; x[1] += q; x[3] += a
    d = os.path.join(ROOT, 'data', 'floorsheet', 'holding')
    for sym, brk in per.items():
        p = os.path.join(d, re.sub(r'[^A-Z0-9_.-]', '_', sym.upper()) + '.json')
        h = jload(p, {'v': 1, 'sym': sym, 'cols': ['day', 'buy_qty', 'sell_qty', 'buy_amt', 'sell_amt'], 'dates': [], 'b': {}})
        if date in h['dates']:                         # replace that day
            di = h['dates'].index(date)
            for k in list(h['b']):
                h['b'][k] = [e for e in h['b'][k] if e[0] != di]
        else:
            h['dates'].append(date); order = sorted(range(len(h['dates'])), key=lambda i: h['dates'][i])
            if order != list(range(len(h['dates']))):  # keep dates sorted; remap day indexes
                remap = {old: new for new, old in enumerate(order)}; h['dates'] = [h['dates'][i] for i in order]
                for k in h['b']:
                    h['b'][k] = [[remap[e[0]]] + e[1:] for e in h['b'][k]]
            di = h['dates'].index(date)
        for k, (bq, sq, ba, sa) in brk.items():
            h['b'].setdefault(k, []).append([di, bq, sq, round(ba, 2), round(sa, 2)])
            h['b'][k].sort(key=lambda e: e[0])
        jsave(p, h)
    ix = os.path.join(d, 'index.json'); m = jload(ix, {}); m.update({s_: date if m.get(s_, '') < date else m[s_] for s_ in per}); jsave(ix, m)


def rebuild_holding():
    d = os.path.join(ROOT, 'data', 'floorsheet'); hd = os.path.join(d, 'holding')
    if os.path.isdir(hd):
        for f in os.listdir(hd):
            os.remove(os.path.join(hd, f))
    days = sorted(f[:-5] for f in os.listdir(d) if re.match(r'^\d{4}-\d{2}-\d{2}\.json$', f)) if os.path.isdir(d) else []
    for day in days:
        j = jload(os.path.join(d, day + '.json'), {}); update_holding(day, j.get('rows') or [])
    log('holding rebuilt from', len(days), 'floorsheet days')


def jload(p, default):
    try:
        with open(p, 'r', encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return default


def jsave(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, p)


def save_prices(store, date, rows):
    if store == 'local':                          # data/market.json used by server.py
        p = os.path.join(ROOT, 'data', 'market.json'); m = jload(p, {'v': 1, 'fields': FIELDS, 'days': {}})
        m.setdefault('days', {})[date] = rows; m['fields'] = FIELDS; jsave(p, m); return p
    month = date[:7]; p = os.path.join(ROOT, 'data', 'market', month + '.json')
    m = jload(p, {'v': 1, 'fields': FIELDS, 'days': {}}); m.setdefault('days', {})[date] = rows
    m['days'] = dict(sorted(m['days'].items())); m['fields'] = FIELDS; jsave(p, m)
    ip = os.path.join(ROOT, 'data', 'market', 'index.json'); ix = jload(ip, {'v': 1, 'fields': FIELDS, 'months': []})
    ix['months'] = sorted(set(ix.get('months', [])) | {month}); ix['fields'] = FIELDS
    ix['updated'] = dt.datetime.now(NPT).isoformat(timespec='seconds'); ix['source'] = 'nepalstock.com (automatic)'; jsave(ip, ix)
    return p


def save_floorsheet(date, rows, trades):
    d = os.path.join(ROOT, 'data', 'floorsheet'); jsave(os.path.join(d, date + '.json'), {'v': 1, 'date': date, 'agg': True, 'rows': rows})
    ip = os.path.join(d, 'index.json'); ix = [x for x in jload(ip, []) if x.get('date') != date]
    syms = defaultdict(float)
    for r in rows:
        syms[r[1]] += r[6] or 0
    ix.append({'id': 'auto-' + date, 'date': date, 'symbols': sorted(syms, key=lambda k: -syms[k]), 'nsym': len(syms), 'trades': trades,
               'qty': sum(r[4] or 0 for r in rows), 'amount': round(sum(r[6] or 0 for r in rows), 2), 'file': {'url': f'data/floorsheet/{date}.json', 'name': date + '.json'},
               'source': 'nepalstock.com (automatic)', 'auto': True})
    cut = (dt.date.fromisoformat(date) - dt.timedelta(days=FLOOR_KEEP_DAYS)).isoformat()
    for x in [x for x in ix if x['date'] < cut]:
        try:
            os.remove(os.path.join(d, x['date'] + '.json'))
        except OSError:
            pass
    jsave(ip, sorted([x for x in ix if x['date'] >= cut], key=lambda x: x['date']))


def save_brokers(s):
    try:
        res = s.get_brokers()
        items = res.get('content', res) if isinstance(res, dict) else res
        m = {str(num(x.get('memberCode'))): (x.get('memberName') or '').strip() for x in items or [] if num(x.get('memberCode'))}
        if m:
            jsave(os.path.join(ROOT, 'data', 'floorsheet', 'brokers.json'), m); log('brokers:', len(m))
    except Exception as e:
        log('brokers failed:', e)


def save_companies(s):
    try:
        items = s.get_all_securities()
        m = {}
        for x in items or []:
            sym = (x.get('symbol') or '').upper()
            if sym:
                m[sym] = {'name': x.get('companyName') or x.get('securityName'), 'sector': x.get('sectorName'), 'type': x.get('instrumentType'), 'status': x.get('status')}
        if m:
            jsave(os.path.join(ROOT, 'data', 'market', 'companies.json'), {'updated': dt.date.today().isoformat(), 'companies': m}); log('companies:', len(m))
    except Exception as e:
        log('companies failed:', e)


def stored_days(store):
    if store == 'local':
        return set(jload(os.path.join(ROOT, 'data', 'market.json'), {}).get('days', {}))
    out = set(); d = os.path.join(ROOT, 'data', 'market')
    for f in os.listdir(d) if os.path.isdir(d) else []:
        if re.match(r'^\d{4}-\d{2}\.json$', f):
            out |= set(jload(os.path.join(d, f), {}).get('days', {}))
    return out


NEPSE_INDEX_IDS = {'BANKING': 51, 'HOTELS': 52, 'OTHERS': 53, 'HYDROPOWER': 54, 'DEVBANK': 55, 'MANUFACTURE': 56, 'SENSITIVE': 57, 'NEPSE': 58, 'NONLIFEINSU': 59,
                   'FINANCE': 60, 'TRADING': 61, 'FLOAT': 62, 'SENFLOAT': 63, 'MICROFINANCE': 64, 'LIFEINSU': 65, 'MUTUAL': 66, 'INVESTMENT': 67}


def merge_index_rows(store, date, rows):
    """add / replace index rows of one day without touching the stock rows"""
    if store == 'local':
        p = os.path.join(ROOT, 'data', 'market.json'); m = jload(p, {'v': 1, 'fields': FIELDS, 'days': {}})
    else:
        p = os.path.join(ROOT, 'data', 'market', date[:7] + '.json'); m = jload(p, {'v': 1, 'fields': FIELDS, 'days': {}})
    day = [x for x in m.setdefault('days', {}).get(date, []) if x[0] not in {r[0] for r in rows}] + rows
    m['days'][date] = day; m['days'] = dict(sorted(m['days'].items())); m['fields'] = FIELDS; jsave(p, m)


def backfill_indices(s, store, since):
    """daily history of NEPSE and every sector index (needed by the RRG and the screener). Best effort: NEPSE's index
    history endpoint is not documented, so a failure only logs a line."""
    per_day = defaultdict(list); ok = 0
    for code, iid in NEPSE_INDEX_IDS.items():
        got = 0
        for path in (f'/api/nots/index/history/{iid}', f'/api/nots/graph/index/{iid}'):
            try:
                name = f'idx_hist_{iid}_{abs(hash(path)) % 1000}'
                s.register_endpoint(name, path, 'GET')
                for page in range(0, 6):
                    j = s.call_endpoint(name, params={'page': page, 'size': 500, 'startDate': since}) if 'history' in path else s.call_endpoint(name)
                    items = j.get('content', j) if isinstance(j, dict) else j
                    if not isinstance(items, list) or not items:
                        break
                    for d in items:
                        if isinstance(d, dict):
                            day = str(d.get('businessDate') or d.get('date') or '')[:10]
                            c = pick(d, 'closingIndex', 'currentValue', 'close', 'indexValue', 'closeIndex')
                        elif isinstance(d, list) and len(d) >= 2:             # [epoch, value]
                            try:
                                day = dt.datetime.fromtimestamp(float(d[0]) / (1000 if float(d[0]) > 1e11 else 1), NPT).date().isoformat(); c = num(d[1])
                            except Exception:
                                continue
                        else:
                            continue
                        if not re.match(r'^\d{4}-\d{2}-\d{2}$', day) or not c or day < since:
                            continue
                        o = pick(d, 'openIndex', 'open') if isinstance(d, dict) else None
                        h = pick(d, 'highIndex', 'high') if isinstance(d, dict) else None
                        l = pick(d, 'lowIndex', 'low') if isinstance(d, dict) else None
                        per_day[day].append([code, o or c, h or c, l or c, c, None, pick(d, 'turnover', 'totalTurnover') if isinstance(d, dict) else None, None, None, None, None, None, None, None, None, c]); got += 1
                    if 'history' not in path or len(items) < 500:
                        break
                if got:
                    break
            except Exception as e:
                log(f'index history {code}: {type(e).__name__} {str(e)[:80]}')
        ok += bool(got)
    for day, rows in sorted(per_day.items()):
        seen = {}
        for r_ in rows:
            seen[r_[0]] = r_
        merge_index_rows(store, day, list(seen.values()))
    log(f'index history: {ok} of {len(NEPSE_INDEX_IDS)} indices, {len(per_day)} days')


def backfill(s, store, last_date, n_days, want_floor_hist=True):
    """Load missing past trading days. NEPSE trades Sunday-Thursday; other days are skipped without a request."""
    have = stored_days(store); fdir = os.path.join(ROOT, 'data', 'floorsheet')
    end = dt.date.fromisoformat(last_date); done = 0; floor_ok = want_floor_hist
    for k in range(1, n_days + 1):
        day = end - dt.timedelta(days=k)
        if day.weekday() in (4, 5):                    # Friday, Saturday
            continue
        ds_ = day.isoformat()
        if ds_ not in have:
            try:
                raw = s.get_today_price(ds_)
                rows = [r for r in (price_row(x) for x in raw or []) if r]
                bd = next((str(x.get('businessDate'))[:10] for x in raw or [] if x.get('businessDate')), ds_)
                if rows and bd == ds_:
                    save_prices(store, ds_, rows); have.add(ds_); done += 1; log('backfill', ds_, len(rows), 'stocks')
            except Exception as e:
                log('backfill', ds_, 'failed:', e)
            time.sleep(0.4)
        if floor_ok and ds_ in have and not os.path.exists(os.path.join(fdir, ds_ + '.json')):
            try:
                frows, n, ticks = fetch_floorsheet(s, ds_)
                ok = frows and all(str(r[0] or '').startswith(ds_.replace('-', '')) for r in frows[:20] if r[0])
                if ok:
                    save_floorsheet(ds_, frows, n); save_footprint(ds_, ticks); update_holding(ds_, frows)
                else:
                    log('NEPSE does not serve past floorsheets; history builds up from the daily runs'); floor_ok = False
            except Exception as e:
                log('floorsheet backfill stopped:', e); floor_ok = False
    log('backfill done:', done, 'days added')
    try:
        backfill_indices(s, store, (end - dt.timedelta(days=n_days)).isoformat())
    except Exception as e:
        log('index history failed:', e)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--store', choices=['site', 'local'], default='site')
    ap.add_argument('--date'); ap.add_argument('--root')
    ap.add_argument('--floorsheet', dest='floor', action='store_true', default=None)
    ap.add_argument('--no-floorsheet', dest='floor', action='store_false')
    ap.add_argument('--companies', action='store_true')
    ap.add_argument('--backfill', type=int, default=0, help='also load the past N calendar days that are missing')
    ap.add_argument('--rebuild-holding', action='store_true')
    ap.add_argument('--repair-indices', action='store_true', help='fix open/volume of index rows already saved')
    a = ap.parse_args()
    global ROOT
    if a.root:
        ROOT = os.path.abspath(a.root)
    if a.repair_indices:
        repair_indices()
        if not a.backfill:
            return 0
    if a.rebuild_holding:
        rebuild_holding()
        if not a.backfill:
            return 0
    now = dt.datetime.now(NPT)
    s = client()
    try:
        is_open = s.is_market_open()
    except Exception:
        is_open = False
    rows, idx, bdate = fetch_prices(s, a.date, live=is_open)
    date = a.date or bdate or business_date(s, None)
    log(f'NPT {now:%Y-%m-%d %H:%M}, market {"OPEN" if is_open else "closed"}, business date {date}')
    if not rows:
        log('No price rows returned (holiday, or NEPSE unreachable from this network). Nothing written for today.')
        if a.backfill and not a.date:
            try:
                backfill(s, a.store, now.date().isoformat(), a.backfill, want_floor_hist=False)
            except Exception as e:
                log('backfill failed:', e)
        return 0 if not a.date else 1
    idx = fix_index_rows(date, rows, idx)
    p = save_prices(a.store, date, rows + idx)
    log('saved', len(rows), 'stocks +', len(idx), 'indices ->', os.path.relpath(p, ROOT))
    # floorsheet: after the close (last hourly run), or when asked
    want_floor = a.floor if a.floor is not None else (not is_open and now.hour >= 15)
    if want_floor:
        try:
            frows, n, ticks = fetch_floorsheet(s, date)
            if frows:
                save_floorsheet(date, frows, n); save_footprint(date, ticks); update_holding(date, frows)
        except Exception as e:
            log('floorsheet failed:', e)
        save_brokers(s)
    if a.backfill:
        backfill(s, a.store, date, a.backfill, want_floor_hist=a.floor is True)
    if a.companies or now.hour >= 15 or not os.path.exists(os.path.join(ROOT, 'data', 'market', 'companies.json')):
        save_companies(s)
    return 0


if __name__ == '__main__':
    sys.exit(main())
