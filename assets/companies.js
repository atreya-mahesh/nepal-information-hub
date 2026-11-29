/* Admin › Data › Company financials: manual financials for NEPSE companies that are not covered yet, with editable
   categories (sectors). Each save updates `company_manual` (the figures you typed) and refreshes the company's row in
   `stock_fundamentals`, so Fundamental, Valuation (incl. Fama–French), RRG sectors and screeners use it at once. */
'use strict';
const COMP = {q: '', show: 'missing', edit: null};
const NEPSE_SECTORS = ['Commercial Banks', 'Development Banks', 'Finance', 'Microfinance', 'Life Insurance', 'Non Life Insurance', 'Hydro Power', 'Manufacturing And Processing', 'Hotels And Tourism', 'Tradings', 'Investment', 'Mutual Fund', 'Others', 'Corporate Debenture', 'Government Bonds', 'Promoter Share', 'Preference Share'];
const COMP_COLS = [['fy', 'Fiscal year', 'text'], ['symbol', 'Symbol', 'text'], ['name', 'Company name', 'text'], ['sector', 'Category / sector', 'text'], ['paidup', 'Paid-up capital (Rs)', 'num'], ['shares', 'Listed shares', 'num'],
  ['revenue', 'Total income / revenue (Rs)', 'num'], ['profit', 'Net profit (Rs)', 'num'], ['equity', 'Shareholders\' equity / net worth (Rs)', 'num'], ['assets', 'Total assets (Rs)', 'num'], ['eps', 'EPS (Rs)', 'num'], ['bvps', 'Book value per share (Rs)', 'num'],
  ['dps', 'Cash dividend per share (Rs)', 'num'], ['bonus', 'Bonus share %', 'num'], ['npl', 'NPL % (banks)', 'num'], ['car', 'CAR % (banks)', 'num'], ['note', 'Remarks', 'text']];
