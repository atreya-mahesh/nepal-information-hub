#!/usr/bin/env python3
"""Nepal Information Hub - company financials kept in Google Sheets (one spreadsheet per sector).

Format of each sector workbook (made by:  python scrapers/fin_sheets.py --templates)
  README     how to fill it
  Companies  one row per company: Symbol, Company, Sector, Website, and sector details
             (hydropower: river basin, main river, installed MW, under-construction MW, licence expiry;
              life insurance: embedded value, value of in-force, new-business value, solvency)
  Items      the line-item codes the website understands (do not rename codes)
  Projects   hydropower only: one row per project (MW, river, basin, district, latitude, longitude, status, COD,
             licence end, design energy, dry-season share, cost, ownership)
  <SYMBOL>   one tab per company: column A = code, B = line item, C = unit, then one column per period:
             "2081/82" = annual (audited) year, "2082/83 Q1" = quarter (figures to date, as in the quarterly report)

Amounts are in rupees (not thousands): if a report is in Rs '000, multiply when you type, or put
"Rs '000" or "Rs million" in cell B1 of the company tab and the website converts it.

Run
  python scrapers/fin_sheets.py --templates          make one .xlsx per sector in data/market/templates/
  python scrapers/fin_sheets.py --read               read every linked Google Sheet into review (Admin > Financials)
"""
import argparse, datetime as dt, io, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MKT = os.path.join(ROOT, 'data', 'market')
TPL = os.path.join(MKT, 'templates')
STG = os.path.join(MKT, 'sheets')

SECTORS = [  # key, NEPSE sector name, family
    ('commercial-banks', 'Commercial Banks', 'bank'), ('development-banks', 'Development Banks', 'bank'), ('finance', 'Finance', 'bank'),
    ('microfinance', 'Microfinance', 'mfi'), ('life-insurance', 'Life Insurance', 'life'), ('non-life-insurance', 'Non Life Insurance', 'nonlife'),
    ('hydropower', 'Hydro Power', 'hydro'), ('manufacturing', 'Manufacturing And Processing', 'corp'), ('hotels', 'Hotels And Tourism', 'hotel'),
    ('trading', 'Trading', 'corp'), ('investment', 'Investment', 'corp'), ('others', 'Others', 'corp')]
BASINS = ['Koshi', 'Gandaki', 'Karnali', 'Mahakali', 'Bagmati', 'Kankai', 'Kamala', 'West Rapti', 'Babai', 'Mechi', 'Other']

# code, label, statement, unit
_SOFP_BANK = [('cash', 'Cash and cash equivalents', 'sofp', 'Rs'), ('nrb_bal', 'Balance with Nepal Rastra Bank', 'sofp', 'Rs'), ('placements', 'Placements / due from banks', 'sofp', 'Rs'),
              ('investments', 'Investment securities', 'sofp', 'Rs'), ('loans', 'Loans and advances to customers', 'sofp', 'Rs'), ('ppe', 'Property and equipment', 'sofp', 'Rs'),
              ('total_assets', 'Total assets', 'sofp', 'Rs'), ('deposits', 'Deposits from customers', 'sofp', 'Rs'), ('bank_deposits', 'Due to banks and financial institutions', 'sofp', 'Rs'),
              ('borrowings', 'Borrowings', 'sofp', 'Rs'), ('debt_securities', 'Debt securities issued', 'sofp', 'Rs'), ('total_liabilities', 'Total liabilities', 'sofp', 'Rs'),
              ('share_capital', 'Share capital', 'sofp', 'Rs'), ('retained_earnings', 'Retained earnings', 'sofp', 'Rs'), ('total_equity', 'Total equity', 'sofp', 'Rs')]
_SOPL_BANK = [('interest_income', 'Interest income', 'sopl', 'Rs'), ('interest_expense', 'Interest expense', 'sopl', 'Rs'), ('nii', 'Net interest income', 'sopl', 'Rs'),
              ('fee_income', 'Fee and commission income', 'sopl', 'Rs'), ('op_income', 'Total operating income', 'sopl', 'Rs'), ('impairment', 'Impairment charge / (reversal)', 'sopl', 'Rs'),
              ('personnel', 'Personnel expenses', 'sopl', 'Rs'), ('other_opex', 'Other operating expenses', 'sopl', 'Rs'), ('pbt', 'Profit before tax', 'sopl', 'Rs'),
              ('tax', 'Income tax expense', 'sopl', 'Rs'), ('net_profit', 'Profit for the period', 'sopl', 'Rs'), ('eps', 'Basic EPS (annualised for quarters)', 'sopl', 'Rs/share')]
