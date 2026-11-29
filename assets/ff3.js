/* Fama–French three-factor model for NEPSE stocks (Stock market › Valuation › Fama–French 3-factor).
   Factors are built every month from the published price data:
     MKT−RF  market excess return (NEPSE index, or an equal-weight composite when the index is not current) minus the 91-day T-bill
     SMB     small minus big: average of the three small portfolios minus the three big ones (2×3 size / book-to-market sort)
     HML     high minus low book-to-market: average of the two value portfolios minus the two growth ones
   The chosen stock's monthly excess return is regressed on the three factors; the betas and the average factor premiums give
   its cost of equity. Size = price × listed shares where shares are known (Company financials), otherwise last month's turnover. */
'use strict';
const FF = {win: 36, prem: 'hist', pm: 7, ps: 2, ph: 2, cache: null};
function ffMonthly() {
  const key = (ds('stock_ohlc')?.rows.length || 0) + '|' + (Store.db.updated || '') + '|' + Object.keys(Market.data?.days || {}).length;
  if (FF.cache && FF.cache.key === key) return FF.cache;
  const by = tsBarsBySymbol(), close = new Map(), turn = new Map(), months = new Set();
  for (const [s, a] of by) { const c = new Map(), t = new Map(); for (const b of a) { const m = b.t.slice(0, 7); c.set(m, b.c); t.set(m, (t.get(m) || 0) + (b.to || 0)); months.add(m); } close.set(s, c); turn.set(s, t); }
  const M = [...months].sort(), ret = new Map();
  for (const [s, c] of close) { const r = new Map(); for (let i = 1; i < M.length; i++) { const a = c.get(M[i - 1]), b = c.get(M[i]); if (a > 0 && b > 0) { const x = b / a - 1; if (x > -0.45 && x < 1) r.set(M[i], x); } } ret.set(s, r); }
  /* risk-free: 91-day T-bill (annual %) by calendar month */
  const rf = new Map(), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  (ds('rates_monthly')?.rows || []).forEach(r => { const mi = MON.indexOf(String(r.month).slice(0, 3)), y = parseInt(String(r.fy), 10); if (mi < 0 || !y || !isNum(r.tbill91)) return; const yy = mi >= 7 ? y : y + 1; rf.set(`${yy}-${String(mi + 1).padStart(2, '0')}`, r.tbill91); });
  const rfLast = [...rf.entries()].sort().pop()?.[1] ?? ds('smi')?.rows.slice(-1)[0]?.i32 ?? 3;
  const rfAt = m => { if (rf.has(m)) return rf.get(m); let best = null; for (const [k, v] of rf) if (k <= m) best = v; return best ?? rfLast; };
  /* fundamentals for size and book-to-market */
  const shares = {}, bvps = {}, sector = {};
  (ds('stock_fundamentals')?.rows || []).slice().sort((a, b) => String(a.asof) < String(b.asof) ? -1 : 1).forEach(r => { if (isNum(r.bvps)) bvps[r.symbol] = r.bvps; else if (isNum(r.pb) && r.pb > 0 && isNum(r.ltp)) bvps[r.symbol] = r.ltp / r.pb; if (r.sector) sector[r.symbol] = r.sector; });
  (ds('company_financials')?.rows || []).forEach(r => { if (isNum(r.shares)) shares[r.symbol] = r.shares; });
  (ds('company_manual')?.rows || []).slice().sort((a, b) => String(a.fy) < String(b.fy) ? -1 : 1).forEach(r => { if (isNum(r.shares)) shares[r.symbol] = r.shares; else if (isNum(r.paidup)) shares[r.symbol] = r.paidup / 100; if (isNum(r.bvps)) bvps[r.symbol] = r.bvps; else if (isNum(r.equity) && shares[r.symbol]) bvps[r.symbol] = r.equity / shares[r.symbol]; if (r.sector) sector[r.symbol] = r.sector; });
  const stocks = [...ret.keys()].filter(s => !INDEX_SYMS.test(s) && !s.startsWith('__') && isNum(bvps[s]) && bvps[s] > 0);
  const useShares = stocks.filter(s => shares[s]).length >= Math.max(12, stocks.length * 0.6);
  /* market */
  const nep = ret.get('NEPSE'), mkt = new Map(), fac = [];
  for (let i = 1; i < M.length; i++) { const m = M[i]; let v = nep?.get(m); if (!isNum(v)) { const xs = [...ret.entries()].filter(([s]) => !INDEX_SYMS.test(s)).map(([, r]) => r.get(m)).filter(isNum); if (xs.length >= 20) v = xs.reduce((a, b) => a + b, 0) / xs.length; } if (isNum(v)) mkt.set(m, v); }
  for (let i = 1; i < M.length; i++) {
    const m = M[i], pm = M[i - 1]; if (!mkt.has(m)) continue;
    const el = stocks.map(s => { const r = ret.get(s).get(m), p = close.get(s).get(pm); if (!isNum(r) || !(p > 0)) return null; const size = useShares ? (shares[s] ? p * shares[s] : null) : turn.get(s).get(pm) || null; return size ? {s, r, size, bm: bvps[s] / p} : null; }).filter(Boolean);
    if (el.length < 12) continue;
    const sz = el.map(x => x.size).sort((a, b) => a - b), med = sz[Math.floor(sz.length / 2)], bm = el.map(x => x.bm).sort((a, b) => a - b), lo = bm[Math.floor(bm.length * 0.3)], hi = bm[Math.floor(bm.length * 0.7)];
    const g = {}; el.forEach(x => { const k = (x.size <= med ? 'S' : 'B') + (x.bm <= lo ? 'L' : x.bm >= hi ? 'H' : 'M'); (g[k] = g[k] || []).push(x); });
    const avg = k => { const a = g[k]; if (!a || !a.length) return null; if (!useShares) return a.reduce((t, x) => t + x.r, 0) / a.length; const w = a.reduce((t, x) => t + x.size, 0); return a.reduce((t, x) => t + x.r * x.size, 0) / w; };
    const P = Object.fromEntries(['SL', 'SM', 'SH', 'BL', 'BM', 'BH'].map(k => [k, avg(k)])); if (Object.values(P).some(v => v === null)) continue;
    const rfm = rfAt(m) / 1200;
    fac.push({m, mkt: mkt.get(m) - rfm, smb: (P.SL + P.SM + P.SH) / 3 - (P.BL + P.BM + P.BH) / 3, hml: (P.SH + P.BH) / 2 - (P.SL + P.BL) / 2, rf: rfm, n: el.length});
  }
  FF.cache = {key, ret, fac, rfLast, useShares, nStocks: stocks.length, nAll: [...ret.keys()].filter(s => !INDEX_SYMS.test(s)).length, sector, bvps, shares, nepse: !!nep && nep.size > 12};
  return FF.cache;
}
function ffOLS(Y, X) { // X rows with leading 1
  const k = X[0].length, n = Y.length, XtX = Array.from({length: k}, () => new Array(k).fill(0)), XtY = new Array(k).fill(0);
  for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) { XtY[a] += X[i][a] * Y[i]; for (let b = 0; b < k; b++) XtX[a][b] += X[i][a] * X[i][b]; }
  const inv = matInv(XtX); if (!inv) return null; const beta = inv.map(r => r.reduce((s, v, j) => s + v * XtY[j], 0));
  const res = Y.map((y, i) => y - X[i].reduce((s, v, j) => s + v * beta[j], 0)), sse = res.reduce((s, e) => s + e * e, 0), ym = Y.reduce((a, b) => a + b, 0) / n, sst = Y.reduce((s, y) => s + (y - ym) ** 2, 0), s2 = sse / Math.max(1, n - k);
  return {beta, se: inv.map((r, i) => Math.sqrt(Math.max(0, r[i] * s2))), r2: sst ? 1 - sse / sst : 0, n};
}
function matInv(A) { const n = A.length, M = A.map((r, i) => [...r, ...Array.from({length: n}, (_, j) => +(i === j))]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-14) return null; [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c]; for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; } } return M.map(r => r.slice(n)); }
function svFF3(host, sym) {
  const D = ffMonthly(), fac = D.fac.slice(-FF.win), r = D.ret.get(sym);
  if (!D.fac.length) { host.innerHTML = `<div class="card wide"><h2>Fama–French 3-factor model</h2><div class="empty">Not enough data to build the factors. The model needs at least 12 stocks with monthly prices and a book value per share (stock fundamentals, or <b>Company financials</b> in the admin dashboard).</div></div>`; return; }
  const rows = fac.map(f => ({f, y: r?.get(f.m)})).filter(x => isNum(x.y)), ols = rows.length >= 12 ? ffOLS(rows.map(x => x.y - x.f.rf), rows.map(x => [1, x.f.mkt, x.f.smb, x.f.hml])) : null;
  const capm = rows.length >= 12 ? ffOLS(rows.map(x => x.y - x.f.rf), rows.map(x => [1, x.f.mkt])) : null;
  const mean = k => fac.reduce((s, f) => s + f[k], 0) / fac.length, sd = k => { const m = mean(k); return Math.sqrt(fac.reduce((s, f) => s + (f[k] - m) ** 2, 0) / Math.max(1, fac.length - 1)); };
  const hist = {mkt: mean('mkt') * 1200, smb: mean('smb') * 1200, hml: mean('hml') * 1200}, prem = FF.prem === 'hist' ? hist : {mkt: FF.pm, smb: FF.ps, hml: FF.ph}, rf = D.rfLast;
  const ke = ols ? rf + ols.beta[1] * prem.mkt + ols.beta[2] * prem.smb + ols.beta[3] * prem.hml : null, keC = capm ? rf + capm.beta[1] * prem.mkt : null;
  const tt = (b, s) => s ? b / s : null, sig = t => !isNum(t) ? '' : Math.abs(t) >= 2.58 ? '***' : Math.abs(t) >= 1.96 ? '**' : Math.abs(t) >= 1.65 ? '*' : '';
  host.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Fama–French 3-factor model: ${esc(sym)}</h2><p class="sub">Monthly factors built from ${D.nStocks} NEPSE stocks with a book value (of ${D.nAll}). Size = ${D.useShares ? 'market capitalisation (price × listed shares)' : '<b>last month\'s turnover</b> (a liquidity proxy, because listed shares are known for too few companies; add them in Company financials)'}. Market = ${D.nepse ? 'NEPSE index' : 'equal-weight composite of all stocks'}; risk-free = 91-day T-bill (now ${fmt(rf, 2)}%).</p></div>
      <div class="ctrls"><label class="sub" for="ffW">Window (months)</label><input id="ffW" type="number" min="12" max="120" value="${FF.win}" style="width:64px"><label class="sub" for="ffP">Premiums</label><select id="ffP"><option value="hist" ${FF.prem === 'hist' ? 'selected' : ''}>Historical average</option><option value="man" ${FF.prem === 'man' ? 'selected' : ''}>My assumptions</option></select></div></div>
    ${FF.prem === 'man' ? `<div class="ctrls" style="margin-top:6px"><label class="sub">Market premium %<input id="ffPm" type="number" step="0.1" value="${FF.pm}" style="width:64px"></label><label class="sub">SMB premium %<input id="ffPs" type="number" step="0.1" value="${FF.ps}" style="width:64px"></label><label class="sub">HML premium %<input id="ffPh" type="number" step="0.1" value="${FF.ph}" style="width:64px"></label></div>` : ''}
    <div class="kpis" style="margin-top:12px">${[['Cost of equity (FF3)', ke === null ? '–' : fmt(ke, 2) + '%', `R_f + β_m·MRP + s·SMB + h·HML`], ['Cost of equity (CAPM)', keC === null ? '–' : fmt(keC, 2) + '%', capm ? `β ${fmt(capm.beta[1], 2)}` : ''], ['R² (FF3)', ols ? fmt(ols.r2 * 100, 1) + '%' : '–', ols ? `${ols.n} months` : `${rows.length} months of data (12 needed)`], ['Alpha (annual)', ols ? fmt(ols.beta[0] * 1200, 2) + '%' : '–', ols ? 't = ' + fmt(tt(ols.beta[0], ols.se[0]), 2) : '']].map(([k, v, d]) => `<div class="kpi"><span class="k">${k}</span><span class="v">${v}</span><span class="d">${d}</span></div>`).join('')}</div>
    ${ols ? `<div class="tbl" style="margin-top:12px"><table><thead><tr><th class="txt">Factor</th><th>Loading</th><th>Std. error</th><th>t-stat</th><th>Premium used (annual %)</th><th>Contribution to cost of equity</th></tr></thead><tbody>
      ${[['Market (MKT−RF)', 1, prem.mkt], ['Size (SMB)', 2, prem.smb], ['Value (HML)', 3, prem.hml]].map(([l, i, p]) => `<tr><td class="txt">${l}</td><td class="num">${fmt(ols.beta[i], 3)}</td><td class="num">${fmt(ols.se[i], 3)}</td><td class="num">${fmt(tt(ols.beta[i], ols.se[i]), 2)} ${sig(tt(ols.beta[i], ols.se[i]))}</td><td class="num">${fmt(p, 2)}</td><td class="num">${fmt(ols.beta[i] * p, 2)}</td></tr>`).join('')}
      <tr><td class="txt">Risk-free</td><td></td><td></td><td></td><td class="num">${fmt(rf, 2)}</td><td class="num">${fmt(rf, 2)}</td></tr></tbody></table></div>
      <p class="sub">Reading it: a market loading above 1 means the stock moves more than the market; a positive SMB loading means it behaves like small companies; a positive HML loading means it behaves like value (high book-to-market) stocks. *** / ** / * = significant at 1% / 5% / 10%.</p>` : `<div class="empty">${esc(sym)} has ${rows.length} months of returns in this window; at least 12 are needed. Pick a longer window or another company.</div>`}</div>
    <div class="grid2"><div class="card"><h2>Cumulative factor returns</h2><div class="cv" style="height:300px"><canvas id="cFF3"></canvas></div></div>
      <div class="card"><h2>Factor statistics (${fac.length} months)</h2><div class="tbl"><table><thead><tr><th class="txt">Factor</th><th>Mean (annual %)</th><th>Volatility (annual %)</th><th>t-stat</th></tr></thead><tbody>${[['MKT−RF', 'mkt'], ['SMB', 'smb'], ['HML', 'hml']].map(([l, k]) => `<tr><td class="txt">${l}</td><td class="num">${fmt(mean(k) * 1200, 2)}</td><td class="num">${fmt(sd(k) * Math.sqrt(12) * 100, 2)}</td><td class="num">${fmt(mean(k) / (sd(k) / Math.sqrt(fac.length)), 2)}</td></tr>`).join('')}</tbody></table></div>
      <p class="sub">Months with a move below −45% or above +100% are dropped as likely bonus/right adjustments (prices are not adjusted). Book-to-market uses the latest book value for all months, which adds some look-ahead. Treat the result as an estimate, not a precise cost of capital.</p>
      <div class="actions"><button class="btn small" id="ffCsv">Download factors (CSV)</button></div></div></div>`;
  let cm = 1, cs = 1, chh = 1; const t = T();
  mk('cFF3', {type: 'line', data: {labels: fac.map(f => f.m), datasets: [line('MKT−RF', fac.map(f => (cm *= 1 + f.mkt) - 1).map(v => v * 100), t.s[0]), line('SMB', fac.map(f => (cs *= 1 + f.smb) - 1).map(v => v * 100), t.s[1]), line('HML', fac.map(f => (chh *= 1 + f.hml) - 1).map(v => v * 100), t.s[2])]}, options: {plugins: {legend: {position: 'bottom'}, tooltip: tip('%', 1)}, scales: {x: xCat(8), y: {ticks: {callback: v => v + '%'}}}}});
  $('#ffW').onchange = e => { FF.win = Math.max(12, Math.min(120, +e.target.value || 36)); svFF3(host, sym); }; $('#ffP').onchange = e => { FF.prem = e.target.value; svFF3(host, sym); };
  ['Pm', 'Ps', 'Ph'].forEach(k => { const el = $('#ff' + k); if (el) el.onchange = () => { FF[k.toLowerCase()] = +el.value || 0; svFF3(host, sym); }; });
  $('#ffCsv').onclick = () => download('fama_french_nepse.csv', 'month,mkt_rf,smb,hml,rf,stocks\r\n' + D.fac.map(f => [f.m, f.mkt, f.smb, f.hml, f.rf, f.n].map(v => typeof v === 'number' ? +v.toFixed(6) : v).join(',')).join('\r\n'), 'text/csv');
}