function compDs() {
  if (!ds('company_manual')) Store.db.datasets.company_manual = {id: 'company_manual', title: 'Company financials (manual entry)', group: 'Stock market', period: 'fy-cat', cols: COMP_COLS.map(([k, label, t]) => ({k, label, t, ...(k === 'fy' || k === 'symbol' ? {key: true} : {})})), keys: ['fy', 'symbol'], rows: [], source: 'Admin dashboard (manual entry)', unit: 'Rs', cat: 'symbol', custom: true};
  const d = ds('company_manual'); COMP_COLS.forEach(([k, label, t]) => { if (!d.cols.some(c => c.k === k)) d.cols.push({k, label, t}); }); return d;
}
const compCats = () => { const s = Store.db.site; if (!Array.isArray(s.categories) || !s.categories.length) s.categories = NEPSE_SECTORS.slice(); return s.categories; };
function compLastClose(sym) { const r = (ds('stock_ohlc')?.rows || []).filter(x => x.symbol === sym && isNum(x.close)); return r.length ? r[r.length - 1].close : null; }
function compToFund(m) {
  const ltp = compLastClose(m.symbol), shares = m.shares || (m.paidup ? m.paidup / 100 : null), eps = isNum(m.eps) ? m.eps : (isNum(m.profit) && shares ? m.profit / shares : null), bvps = isNum(m.bvps) ? m.bvps : (isNum(m.equity) && shares ? m.equity / shares : null);
  const r = {asof: new Date().toISOString().slice(0, 10), symbol: m.symbol, sector: m.sector || '', ltp, eps, bvps, dps: m.dps ?? null};
  if (ltp && eps) r.pe = +(ltp / eps).toFixed(2); if (ltp && bvps) r.pb = +(ltp / bvps).toFixed(2); if (eps != null && bvps) r.roe = +(eps / bvps * 100).toFixed(2);
  if (isNum(m.profit) && isNum(m.assets) && m.assets) r.roa = +(m.profit / m.assets * 100).toFixed(2); if (ltp && isNum(m.dps)) r.dy = +(m.dps / ltp * 100).toFixed(2); if (eps && isNum(m.dps)) r.payout = +(m.dps / eps * 100).toFixed(2);
  if (eps > 0 && bvps > 0 && ltp) r.graham_disc = +((Math.sqrt(22.5 * eps * bvps) / ltp - 1) * 100).toFixed(2);
  return r;
}
function renderCompAdmin() {
  const p = $('#p-acomp'), d = compDs(), cats = compCats(), fund = ds('stock_fundamentals'), have = new Set([...(fund?.rows || []).map(r => r.symbol), ...d.rows.map(r => r.symbol)]);
  const co = Market.companies || {}, listed = Object.entries(co).filter(([, v]) => !v.status || v.status === 'A').map(([s, v]) => ({s, ...v}));
  const lastOf = s => d.rows.filter(r => r.symbol === s).sort((a, b) => String(a.fy) < String(b.fy) ? -1 : 1).pop();
  const all = uniq([...listed.map(x => x.s), ...have]).sort();
  const q = COMP.q.toUpperCase(), list = all.filter(s => (!q || s.includes(q) || String(co[s]?.name || '').toUpperCase().includes(q)) && (COMP.show === 'all' || COMP.show === 'manual' ? (COMP.show === 'all' || d.rows.some(r => r.symbol === s)) : !have.has(s) && (!co[s] || /equity/i.test(co[s].type || 'Equity'))));
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Company financials</h2><p class="sub">Add the financials of NEPSE companies that the fundamentals dataset does not cover yet. Each save refreshes the company in <b>Fundamental</b>, <b>Valuation</b> (including Fama–French), the screeners and the RRG sectors. ${listed.length ? `${listed.length} active listed securities come from NEPSE's company list (updated automatically).` : 'The full NEPSE company list appears here once the automatic NEPSE update has run.'}</p></div>
      <div class="ctrls"><button class="btn primary" id="cpNew">+ Add company financials</button></div></div>
    <div class="ctrls" style="flex-wrap:wrap"><input id="cpQ" type="search" placeholder="Search symbol or name" value="${esc(COMP.q)}"><div class="seg" id="cpShow"><button data-v="missing" aria-pressed="${COMP.show === 'missing'}">Missing financials</button><button data-v="manual" aria-pressed="${COMP.show === 'manual'}">Entered here</button><button data-v="all" aria-pressed="${COMP.show === 'all'}">All</button></div><span class="sub">${list.length} companies</span></div>
    <div class="tbl" style="margin-top:8px"><table><thead><tr><th class="txt">Symbol</th><th class="txt">Company</th><th class="txt">Category</th><th class="txt">Latest FY</th><th>EPS</th><th>BVPS</th><th>Shares</th><th></th></tr></thead><tbody>${list.slice(0, 400).map(s => { const m = lastOf(s), f = fund?.rows.filter(r => r.symbol === s).pop();
      return `<tr><td class="txt"><b>${esc(s)}</b></td><td class="txt">${esc(m?.name || co[s]?.name || '')}</td><td class="txt">${esc(m?.sector || f?.sector || co[s]?.sector || '')}</td><td class="txt">${esc(m?.fy || (f ? 'fundamentals ' + f.asof : ''))}</td><td class="num">${fmt(m?.eps ?? f?.eps, 2)}</td><td class="num">${fmt(m?.bvps ?? f?.bvps, 2)}</td><td class="num">${fmt(m?.shares, 0)}</td><td class="txt"><button class="btn small" data-e="${esc(s)}">${m ? 'Edit' : 'Add'}</button></td></tr>`; }).join('') || '<tr><td class="txt" colspan="8">Nothing to show.</td></tr>'}</tbody></table>${list.length > 400 ? '<p class="sub">Showing 400; search to narrow.</p>' : ''}</div></div>
    <div id="cpForm"></div>
    <div class="card wide"><h2>Categories</h2><p class="sub">One per line. Used by the company form and shown on the user dashboard. Renaming a category here also renames it on every company that uses it.</p><textarea id="cpCats" rows="8" style="width:100%">${esc(cats.join('\n'))}</textarea><div class="actions"><button class="btn" id="cpCatSave">Save categories</button><span id="cpCatMsg"></span></div></div>`;
  $('#cpQ').oninput = e => { COMP.q = e.target.value; renderCompAdmin(); $('#cpQ').focus(); $('#cpQ').setSelectionRange(99, 99); };
  seg('#cpShow', v => { COMP.show = v; renderCompAdmin(); });
  $('#cpNew').onclick = () => compForm({}); p.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const s = b.dataset.e, m = lastOf(s), f = fund?.rows.filter(r => r.symbol === s).pop(); compForm(m ? {...m} : {symbol: s, name: co[s]?.name, sector: f?.sector || co[s]?.sector, eps: f?.eps, bvps: f?.bvps, dps: f?.dps}); });
  $('#cpCatSave').onclick = async () => { const old = compCats().slice(), nu = uniq($('#cpCats').value.split('\n').map(x => x.trim()).filter(Boolean));
    if (old.length === nu.length) old.forEach((o, i) => { if (o !== nu[i]) { d.rows.forEach(r => { if (r.sector === o) r.sector = nu[i]; }); (fund?.rows || []).forEach(r => { if (r.sector === o) r.sector = nu[i]; }); } });
    Store.db.site.categories = nu; await persist(true); afterDataChange(); msg('#cpCatMsg', 'Saved.', 'ok'); };
  if (COMP.edit) compForm(COMP.edit);
}
function compForm(m) {
  COMP.edit = m; const cats = compCats(), syms = uniq([...Object.keys(Market.companies || {}), ...(ds('stock_fundamentals')?.rows || []).map(r => r.symbol)]).sort();
  const f = $('#cpForm'); f.innerHTML = `<div class="card wide"><h2>${m.symbol ? esc(m.symbol) + ': ' : ''}company financials</h2><p class="sub">Fill what you have; EPS and book value per share are worked out from net profit, equity and shares when left blank. Amounts in rupees.</p>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${COMP_COLS.map(([k, l, t]) => k === 'sector' ? `<div class="f"><label for="cp_${k}">${l}</label><select id="cp_${k}"><option value=""></option>${uniq([...cats, m.sector].filter(Boolean)).map(c => `<option ${c === m.sector ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`
      : `<div class="f" ${k === 'note' ? 'style="grid-column:1/-1"' : ''}><label for="cp_${k}">${l}${k === 'fy' || k === 'symbol' ? ' *' : ''}</label><input id="cp_${k}" ${t === 'num' ? 'type="number" step="any"' : ''} ${k === 'symbol' ? 'list="cpSyms" style="text-transform:uppercase"' : ''} ${k === 'fy' ? 'placeholder="2081/82"' : ''} value="${esc(m[k] ?? '')}"></div>`).join('')}</div>
    <datalist id="cpSyms">${syms.map(s => `<option value="${esc(s)}">${esc(Market.companies?.[s]?.name || '')}</option>`).join('')}</datalist>
    <div class="actions"><button class="btn primary" id="cpSave">Save</button><button class="btn" id="cpCancel">Close</button>${m.fy && m.symbol && ds('company_manual').rows.some(r => r.symbol === m.symbol && r.fy === m.fy) ? '<button class="btn danger small" id="cpDel">Delete this year</button>' : ''}<span id="cpMsg"></span></div></div>`;
  f.scrollIntoView({behavior: 'smooth', block: 'start'});
  $('#cp_symbol').onchange = e => { const s = e.target.value.trim().toUpperCase(), c = Market.companies?.[s]; if (c) { if (!$('#cp_name').value) $('#cp_name').value = c.name || ''; if (!$('#cp_sector').value && c.sector) { if (![...$('#cp_sector').options].some(o => o.value === c.sector)) $('#cp_sector').add(new Option(c.sector, c.sector)); $('#cp_sector').value = c.sector; } } };
  $('#cpCancel').onclick = () => { COMP.edit = null; f.innerHTML = ''; };
  if ($('#cpDel')) $('#cpDel').onclick = async () => { if (!(await confirmBox('Delete these financials?', `${esc(m.symbol)} ${esc(m.fy)}`, 'Delete'))) return; const d = ds('company_manual'); d.rows = d.rows.filter(r => !(r.symbol === m.symbol && r.fy === m.fy)); await persist(true); afterDataChange(); COMP.edit = null; renderCompAdmin(); };
  $('#cpSave').onclick = async () => { const r = {}; COMP_COLS.forEach(([k, , t]) => { const v = $('#cp_' + k).value.trim(); r[k] = t === 'num' ? (v === '' ? null : +v) : v; }); r.symbol = r.symbol.toUpperCase();
    if (!r.symbol || !r.fy) return msg('#cpMsg', 'Symbol and fiscal year are required.', 'err');
    const d = compDs(); upsert(d, [r]); const fr = compToFund(r), fd = ds('stock_fundamentals');
    if (fd) { fd.rows = fd.rows.filter(x => !(x.symbol === r.symbol && x.asof === fr.asof)); fd.rows.push(Object.fromEntries(Object.entries(fr).filter(([k]) => fd.cols.some(c => c.k === k)))); sortRows(fd); }
    if (r.sector && !compCats().includes(r.sector)) compCats().push(r.sector);
    logChange('Company financials', 'company_manual', `${r.symbol} ${r.fy}`); await persist(true); afterDataChange(); COMP.edit = null; toast(`Saved ${r.symbol} ${r.fy}`); renderCompAdmin(); };
}