_SOFP_CORP = [('cash', 'Cash and cash equivalents', 'sofp', 'Rs'), ('receivables', 'Trade and other receivables', 'sofp', 'Rs'), ('inventories', 'Inventories', 'sofp', 'Rs'),
              ('current_assets', 'Total current assets', 'sofp', 'Rs'), ('investments', 'Investments', 'sofp', 'Rs'), ('ppe', 'Property, plant and equipment', 'sofp', 'Rs'),
              ('total_assets', 'Total assets', 'sofp', 'Rs'), ('payables', 'Trade and other payables', 'sofp', 'Rs'), ('current_liabilities', 'Total current liabilities', 'sofp', 'Rs'),
              ('borrowings', 'Borrowings (loans)', 'sofp', 'Rs'), ('total_liabilities', 'Total liabilities', 'sofp', 'Rs'), ('share_capital', 'Share capital', 'sofp', 'Rs'),
              ('retained_earnings', 'Retained earnings', 'sofp', 'Rs'), ('total_equity', 'Total equity', 'sofp', 'Rs')]
_SOPL_CORP = [('revenue', 'Revenue / sales', 'sopl', 'Rs'), ('cogs', 'Cost of sales', 'sopl', 'Rs'), ('gross_profit', 'Gross profit', 'sopl', 'Rs'),
              ('personnel', 'Staff expenses', 'sopl', 'Rs'), ('other_opex', 'Other operating expenses', 'sopl', 'Rs'), ('depreciation', 'Depreciation and amortisation', 'sopl', 'Rs'),
              ('ebit', 'Operating profit (EBIT)', 'sopl', 'Rs'), ('finance_cost', 'Finance costs', 'sopl', 'Rs'), ('pbt', 'Profit before tax', 'sopl', 'Rs'),
              ('tax', 'Income tax expense', 'sopl', 'Rs'), ('net_profit', 'Profit for the period', 'sopl', 'Rs'), ('eps', 'Basic EPS (annualised for quarters)', 'sopl', 'Rs/share')]
_SOFP_INS = [('cash', 'Cash and cash equivalents', 'sofp', 'Rs'), ('investments', 'Investments', 'sofp', 'Rs'), ('loans', 'Loans (policy loans etc.)', 'sofp', 'Rs'),
             ('reinsurance_assets', 'Reinsurance assets', 'sofp', 'Rs'), ('ppe', 'Property and equipment', 'sofp', 'Rs'), ('total_assets', 'Total assets', 'sofp', 'Rs'),
             ('ins_reserves', 'Insurance contract liabilities / technical reserves', 'sofp', 'Rs'), ('total_liabilities', 'Total liabilities', 'sofp', 'Rs'),
             ('share_capital', 'Share capital', 'sofp', 'Rs'), ('retained_earnings', 'Retained earnings', 'sofp', 'Rs'), ('total_equity', 'Total equity', 'sofp', 'Rs')]
_SOPL_INS = [('gross_premium', 'Gross written premium', 'sopl', 'Rs'), ('net_premium', 'Net earned premium', 'sopl', 'Rs'), ('claims', 'Net claims paid / incurred', 'sopl', 'Rs'),
             ('commission', 'Commission expense (net)', 'sopl', 'Rs'), ('reserve_change', 'Change in insurance contract liabilities', 'sopl', 'Rs'), ('inv_income', 'Investment income', 'sopl', 'Rs'),
             ('personnel', 'Staff expenses', 'sopl', 'Rs'), ('other_opex', 'Other operating / management expenses', 'sopl', 'Rs'), ('pbt', 'Profit before tax', 'sopl', 'Rs'),
             ('tax', 'Income tax expense', 'sopl', 'Rs'), ('net_profit', 'Profit for the period', 'sopl', 'Rs'), ('eps', 'Basic EPS (annualised for quarters)', 'sopl', 'Rs/share')]
_SOCF = [('cfo', 'Net cash from operating activities', 'socf', 'Rs'), ('capex', 'Purchase of property, plant and equipment', 'socf', 'Rs'), ('cfi', 'Net cash from investing activities', 'socf', 'Rs'),
         ('cff', 'Net cash from financing activities', 'socf', 'Rs'), ('dividends_paid', 'Dividends paid', 'socf', 'Rs')]
