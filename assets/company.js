/* Stock market › Fundamental: search a company (Google-style box with suggestions) and see only that company:
   price, key ratios, pros & cons, every quarterly and annual report (pick one to see its detail), statements
   (SOPL, SOFP, SOCF, SOCIE summary), dividend history, shareholding, peers, documents, and a valuation built for its
   industry (commercial / development banks / finance companies, microfinance, life and non-life insurance,
   hydropower, manufacturing, trading, hotels, investment companies).
   Everything shown here was reviewed in the admin first (Admin › Company data review, Company sites & documents):
     data/market/company/SYM.json, data/market/fundamentals.json   approved company data (scrapers/fundamentals_update.py)
     data/market/statements/SYM.json                               approved statements read from annual reports
     data/market/docs/public.json                                  approved documents and actuarial figures
   Loaded before app.js; defines functions only. */
'use strict';

const FH = {sym: '', view: 'co', per: 'quarterly', finPer: 'annual', pick: '', co: {}, st: {}, stx: {}, idx: null, docs: null, val: {}, busy: false};
/* line items in the sector Google Sheets (scrapers/fin_sheets.py): code -> [label, statement, unit] */
const FIN_ITEMS = {"cash": ["Cash and cash equivalents", "sofp", "Rs"], "nrb_bal": ["Balance with Nepal Rastra Bank", "sofp", "Rs"], "placements": ["Placements / due from banks", "sofp", "Rs"], "investments": ["Investment securities", "sofp", "Rs"], "loans": ["Loans and advances to customers", "sofp", "Rs"], "ppe": ["Property and equipment", "sofp", "Rs"], "total_assets": ["Total assets", "sofp", "Rs"], "deposits": ["Deposits from customers", "sofp", "Rs"], "bank_deposits": ["Due to banks and financial institutions", "sofp", "Rs"], "borrowings": ["Borrowings", "sofp", "Rs"], "debt_securities": ["Debt securities issued", "sofp", "Rs"], "total_liabilities": ["Total liabilities", "sofp", "Rs"], "share_capital": ["Share capital", "sofp", "Rs"], "retained_earnings": ["Retained earnings", "sofp", "Rs"], "total_equity": ["Total equity", "sofp", "Rs"], "interest_income": ["Interest income", "sopl", "Rs"], "interest_expense": ["Interest expense", "sopl", "Rs"], "nii": ["Net interest income", "sopl", "Rs"], "fee_income": ["Fee and commission income", "sopl", "Rs"], "op_income": ["Total operating income", "sopl", "Rs"], "impairment": ["Impairment charge / (reversal)", "sopl", "Rs"], "personnel": ["Personnel expenses", "sopl", "Rs"], "other_opex": ["Other operating expenses", "sopl", "Rs"], "pbt": ["Profit before tax", "sopl", "Rs"], "tax": ["Income tax expense", "sopl", "Rs"], "net_profit": ["Profit for the period", "sopl", "Rs"], "eps": ["Basic EPS (annualised for quarters)", "sopl", "Rs/share"], "cfo": ["Net cash from operating activities", "socf", "Rs"], "capex": ["Purchase of property, plant and equipment", "socf", "Rs"], "cfi": ["Net cash from investing activities", "socf", "Rs"], "cff": ["Net cash from financing activities", "socf", "Rs"], "dividends_paid": ["Dividends paid", "socf", "Rs"], "equity_open": ["Equity at the start of the period", "socie", "Rs"], "oci": ["Other comprehensive income", "socie", "Rs"], "bonus_issue": ["Bonus shares issued", "socie", "Rs"], "right_issue": ["Right / new shares issued", "socie", "Rs"], "equity_close": ["Equity at the end of the period", "socie", "Rs"], "shares": ["Number of shares", "per", "shares"], "bvps": ["Book value (net worth) per share", "per", "Rs/share"], "cash_div": ["Cash dividend declared", "per", "% of face value"], "bonus_div": ["Bonus shares declared", "per", "%"], "npl": ["Non-performing loans", "kpi", "%"], "car": ["Capital adequacy ratio", "kpi", "%"], "cd_ratio": ["Credit to deposit (CD) ratio", "kpi", "%"], "cost_of_fund": ["Cost of funds", "kpi", "%"], "base_rate": ["Base rate", "kpi", "%"], "spread": ["Interest spread", "kpi", "%"], "branches": ["Number of branches", "kpi", "count"], "borrowers": ["Number of borrowers", "kpi", "count"], "reinsurance_assets": ["Reinsurance assets", "sofp", "Rs"], "ins_reserves": ["Insurance contract liabilities / technical reserves", "sofp", "Rs"], "gross_premium": ["Gross written premium", "sopl", "Rs"], "net_premium": ["Net earned premium", "sopl", "Rs"], "claims": ["Net claims paid / incurred", "sopl", "Rs"], "commission": ["Commission expense (net)", "sopl", "Rs"], "reserve_change": ["Change in insurance contract liabilities", "sopl", "Rs"], "inv_income": ["Investment income", "sopl", "Rs"], "solvency": ["Solvency ratio", "kpi", "times"], "policies": ["Policies in force", "kpi", "count"], "ev": ["Embedded value (actuarial)", "kpi", "Rs"], "vif": ["Value of in-force business", "kpi", "Rs"], "nbv": ["Value of new business (one year)", "kpi", "Rs"], "receivables": ["Trade and other receivables", "sofp", "Rs"], "inventories": ["Inventories", "sofp", "Rs"], "current_assets": ["Total current assets", "sofp", "Rs"], "payables": ["Trade and other payables", "sofp", "Rs"], "current_liabilities": ["Total current liabilities", "sofp", "Rs"], "revenue": ["Revenue / sales", "sopl", "Rs"], "cogs": ["Cost of sales", "sopl", "Rs"], "gross_profit": ["Gross profit", "sopl", "Rs"], "depreciation": ["Depreciation and amortisation", "sopl", "Rs"], "ebit": ["Operating profit (EBIT)", "sopl", "Rs"], "finance_cost": ["Finance costs", "sopl", "Rs"], "capacity_mw": ["Installed capacity in operation", "kpi", "MW"], "uc_mw": ["Capacity under construction", "kpi", "MW"], "generation_gwh": ["Energy sold", "kpi", "GWh"], "avg_tariff": ["Average tariff realised", "kpi", "Rs/kWh"], "rooms": ["Rooms", "kpi", "count"], "occupancy": ["Occupancy", "kpi", "%"], "arr": ["Average room rate", "kpi", "Rs"]};

const FH_KIND = s => { s = s || '';
  return /commercial bank/i.test(s) ? 'bankA' : /development bank/i.test(s) ? 'bankB' : /microfinance|laghubitta/i.test(s) ? 'mfi' : /finance/i.test(s) ? 'bankC'
    : /non.?life/i.test(s) ? 'nonlife' : /life insurance/i.test(s) ? 'life' : /insurance/i.test(s) ? 'nonlife' : /hydro/i.test(s) ? 'hydro' : /manufactur|processing/i.test(s) ? 'mfg'
    : /trading/i.test(s) ? 'trading' : /hotel|tourism/i.test(s) ? 'hotel' : /investment/i.test(s) ? 'invest' : 'other'; };
const FH_KIND_NAME = {bankA: 'Commercial bank (class A)', bankB: 'Development bank (class B)', bankC: 'Finance company (class C)', mfi: 'Microfinance (class D)', life: 'Life insurance', nonlife: 'Non-life insurance',
  hydro: 'Hydropower', mfg: 'Manufacturing & processing', trading: 'Trading', hotel: 'Hotel & tourism', invest: 'Investment company', other: 'Other'};
const FH_BANKISH = k => ['bankA', 'bankB', 'bankC', 'mfi'].includes(k);
const FH_R = {bankA: 11.5, bankB: 12.5, bankC: 13.5, mfi: 14, life: 12.5, nonlife: 13, hydro: 13, mfg: 13, trading: 13.5, hotel: 13.5, invest: 12.5, other: 13.5};
const fhPct = (v, d = 1) => isNum(v) && isFinite(v) ? fmt(v * 100, d) + '%' : '–';
const fhN = (v, d = 2) => isNum(v) && isFinite(v) ? fmt(v, d) : '–';
const fhRs = v => isNum(v) ? 'Rs ' + fmtBig(v) : '–';
const fhMed = a => { const v = a.filter(x => isNum(x) && isFinite(x)); return v.length ? ST.median(v) : null; };
const fhLab = r => `${r.fy || ''} ${r.type === 'annual' ? 'Annual' : 'Q' + (r.q || '')}`;

/* ---------------- page ---------------- */
async function renderFundHub() {
  if (StkHub.sub === 'val' || StkHub.sub === 'rep') StkHub.sub = 'fa';
  const p = $('#p-stock'), idx = await fhIndex();
  p.innerHTML = `<div class="fh-hero"><h2>Find a company</h2><p class="sub">${idx.length ? `${idx.length} listed companies · reports, statements, dividends, valuation` : 'Company data appears here after the administrator reviews it.'}</p>
      <div class="fh-search" role="combobox" aria-expanded="false" aria-haspopup="listbox"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="fhQ" type="search" autocomplete="off" spellcheck="false" placeholder="Type your ticker or company name" aria-label="Type your ticker or company name" aria-controls="fhSug" value="${esc(FH.sym)}">
        <ul id="fhSug" role="listbox" hidden></ul></div>
      <div class="fh-quick">${['NABIL', 'NICA', 'UPPER', 'NLIC', 'SHIVM', 'NTC'].filter(s => idx.some(c => c.symbol === s)).map(s => `<button class="pill" data-q="${s}">${s}</button>`).join('')}
        <button class="pill ghost" id="fhScr">${FH.view === 'scr' ? '← Back to company' : 'All companies (screener)'}</button></div></div>
    <div id="stockBody" style="display:grid;gap:18px"></div>`;
  fhWireSearch(idx);
  p.querySelectorAll('[data-q]').forEach(b => b.onclick = () => fhOpen(b.dataset.q));
  $('#fhScr').onclick = () => { FH.view = FH.view === 'scr' ? 'co' : 'scr'; renderFundHub(); };
  if (FH.view === 'scr') { renderFA(); fhHookScreener(); return; }
  if (FH.sym) renderCompany(); else $('#stockBody').innerHTML = '';
}
function fhOpen(sym) { FH.sym = sym; FH.view = 'co'; FH.pick = ''; renderFundHub(); }
function fhWireSearch(idx) {
  const q = $('#fhQ'), ul = $('#fhSug'), box = q.closest('.fh-search'); let hits = [], at = -1;
  const draw = () => { ul.hidden = !hits.length; box.setAttribute('aria-expanded', String(!!hits.length));
    ul.innerHTML = hits.map((c, i) => `<li role="option" id="fhs${i}" aria-selected="${i === at}" data-s="${esc(c.symbol)}"><b>${esc(c.symbol)}</b><span>${esc(c.name || '')}</span><i>${esc(c.sector || '')}</i></li>`).join('');
    q.setAttribute('aria-activedescendant', at >= 0 ? 'fhs' + at : ''); };
  const find = v => { v = v.trim().toUpperCase(); if (!v) return [];
    const sc = c => c.symbol === v ? 0 : c.symbol.startsWith(v) ? 1 : (c.name || '').toUpperCase().startsWith(v) ? 2 : c.symbol.includes(v) ? 3 : (c.name || '').toUpperCase().includes(v) ? 4 : 9;
    return idx.map(c => [sc(c), c]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].symbol.localeCompare(b[1].symbol)).slice(0, 8).map(x => x[1]); };
  q.oninput = () => { hits = find(q.value); at = hits.length ? 0 : -1; draw(); };
  q.onkeydown = e => { if (e.key === 'ArrowDown' && hits.length) { at = (at + 1) % hits.length; draw(); e.preventDefault(); } else if (e.key === 'ArrowUp' && hits.length) { at = (at - 1 + hits.length) % hits.length; draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = hits[at] || find(q.value)[0]; if (c) fhOpen(c.symbol); } else if (e.key === 'Escape') { hits = []; draw(); } };
  q.onfocus = () => { if (q.value && q.value !== FH.sym) q.oninput(); };
  ul.onmousedown = e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); fhOpen(li.dataset.s); } };
  q.onblur = () => setTimeout(() => { hits = []; draw(); }, 150);
  if (!FH.sym) setTimeout(() => q.focus(), 50);
}
function fhHookScreener() {
  const add = () => { const card = $('#faCard'); if (!card || card.querySelector('.fh-open')) return; const b = document.createElement('button'); b.className = 'btn small fh-open'; b.textContent = 'Open company page →';
    b.onclick = () => fhOpen(FA.sym); (card.querySelector('.chead .ctrls') || card.querySelector('.chead') || card).appendChild(b); };
  add(); const t = $('#faTable'); if (t) t.addEventListener('click', () => setTimeout(add, 0));
}