_SOCIE = [('equity_open', 'Equity at the start of the period', 'socie', 'Rs'), ('oci', 'Other comprehensive income', 'socie', 'Rs'), ('bonus_issue', 'Bonus shares issued', 'socie', 'Rs'),
          ('right_issue', 'Right / new shares issued', 'socie', 'Rs'), ('equity_close', 'Equity at the end of the period', 'socie', 'Rs')]
_PER = [('shares', 'Number of shares', 'per', 'shares'), ('bvps', 'Book value (net worth) per share', 'per', 'Rs/share'), ('cash_div', 'Cash dividend declared', 'per', '% of face value'), ('bonus_div', 'Bonus shares declared', 'per', '%')]
_KPI = {'bank': [('npl', 'Non-performing loans', 'kpi', '%'), ('car', 'Capital adequacy ratio', 'kpi', '%'), ('cd_ratio', 'Credit to deposit (CD) ratio', 'kpi', '%'), ('cost_of_fund', 'Cost of funds', 'kpi', '%'),
                 ('base_rate', 'Base rate', 'kpi', '%'), ('spread', 'Interest spread', 'kpi', '%'), ('branches', 'Number of branches', 'kpi', 'count')],
        'mfi': [('npl', 'Non-performing loans', 'kpi', '%'), ('car', 'Capital adequacy ratio', 'kpi', '%'), ('borrowers', 'Number of borrowers', 'kpi', 'count'), ('branches', 'Number of branches', 'kpi', 'count')],
        'life': [('solvency', 'Solvency ratio', 'kpi', 'times'), ('policies', 'Policies in force', 'kpi', 'count'), ('ev', 'Embedded value (actuarial)', 'kpi', 'Rs'), ('vif', 'Value of in-force business', 'kpi', 'Rs'), ('nbv', 'Value of new business (one year)', 'kpi', 'Rs')],
        'nonlife': [('solvency', 'Solvency ratio', 'kpi', 'times'), ('policies', 'Policies issued', 'kpi', 'count')],
        'hydro': [('capacity_mw', 'Installed capacity in operation', 'kpi', 'MW'), ('uc_mw', 'Capacity under construction', 'kpi', 'MW'), ('generation_gwh', 'Energy sold', 'kpi', 'GWh'), ('avg_tariff', 'Average tariff realised', 'kpi', 'Rs/kWh')],
        'hotel': [('rooms', 'Rooms', 'kpi', 'count'), ('occupancy', 'Occupancy', 'kpi', '%'), ('arr', 'Average room rate', 'kpi', 'Rs')], 'corp': []}


def items_for(family):
    if family in ('bank', 'mfi'):
        base = _SOFP_BANK + _SOPL_BANK
    elif family in ('life', 'nonlife'):
        base = _SOFP_INS + _SOPL_INS
    else:
        base = _SOFP_CORP + _SOPL_CORP
    return base + _SOCF + _SOCIE + _PER + _KPI.get(family, [])


COMPANY_COLS = {'hydro': ['River basin', 'Main river', 'Installed MW', 'Under-construction MW', 'Licence expiry (year AD)', 'District'],
                'life': ['Embedded value (Rs)', 'Value of in-force (Rs)', 'New-business value (Rs)', 'Actuarial report year'], 'bank': ['Class (A/B/C)'], 'mfi': [], 'nonlife': [], 'hotel': ['Star rating', 'Location'], 'corp': ['Main products']}
PROJECT_COLS = ['Symbol', 'Project', 'MW', 'River', 'River basin', 'District', 'Latitude', 'Longitude', 'Status', 'COD year (AD)', 'Licence end year (AD)', 'Design energy GWh', 'Dry-season energy %', 'Project cost Rs mn', 'Ownership %']


def _jload(p, d=None):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return d


def _jsave(p, o):
    os.makedirs(os.path.dirname(p), exist_ok=True); t = p + '.tmp'
    with open(t, 'w', encoding='utf-8') as f:
        json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(t, p)


def _companies():
    for d in ('company', 'company_new'):
        ix = _jload(os.path.join(MKT, d, 'index.json'), {}) or {}
        if ix.get('companies'):
            return d, ix['companies']
    return None, []


def period_label(r):
    return r['fy'] if r.get('type') == 'annual' else f"{r['fy']} Q{r.get('q') or ''}"


def make_templates(out_dir=TPL):
    """one workbook per sector, company tabs pre-filled with NEPSE's reported figures"""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation
    os.makedirs(out_dir, exist_ok=True)
    src, comps = _companies(); made = []
    H = PatternFill('solid', fgColor='1F3A5F'); HF = Font(bold=True, color='FFFFFF'); SEC = PatternFill('solid', fgColor='E8EEF5'); B = Font(bold=True)
    for key, name, fam in SECTORS:
        _n = lambda x: (x or '').strip().lower().rstrip('s')
        cos = [c for c in comps if _n(c.get('sector')) == _n(name)]
        wb = Workbook(); ws = wb.active; ws.title = 'README'
        for i, line in enumerate([f'Nepal Information Hub · {name} · company financials', '',
                                  'One tab per company (tab name = NEPSE symbol). Add a tab by copying an existing one and renaming it to the symbol.',
                                  'Column A holds the codes the website reads: do not change them. Type values in the period columns.',
                                  'Period headers: "2081/82" for an audited annual year; "2082/83 Q1" .. "Q4" for quarterly reports (figures to date).',
                                  'Amounts in rupees. If you type Rs \'000 or Rs million, write that unit in cell B1 of the company tab.',
                                  'Percentages as numbers (13.5 means 13.5%). Leave a cell empty when the report does not give it.',
                                  'Automatic fill: Extensions > Apps Script (see the admin page); its settings and key stay private in the script. Companies tab: one row per company. ' + ('Projects tab: one row per hydropower project (feeds the project-finance model and the river map).' if fam == 'hydro' else ''),
                                  'EPS and book value per share are pre-filled from NEPSE where it has them: check them against the report.',
                                  '', f'Made {dt.date.today().isoformat()} from {len(cos)} listed companies.'], 1):
            ws.cell(i, 1, line).font = Font(bold=(i == 1), size=13 if i == 1 else 11)
        ws.column_dimensions['A'].width = 120
        wc = wb.create_sheet('Companies'); cols = ['Symbol', 'Company', 'Sector', 'Website'] + COMPANY_COLS.get(fam, [])
        for j, c in enumerate(cols, 1):
            x = wc.cell(1, j, c); x.fill = H; x.font = HF
        for i, c in enumerate(cos, 2):
            co = _jload(os.path.join(MKT, src, f"{c['symbol']}.json"), {}) or {}
            for j, v in enumerate([c['symbol'], c.get('name'), name, co.get('website')], 1):
                wc.cell(i, j, v)
        for j, c in enumerate(cols, 1):
            wc.column_dimensions[wc.cell(1, j).column_letter].width = max(12, len(c) + 4)
        wc.freeze_panes = 'B2'
        if fam == 'hydro':
            dv = DataValidation(type='list', formula1='"' + ','.join(BASINS) + '"', allow_blank=True); wc.add_data_validation(dv); dv.add(f'E2:E{max(3, len(cos) + 50)}')
            wp = wb.create_sheet('Projects')
            for j, c in enumerate(PROJECT_COLS, 1):
                x = wp.cell(1, j, c); x.fill = H; x.font = HF; wp.column_dimensions[x.column_letter].width = max(11, len(c) + 3)
            dv2 = DataValidation(type='list', formula1='"' + ','.join(BASINS) + '"', allow_blank=True); wp.add_data_validation(dv2); dv2.add('E2:E2000')
            dv3 = DataValidation(type='list', formula1='"Operating,Under construction,Planned"', allow_blank=True); wp.add_data_validation(dv3); dv3.add('I2:I2000')
            wp.freeze_panes = 'C2'
        wi = wb.create_sheet('Items')
        for j, c in enumerate(['Code', 'Line item', 'Statement', 'Unit'], 1):
            x = wi.cell(1, j, c); x.fill = H; x.font = HF
        its = items_for(fam)
        for i, it in enumerate(its, 2):
            for j, v in enumerate(it, 1):
                wi.cell(i, j, v)
        wi.column_dimensions['A'].width = 18; wi.column_dimensions['B'].width = 52
        st_name = {'sofp': 'Statement of financial position (SOFP)', 'sopl': 'Statement of profit or loss (SOPL)', 'socf': 'Statement of cash flows (SOCF)', 'socie': 'Statement of changes in equity (SOCIE)', 'per': 'Per share and dividend', 'kpi': 'Industry figures'}
        for c in cos or [{'symbol': 'SYMBOL', 'name': 'Company name'}]:
            co = _jload(os.path.join(MKT, src, f"{c['symbol']}.json"), {}) or {} if src else {}
            reps = co.get('reports') or []
            per = []
            for r in sorted(reps, key=lambda r: (r.get('fy') or '', r.get('type') == 'annual', r.get('q') or 0)):
                lab = period_label(r)
                if lab not in per:
                    per.append(lab)
            per = per[-12:] or ['2081/82', '2082/83 Q1']
            t = wb.create_sheet(c['symbol'][:31]); t['A1'] = c['symbol']; t['A1'].font = Font(bold=True, size=13); t['B1'] = 'Rs'; t['C1'] = c.get('name') or ''
            for j, h in enumerate(['Code', 'Line item', 'Unit'] + per, 1):
                x = t.cell(3, j, h); x.fill = H; x.font = HF; x.alignment = Alignment(horizontal='center')
            row = 4; last = None; by = {period_label(r): r for r in reps}
            for code, label, stt, unit in its:
                if stt != last:
                    t.cell(row, 1, st_name[stt]).font = B
                    for j in range(1, 4 + len(per)):
                        t.cell(row, j).fill = SEC
                    row += 1; last = stt
                t.cell(row, 1, code); t.cell(row, 2, label); t.cell(row, 3, unit)
                for j, p in enumerate(per, 4):
                    r = by.get(p) or {}
                    v = {'eps': r.get('eps'), 'bvps': r.get('nwps')}.get(code)   # per-share figures only: rupee amounts depend on the unit you choose
                    if v is not None:
                        t.cell(row, j, v)
                    t.cell(row, j).number_format = '#,##0.00' if unit in ('Rs/share', '%', 'times', 'Rs/kWh') else '#,##0'
                row += 1
            t.column_dimensions['A'].width = 18; t.column_dimensions['B'].width = 46; t.column_dimensions['C'].width = 12
            for j in range(4, 4 + len(per)):
                t.column_dimensions[t.cell(3, j).column_letter].width = 16
            t.freeze_panes = 'D4'
        fn = os.path.join(out_dir, f'NIH-financials-{key}.xlsx'); wb.save(fn); made.append({'sector': name, 'key': key, 'file': f'data/market/templates/NIH-financials-{key}.xlsx', 'companies': len(cos)})
    gs = os.path.join(ROOT, 'sheets', 'NIH-sheets.gs')
    if os.path.exists(gs):
        import shutil
        shutil.copy2(gs, os.path.join(out_dir, 'NIH-sheets.gs'))
    _jsave(os.path.join(out_dir, 'index.json'), {'made': dt.datetime.now().isoformat(timespec='minutes'), 'templates': made})
    return made