/* ---------------- data ---------------- */
async function fhIndex() {
  if (FH.idx) return FH.idx;
  const j = await srcJson('data/market/company/index.json').catch(() => null), m = new Map((j?.companies || []).map(c => [c.symbol, c]));
  (ds('stock_fundamentals')?.rows || []).forEach(r => { if (r.symbol && !m.has(r.symbol)) m.set(r.symbol, {symbol: r.symbol, sector: r.sector, name: r.name}); });
  FH.idx = [...m.values()].filter(c => c.symbol).sort((a, b) => a.symbol.localeCompare(b.symbol)); return FH.idx;
}
async function fhCompany(sym, staged) {
  const key = (staged ? 'new:' : '') + sym; if (FH.co[key] !== undefined) return FH.co[key];
  FH.co[key] = await srcJson(`data/market/company${staged ? '_new' : ''}/${encodeURIComponent(sym)}.json`).catch(() => null); return FH.co[key];
}
async function fhSheetStmt(sym) {   // statements approved from the Google Sheets (kept by the live website)
  if (location.protocol === 'file:') return null;
  try { const r = await fetch('api/sheets?a=stmt&sym=' + encodeURIComponent(sym), {cache: 'no-store'}); if (!r.ok) return null; const j = await r.json(); return j.ok ? j.statement : null; } catch (e) { return null; }
}
async function fhStatements(sym) {   // approved statement files join the company_financials dataset (in memory only)
  if (FH.st[sym]) return; FH.st[sym] = true;
  const [f, k] = await Promise.all([srcJson(`data/market/statements/${encodeURIComponent(sym)}.json`).catch(() => null), fhSheetStmt(sym)]);
  let j = f || k; if (f && k) { const ky = new Set((k.rows || []).map(r => r.fy)), kq = new Set((k.quarters || []).map(r => r.fy + 'Q' + r.q));
    j = {...f, ...k, rows: [...(k.rows || []), ...(f.rows || []).filter(r => !ky.has(r.fy))].sort((a, b) => a.fy < b.fy ? -1 : 1), quarters: [...(k.quarters || []), ...(f.quarters || []).filter(r => !kq.has(r.fy + 'Q' + r.q))], info: {...(f.info || {}), ...(k.info || {})}, projects: k.projects?.length ? k.projects : f.projects}; }
  const d = ds('company_financials'); FH.stx[sym] = j || null;
  if (!d || !j?.rows?.length) return;
  const have = new Set(d.rows.map(r => r.symbol + '|' + r.fy)); const add = j.rows.filter(r => !have.has(sym + '|' + r.fy)).map(r => ({...r, symbol: sym, _m: true}));
  if (add.length) { d.rows.push(...add); sortRows(d); }
}
async function fhDocs() { if (!FH.docs) FH.docs = await srcJson('data/market/docs/public.json').catch(() => null) || {docs: {}, actuarial: {}}; return FH.docs; }
function fhLatestFund() { const fd = ds('stock_fundamentals'); if (!fd) return []; const m = new Map(); fd.rows.forEach(r => { const o = m.get(r.symbol); if (!o || (r.asof || '') >= (o.asof || '')) m.set(r.symbol, r); }); return [...m.values()]; }
const fhFin = sym => {   // annual statements: reviewed file rows (Google Sheets / PDFs) plus any in the database
  const db_ = (ds('company_financials')?.rows || []).filter(r => r.symbol === sym && (IS_ADMIN || r.approved !== false)), have = new Set(db_.map(r => r.fy));
  const fx = ((FH.stx[sym] || {}).rows || []).filter(r => !have.has(r.fy)).map(r => ({...r, symbol: sym}));
  /* NEPSE's annual report fills share capital, profit, EPS and book value where the statement has none (copies: saved rows stay as they are) */
  const co = FH.co[sym], ann = new Map(((co && co.reports) || []).filter(r => r.type === 'annual' || r.q === 4).map(r => [r.fy, r]));
  const fill = r => { const a = ann.get(r.fy); if (!a) return r; const o = {...r};
    [['share_capital', 'paidup'], ['net_profit', 'profit'], ['eps', 'eps'], ['bvps', 'nwps']].forEach(([k, f]) => { if (!isNum(o[k]) && isNum(a[f])) { o[k] = a[f]; (o._filled = (o._filled || []).slice()).push(k); } }); return o; };
  const rows = [...db_, ...fx].map(fill), seen = new Set(rows.map(r => r.fy));
  ann.forEach((a, fy) => { if (!seen.has(fy) && [a.paidup, a.profit, a.eps, a.nwps].some(isNum)) rows.push({fy, symbol: sym, share_capital: a.paidup, net_profit: a.profit, eps: a.eps, bvps: a.nwps, _nepse: true, _filled: ['share_capital', 'net_profit', 'eps', 'bvps']}); });
  return rows.sort((a, b) => a.fy < b.fy ? -1 : 1); };

async function renderCompany(opt = {}) {
  const host = opt.host || $('#stockBody'), sym = opt.sym || FH.sym; if (!host) return;
  host.innerHTML = '<div class="card wide"><div class="empty">Loading…</div></div>';
  const [co] = await Promise.all([fhCompany(sym, opt.staged), fhStatements(sym), fhDocs(), typeof stmtLoadAll === 'function' ? stmtLoadAll().catch(() => null) : null]);
  const all = fhLatestFund(), fr = all.find(r => r.symbol === sym) || {};
  if (!co && !fr.symbol) { host.innerHTML = `<div class="card wide"><div class="empty">No reviewed data for <b>${esc(sym)}</b> yet.</div></div>`; return; }
  host.innerHTML = '<div id="fhCo" style="display:grid;gap:18px"></div>';
  fhDrawCompany(co || {symbol: sym}, fr, all, opt);
}

/* ---------------- company view ---------------- */
function fhDrawCompany(co, fr, all, opt = {}) {
  const host = $('#fhCo'), t = T(), sym = co.symbol || fr.symbol;
  if (FH.autoDet && !opt.staged) { FH.det = sym; FH.autoDet = false; setTimeout(() => $('#fhDet')?.scrollIntoView({behavior: 'smooth', block: 'start'}), 400); }
  const sector = co.sector || fr.sector || '', kind = FH_KIND(sector);
  /* price: the newest of the daily price data (what the Stock market pages show), the company file and the fundamentals snapshot */
  const mp = typeof mktPx === 'function' ? mktPx(sym) : null, px0 = co.price || {}, useM = mp && mp.c > 0 && String(mp.date) >= String(px0.date || fr.asof || '');
  const px = useM ? {ltp: mp.c, prev: isNum(mp.pc) && mp.pc > 0 ? mp.pc : px0.prev, date: mp.date, hi52: mp.hi52 ?? px0.hi52, lo52: mp.lo52 ?? px0.lo52} : px0;
  const ltp = px.ltp ?? fr.ltp, prev = px.prev, ch = useM && isNum(mp.pct) ? mp.pct : isNum(ltp) && isNum(prev) && prev ? (ltp / prev - 1) * 100 : null;
  if (isNum(co.shares) && co.shares > 0 && isNum(ltp)) co = {...co, mcap: co.shares * ltp};
  const reps = co.reports || [], divs = co.dividends || [], last = reps[0] || {}, face = co.face || 100;
  const eps = last.eps ?? fr.eps, bv = last.nwps ?? fr.bvps;
  const pe = isNum(ltp) && eps > 0 ? ltp / eps : fr.pe, pb = isNum(ltp) && bv > 0 ? ltp / bv : fr.pb, roe = isNum(eps) && bv > 0 ? eps / bv : fr.roe;
  const dps = divs.length ? divs[0].cash / 100 * face : fr.dps, dy = isNum(dps) && ltp ? dps / ltp : fr.dy;
  /* this company's row in the peer table shows exactly the figures above */
  all = all.map(r => r.symbol === sym ? {...r, ltp, eps, bvps: bv, pe, pb, roe, dps, dy, mcap: co.mcap ?? r.mcap, eps_growth: r.eps_growth} : r);
  const peers = all.filter(r => r.sector === sector);
  const okPE = v => v > 0 && v < 300, secPE = fhMed(peers.map(r => r.pe).filter(okPE)), secPB = fhMed(peers.map(r => r.pb).filter(v => v > 0 && v < 30)), secROE = fhMed(peers.map(r => r.roe));
  const sameQ = reps.slice(1).find(r => r.q === last.q && r.type === last.type), g = isNum(eps) && sameQ?.eps > 0 ? eps / sameQ.eps - 1 : fr.eps_growth;
  const graham = eps > 0 && bv > 0 ? Math.sqrt(22.5 * eps * bv) : null, fin = fhFin(sym), lf = fin[fin.length - 1];
  const lo = px.lo52, hi = px.hi52, pos = isNum(ltp) && isNum(lo) && isNum(hi) && hi > lo ? (ltp - lo) / (hi - lo) : null;
  const docs = (FH.docs?.docs || {})[sym] || [], act = (FH.docs?.actuarial || {})[sym];
  /* pros and cons from fixed rules */
  const pros = [], cons = [], put = (c, arr, x) => { if (c) arr.push(x); };
  if (isNum(roe)) { put(roe >= 0.15, pros, `Return on equity ${fhPct(roe)}${isNum(secROE) ? ` (sector median ${fhPct(secROE)})` : ''}.`); put(roe < 0.08, cons, `Return on equity only ${fhPct(roe)}${isNum(secROE) ? ` (sector median ${fhPct(secROE)})` : ''}.`); }
  if (isNum(pe) && isNum(secPE)) { put(okPE(pe) && pe < secPE * 0.85, pros, `P/E ${fhN(pe, 1)} below the sector median ${fhN(secPE, 1)}.`); put(pe > secPE * 1.25, cons, `P/E ${fhN(pe, 1)} above the sector median ${fhN(secPE, 1)}.`); }
  if (isNum(pb)) { put(pb < 1, pros, `Trades below book value (P/B ${fhN(pb, 2)}).`); put(isNum(secPB) && pb > secPB * 1.4, cons, `P/B ${fhN(pb, 2)} well above the sector median ${fhN(secPB, 2)}.`); }
  const paid = divs.slice(0, 3).filter(d => d.cash > 0 || d.bonus > 0).length; if (divs.length >= 3) { put(paid === 3, pros, 'Dividend in each of the last 3 years.'); put(paid === 0, cons, 'No dividend in the last 3 years.'); }
  if (isNum(g) && isFinite(g)) { put(g > 0.1, pros, `EPS up ${fhPct(g)} on the same quarter a year earlier.`); put(g < -0.1, cons, `EPS down ${fhPct(-g)} on the same quarter a year earlier.`); }
  put(isNum(dy) && dy >= 0.04, pros, `Dividend yield ${fhPct(dy)} at today's price.`);
  if (isNum(pos)) { put(pos > 0.9, cons, 'Trading near its 52-week high.'); put(pos < 0.1, pros, 'Trading near its 52-week low.'); }
  if (lf && isNum(lf.npl)) { put(lf.npl < 3, pros, `NPL ${fhN(lf.npl, 2)}% (${esc(lf.fy)}).`); put(lf.npl > 5, cons, `NPL ${fhN(lf.npl, 2)}% (${esc(lf.fy)}).`); }
  if (lf && isNum(lf.car)) { put(lf.car >= 13, pros, `Capital adequacy ${fhN(lf.car, 2)}% (${esc(lf.fy)}).`); put(lf.car < 11, cons, `Capital adequacy ${fhN(lf.car, 2)}%, below the 11% NRB floor (${esc(lf.fy)}).`); }
  const M = (k, v, hint) => `<div class="fh-m"><span>${k}</span><b>${v}</b>${hint ? `<i>${hint}</i>` : ''}</div>`;
  const ext = u => /^https?:/i.test(u || '') ? u : 'https://' + u;
  host.innerHTML = `
  <div class="card wide fh-head">${opt.staged ? '<p class="msg warn">Preview of data waiting for review. The website does not show it until you approve it.</p>' : ''}
    <div class="fh-title"><div><h2>${esc(co.name || fr.name || sym)} <span class="pill">${esc(sym)}</span>${co.group ? ` <span class="pill">Group ${esc(co.group)}</span>` : ''}</h2>
      <p class="sub">${esc(sector || 'Sector not known')} · ${esc(FH_KIND_NAME[kind])}${co.listing ? ' · listed ' + esc(co.listing) : ''}${co.regulator ? ' · regulator: ' + esc(co.regulator) : ''}</p>
      <p class="sub">${co.nepse_url ? `<a href="${esc(co.nepse_url)}" target="_blank" rel="noopener">NEPSE page ↗</a> · ` : ''}${co.website ? `<a href="${esc(ext(co.website))}" target="_blank" rel="noopener">Website ↗</a> · ` : ''}<a href="chart.html?s=${encodeURIComponent(sym)}" target="_blank" rel="noopener">Chart ↗</a></p></div>
    <div class="fh-px"><b>${isNum(ltp) ? 'Rs ' + fmt(ltp, 2) : '–'}</b>${isNum(ch) ? ` <span class="chip ${ch > 0 ? 'up' : ch < 0 ? 'dn' : 'nt'}">${ch > 0 ? '▲' : ch < 0 ? '▼' : '■'} ${Math.abs(ch).toFixed(2)}%</span>` : ''}<span class="sub">${esc(px.date || fr.asof || '')}</span>
      ${isNum(pos) ? `<div class="fh-range" title="52-week range"><span>${fmt(lo, 0)}</span><div><i style="left:${(pos * 100).toFixed(1)}%"></i></div><span>${fmt(hi, 0)}</span></div>` : ''}</div></div>
    <div class="fh-grid">${M('Market cap', fhRs(co.mcap ?? fr.mcap))}${M('P/E', fhN(pe, 1), isNum(secPE) ? 'sector ' + fhN(secPE, 1) : '')}${M('P/B', fhN(pb, 2), isNum(secPB) ? 'sector ' + fhN(secPB, 2) : '')}${M('ROE', fhPct(roe), isNum(secROE) ? 'sector ' + fhPct(secROE) : '')}
      ${M('EPS (annualised)', fhN(eps), last.fy ? esc(fhLab(last)) : '')}${M('Book value / share', fhN(bv))}${M('Dividend yield', fhPct(dy), divs[0] ? `${fmt(divs[0].cash, 2)}% cash${divs[0].bonus ? ' + ' + fmt(divs[0].bonus, 2) + '% bonus' : ''} (${esc(divs[0].fy || '')})` : '')}${M('EPS growth (YoY)', fhPct(g))}
      ${M('Graham number', fhN(graham, 0), isNum(graham) && isNum(ltp) ? (ltp < graham ? 'price below' : 'price above') : '')}${M('Shares listed', isNum(co.shares) ? fmtBig(co.shares) : '–')}${M('Promoter / public', isNum(co.promoter_pct) ? `${fhN(co.promoter_pct, 1)}% / ${fhN(co.public_pct, 1)}%` : '–')}${M('Face value', 'Rs ' + fmt(face, 0))}</div></div>
  <div class="grid2"><div class="card"><h2>Pros</h2>${pros.length ? `<ul class="fh-pc up">${pros.map(x => `<li>${x}</li>`).join('')}</ul>` : '<div class="empty">Nothing stands out.</div>'}</div>
    <div class="card"><h2>Cons</h2>${cons.length ? `<ul class="fh-pc dn">${cons.map(x => `<li>${x}</li>`).join('')}</ul>` : '<div class="empty">Nothing stands out.</div>'}</div></div>
  <p class="sub" style="margin:-8px 0 0">Pros and cons follow fixed rules on the figures above against the sector median. They are not advice.</p>
  <div class="card wide" id="fhRep"></div>
  <div class="card wide" id="fhVal"></div>
  <div class="grid2">${divs.length ? `<div class="card"><h2>Dividend history</h2><p class="sub">Cash and bonus, % of face value, by fiscal year</p><div class="cv"><canvas id="fhDiv"></canvas></div></div>` : '<div class="card"><h2>Dividend history</h2><div class="empty">No dividend declarations on NEPSE.</div></div>'}
    <div class="card"><h2>Shareholding</h2>${isNum(co.promoter_pct) ? `<p class="sub">${fmtBig(co.promoter_sh)} promoter and ${fmtBig(co.public_sh)} public shares</p><div class="cv short"><canvas id="fhSh"></canvas></div>` : '<div class="empty">Not published.</div>'}</div></div>
  <div class="card wide"><div class="chead"><div><h2>Peers · ${esc(sector || '–')}</h2><p class="sub">${peers.length} companies: today's price, latest NEPSE report and latest approved annual statement of each. Click a row to open it.</p></div></div><div class="tw" id="fhPeers" style="max-height:480px;overflow:auto"></div></div>
  <div class="card wide" id="fhInfo" hidden></div>
  <div class="card wide" id="fhFin"></div>
  <div class="card wide"><h2>Documents</h2>${docs.length || act ? `<div class="tw"><table class="tbl"><thead><tr><th>Document</th><th>Type</th><th>Fiscal year</th><th></th></tr></thead><tbody>${docs.map(d => `<tr><td>${esc(d.title || 'Document')}</td><td>${esc((d.type || '').replace(/^\w/, c => c.toUpperCase()))}</td><td>${esc(d.fy || '')}</td><td><a href="${esc(d.url)}" target="_blank" rel="noopener">Open ↗</a></td></tr>`).join('')}</tbody></table></div>${act ? `<p class="sub">Actuarial figures${act.fy ? ' (' + esc(act.fy) + ')' : ''}: embedded value ${fhRs(act.ev)}, value of in-force ${fhRs(act.vif)}, new-business value ${fhRs(act.nbv)}.</p>` : ''}` : '<div class="empty">No extra documents (actuarial reports, company publications) added for this company.</div>'}</div>`;
  fhReports(co, fin, kind);
  if (divs.length) { const D = divs.slice().reverse(); mk('fhDiv', {type: 'bar', data: {labels: D.map(d => d.fy), datasets: [bar('Cash %', D.map(d => d.cash), t.s[0], {stack: 'd', maxBarThickness: 26}), bar('Bonus %', D.map(d => d.bonus), t.s[2] || t.neutral, {stack: 'd', maxBarThickness: 26})]}, options: {scales: {x: {stacked: true, grid: {display: false}}, y: {stacked: true, beginAtZero: true, title: {display: true, text: '% of face value', color: t.ink3}}}}}); }
  if (isNum(co.promoter_pct)) mk('fhSh', {type: 'doughnut', data: {labels: ['Promoter', 'Public'], datasets: [{data: [co.promoter_pct, co.public_pct], backgroundColor: [t.s[0], t.s[2] || t.neutral], borderWidth: 0}]}, options: {cutout: '62%', plugins: {legend: {position: 'right'}}, scales: {}}});
  fhPeers(peers, sym);
  const sx = FH.stx[sym] || {}, actX = act || (sx.info && (isNum(sx.info.ev) || isNum(fin[fin.length - 1]?.ev)) ? {ev: sx.info.ev ?? fin[fin.length - 1]?.ev, vif: sx.info.vif ?? fin[fin.length - 1]?.vif, nbv: sx.info.nbv ?? fin[fin.length - 1]?.nbv, fy: sx.info.act_fy} : null);
  fhValuation({sym, kind, ltp, eps, bv, dps, roe, pe, pb, secPE, secPB, graham, fin, shares: co.shares, act: actX, peers, co});
  fhInfoCard(sym, kind); fhFinancials(fin, kind, sym);
}