def _num(v):
    if v is None or v == '':
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(',', '')
    neg = s.startswith('(') and s.endswith(')')
    s = s.strip('()').replace('%', '').strip()
    try:
        f = float(s)
        return -f if neg else f
    except ValueError:
        return None


PER_RX = re.compile(r'^\s*(\d{4})\s*[/-]\s*(\d{2,4})\s*(?:(?:Q|quarter\s*)([1-4]))?\s*$', re.I)


def parse_workbook(data):
    """xlsx bytes -> {companies: {SYM: {name, unit, periods: {label: {code: value}}}}, info: {SYM: {...}}, projects: [...], problems: [...]}"""
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    out = {'companies': {}, 'info': {}, 'projects': [], 'problems': []}
    for ws in wb.worksheets:
        name = ws.title.strip(); rows = list(ws.iter_rows(values_only=True))
        if not rows:
            continue
        if name.lower() == 'companies':
            head = [str(h or '').strip() for h in rows[0]]
            for r in rows[1:]:
                if not r or not r[0]:
                    continue
                d = {head[i]: r[i] for i in range(min(len(head), len(r))) if head[i] and r[i] not in (None, '')}
                out['info'][str(r[0]).strip().upper()] = d
        elif name.lower() == 'projects':
            head = [str(h or '').strip() for h in rows[0]]
            for r in rows[1:]:
                if not r or not r[0]:
                    continue
                d = {head[i]: r[i] for i in range(min(len(head), len(r))) if head[i]}
                d['Symbol'] = str(d.get('Symbol') or '').strip().upper(); out['projects'].append(d)
        elif name.lower() == 'updates':      # log written by the sheet's script: the last line is its status
            head = [str(h or '').strip() for h in rows[0]]; last = rows[-1] if len(rows) > 1 else None
            if last:
                out['auto'] = {head[i]: (last[i].isoformat(timespec='minutes') if hasattr(last[i], 'isoformat') else last[i]) for i in range(min(len(head), len(last))) if head[i]}
                out['auto']['runs'] = len(rows) - 1
        elif name.lower() == 'settings':
            out['settings_tab'] = True       # an old Settings tab is still in the sheet (it may hold the key): remove it
            out['problems'].append('A Settings tab is still in the sheet: in the sheet choose NIH › Remove Settings tab and lock Updates.')
        elif name.lower() in ('readme', 'items'):
            continue
        else:
            sym = re.sub(r'[^\w.&-]', '', name).upper()
            unit_cell = str((rows[0][1] if len(rows[0]) > 1 else '') or '').lower()
            mult = 1000 if "000" in unit_cell else 1e6 if 'million' in unit_cell or 'mn' in unit_cell else 1e7 if 'crore' in unit_cell else 1
            hdr_i = next((i for i, r in enumerate(rows[:12]) if r and str(r[0] or '').strip().lower() == 'code'), None)
            if hdr_i is None:
                out['problems'].append(f'{name}: no header row starting with "Code"'); continue
            hdr = rows[hdr_i]; cols = {}
            for j, h in enumerate(hdr):
                m = PER_RX.match(str(h or ''))
                if m and j >= 1:
                    fy = f'{m.group(1)}/{m.group(2)[-2:]}'; cols[j] = fy + (f' Q{m.group(3)}' if m.group(3) else '')
            per = {lab: {} for lab in cols.values()}
            for r in rows[hdr_i + 1:]:
                code = str((r[0] if r else '') or '').strip()
                if not re.fullmatch(r'[a-z][a-z0-9_]*', code):
                    continue
                unit = str((r[2] if len(r) > 2 else '') or '')
                for j, lab in cols.items():
                    v = _num(r[j] if j < len(r) else None)
                    if v is not None:
                        per[lab][code] = v * (mult if unit.strip().lower() in ('rs', '') and code not in ('eps', 'bvps') else 1)
            per = {k: v for k, v in per.items() if v}
            if per:
                out['companies'][sym] = {'name': rows[0][2] if len(rows[0]) > 2 else None, 'unit': unit_cell or 'rs', 'periods': per}
    return out


def fetch_sheet(url):
    """Google Sheets link (shared: anyone with the link can view) or a local .xlsx path -> bytes"""
    if os.path.exists(url):
        with open(url, 'rb') as f:
            return f.read()
    import requests
    m = re.search(r'/spreadsheets/d/([\w-]+)', url)
    if m:
        url = f'https://docs.google.com/spreadsheets/d/{m.group(1)}/export?format=xlsx'
    else:
        m = re.search(r'[?&]id=([\w-]+)', url) or re.search(r'/file/d/([\w-]+)', url)
        if m:
            url = f'https://drive.google.com/uc?export=download&id={m.group(1)}'
    r = requests.get(url, timeout=90, headers={'User-Agent': 'Mozilla/5.0'})
    if r.status_code != 200 or r.content[:2] != b'PK':
        raise ValueError('Could not open the sheet. In Google Sheets: Share > General access > "Anyone with the link" > Viewer, then copy the link again.')
    return r.content


def read_sector(key, url):
    data = fetch_sheet(url); res = parse_workbook(data)
    res.update({'sector_key': key, 'url': url, 'read': dt.datetime.now().isoformat(timespec='minutes')})
    _jsave(os.path.join(STG, f'{key}.json'), res)
    return res


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--templates', action='store_true'); ap.add_argument('--read', action='store_true')
    a = ap.parse_args()
    if a.templates:
        for m in make_templates():
            print(f"{m['sector']:32s} {m['companies']:3d} companies -> {m['file']}")
    if a.read:
        reg = _jload(os.path.join(MKT, 'docs', 'registry.json'), {}) or {}
        for key, url in (reg.get('sheets') or {}).items():
            if not url:
                continue
            try:
                res = read_sector(key, url)
                print(f"{key}: {len(res['companies'])} companies, {len(res['projects'])} projects" + (f", problems: {'; '.join(res['problems'][:3])}" if res['problems'] else '') + ' (review in Admin > Financials from Google Sheets)')
            except Exception as e:
                print(f'{key}: {e}')
    if not (a.templates or a.read):
        ap.print_help()
    return 0


if __name__ == '__main__':
    sys.exit(main())