/* reports: quarterly or annual, pick one to see its detail */
function fhReports(co, fin, kind) {
  const host = $('#fhRep'), t = T(), reps = co.reports || [];
  if (!reps.length) { host.innerHTML = '<h2>Reports</h2><div class="empty">No reports filed with NEPSE yet.</div>'; return; }
  const per = FH.per, list = reps.filter(r => per === 'annual' ? r.type === 'annual' || r.q === 4 : r.type === 'quarterly');
  const L = list.length ? list : reps; if (!L.some(r => fhLab(r) === FH.pick)) FH.pick = fhLab(L[0]);
  const sel = L.find(r => fhLab(r) === FH.pick) || L[0], R = L.slice().reverse(), face = co.face || 100;
  const prevSame = reps.find(r => r !== sel && r.q === sel.q && r.type === sel.type && (r.fy || '') < (sel.fy || ''));
  const repUrl = d => d.local && Store.mode === 'server' ? d.local : co.file_url ? co.file_url + encodeURIComponent(d.path) : co.nepse_url || 'https://www.nepalstock.com';
  const fy = sel.type === 'annual' || sel.q === 4 ? fin.find(f => f.fy === sel.fy) : null, shares = sel.paidup ? sel.paidup / face : co.shares;
  const D = (k, v, sub) => `<div class="fh-m"><span>${k}</span><b>${v}</b>${sub ? `<i>${sub}</i>` : ''}</div>`, chg = (a, b) => isNum(a) && isNum(b) && b ? `${a >= b ? '▲' : '▼'} ${fhPct(Math.abs(a / b - 1))} vs ${esc(fhLab(prevSame))}` : '';
  host.innerHTML = `<div class="chead"><div><h2>Reports</h2><p class="sub">Every report filed with NEPSE. Choose quarterly or annual, then a report to see its figures.</p></div>
      <div class="ctrls"><div class="seg" id="fhPer"><button data-v="quarterly" aria-pressed="${per === 'quarterly'}">Quarterly</button><button data-v="annual" aria-pressed="${per === 'annual'}">Annual</button></div>
      <select id="fhPick" aria-label="Report">${L.map(r => `<option ${fhLab(r) === FH.pick ? 'selected' : ''}>${esc(fhLab(r))}</option>`).join('')}</select></div></div>
    <div class="fh-grid">${D('Report', esc(fhLab(sel)), sel.date ? 'filed ' + esc(sel.date) : '')}${D('EPS (annualised)', fhN(sel.eps), prevSame ? chg(sel.eps, prevSame.eps) : '')}${D('Net profit (to date)', fhRs(sel.profit), prevSame ? chg(sel.profit, prevSame.profit) : '')}
      ${D('Book value / share', fhN(sel.nwps))}${D('ROE', fhPct(isNum(sel.eps) && sel.nwps > 0 ? sel.eps / sel.nwps : null))}${D('P/E then', fhN(sel.pe, 1))}${D('Paid-up capital', fhRs(sel.paidup))}${D('Shares', isNum(shares) ? fmtBig(shares) : '–')}</div>
    ${fy ? `<p class="sub">Statements for ${esc(fy.fy)} were read from the annual report: total assets ${fhRs(fy.total_assets)}, equity ${fhRs(fy.total_equity)}, profit ${fhRs(fy.net_profit)}${isNum(fy.cfo) ? ', cash from operations ' + fhRs(fy.cfo) : ''}. Full statements are below.</p>` : ''}
    <p class="sub">Files: ${(sel.docs || []).map(d => `<a href="${esc(repUrl(d))}" target="_blank" rel="noopener">${esc(d.name || 'PDF')} ↗</a>`).join(' · ') || 'none'}</p>
    <div class="grid2"><div><h3>EPS and book value per share</h3><div class="cv"><canvas id="fhEps"></canvas></div></div><div><h3>Net profit (Rs million)</h3><div class="cv"><canvas id="fhProf"></canvas></div></div></div>
    <details class="panel"><summary>All ${per} reports (${L.length})</summary><div class="tw"><table class="tbl"><thead><tr><th>Report</th><th class="num">EPS</th><th class="num">P/E</th><th class="num">Net profit</th><th class="num">Book value / share</th><th>Files</th></tr></thead><tbody>
      ${L.map(r => `<tr><td>${esc(fhLab(r))}</td><td class="num">${fhN(r.eps)}</td><td class="num">${fhN(r.pe, 1)}</td><td class="num">${fhRs(r.profit)}</td><td class="num">${fhN(r.nwps)}</td><td>${(r.docs || []).map(d => `<a href="${esc(repUrl(d))}" target="_blank" rel="noopener">PDF ↗</a>`).join(' ') || '–'}</td></tr>`).join('')}</tbody></table></div></details>`;
  $('#fhPer').onclick = e => { const b = e.target.closest('button'); if (!b) return; FH.per = b.dataset.v; FH.pick = ''; fhReports(co, fin, kind); };
  $('#fhPick').onchange = e => { FH.pick = e.target.value; fhReports(co, fin, kind); };
  const hl = R.map(r => fhLab(r) === FH.pick);
  mk('fhEps', {type: 'line', data: {labels: R.map(fhLab), datasets: [line('EPS (Rs)', R.map(r => r.eps), t.s[0], {yAxisID: 'y', tension: .2, pointRadius: hl.map(h => h ? 6 : 3)}), line('Book value / share (Rs)', R.map(r => r.nwps), t.s[1] || t.ink, {yAxisID: 'y2', tension: .2, borderDash: [5, 4]})]},
    options: {scales: {x: xCat(8), y: {title: {display: true, text: 'EPS', color: t.ink3}}, y2: {position: 'right', grid: {display: false}, title: {display: true, text: 'Book value', color: t.ink3}}}}});
  mk('fhProf', {type: 'bar', data: {labels: R.map(fhLab), datasets: [bar('Net profit (Rs mn)', R.map(r => isNum(r.profit) ? r.profit / 1e6 : null), hl.map(h => h ? t.s[0] : t.neutral), {maxBarThickness: 22})]}, options: {plugins: {legend: {display: false}}, scales: {x: xCat(8)}}});
}

function fhPeers(peers, sym) {
  const host = $('#fhPeers'); if (!host) return; let sk = FH.peerSort || 'mcap', dir = -1;
  /* each peer's latest approved annual statement (Google Sheets, annual reports), NEPSE paid-up capital where it has none */
  const lastFin = new Map(); (ds('company_financials')?.rows || []).forEach(r => { if (r.approved === false) return; const o = lastFin.get(r.symbol); if (!o || r.fy > o.fy) lastFin.set(r.symbol, r); });
  /* balance-sheet items are stocks: a quarter newer than the last annual statement gives the latest figure */
  const lastQ = sym_ => { const q = ((typeof STMT !== 'undefined' && STMT.all[sym_]) || FH.stx[sym_] || {}).quarters || []; return q.slice().sort((a, b) => (a.fy + a.q) < (b.fy + b.q) ? -1 : 1).pop(); };
  peers = peers.map(r => { const f = lastFin.get(r.symbol) || {}, q = lastQ(r.symbol), bs = q && (!f.fy || q.fy >= f.fy) ? q : f, pick = k => isNum(bs[k]) ? bs[k] : f[k];
    return {...r, total_assets: pick('total_assets'), total_equity: pick('total_equity'), share_capital: pick('share_capital') ?? r.paidup, net_profit: f.net_profit ?? r.profit, fin_fy: f.fy}; });
  const cols = [['symbol', 'Symbol'], ['ltp', 'LTP'], ['mcap', 'Market cap'], ['pe', 'P/E'], ['pb', 'P/B'], ['roe', 'ROE'], ['dy', 'Div. yield'], ['eps_growth', 'EPS growth'], ['total_assets', 'Total assets'], ['total_equity', 'Equity'], ['share_capital', 'Share capital'], ['net_profit', 'Net profit'], ['promoter_pct', 'Promoter %']];
  const fc = (k, v) => k === 'symbol' ? `<b>${esc(v)}</b>` : ['mcap', 'total_assets', 'total_equity', 'share_capital', 'net_profit'].includes(k) ? fhRs(v) : ['roe', 'dy', 'eps_growth'].includes(k) ? fhPct(v) : k === 'promoter_pct' ? fhN(v, 1) : fhN(v, k === 'pe' ? 1 : 2);
  const draw = () => { const rs = peers.slice().sort((a, b) => sk === 'symbol' ? dir * String(a[sk]).localeCompare(String(b[sk])) : dir * ((isNum(a[sk]) ? a[sk] : -1e18) - (isNum(b[sk]) ? b[sk] : -1e18)));
    host.innerHTML = `<table class="tbl"><thead><tr>${cols.map(([k, l]) => `<th class="sortable ${k === 'symbol' ? 'txt' : 'num'}" data-k="${k}">${l}${sk === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>
      ${rs.map(r => `<tr data-sym="${esc(r.symbol)}" style="cursor:pointer${r.symbol === sym ? ';background:var(--accent-soft)' : ''}">${cols.map(([k]) => `<td class="${k === 'symbol' ? '' : 'num'}">${fc(k, r[k])}</td>`).join('')}</tr>`).join('')}
      <tr class="fh-med"><td><i>Sector median</i></td>${cols.slice(1).map(([k]) => `<td class="num"><i>${fc(k, fhMed(peers.map(r => r[k]).filter(v => k !== 'pe' || (v > 0 && v < 300))))}</i></td>`).join('')}</tr></tbody></table>`;
    host.querySelectorAll('th.sortable').forEach(th => th.onclick = () => { if (sk === th.dataset.k) dir *= -1; else { sk = th.dataset.k; dir = sk === 'symbol' ? 1 : -1; } FH.peerSort = sk; draw(); });
    host.querySelectorAll('tr[data-sym]').forEach(tr => tr.onclick = () => { if ($('#fhQ')) fhOpen(tr.dataset.sym); }); };
  if (!peers.length) { host.innerHTML = '<div class="empty">No peers found.</div>'; return; } draw();
}

/* ---------------- valuation built for each industry ---------------- */
function fhValuation(v) {
  const host = $('#fhVal'); if (!host) return;
  const st = FH.val[v.kind] = FH.val[v.kind] || {r: FH_R[v.kind] / 100, g2: 0.05, years: 25, mult: 8, tax: 0.3};
  const r = st.r, lf = v.fin[v.fin.length - 1] || {}, sh = v.shares || (lf.share_capital ? lf.share_capital / 100 : null), ps = x => isNum(x) && sh ? x / sh : null;
  const roe = isNum(v.roe) ? v.roe : null, payout = isNum(v.dps) && v.eps > 0 ? Math.min(1, v.dps / v.eps) : 0.4;
  const g1 = st.g1 ?? Math.max(0, Math.min(0.12, isNum(roe) ? roe * (1 - payout) : 0.05)), g2 = Math.min(st.g2, r - 0.01);
  const M = [], add = (name, val, how, note) => { if (isNum(val) && isFinite(val) && val > 0) M.push({name, val, how, note}); else M.push({name, val: null, how, note: note || 'needs figures not available yet'}); };
  const relPB = isNum(v.secPB) && v.bv > 0 ? v.secPB * v.bv : null, relPE = isNum(v.secPE) && v.eps > 0 ? v.secPE * v.eps : null;
  const jpb = isNum(roe) && r > g2 && v.bv > 0 ? v.bv * Math.max(0, (roe - g2) / (r - g2)) : null;
  const ri5 = () => { if (!(isNum(roe) && v.bv > 0)) return null; let bv = v.bv, val = v.bv, ni = 0; for (let y = 1; y <= 5; y++) { ni = roe * bv; val += (ni - r * bv) / (1 + r) ** y; bv += ni * (1 - payout); } return val + (roe - r) * bv * 0.6 / (1 + r - 0.6) / (1 + r) ** 5; };   // persistence 0.6 after year 5
  const ddm2 = () => { if (!(v.dps > 0)) return null; let d = v.dps, val = 0; for (let y = 1; y <= 5; y++) { d *= 1 + g1; val += d / (1 + r) ** y; } return val + d * (1 + g2) / (r - g2) / (1 + r) ** 5; };
  const dcf2 = cf => { if (!(cf > 0)) return null; let c = cf, val = 0; for (let y = 1; y <= 5; y++) { c *= 1 + g1; val += c / (1 + r) ** y; } return val + c * (1 + g2) / (r - g2) / (1 + r) ** 5; };
  const k = v.kind, checks = [];
  if (FH_BANKISH(k)) {
    add('Justified P/B', jpb, 'BVPS × (ROE − g) / (r − g): what a bank earning this ROE is worth against its cost of equity');
    add('Residual income (5 years + fade)', ri5(), 'BVPS + Σ (ROE − r) × BV discounted; excess return fades after year 5');
    add('Two-stage dividend discount', ddm2(), `DPS grows ${fhPct(g1)} for 5 years (ROE × retention), then ${fhPct(g2)}`);
    add(`${FH_KIND_NAME[k].split(' (')[0]} P/B × BVPS`, relPB, 'median P/B of the same class');
    add(`${FH_KIND_NAME[k].split(' (')[0]} P/E × EPS`, relPE, 'median P/E of the same class');
    checks.push(['Capital adequacy', isNum(lf.car) ? fhN(lf.car, 2) + '%' : '–', 'NRB minimum 11% (with buffer)'], ['NPL', isNum(lf.npl) ? fhN(lf.npl, 2) + '%' : '–', k === 'mfi' ? 'microfinance stress above 5%' : 'below 3% is healthy'],
      ['Credit-to-deposit', isNum(lf.loans) && lf.deposits ? fhPct(lf.loans / lf.deposits) : '–', 'NRB ceiling 90%'], ['Cost-to-income', isNum(lf.op_income) && lf.op_income ? fhPct((Math.abs(lf.personnel || 0) + Math.abs(lf.other_opex || 0)) / lf.op_income) : '–', 'lower is better']);
  } else if (k === 'nonlife') {
    const np = lf.net_premium, cr = np ? (Math.abs(lf.claims || 0) + Math.abs(lf.personnel || 0) + Math.abs(lf.other_opex || 0)) / np : null;
    const ne = np && isNum(cr) ? (np * (1 - Math.min(cr, 1.2)) + (lf.inv_income || 0)) * (1 - st.tax) : null;
    add('Sector P/B × BVPS', relPB, 'non-life insurers are priced on book value');
    add('Justified P/B', jpb, 'BVPS × (ROE − g) / (r − g)');
    add('Normalised earnings (underwriting + investment)', ne && sh ? ne / sh / r : null, 'net premium × (1 − combined ratio) + investment income, after tax, ÷ r', ne ? '' : 'needs the statements (net premium, claims, expenses)');
    add('Two-stage dividend discount', ddm2(), `DPS grows ${fhPct(g1)} for 5 years, then ${fhPct(g2)}`);
    add('Sector P/E × EPS', relPE, 'median P/E of non-life insurers');
    checks.push(['Combined ratio', fhPct(cr), 'below 100% means underwriting profit'], ['Claim ratio', np ? fhPct(Math.abs(lf.claims || 0) / np) : '–', 'claims ÷ net premium'], ['Investment yield', lf.investments ? fhPct((lf.inv_income || 0) / lf.investments) : '–', 'investment income ÷ investments']);
  } else if (k === 'life') {
    const ev = v.act?.ev, nbv = v.act?.nbv;
    add('Embedded value per share', ps(ev), 'from the actuarial report (net worth + value of in-force business)', 'admin adds the actuarial figures in Company sites & documents');
    add(`Appraisal value (EV + ${st.mult}× new business)`, isNum(ev) && isNum(nbv) ? ps(ev + st.mult * nbv) : null, 'EV + multiple × value of one year of new business', 'needs embedded value and new-business value');
    add('Sector P/B × BVPS', relPB, 'median P/B of life insurers');
    add('Justified P/B', jpb, 'BVPS × (ROE − g) / (r − g)');
    add('Two-stage dividend discount', ddm2(), `DPS grows ${fhPct(g1)} for 5 years, then ${fhPct(g2)}`);
    checks.push(['P / EV', isNum(ev) && v.ltp ? fhN(v.ltp / ps(ev), 2) : '–', 'below 1 trades under embedded value'], ['Investment yield', lf.investments ? fhPct((lf.inv_income || 0) / lf.investments) : '–', 'investment income ÷ investments']);
  } else if (k === 'hydro') {
    const dep = ps(Math.abs(lf.depreciation || 0)), cash = isNum(v.eps) ? v.eps + (dep || 0) : null, ann = n => (1 - (1 + r) ** -n) / r;
    add(`Licence-life cash flow (${st.years} years)`, cash > 0 ? cash * ann(st.years) : null, 'EPS + depreciation per share, flat, until the generation licence ends (no value after)', dep ? '' : 'depreciation not read yet: EPS only');
    add('Two-stage dividend discount', ddm2(), `DPS grows ${fhPct(g1)} for 5 years, then ${fhPct(g2)}`);
    add('Hydropower P/B × BVPS', relPB, 'median P/B of hydropower companies');
    add('Hydropower P/E × EPS', relPE, 'median P/E of hydropower companies');
    const ebitda = (lf.ebit || 0) + Math.abs(lf.depreciation || 0), debt = lf.borrowings || 0;
    checks.push(['Debt / equity', lf.total_equity ? fhN(debt / lf.total_equity, 2) : '–', 'project debt is usually high early on'], ['Interest coverage', lf.finance_cost ? fhN((lf.ebit || 0) / Math.abs(lf.finance_cost), 2) + '×' : '–', 'EBIT ÷ finance cost'], ['EBITDA margin', lf.revenue ? fhPct(ebitda / lf.revenue) : '–', 'tariff and generation drive it']);
  } else {
    const fcf = isNum(lf.cfo) ? lf.cfo - Math.abs(lf.capex || 0) : null;
    add('Two-stage DCF (free cash flow)', dcf2(ps(fcf)), `cash from operations − capex, grows ${fhPct(g1)} for 5 years, then ${fhPct(g2)}`, fcf ? '' : 'needs the cash-flow statement');
    add('Earnings power value', v.eps > 0 ? v.eps / r : null, 'EPS ÷ r: value of today\'s earnings with no growth');
    add('Graham number', v.graham, '√(22.5 × EPS × BVPS)');
    add(`${FH_KIND_NAME[k]} P/E × EPS`, relPE, 'median P/E of the sector');
    add(`${FH_KIND_NAME[k]} P/B × BVPS`, relPB, 'median P/B of the sector');
    if (k !== 'invest') checks.push(['Gross margin', lf.revenue ? fhPct((lf.gross_profit || 0) / lf.revenue) : '–', 'pricing power'], ['Current ratio', lf.current_liabilities ? fhN(lf.current_assets / lf.current_liabilities, 2) : '–', 'above 1.2 is comfortable'], ['Debt / equity', lf.total_equity ? fhN((lf.borrowings || 0) / lf.total_equity, 2) : '–', 'leverage'], ['Inventory turnover', lf.inventories ? fhN(Math.abs(lf.cogs || 0) / lf.inventories, 1) + '×' : '–', k === 'trading' ? 'key for traders' : 'working capital']);
    else checks.push(['Price / book (net assets)', fhN(v.pb, 2), 'investment companies trade against net asset value']);
  }
  const ok = M.filter(m => isNum(m.val)), avgV = ok.length ? ok.reduce((s, m) => s + m.val, 0) / ok.length : null, up = x => isNum(x) && isNum(v.ltp) ? x / v.ltp - 1 : null;
  const inp = (id, lab, val, step) => `<label class="sub">${lab} <input id="${id}" type="number" step="${step}" value="${val}" style="width:64px"></label>`;
  host.innerHTML = `<div class="chead"><div><h2>Valuation · ${esc(FH_KIND_NAME[k])}</h2><p class="sub">Methods chosen for this industry. Change the cost of equity and growth to test them.</p></div>
      <div class="ctrls">${inp('fvR', 'Cost of equity r %', (r * 100).toFixed(1), 0.5)}${inp('fvG1', 'Growth, years 1-5 %', (g1 * 100).toFixed(1), 0.5)}${inp('fvG2', 'Long-run growth %', (g2 * 100).toFixed(1), 0.5)}${k === 'hydro' ? inp('fvN', 'Licence years left', st.years, 1) : ''}${k === 'life' ? inp('fvM', 'New-business multiple', st.mult, 1) : ''}</div></div>
    <div class="tw"><table class="tbl"><thead><tr><th>Method</th><th>How</th><th class="num">Value / share</th><th class="num">vs price</th></tr></thead><tbody>
      ${M.map(m => { const u = up(m.val); return `<tr><td><b>${m.name}</b></td><td class="sub">${m.how}${m.note ? ` <i>(${m.note})</i>` : ''}</td><td class="num">${isNum(m.val) ? 'Rs ' + fmt(m.val, 0) : '–'}</td><td class="num">${isNum(u) ? `<span class="chip ${u > 0 ? 'up' : 'dn'}">${u > 0 ? '+' : ''}${fhPct(u, 0)}</span>` : ''}</td></tr>`; }).join('')}
      <tr class="fh-med"><td><b>Average of available methods</b></td><td class="sub">${ok.length} of ${M.length}</td><td class="num"><b>${isNum(avgV) ? 'Rs ' + fmt(avgV, 0) : '–'}</b></td><td class="num"><b>${fhPct(up(avgV), 0)}</b></td></tr></tbody></table></div>
    ${checks.length ? `<h3>Industry checks${lf.fy ? ' · ' + esc(lf.fy) : ''}</h3><div class="fh-grid">${checks.map(([a, b, c]) => `<div class="fh-m"><span>${a}</span><b>${b}</b><i>${c}</i></div>`).join('')}</div>` : ''}
    <p class="sub">Price Rs ${fhN(v.ltp)} · EPS ${fhN(v.eps)} · BVPS ${fhN(v.bv)} · DPS ${fhN(v.dps)} · ROE ${fhPct(roe)} · payout ${fhPct(payout, 0)}. Estimates from published figures and your inputs; not investment advice.</p>
    <div class="fh-cta${FH.det === v.sym && labOk() ? ' open' : ''}"><div class="fh-cta-txt"><span class="fh-cta-tag">${labOk() ? 'Research workspace' : '🔒 Research workspace members'}</span>
      <b>Detailed ${esc(FH_KIND_NAME[k].replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()))} model</b><span>${k === 'hydro' ? 'Project-finance DCF for every project: rivers and basins on the map, PPA tariffs, generation, royalty, tax holiday, licence expiry, debt service.' : FH_BANKISH(k) ? 'Five-year projection under NRB rules: loan and deposit growth, CAR and CD limits, provisioning, distributable profit, excess return, DDM and justified P/B.' : k === 'life' ? 'Embedded value and appraisal value from the actuarial figures, with sensitivities.' : k === 'nonlife' ? 'Combined ratio, float and solvency driven valuation with scenarios.' : 'Working-capital DCF, EV/EBITDA and P/E against peers, with scenarios.'}</span></div>
      <button class="btn fh-cta-btn" id="fhDetBtn">${!labOk() ? 'Log in to open' : FH.det === v.sym ? 'Hide the model' : 'Open the model →'}</button></div><div id="fhDet" style="display:grid;gap:18px"></div>`;
  $('#fhDetBtn').onclick = () => {
    if (!labOk()) { FH.detWant = v.sym; const d = $('#fhDet'); d.innerHTML = `<div class="lab-wrap">${labAuthCard('The detailed valuation models are part of the Research workspace. Sign up or log in to open them.')}</div>`; labAuthWire(d); d.scrollIntoView({behavior: 'smooth', block: 'center'}); return; }
    FH.det = FH.det === v.sym ? null : v.sym; fhValuation(v); if (FH.det) $('#fhDet').scrollIntoView({behavior: 'smooth', block: 'start'}); };
  if (FH.detWant === v.sym && labOk()) { FH.det = v.sym; FH.detWant = null; fhValuation(v); return; }   // just logged in from this button
  if (FH.det === v.sym && labOk()) fhDetailed($('#fhDet'), v);
  const num_ = (id, f) => { const el = $(id); if (el) el.onchange = () => { f(parseFloat(el.value)); fhValuation(v); }; };
  num_('#fvR', x => st.r = Math.max(0.02, (x || FH_R[k]) / 100)); num_('#fvG1', x => st.g1 = (x || 0) / 100); num_('#fvG2', x => st.g2 = (x || 0) / 100); num_('#fvN', x => st.years = Math.max(1, Math.round(x || 25))); num_('#fvM', x => st.mult = Math.max(0, x || 8));
}

/* statements: annual rows (company_financials, from Google Sheets or annual reports) or quarterly rows (Google Sheets) */
function fhFinancials(fin, kind, sym) {
  const host = $('#fhFin'); if (!host) return;
  const sx = FH.stx[sym] || {}, qs = (sx.quarters || []).slice().sort((a, b) => (a.fy + a.q) < (b.fy + b.q) ? -1 : 1);
  if (!fin.length && !qs.length) { host.innerHTML = `<h2>Financial statements</h2><div class="empty">No statements reviewed for this company yet.</div>`; return; }
  const per = qs.length && (FH.finPer === 'quarterly' || !fin.length) ? 'quarterly' : 'annual', R = per === 'quarterly' ? qs.slice(-8) : fin.slice(-6);
  const head = R.map(r => r.q ? `${r.fy} Q${r.q}` : r.fy), U = 1e6, d = (a, b) => isNum(a) && isNum(b) && b !== 0 ? a / b : null, ab = x => isNum(x) ? Math.abs(x) : x;
  const fmtV = (code, v) => { const u = (FIN_ITEMS[code] || [])[2] || 'Rs'; return !isNum(v) ? '–' : u === 'Rs' ? fmt(v / U, 1) : u === '%' || u === 'times' || u === 'Rs/share' || u === 'Rs/kWh' ? fmt(v, 2) : fmt(v, 0); };
  const codes = st => Object.keys(FIN_ITEMS).filter(k => FIN_ITEMS[k][1] === st && R.some(r => isNum(r[k]))).concat(typeof RP_ITEMS !== 'undefined' ? RP_ITEMS.filter(([k, , s_]) => s_ === st && !FIN_ITEMS[k] && R.some(r => isNum(r[k]))).map(x => x[0]) : []);
  const lab = k => (FIN_ITEMS[k] || (typeof RP_ITEMS !== 'undefined' ? (RP_ITEMS.find(x => x[0] === k) || []).slice(1) : []))[0] || k;
  const tbl = (st, name) => { const L = codes(st); return L.length ? `<h3>${name}</h3><div class="tw"><table class="tbl"><thead><tr><th>${st === 'kpi' || st === 'per' ? '' : 'Rs million'}</th>${head.map(f => `<th class="num">${esc(f)}</th>`).join('')}</tr></thead><tbody>
    ${L.map(k => `<tr><td>${esc(lab(k))}${['%', 'times', 'count', 'MW', 'GWh', 'Rs/kWh', 'Rs/share', 'shares', '% of face value'].includes((FIN_ITEMS[k] || [])[2]) ? ` <span class="sub">(${esc(FIN_ITEMS[k][2])})</span>` : ''}</td>${R.map(r => `<td class="num">${fmtV(k, r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''; };
  const socie = R.map((r, i) => { const o = isNum(r.equity_open) ? r.equity_open : i ? R[i - 1].total_equity : null, c = isNum(r.equity_close) ? r.equity_close : r.total_equity, p = r.net_profit, dv = isNum(r.dividends_paid) ? -Math.abs(r.dividends_paid) : null;
    return {o, p, oci: r.oci, dv, iss: (r.bonus_issue || 0) + (r.right_issue || 0) || null, oth: isNum(o) && isNum(c) && isNum(p) ? c - o - p - (dv || 0) - (r.oci || 0) - ((r.bonus_issue || 0) + (r.right_issue || 0)) : null, c}; });
  const RT = {bank: [['Net interest margin (NII / assets)', r => d(r.nii, r.total_assets), 1], ['Cost-to-income', r => d(ab(r.personnel) + ab(r.other_opex || 0), r.op_income), 1], ['Credit-to-deposit', r => isNum(r.cd_ratio) ? r.cd_ratio / 100 : d(r.loans, r.deposits), 1], ['ROA', r => d(r.net_profit, r.total_assets), 1], ['ROE', r => d(r.net_profit, r.total_equity), 1], ['NPL', r => isNum(r.npl) ? r.npl / 100 : null, 1], ['Capital adequacy', r => isNum(r.car) ? r.car / 100 : null, 1], ['Spread', r => isNum(r.spread) ? r.spread / 100 : null, 1], ['Equity / assets', r => d(r.total_equity, r.total_assets), 1], ['Provision cost / loans', r => d(r.impairment, r.loans), 1]],
    ins: [['Claim ratio', r => d(ab(r.claims), r.net_premium), 1], ['Expense ratio', r => d(ab(r.commission || 0) + ab(r.personnel || 0) + ab(r.other_opex || 0), r.net_premium), 1], ['Combined ratio', r => d(ab(r.claims || 0) + ab(r.commission || 0) + ab(r.personnel || 0) + ab(r.other_opex || 0), r.net_premium), 1], ['Retention (net / gross premium)', r => d(r.net_premium, r.gross_premium), 1], ['Investment yield', r => d(r.inv_income, r.investments), 1], ['ROE', r => d(r.net_profit, r.total_equity), 1], ['Solvency', r => r.solvency ?? null, 0], ['Reserves / equity', r => d(r.ins_reserves, r.total_equity), 0]],
    hydro: [['EBITDA margin', r => d((r.ebit || 0) + ab(r.depreciation || 0), r.revenue), 1], ['Net margin', r => d(r.net_profit, r.revenue), 1], ['Debt / equity', r => d(r.borrowings, r.total_equity), 0], ['Interest coverage', r => d(r.ebit, ab(r.finance_cost)), 0], ['ROE', r => d(r.net_profit, r.total_equity), 1], ['Revenue per MW (Rs mn)', r => isNum(r.capacity_mw) && r.capacity_mw ? r.revenue / r.capacity_mw / 1e6 : null, 0], ['Plant load (energy / MW-year)', r => isNum(r.generation_gwh) && r.capacity_mw ? r.generation_gwh * 1000 / (r.capacity_mw * 8760) : null, 1], ['Cash from operations / profit', r => d(r.cfo, r.net_profit), 0]],
    hotel: [['EBITDA margin', r => d((r.ebit || 0) + ab(r.depreciation || 0), r.revenue), 1], ['Net margin', r => d(r.net_profit, r.revenue), 1], ['Occupancy', r => isNum(r.occupancy) ? r.occupancy / 100 : null, 1], ['RevPAR (Rs)', r => isNum(r.arr) && isNum(r.occupancy) ? r.arr * r.occupancy / 100 : null, 0], ['Debt / equity', r => d(r.borrowings, r.total_equity), 0], ['ROE', r => d(r.net_profit, r.total_equity), 1]],
    corp: [['Gross margin', r => d(r.gross_profit, r.revenue), 1], ['EBIT margin', r => d(r.ebit, r.revenue), 1], ['Net margin', r => d(r.net_profit, r.revenue), 1], ['Current ratio', r => d(r.current_assets, r.current_liabilities), 0], ['Quick ratio', r => d((r.current_assets || 0) - (r.inventories || 0), r.current_liabilities), 0], ['Debt / equity', r => d(r.borrowings, r.total_equity), 0], ['Interest coverage', r => d(r.ebit, ab(r.finance_cost)), 0], ['Asset turnover', r => d(r.revenue, r.total_assets), 0], ['Inventory days', r => isNum(r.inventories) && r.cogs ? r.inventories / ab(r.cogs) * 365 : null, 0], ['Receivable days', r => isNum(r.receivables) && r.revenue ? r.receivables / r.revenue * 365 : null, 0], ['ROE', r => d(r.net_profit, r.total_equity), 1], ['ROCE', r => d(r.ebit, (r.total_equity || 0) + (r.borrowings || 0)), 1], ['Cash from operations / profit', r => d(r.cfo, r.net_profit), 0]]};
  const rat = FH_BANKISH(kind) ? RT.bank : ['life', 'nonlife'].includes(kind) ? RT.ins : kind === 'hydro' ? RT.hydro : kind === 'hotel' ? RT.hotel : RT.corp;
  host.innerHTML = `<div class="chead"><div><h2>Financial statements</h2><p class="sub">${esc(sx.source === 'Google Sheets' ? 'From the company financials kept by the administrator (Google Sheets)' : 'Read from annual reports')}, reviewed before publishing. Amounts in Rs million.${per === 'quarterly' ? ' Quarterly flows are year-to-date, as in the quarterly reports.' : ''}</p></div>
      ${qs.length && fin.length ? `<div class="ctrls"><div class="seg" id="fhFinPer"><button data-v="annual" aria-pressed="${per === 'annual'}">Annual</button><button data-v="quarterly" aria-pressed="${per === 'quarterly'}">Quarterly</button></div></div>` : ''}</div>
    <h3>Key ratios · ${esc(FH_KIND_NAME[kind])}</h3><div class="tw"><table class="tbl"><thead><tr><th>Ratio</th>${head.map(f => `<th class="num">${esc(f)}</th>`).join('')}</tr></thead><tbody>
      ${rat.map(([l, f, pct]) => `<tr><td>${l}</td>${R.map(r => { const x = f(r); return `<td class="num">${isNum(x) && isFinite(x) ? (pct ? fhPct(x) : fmt(x, 2)) : '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
    ${tbl('sopl', 'Statement of profit or loss (SOPL)')}${tbl('sofp', 'Statement of financial position (SOFP)')}${tbl('socf', 'Statement of cash flows (SOCF)')}
    <h3>Statement of changes in equity (SOCIE)</h3><div class="tw"><table class="tbl"><thead><tr><th>Rs million</th>${head.map(f => `<th class="num">${esc(f)}</th>`).join('')}</tr></thead><tbody>
      ${[['Opening equity', 'o'], ['Profit for the period', 'p'], ['Other comprehensive income', 'oci'], ['Dividends paid', 'dv'], ['Shares issued (bonus, right)', 'iss'], ['Other movements', 'oth'], ['Closing equity', 'c']].map(([l, k]) => `<tr${k === 'c' ? ' class="fh-med"' : ''}><td>${l}</td>${socie.map(x => `<td class="num">${isNum(x[k]) ? fmt(x[k] / U, 1) : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${tbl('per', 'Per share and dividends')}${tbl('kpi', 'Industry figures')}`;
  const sw = $('#fhFinPer'); if (sw) sw.onclick = e => { const b = e.target.closest('button'); if (!b) return; FH.finPer = b.dataset.v; fhFinancials(fin, kind, sym); };
}

/* company details from the sheet; hydropower: river basin, projects table and map */
function fhInfoCard(sym, kind) {
  const host = $('#fhInfo'), sx = FH.stx[sym]; if (!host || !sx) return;
  const info = sx.info || {}, P = sx.projects || [], n = x => { const v = parseFloat(String(x ?? '').replace(/,/g, '')); return isFinite(v) ? v : null; };
  const show = Object.entries({basin: 'River basin', river: 'Main river', mw: 'Installed MW', uc_mw: 'Under construction MW', licence_end: 'Licence expiry', district: 'District', class: 'Class', stars: 'Star rating', location: 'Location', products: 'Main products'}).filter(([k]) => info[k] != null && info[k] !== '');
  if (!show.length && !P.length) return;
  host.hidden = false;
  const byBasin = {}; P.forEach(p => { const b = p['River basin'] || 'Not given'; byBasin[b] = (byBasin[b] || 0) + (n(p.MW) || 0); });
  host.innerHTML = `<h2>${kind === 'hydro' ? 'Projects and river basins' : 'Company details'}</h2>
    ${show.length ? `<div class="fh-grid">${show.map(([k, l]) => `<div class="fh-m"><span>${l}</span><b>${esc(String(info[k]))}</b></div>`).join('')}</div>` : ''}
    ${P.length ? `<div class="grid2" style="margin-top:14px"><div><h3>Capacity by river basin (MW)</h3><div class="cv short"><canvas id="fhBasin"></canvas></div></div><div><h3>Project locations</h3><div id="fhMap"></div></div></div>
      <div class="tw"><table class="tbl"><thead><tr><th>Project</th><th class="num">MW</th><th>River</th><th>Basin</th><th>District</th><th>Status</th><th class="num">COD</th><th class="num">Licence ends</th><th class="num">Design energy GWh</th></tr></thead><tbody>
      ${P.map(p => `<tr><td><b>${esc(p.Project || '')}</b></td><td class="num">${fhN(n(p.MW), 1)}</td><td>${esc(p.River || '')}</td><td>${esc(p['River basin'] || '')}</td><td>${esc(p.District || '')}</td><td>${esc(p.Status || '')}</td><td class="num">${esc(p['COD year (AD)'] ?? '')}</td><td class="num">${esc(p['Licence end year (AD)'] ?? '')}</td><td class="num">${fhN(n(p['Design energy GWh']), 1)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  if (P.length) { const t = T(), B = Object.entries(byBasin).sort((a, b) => b[1] - a[1]);
    mk('fhBasin', {type: 'bar', data: {labels: B.map(x => x[0]), datasets: [bar('MW', B.map(x => x[1]), t.s[0], {maxBarThickness: 20})]}, options: {indexAxis: 'y', plugins: {legend: {display: false}}, scales: {x: {beginAtZero: true}, y: {grid: {display: false}}}}});
    if (typeof npMapSvg === 'function') try { npMapSvg($('#fhMap'), {points: P.map(p => ({name: p.Project, lat: n(p.Latitude), lon: n(p.Longitude), mw: n(p.MW), status: p.Status, river: p.River, district: p.District})).map(p => { if (!(isNum(p.lat) && isNum(p.lon)) && typeof npDistrict === 'function') { const dd = npDistrict(p.district); if (dd) { p.lat = dd.c[1]; p.lon = dd.c[0]; } } return p; }), hiRivers: P.map(p => p.River).filter(Boolean)}); } catch (e) { $('#fhMap').innerHTML = '<div class="empty">Map not available.</div>'; } }
}

/* the detailed sector models (sectorval.js), fed from the reviewed statements instead of a PDF */
function fhDetailed(host, v) {
  const sym = v.sym, fin = v.fin, sx = FH.stx[sym] || {}, a = fin[fin.length - 1] || {}, b = fin[fin.length - 2] || {};
  const items = {}; new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (isNum(a[k]) || isNum(b[k])) items[k] = {cur: isNum(a[k]) ? a[k] : null, prev: isNum(b[k]) ? b[k] : null}; });
  const type = FH_BANKISH(v.kind) ? (v.kind === 'mfi' ? 'microfinance' : 'bank') : v.kind === 'hydro' ? 'hydro' : v.kind;
  Object.assign(RP, {sym, fy: a.fy || '', name: sx.source || 'statements', pages: [], shares: v.shares || (isNum(a.shares) ? a.shares : null), price: v.ltp ?? null});
  RP.st = {items, unit: 1, found: {sofp: 1, sopl: 1, socf: 1}, type, mined: {npl: a.npl, car: a.car, shares: RP.shares, ev: v.act?.ev, vif: v.act?.vif, nbv: v.act?.nbv}};
  VAL.sym = sym; SV.sym = sym; SV.loadedFor = null;
  if (v.kind === 'hydro') { const n = x => { const y = parseFloat(String(x ?? '').replace(/,/g, '')); return isFinite(y) ? y : null; };
    SV.projects = (sx.projects || []).map((p, i) => ({key: 'g' + i, name: p.Project || `Project ${i + 1}`, mw: n(p.MW) || 0, river: p.River || '', basin: p['River basin'] || '', district: p.District || '', lat: n(p.Latitude), lon: n(p.Longitude), status: p.Status || 'Operating',
      cod: n(p['COD year (AD)']), end: n(p['Licence end year (AD)']), e: n(p['Design energy GWh']), dry: n(p['Dry-season energy %']), cost: n(p['Project cost Rs mn']), own: n(p['Ownership %']) ?? 100, src: 'sheet'}));
    SV.projSym = sym; }
  const reins = /^(NRIC|HRL)$/.test(sym) || /reinsur/i.test(FH.co[sym]?.name || '');
  const sec = reins ? 'reins' : {bankA: 'cbank', bankB: 'dbank', bankC: 'finance', mfi: 'mfi', life: 'life', nonlife: 'nonlife', hydro: 'hydro', mfg: 'mfg', trading: 'trading'}[v.kind] || 'general';
  host.innerHTML = ''; const box = document.createElement('div'); box.style.cssText = 'display:grid;gap:18px'; host.appendChild(box);
  try { if (sec === 'general') valGeneral(box); else if (sec === 'hydro') svHydro(box, sym); else if (BK_CLASS[sec]) svBank(box, sec, sym); else if (sec === 'nonlife' || sec === 'reins') svNonlife(box, sym, sec === 'reins'); else if (sec === 'life') svLife(box, sym); else svCorp(box, sec, sym); }
  catch (e) { box.innerHTML = `<div class="empty">The detailed model could not start: ${esc(e.message)}</div>`; }
}

/* ======================= ADMIN: Company data review ======================= */
const AF = {rows: null, sel: new Set()};
async function renderFundReview() {
  const p = $('#p-afund'); const local = Store.mode === 'server';
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Company data review</h2><p class="sub">New NEPSE data (reports, dividends, shareholding, prices) and statements read from annual reports wait here. Nothing reaches the website until you approve it and publish.</p></div>
      <div class="ctrls"><button class="btn small ghost" id="afRef">↻ Refresh</button></div></div>
    ${local ? '' : '<p class="msg warn">Review works on the admin computer (start-windows.bat), where the scraped files are.</p>'}
    <div class="msg" id="afMsg"></div><div id="afList"><div class="empty">Loading…</div></div></div>
    <div class="card wide" id="afPrev" hidden></div>
    <div class="card wide" id="afBatch"></div>
    <div class="card wide" id="afSt"></div>
    <div class="card wide"><h2>Publish</h2><p class="sub">After approving, publish from the admin computer: <code>python scrapers\\push_to_github.py --market</code> (company data, statements and documents). Daily updates: the 12:00 task downloads new NEPSE data into this review list.</p></div>`;
  $('#afRef').onclick = () => { AF.rows = null; renderFundReview(); };
  if (!local) { $('#afList').innerHTML = ''; return; }
  try { AF.rows = (await apiReview('api/review/fund')).companies; } catch (e) { $('#afList').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  afDrawList(); fhBatch($('#afBatch')); afStatements();
}
async function apiReview(path, body) {
  const r = await fetch(path, {method: body ? 'POST' : 'GET', headers: authHeaders({'Content-Type': 'application/json'}), body: body ? JSON.stringify(body) : undefined});
  const j = await r.json().catch(() => ({ok: false, error: 'No answer from the server'})); if (!j.ok) throw new Error(j.error || 'Failed'); return j;
}
function afDrawList() {
  const R = AF.rows || [], host = $('#afList'), n = s => R.filter(r => r.status === s).length;
  if (!R.length) { host.innerHTML = '<div class="empty">Nothing waiting. Run <code>python scrapers\\fundamentals_update.py</code> (the daily task does it at 12:00).</div>'; return; }
  host.innerHTML = `<div class="readout"><span>New <b>${n('new')}</b></span><span>Changed <b>${n('changed')}</b></span><span>No change <b>${n('same')}</b></span>
      <button class="btn small" id="afAll">Approve all new and changed</button><button class="btn small ghost" id="afSel">Approve ticked</button><button class="btn small ghost" id="afRej">Reject ticked</button></div>
    <div class="tw" style="max-height:520px;overflow:auto"><table class="tbl"><thead><tr><th><input type="checkbox" id="afChkAll" aria-label="Tick all"></th><th>Symbol</th><th>Company</th><th>Status</th><th>What is new</th><th class="num">EPS</th><th class="num">BVPS</th><th class="num">Price</th><th></th></tr></thead><tbody>
    ${R.map(r => `<tr><td><input type="checkbox" data-s="${esc(r.symbol)}" ${AF.sel.has(r.symbol) ? 'checked' : ''}></td><td><b>${esc(r.symbol)}</b></td><td>${esc(r.name || '')}<br><span class="sub">${esc(r.sector || '')}</span></td>
      <td>${r.status === 'new' ? '<span class="chip up">New</span>' : r.status === 'changed' ? '<span class="chip nt">Changed</span>' : '<span class="sub">no change</span>'}</td>
      <td class="sub">${[r.new_reports.length ? 'reports: ' + r.new_reports.join(', ') : '', r.changed_reports.length ? 'revised: ' + r.changed_reports.join(', ') : '', r.new_dividends.length ? 'dividends: ' + r.new_dividends.join(', ') : ''].filter(Boolean).join('<br>') || (r.status === 'new' ? r.reports + ' reports' : '')}</td>
      <td class="num">${fhN(r.eps)}</td><td class="num">${fhN(r.nwps)}</td><td class="num">${fhN(r.price)}</td><td><button class="btn small ghost" data-prev="${esc(r.symbol)}">Preview</button></td></tr>`).join('')}</tbody></table></div>`;
  host.querySelectorAll('input[data-s]').forEach(c => c.onchange = () => c.checked ? AF.sel.add(c.dataset.s) : AF.sel.delete(c.dataset.s));
  $('#afChkAll').onchange = e => { host.querySelectorAll('input[data-s]').forEach(c => { c.checked = e.target.checked; c.onchange(); }); };
  const act = async body => { msg('#afMsg', 'Saving…'); try { const j = await apiReview('api/review/fund', body); msg('#afMsg', `${j.approved || 0} approved, ${j.rejected || 0} rejected. Publish with push_to_github.py --market.`, 'ok'); AF.sel.clear(); FH.idx = null; FH.co = {}; AF.rows = (await apiReview('api/review/fund')).companies; afDrawList(); } catch (e) { msg('#afMsg', e.message, 'err'); } };
  $('#afAll').onclick = () => act({approve: R.filter(r => r.status !== 'same').map(r => r.symbol)});
  $('#afSel').onclick = () => AF.sel.size ? act({approve: [...AF.sel]}) : msg('#afMsg', 'Tick companies first.', 'warn');
  $('#afRej').onclick = () => { if (AF.sel.size && confirm(`Reject ${AF.sel.size} companies? Their new data is dropped until the next download.`)) act({reject: [...AF.sel]}); };
  host.querySelectorAll('[data-prev]').forEach(b => b.onclick = async () => { const box = $('#afPrev'); box.hidden = false; box.innerHTML = `<div class="chead"><h2>Preview · ${esc(b.dataset.prev)}</h2><button class="btn small ghost" id="afPx">Close</button></div><div id="afPrevBody"></div>`;
    $('#afPx').onclick = () => { box.hidden = true; }; delete FH.co['new:' + b.dataset.prev]; await renderCompany({host: $('#afPrevBody'), sym: b.dataset.prev, staged: true}); box.scrollIntoView({behavior: 'smooth'}); });
}
/* statements read from PDFs wait here until approved; approved ones are written to data/market/statements/SYM.json */
function afStatements() {
  const host = $('#afSt'), rows = (ds('company_financials')?.rows || []).filter(r => r.approved === false).sort((a, b) => (a.symbol + a.fy).localeCompare(b.symbol + b.fy));
  host.innerHTML = `<div class="chead"><div><h2>Statements waiting for approval (${rows.length})</h2><p class="sub">Read from annual-report PDFs. Compare with NEPSE's own EPS before approving; a big gap usually means a misread table.</p></div>
    ${rows.length ? '<div class="ctrls"><button class="btn small" id="asAll">Approve all that match NEPSE</button></div>' : ''}</div>
    ${rows.length ? `<div class="tw" style="max-height:480px;overflow:auto"><table class="tbl"><thead><tr><th>Symbol</th><th>FY</th><th class="num">Line items</th><th class="num">Total assets</th><th class="num">Profit</th><th class="num">EPS read</th><th class="num">EPS on NEPSE</th><th>Check</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => { const n = RP_ITEMS.filter(([k]) => isNum(r[k])).length, ne = afNepseEps(r.symbol, r.fy), gap = isNum(r.eps) && ne ? Math.abs(r.eps / ne - 1) : null; r._gap = gap;
        return `<tr><td><b>${esc(r.symbol)}</b></td><td>${esc(r.fy)}</td><td class="num">${n}</td><td class="num">${fhRs(r.total_assets)}</td><td class="num">${fhRs(r.net_profit)}</td><td class="num">${fhN(r.eps)}</td><td class="num">${fhN(ne)}</td>
          <td>${gap == null ? '<span class="sub">no EPS to compare</span>' : gap < 0.15 ? '<span class="chip up">matches</span>' : `<span class="chip dn">${fhPct(gap, 0)} apart</span>`}</td>
          <td style="white-space:nowrap"><button class="btn small" data-ok="${i}">Approve</button> <button class="btn small ghost" data-no="${i}">Delete</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Nothing waiting.</div>'}`;
  const approve = async list => { const syms = [...new Set(list.map(r => r.symbol))]; list.forEach(r => { r.approved = true; });
    for (const s of syms) { const all = (ds('company_financials')?.rows || []).filter(r => r.symbol === s && r.approved !== false).map(({_m, approved, ...x}) => x); await apiReview('api/review/statements', {symbol: s, rows: all}); }
    await persist(true); FH.st = {}; afStatements(); toast(`${list.length} statements approved. Publish with --market.`); };
  host.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => approve([rows[+b.dataset.ok]]).catch(e => toast(e.message)));
  host.querySelectorAll('[data-no]').forEach(b => b.onclick = async () => { const r = rows[+b.dataset.no], d = ds('company_financials'); d.rows = d.rows.filter(x => x !== r); await persist(true); afStatements(); });
  const all = $('#asAll'); if (all) all.onclick = () => approve(rows.filter(r => r._gap != null && r._gap < 0.15)).catch(e => toast(e.message));
}
function afNepseEps(sym, fy) { const co = FH.co[sym] || FH.co['new:' + sym]; const r = (co?.reports || []).find(x => x.fy === fy && (x.type === 'annual' || x.q === 4)); return r?.eps ?? null; }

/* read every downloaded NEPSE report PDF with the annual-report reader (reports.js) */
async function fhBatch(box) {
  const ix = await srcJson('data/market/reports/index.json').catch(() => null), files = ix?.files || {};
  const syms = Object.keys(files), n = syms.reduce((s, k) => s + files[k].filter(f => /_AR_/i.test(f)).length, 0);
  box.innerHTML = `<div class="chead"><div><h2>Read annual-report PDFs</h2><p class="sub">${syms.length ? `${n} annual-report PDFs downloaded for ${syms.length} companies (${esc(ix.updated || '')}).` : 'No report PDFs downloaded yet: run <code>python scrapers\\fundamentals_update.py --pdf annual</code>.'} Each PDF is read in full; SOPL, SOFP and SOCF are found and mapped. Results wait below for approval.</p></div>
    ${syms.length ? `<div class="ctrls"><label class="opchk"><input type="checkbox" id="fhRe"> Read again those already read</label><button class="btn small" id="fhRun">Read all</button><button class="btn small" id="fhStop" hidden>Stop</button></div>` : ''}</div>
    <div id="fhProg" class="sub"></div><div id="fhLog" class="log" style="max-height:240px;overflow:auto"></div>`;
  const run = $('#fhRun'); if (!run) return;
  run.onclick = async () => {
    if (FH.busy) return; FH.busy = true; FH.stop = false; run.disabled = true; $('#fhStop').hidden = false; $('#fhStop').onclick = () => { FH.stop = true; };
    const again = $('#fhRe').checked, saved = new Set((ds('company_financials')?.rows || []).map(r => r.symbol + '|' + r.fy));
    const jobs = syms.flatMap(sym => files[sym].filter(f => /_AR_/i.test(f)).map(f => ({sym, f, fy: (/\/(\d{4})-(\d{2})_/.exec(f) || []).slice(1, 3).join('/')})));
    let ok = 0, skip = 0, bad = 0, i = 0; const log = (cls, t) => $('#fhLog').insertAdjacentHTML('afterbegin', `<div class="${cls}">${t}</div>`), keep = {...RP};
    for (const j of jobs) {
      i++; if (FH.stop) break; $('#fhProg').textContent = `${i} / ${jobs.length}: ${j.sym} ${j.fy}…  (${ok} read, ${skip} skipped, ${bad} not readable)`;
      if (!j.fy || (!again && saved.has(j.sym + '|' + j.fy))) { skip++; continue; }
      try {
        const res = await fetch(j.f); if (!res.ok) throw new Error('file not found');
        const file = new File([await res.blob()], j.f.split('/').pop(), {type: 'application/pdf'}), co = await fhCompany(j.sym, true) || await fhCompany(j.sym);
        Object.assign(RP, {sym: j.sym, fy: j.fy, type: 'auto', basis: 'auto', unit: 'auto', lang: 'auto', price: co?.price?.ltp ?? null, shares: co?.shares ?? null, name: file.name, ai: '', langStats: {}});
        RP.pages = await rpReadFile(file); rpParse();
        const found = Object.keys(RP.st.found || {}); if (!found.length || Object.keys(RP.st.items || {}).length < 4) throw new Error('statements not found in the text (scanned images or unusual layout)');
        await rpSave(rpRatios(), true);
        const row = (ds('company_financials')?.rows || []).find(r => r.symbol === j.sym && r.fy === j.fy); if (row) row.approved = false;
        ok++; saved.add(j.sym + '|' + j.fy); log('pos', `✓ ${esc(j.sym)} ${esc(j.fy)}: ${found.map(k => k.toUpperCase()).join(', ')} · ${Object.keys(RP.st.items).length} line items`);
      } catch (e) { bad++; log('neg', `✗ ${esc(j.sym)} ${esc(j.fy)}: ${esc(e.message).slice(0, 160)}`); }
      await new Promise(r => setTimeout(r, 0));
    }
    await persist(true); Object.assign(RP, keep); FH.busy = false; run.disabled = false; $('#fhStop').hidden = true;
    $('#fhProg').innerHTML = `<b>Done:</b> ${ok} read, ${skip} skipped, ${bad} not readable. Review them below.`; afStatements();
  };
}

/* ======================= ADMIN: Company sites & documents ======================= */
const AD = {reg: null, ix: null};
async function renderDocsAdmin() {
  const p = $('#p-adocs'), local = Store.mode === 'server';
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Company sites & documents</h2><p class="sub">Company websites to scan, document links to read (for example Nepal Insurance Authority publications), actuarial reports for insurers. What is found waits here for approval; approved items show on the company page or the Insurance page after you publish.</p></div></div>
    ${local ? '' : '<p class="msg warn">This works on the admin computer (start-windows.bat).</p>'}<div class="msg" id="adMsg"></div></div>
    <div class="card wide" id="adAdd"></div><div class="card wide" id="adUp"></div><div class="card wide" id="adTables"></div><div class="card wide" id="adFound"></div><div class="card wide" id="adSites"></div>
    <div class="card wide"><h2>Run and publish</h2><p class="sub">Scan websites and read the links: <code>python scrapers\\company_docs.py</code> (tables need <code>pip install pdfplumber</code> once). Publish what you approved: <code>python scrapers\\push_to_github.py --market --sources</code>.</p></div>`;
  if (!local) return;
  try { AD.reg = (await apiReview('api/review/registry')).registry; AD.ix = (await apiReview('api/review/docs')).index || {}; } catch (e) { msg('#adMsg', e.message, 'err'); return; }
  const idx = await fhIndex(); adAdd(idx); adUpload(idx); adTables(); adFound(); adSites(idx);
}
const adSaveReg = async () => { const j = await apiReview('api/review/registry', AD.reg); AD.reg = j.registry; FH.docs = null; toast('Saved'); };
function adAdd(idx) {
  const host = $('#adAdd'), L = AD.reg.sources || [];
  host.innerHTML = `<h2>Document links</h2><p class="sub">Add a PDF link. Tick "tables" to take its tables out for the Insurance page (e.g. NIA statistics). Links with a company show on that company's page.</p>
    <form class="form" id="adF" style="grid-template-columns:2fr 1.4fr 1fr 1fr 1fr auto"><div class="f"><label>Link (PDF)</label><input name="url" type="url" required placeholder="https://nia.gov.np/uploads/publication/....pdf"></div>
      <div class="f"><label>Title</label><input name="title" placeholder="e.g. NIA insurance statistics Shrawan 2083"></div>
      <div class="f"><label>Company (optional)</label><input name="symbol" list="adSyms" placeholder="symbol"><datalist id="adSyms">${idx.map(c => `<option value="${esc(c.symbol)}">${esc(c.name || '')}</option>`).join('')}</datalist></div>
      <div class="f"><label>Type</label><select name="type"><option value="stats">Statistics / publication</option><option value="annual">Annual report</option><option value="quarterly">Quarterly report</option><option value="actuarial">Actuarial report</option><option value="other">Other</option></select></div>
      <div class="f"><label>Tables</label><select name="tables"><option value="none">Do not extract</option><option value="insurance">For the Insurance page</option></select></div>
      <div class="f" style="align-self:end"><button class="btn small" type="submit">Add</button></div></form>
    ${L.filter(x => x.kind !== 'upload').length ? `<div class="tw"><table class="tbl"><thead><tr><th>Title</th><th>Company</th><th>Type</th><th>Tables</th><th>Shown on site</th><th></th></tr></thead><tbody>${L.map((x, i) => x.kind === 'upload' ? '' : `<tr><td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></td><td>${esc(x.symbol || '–')}</td><td>${esc(x.type || '')}</td><td>${esc(x.tables || 'none')}</td>
      <td><input type="checkbox" data-ap="${i}" ${x.approved ? 'checked' : ''} ${x.symbol ? '' : 'disabled'} aria-label="Show on the company page"></td><td><button class="btn small ghost" data-del="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
  $('#adF').onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.symbol = (d.symbol || '').trim().toUpperCase();
    AD.reg.sources = AD.reg.sources || []; AD.reg.sources.push({id: Math.random().toString(36).slice(2, 12), kind: 'link', url: d.url.trim(), title: d.title.trim(), symbol: d.symbol || null, type: d.type, tables: d.tables, approved: false, date: new Date().toISOString().slice(0, 10)});
    try { await adSaveReg(); adAdd(idx); msg('#adMsg', 'Added. Run company_docs.py to download and read it.', 'ok'); } catch (er) { msg('#adMsg', er.message, 'err'); } };
  host.querySelectorAll('[data-ap]').forEach(c => c.onchange = async () => { AD.reg.sources[+c.dataset.ap].approved = c.checked; await adSaveReg().catch(e => msg('#adMsg', e.message, 'err')); });
  host.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Remove this link?')) return; AD.reg.sources.splice(+b.dataset.del, 1); await adSaveReg().catch(e => msg('#adMsg', e.message, 'err')); adAdd(idx); });
}
function adUpload(idx) {
  const host = $('#adUp'), ins = idx.filter(c => /insurance/i.test(c.sector || '')), act = AD.reg.actuarial || {}, ups = (AD.reg.sources || []).filter(x => x.kind === 'upload');
  host.innerHTML = `<h2>Actuarial reports (insurers)</h2><p class="sub">Upload an insurer's actuarial valuation report. It shows on that company's page under Documents, and the figures you enter feed the life-insurance valuation (embedded value, appraisal value).</p>
    <form class="form" id="adU" style="grid-template-columns:1.2fr .8fr 1.6fr 1fr 1fr 1fr auto"><div class="f"><label>Insurer</label><select name="symbol" required>${(ins.length ? ins : idx).map(c => `<option value="${esc(c.symbol)}">${esc(c.symbol)} · ${esc(c.name || '')}</option>`).join('')}</select></div>
      <div class="f"><label>Fiscal year</label><input name="fy" placeholder="2081/82" required></div><div class="f"><label>PDF</label><input name="file" type="file" accept=".pdf" required></div>
      <div class="f"><label>Embedded value (Rs)</label><input name="ev" inputmode="decimal" placeholder="optional"></div><div class="f"><label>Value of in-force (Rs)</label><input name="vif" inputmode="decimal" placeholder="optional"></div><div class="f"><label>New-business value (Rs)</label><input name="nbv" inputmode="decimal" placeholder="optional"></div>
      <div class="f" style="align-self:end"><button class="btn small" type="submit">Upload</button></div></form>
    ${ups.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Insurer</th><th>FY</th><th>File</th><th class="num">Embedded value</th><th class="num">VIF</th><th class="num">NBV</th></tr></thead><tbody>${ups.map(x => { const a = act[x.symbol] || {}; return `<tr><td><b>${esc(x.symbol)}</b></td><td>${esc(x.fy || '')}</td><td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></td><td class="num">${fhRs(a.ev)}</td><td class="num">${fhRs(a.vif)}</td><td class="num">${fhRs(a.nbv)}</td></tr>`; }).join('')}</tbody></table></div>` : ''}`;
  $('#adU').onsubmit = async e => { e.preventDefault(); const f = e.target, file = f.file.files[0]; if (!file) return; msg('#adMsg', 'Uploading…');
    try { const b64 = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(',')[1]); rd.onerror = no; rd.readAsDataURL(file); });
      await apiReview('api/review/upload', {symbol: f.symbol.value, fy: f.fy.value.trim(), type: 'actuarial', title: `Actuarial report ${f.fy.value.trim()}`, b64});
      const n = x => { const v = parseFloat(String(x || '').replace(/,/g, '')); return isFinite(v) ? v : null; }, ev = n(f.ev.value), vif = n(f.vif.value), nbv = n(f.nbv.value);
      AD.reg = (await apiReview('api/review/registry')).registry;
      if (ev != null || vif != null || nbv != null) { AD.reg.actuarial = AD.reg.actuarial || {}; AD.reg.actuarial[f.symbol.value] = {ev, vif, nbv, fy: f.fy.value.trim()}; await adSaveReg(); }
      msg('#adMsg', 'Uploaded. Publish with --market.', 'ok'); adUpload(idx); } catch (er) { msg('#adMsg', er.message, 'err'); } };
}
function adTables() {
  const host = $('#adTables'), T_ = AD.ix.tables || {}, list = Object.entries(T_).flatMap(([sid, t]) => (t.list || []).map(e => ({sid, src: t.source, target: t.target, ...e})));
  host.innerHTML = `<h2>Tables taken out of PDFs (${list.length})</h2><p class="sub">Approve a table to show it on the ${'Insurance'} page. Preview first: PDF tables can come out with merged or split columns.</p>
    ${list.length ? `<div class="tw" style="max-height:420px;overflow:auto"><table class="tbl"><thead><tr><th>Source</th><th>Table</th><th class="num">Rows × cols</th><th>Status</th><th></th></tr></thead><tbody>${list.map((e, i) => `<tr><td>${esc(e.src || '')}</td><td>${esc(e.title)}</td><td class="num">${e.rows} × ${e.cols}</td><td>${e.status === 'approved' ? '<span class="chip up">On the site</span>' : e.status === 'rejected' ? '<span class="sub">rejected</span>' : '<span class="chip nt">New</span>'}</td>
      <td style="white-space:nowrap"><button class="btn small ghost" data-pv="${i}">Preview</button> <button class="btn small" data-ta="${i}">Approve</button> <button class="btn small ghost" data-tr="${i}">Reject</button></td></tr>`).join('')}</tbody></table></div><div id="adTPrev"></div>` : '<div class="empty">None yet. Add a link with "For the Insurance page" and run company_docs.py.</div>'}`;
  const set = async (e, status) => { try { await apiReview('api/review/docs', {tables: [{sid: e.sid, n: e.n, status}]}); AD.ix = (await apiReview('api/review/docs')).index || {}; adTables(); toast(status === 'approved' ? 'Added to the Insurance page. Publish with --sources.' : 'Rejected'); } catch (er) { msg('#adMsg', er.message, 'err'); } };
  host.querySelectorAll('[data-ta]').forEach(b => b.onclick = () => set(list[+b.dataset.ta], 'approved'));
  host.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => set(list[+b.dataset.tr], 'rejected'));
  host.querySelectorAll('[data-pv]').forEach(b => b.onclick = async () => { const e = list[+b.dataset.pv], tb = await srcJson(e.path).catch(() => null), box = $('#adTPrev'); if (!tb) return;
    box.innerHTML = `<h3>${esc(tb.title)}</h3><div class="tw" style="max-height:320px;overflow:auto"><table class="tbl"><thead><tr>${tb.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${tb.rows.slice(0, 40).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; });
}
function adFound() {
  const host = $('#adFound'), F = AD.ix.found || {}, list = Object.entries(F).flatMap(([sym, L]) => L.map(d => ({sym, ...d}))).filter(d => d.status !== 'rejected').sort((a, b) => (a.status === 'new' ? 0 : 1) - (b.status === 'new' ? 0 : 1) || (b.found || '').localeCompare(a.found || ''));
  const nNew = list.filter(d => d.status === 'new').length;
  host.innerHTML = `<h2>Found on company websites (${nNew} new)</h2><p class="sub">PDF links found by scanning each company's website. Approve the useful ones (annual, quarterly, actuarial reports) to list them on the company page.</p>
    ${list.length ? `<div class="tw" style="max-height:420px;overflow:auto"><table class="tbl"><thead><tr><th>Company</th><th>Document</th><th>Type</th><th>Found</th><th>Status</th><th></th></tr></thead><tbody>${list.slice(0, 400).map((d, i) => `<tr><td><b>${esc(d.sym)}</b></td><td><a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title || d.url)}</a></td><td>${esc(d.type)}</td><td>${esc(d.found || '')}</td>
      <td>${d.status === 'approved' ? '<span class="chip up">On the site</span>' : '<span class="chip nt">New</span>'}</td><td style="white-space:nowrap">${d.status !== 'approved' ? `<button class="btn small" data-fa="${i}">Approve</button> ` : ''}<button class="btn small ghost" data-fr="${i}">${d.status === 'approved' ? 'Remove' : 'Reject'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing found yet. Run company_docs.py.</div>'}`;
  const set = async (d, status) => { try { await apiReview('api/review/docs', {found: [{symbol: d.sym, url: d.url, status}]}); AD.ix = (await apiReview('api/review/docs')).index || {}; AD.reg = (await apiReview('api/review/registry')).registry; FH.docs = null; adFound(); } catch (er) { msg('#adMsg', er.message, 'err'); } };
  host.querySelectorAll('[data-fa]').forEach(b => b.onclick = () => set(list[+b.dataset.fa], 'approved'));
  host.querySelectorAll('[data-fr]').forEach(b => b.onclick = () => set(list[+b.dataset.fr], 'rejected'));
}
function adSites(idx) {
  const host = $('#adSites'), S = AD.reg.sites || {};
  host.innerHTML = `<details class="panel"><summary><b>Company websites</b> (${idx.length}) · NEPSE's listed website is used unless you set another</summary><div><div class="tw" style="max-height:460px;overflow:auto"><table class="tbl"><thead><tr><th>Symbol</th><th>Company</th><th>Website to scan</th></tr></thead><tbody>
    ${idx.map(c => `<tr><td><b>${esc(c.symbol)}</b></td><td>${esc(c.name || '')}</td><td><input data-site="${esc(c.symbol)}" value="${esc(S[c.symbol] || '')}" placeholder="from NEPSE" style="width:100%"></td></tr>`).join('')}</tbody></table></div>
    <div class="actions"><button class="btn small" id="adSiteSave">Save websites</button></div></div></details>`;
  $('#adSiteSave').onclick = async () => { const s = {}; host.querySelectorAll('[data-site]').forEach(i => { if (i.value.trim()) s[i.dataset.site] = i.value.trim(); }); AD.reg.sites = s; await adSaveReg().catch(e => msg('#adMsg', e.message, 'err')); };
}

/* ======================= ADMIN: Financials from Google Sheets ======================= */
const AS = {meta: null, data: {}, open: null};
/* the sector sheets send their figures to the live website (api/sheets, kept in its storage); the admin computer asks it through server.py */
async function shApi(a, body) {
  const key = labStoreGet('nih-lab-admin'); if (!key) throw new Error('Type the admin key (LAB_ADMIN_KEY) in the box above and press Save key.');
  let r; try { r = await fetch('api/sheets?a=' + encodeURIComponent(a), {method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json', 'X-Lab-Admin': key}, body: body ? JSON.stringify(body) : undefined}); }
  catch (e) { throw new Error('No answer from the website.'); }
  const j = await r.json().catch(() => ({ok: false, error: 'No answer from the website (is api/sheets.js pushed and the site redeployed?)'}));
  if (!j.ok) throw new Error(r.status === 403 ? 'Wrong admin key: use the same LAB_ADMIN_KEY as in Vercel.' : j.error || 'Failed'); return j;
}
async function renderSheetsAdmin() {
  const p = $('#p-afin'), local = Store.mode === 'server', key = labStoreGet('nih-lab-admin');
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Financials from Google Sheets</h2><p class="sub">One private Google Sheet per sector, one tab per company. Each sheet sends its figures to the website by itself (every day about 10 am, and with <b>NIH › Update now</b>). They wait here: check the figures and the ratios, then approve. Approved figures show on the company pages at once; no push is needed.</p></div>
      <div class="ctrls">${local ? '<button class="btn small ghost" id="asTpl">Make templates</button>' : ''}<button class="btn small ghost" id="asRef">↻ Refresh</button></div></div>
    <div class="form" style="grid-template-columns:1fr auto"><div class="f"><label for="asKey">Admin key (the LAB_ADMIN_KEY set in Vercel; kept in this browser only)</label><input id="asKey" type="password" value="${esc(key)}" autocomplete="off"></div><div class="f" style="align-self:end"><button class="btn small" id="asKeySave">Save key</button></div></div>
    <div class="msg" id="asMsg"></div><div id="asMode"></div><div id="asList"></div></div>
    <div class="card wide" id="asView" hidden></div>
    <div class="card wide"><h2>Set up a sector sheet (once per sheet)</h2><ol class="sub" style="display:grid;gap:6px;padding-left:20px">
      <li>Once, in Vercel › <b>Settings › Environment Variables</b>: <code>SHEET_KEY</code> (12+ characters) and <code>LAB_ADMIN_KEY</code>, with Upstash Redis connected (the research lab already uses it) › <b>Redeploy</b>.</li>
      <li>${local ? '<b>Make templates</b>, then' : 'On the admin computer, <b>Make templates</b>, then'} <b>Template ⤓</b> for a sector. In Google Drive: <b>New › File upload</b>, open it, <b>File › Save as Google Sheets</b>.</li>
      <li>Keep the sheet <b>private</b>: <b>Share › General access › Restricted</b>. Nobody needs a link; share it only with people who type figures (as Editor).</li>
      <li>In the sheet: <b>Extensions › Apps Script</b>, delete what is there, paste <a href="data/market/templates/NIH-sheets.gs" download>NIH-sheets.gs ⤓</a>, <b>Save</b>, close the tab, reload the sheet.</li>
      <li><b>NIH › Set up</b>, allow access, paste the <code>SHEET_KEY</code>. The key, the website and the sector are kept privately in the script: there is no Settings tab (an old one is removed by <b>NIH › Remove Settings tab and lock Updates</b>). Only the owner sees them, with <b>NIH › Show settings</b>.</li>
      <li>Every day about 10 am the sheet fills its empty cells from the website (light blue, with a note) and sends everything here. <b>NIH › Update now</b> does it at once. The <b>Updates</b> tab in the sheet and the table above show each run.</li></ol></div>`;
  $('#asRef').onclick = () => { AS.meta = null; AS.data = {}; renderSheetsAdmin(); };
  $('#asKeySave').onclick = () => { labStoreSet('nih-lab-admin', $('#asKey').value.trim()); toast('Key saved in this browser'); AS.meta = null; renderSheetsAdmin(); };
  if ($('#asTpl')) $('#asTpl').onclick = async () => { msg('#asMsg', 'Making templates from the company list…'); try { const j = await apiReview('api/review/templates', {}); msg('#asMsg', `${j.templates.length} templates made (${j.templates.reduce((s, t) => s + t.companies, 0)} company tabs).`, 'ok'); AS.tpl = null; renderSheetsAdmin(); } catch (e) { msg('#asMsg', e.message, 'err'); } };
  if (!AS.tpl) AS.tpl = ((await srcJson('data/market/templates/index.json').catch(() => null)) || {}).templates || [];
  if (!key) { msg('#asMsg', 'Type the admin key (the LAB_ADMIN_KEY you set in Vercel) and press Save key.', 'warn'); return; }
  msg('#asMsg', 'Loading from the website…');
  try { AS.meta = await shApi('list'); msg('#asMsg', ''); } catch (e) { msg('#asMsg', e.message, 'err'); return; }
  approvalMode('#asMode', AS.meta.cfg, async c => { const j = await shApi('admin_cfg', c); AS.meta.cfg = j.cfg; }, 'figures sent by the sheets');
  asList();
}
function asList() {
  const M = AS.meta, tp = Object.fromEntries((AS.tpl || []).map(t => [t.key, t]));
  $('#asList').innerHTML = `<div class="tw"><table class="tbl"><thead><tr><th>Sector</th><th>Template</th><th>Last sent by the sheet</th><th class="num">Companies</th><th class="num">Approved</th><th class="num">Changed since approval</th><th></th></tr></thead><tbody>
    ${M.sectors.map(s => { const st = M.staged[s.key], ap = st ? Object.keys(st.approved || {}).length : 0, waiting = st ? st.companies.length - ap : 0;
      return `<tr><td><b>${esc(s.name)}</b></td>
        <td>${tp[s.key] ? `<a href="${esc(tp[s.key].file)}" download>Template ⤓</a> <span class="sub">(${tp[s.key].companies})</span>` : '<span class="sub">–</span>'}</td>
        <td class="sub">${st ? esc(String(st.read).replace('T', ' ')) + ' UTC' : 'nothing yet'}${st?.problems?.length ? `<br><span class="neg">${st.problems.length} problem(s)</span>` : ''}</td><td class="num">${st ? st.companies.length : '–'}</td>
        <td class="num">${st ? ap : '–'}</td><td class="num">${st ? (st.changed ? `<span class="neg">${st.changed}</span>` : 0) : '–'}</td>
        <td style="white-space:nowrap">${st ? `<button class="btn small${waiting ? '' : ' ghost'}" data-open="${s.key}">Review${waiting ? ` (${waiting})` : ''}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <h3 style="margin:18px 0 4px">Sheet settings and automatic fill</h3>
    <p class="sub">Each sheet's settings (website, sector, key) are kept privately in its script, not in any tab. This is the status the script sends with each run. The key itself is never shown.</p>
    <div class="tw"><table class="tbl"><thead><tr><th>Sector</th><th>Sector name in script</th><th>Key</th><th>Daily update</th><th>Last run (Nepal time)</th><th class="num">Cells filled</th><th>Status</th></tr></thead><tbody>
    ${M.sectors.map(s => { const st = M.staged[s.key], a = st?.auto;
      const bad = !st ? 'Not set up: Apps Script, then NIH › Set up' : !a ? 'Old script: paste the new NIH-sheets.gs' : a.Key && a.Key !== 'set' ? 'Key missing: NIH › Set up'
        : a['Daily update'] === 'off' ? 'Daily update off: NIH › Set up' : +a.Errors ? `${a.Errors} error(s): see the Updates tab` : st.problems?.length ? st.problems[0] : '';
      return `<tr><td><b>${esc(s.name)}</b></td><td>${a?.Sector ? esc(a.Sector) : '–'}</td><td>${a?.Key ? (a.Key === 'set' ? '<span class="pos">🔒 set (private)</span>' : '<span class="neg">missing</span>') : '–'}</td>
        <td>${a?.['Daily update'] ? esc(a['Daily update']) : '–'}</td><td class="sub">${a?.When ? esc(String(a.When).replace('T', ' ')) : '–'}</td><td class="num">${a ? fmt(+a['Cells filled'] || 0, 0) : '–'}</td>
        <td>${bad ? `<span class="${st ? 'neg' : 'sub'}">${esc(bad)}</span>` : '<span class="pos">OK</span>'}</td></tr>`; }).join('')}</tbody></table></div>`;
  $('#asList').querySelectorAll('[data-open]').forEach(b => b.onclick = () => asReview(b.dataset.open));
}
/* checks a filled company tab: the balance sheet balances, NII adds up, EPS agrees with NEPSE */
function asChecks(sym, periods, fam) {
  const out = [], co = FH.co[sym] || FH.co['new:' + sym], tol = (a, b, t = 0.01) => isNum(a) && isNum(b) && Math.abs(a - b) <= Math.abs(b) * t + 1;
  Object.entries(periods).forEach(([lab, x]) => {
    if (isNum(x.total_assets) && isNum(x.total_liabilities) && isNum(x.total_equity)) out.push([lab, 'Assets = liabilities + equity', tol(x.total_assets, x.total_liabilities + x.total_equity, 0.005)]);
    if (isNum(x.nii) && isNum(x.interest_income) && isNum(x.interest_expense)) out.push([lab, 'NII = interest income − expense', tol(x.nii, x.interest_income - Math.abs(x.interest_expense))]);
    if (isNum(x.gross_profit) && isNum(x.revenue) && isNum(x.cogs)) out.push([lab, 'Gross profit = revenue − cost of sales', tol(x.gross_profit, x.revenue - Math.abs(x.cogs))]);
    const m = /^(\d{4}\/\d{2})(?: Q([1-4]))?$/.exec(lab), rep = (co?.reports || []).find(r => m && r.fy === m[1] && (m[2] ? r.q === +m[2] && r.type === 'quarterly' : r.type === 'annual' || r.q === 4));
    if (rep && isNum(x.eps) && isNum(rep.eps)) out.push([lab, `EPS ${fmt(x.eps, 2)} vs NEPSE ${fmt(rep.eps, 2)}`, tol(x.eps, rep.eps, 0.1)]);
  });
  return out;
}
async function asReview(key) {
  const box = $('#asView'); box.hidden = false; box.innerHTML = '<div class="empty">Loading…</div>';
  let d = AS.data[key]; if (!d) { try { d = (await shApi('get', {key})).data; } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } } AS.data[key] = d;
  const sec = AS.meta.sectors.find(s => s.key === key), syms = Object.keys(d.companies).sort(), ap = d.approved || {};
  await Promise.all(syms.map(s => fhCompany(s).then(c => c || fhCompany(s, true))));
  const rows = syms.map(s => { const P = d.companies[s].periods, labs = Object.keys(P).sort(), ck = asChecks(s, P, sec.family), bad = ck.filter(c => !c[2]).length;
    return {s, labs, ann: labs.filter(l => !/Q/.test(l)).length, q: labs.filter(l => /Q/.test(l)).length, items: Object.values(P).reduce((a, x) => a + Object.keys(x).length, 0), ck, bad, done: d.hash ? !!ap[s] && ap[s] === d.hash[s] : ap[s] === d.read}; });
  box.innerHTML = `<div class="chead"><div><h2>Review · ${esc(sec.name)}</h2><p class="sub">Sent ${esc(String(d.read).replace('T', ' '))} UTC · ${syms.length} companies · ${(d.projects || []).length} projects. Checks: balance sheet balances, NII / gross profit add up, EPS within 10% of NEPSE.</p></div>
      <div class="ctrls"><button class="btn small" id="asApOk">Approve all that pass</button><button class="btn small ghost" id="asApAll">Approve all</button><button class="btn small ghost" id="asX">Close</button></div></div>
    ${d.problems?.length ? `<p class="msg warn">${d.problems.map(esc).join('<br>')}</p>` : ''}
    <div class="tw" style="max-height:460px;overflow:auto"><table class="tbl"><thead><tr><th>Symbol</th><th class="num">Annual</th><th class="num">Quarters</th><th class="num">Figures</th><th>Checks</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><b>${esc(r.s)}</b></td><td class="num">${r.ann}</td><td class="num">${r.q}</td><td class="num">${r.items}</td>
      <td>${!r.ck.length ? '<span class="sub">nothing to check</span>' : r.bad ? `<span class="chip dn">${r.bad} of ${r.ck.length} fail</span>` : `<span class="chip up">${r.ck.length} pass</span>`}</td>
      <td>${r.done ? '<span class="chip up">approved</span>' : ap[r.s] ? '<span class="chip nt">changed since approval</span>' : '<span class="chip nt">new</span>'}</td>
      <td style="white-space:nowrap"><button class="btn small ghost" data-see="${esc(r.s)}">See</button> <button class="btn small" data-ap="${esc(r.s)}">Approve</button></td></tr>`).join('')}</tbody></table></div><div id="asDet"></div>`;
  $('#asX').onclick = () => { box.hidden = true; };
  const approve = async list => { if (!list.length) return toast('Nothing to approve'); try { const j = await shApi('approve', {key, symbols: list}); toast(`${j.approved} approved: on the company pages now`); FH.st = {}; FH.stx = {}; AS.data[key] = null; AS.meta = await shApi('list'); asList(); asReview(key); } catch (e) { msg('#asMsg', e.message, 'err'); } };
  $('#asApOk').onclick = () => approve(rows.filter(r => !r.bad && !r.done).map(r => r.s));
  $('#asApAll').onclick = () => approve(rows.filter(r => !r.done).map(r => r.s));
  box.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => approve([b.dataset.ap]));
  box.querySelectorAll('[data-see]').forEach(b => b.onclick = () => { const r = rows.find(x => x.s === b.dataset.see), P = d.companies[r.s].periods, labs = r.labs, kind = FH_KIND(sec.name);
    const fin = labs.filter(l => !/Q/.test(l)).map(l => ({...P[l], fy: l})), qs = labs.filter(l => /Q/.test(l)).map(l => ({...P[l], fy: l.slice(0, 7), q: +l.slice(-1)}));
    FH.stx[r.s] = {source: 'Google Sheets', quarters: qs, info: Object.fromEntries(Object.entries(d.info?.[r.s] || {}).map(([k, v]) => [{'River basin': 'basin', 'Main river': 'river', 'Installed MW': 'mw', 'District': 'district'}[k] || k, v])), projects: (d.projects || []).filter(p => p.Symbol === r.s)};
    $('#asDet').innerHTML = `<h3>${esc(r.s)}: checks</h3>${r.ck.length ? `<ul class="fh-pc">${r.ck.map(c => `<li style="color:${c[2] ? 'var(--good)' : 'var(--crit)'}">${c[2] ? '✓' : '✗'} ${esc(c[0])}: ${esc(c[1])}</li>`).join('')}</ul>` : '<p class="sub">Fill total assets, liabilities, equity and EPS to get checks.</p>'}<div id="fhInfo" hidden></div><div id="fhFin"></div>`;
    fhInfoCard(r.s, kind); fhFinancials(fin, kind, r.s); $('#asDet').scrollIntoView({behavior: 'smooth'}); });
}
