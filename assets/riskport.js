/* Stock market › Risk & Portfolio.
   1. Risk-adjusted ranking: for a handful of tickers, daily returns from the NEPSE closes → annualised return and volatility,
      Sharpe, Sortino, Calmar, maximum drawdown and how long it took to recover, ranked side by side (no eyeballing equity curves:
      a smoother path with a lower return often wins over the long run).
   2. Monte Carlo efficient frontier: thousands of random long-only weightings, each portfolio's return and volatility, the cloud
      plotted, its upper edge traced as the efficient frontier, and the maximum-Sharpe and minimum-volatility portfolios found
      (in the cloud, and exactly by the optimiser in fin-core.js).
   All on the dates every chosen ticker traded, NEPSE year = 240 sessions. Uses priceSeries (stock.js), FIN (fin-core.js). */
'use strict';
const RP2 = {syms: null, per: 240, rf: null, n: 5000, maxW: 1, rank: 'sharpe', res: null};
const RP2_PER = [[120, '6 months'], [240, '1 year'], [720, '3 years'], [1200, '5 years'], [0, 'All']];
const RP2_COLS = [['cagr', 'Annual return', 'p'], ['vol', 'Volatility', 'p'], ['sharpe', 'Sharpe', 'n'], ['sortino', 'Sortino', 'n'], ['calmar', 'Calmar', 'n'], ['mdd', 'Max drawdown', 'p'], ['rec', 'Recovery (days)', 'd'], ['dddur', 'Longest drawdown (days)', 'd'], ['pos', 'Up days', 'p'], ['worst', 'Worst day', 'p']];
const RP2_LOWBAD = {vol: 1, dddur: 1, rec: 1};   // smaller is better
const RP2_IDX = /^(NEPSE|SENSITIVE|FLOAT|SENFLOAT|BANKING|DEVBANK|FINANCE|HOTELS|HYDROPOWER|INVESTMENT|LIFEINSU|MANUFACTURE|MICROFINANCE|NONLIFEINSU|OTHERS|TRADING|MUTUAL)$/;   // indices, not stocks

function rp2Defaults() {   // the six largest companies by market value that have a year of prices
  const F = new Map(); (ds('stock_fundamentals')?.rows || []).forEach(r => { const o = F.get(r.symbol); if (!o || String(r.asof) >= String(o.asof)) F.set(r.symbol, r); });
  const n = new Map(); (ds('stock_ohlc')?.rows || []).forEach(r => n.set(r.symbol, (n.get(r.symbol) || 0) + 1));
  const ok = [...F.values()].filter(f => (n.get(f.symbol) || 0) > 240 && f.mcap > 0).sort((a, b) => b.mcap - a.mcap).map(f => f.symbol);
  return ok.length >= 2 ? ok.slice(0, 6) : [...n.entries()].filter(([s, k]) => !RP2_IDX.test(s) && k > 120).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
}
function rp2Aligned(syms, per) {
  const maps = syms.map(s => { const S = priceSeries(s), m = new Map(); S.date.forEach((d, i) => { if (S.c[i] > 0) m.set(d, S.c[i]); }); return m; });
  let dates = [...maps[0].keys()].filter(d => maps.every(m => m.has(d))).sort(); if (per > 0) dates = dates.slice(-(per + 1));
  return {dates, px: maps.map(m => dates.map(d => m.get(d)))};
}
function rp2Stats(px, rf) {   // px: closes on common dates; rf: annual, fraction
  const r = px.slice(1).map((c, i) => c / px[i] - 1), n = r.length, ppy = 240, mean = r.reduce((s, x) => s + x, 0) / n, sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)), mar = rf / ppy;
  const down = Math.sqrt(r.reduce((s, x) => s + Math.min(0, x - mar) ** 2, 0) / n), yrs = n / ppy, cagr = Math.pow(px[px.length - 1] / px[0], 1 / yrs) - 1, vol = sd * Math.sqrt(ppy);
  let pk = px[0], pki = 0, mdd = 0, tr = 0, pkAtMdd = 0, cur = 0, longest = 0; const dd = px.map((c, i) => { if (c >= pk) { pk = c; pki = i; cur = 0; } else { cur++; longest = Math.max(longest, cur); } const v = c / pk - 1; if (v < mdd) { mdd = v; tr = i; pkAtMdd = pk; } return v; });
  let rec = null; if (mdd < 0) for (let i = tr + 1; i < px.length; i++) if (px[i] >= pkAtMdd) { rec = i - tr; break; }
  return {n, cagr, vol, sharpe: vol ? (mean * ppy - rf) / vol : null, sortino: down ? (mean * ppy - rf) / (down * Math.sqrt(ppy)) : null, calmar: mdd < 0 ? cagr / -mdd : null, mdd, rec, recovered: rec != null || mdd === 0, dddur: longest,
    pos: r.filter(x => x > 0).length / n, worst: Math.min(...r), best: Math.max(...r), r, dd, curve: px.map(c => c / px[0] * 100), mu: mean * ppy};
}
function rp2Cloud(mu, C, rf, N, maxW) {   // random long-only weights (uniform on the simplex), capped at maxW
  const m = mu.length, P = []; let tries = 0;
  while (P.length < N && tries < N * 20) { tries++; const e = mu.map(() => -Math.log(Math.random() || 1e-12)), s = e.reduce((a, b) => a + b, 0), w = e.map(x => x / s);
    if (maxW < 1 && w.some(x => x > maxW + 1e-9)) continue;
    let ret = 0, v = 0; for (let i = 0; i < m; i++) { ret += w[i] * mu[i]; for (let j = 0; j < m; j++) v += w[i] * w[j] * C[i][j]; } const vol = Math.sqrt(Math.max(0, v)); P.push({w, ret, vol, sh: vol ? (ret - rf) / vol : 0}); }
  /* the upper edge: highest return for each band of volatility, kept only while it rises (the efficient half) */
  const lo = Math.min(...P.map(p => p.vol)), hi = Math.max(...P.map(p => p.vol)), B = 60, best = new Array(B).fill(null);
  P.forEach(p => { const b = Math.min(B - 1, Math.floor((p.vol - lo) / ((hi - lo) || 1) * B)); if (!best[b] || p.ret > best[b].ret) best[b] = p; });
  const edge = []; let top = -Infinity; best.filter(Boolean).forEach(p => { if (p.ret > top) { edge.push(p); top = p.ret; } });
  const ms = P.reduce((a, b) => b.sh > a.sh ? b : a, P[0]), mv = P.reduce((a, b) => b.vol < a.vol ? b : a, P[0]);
  return {P, edge, ms, mv, tries};
}
function renderRiskPort() {
  const host = $('#stockBody'); if (!host) return; if (!RP2.syms) RP2.syms = rp2Defaults(); if (RP2.rf == null) RP2.rf = typeof sqRf === 'function' ? sqRf() : 3;
  const all = symbols().filter(s => !RP2_IDX.test(s)), secs = (() => { const m = new Map(); (ds('stock_fundamentals')?.rows || []).forEach(r => { if (r.sector) m.set(r.symbol, r.sector); }); return m; })();
  host.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Risk &amp; Portfolio</h2><p class="sub">Pick 2 to 20 stocks: they are ranked by risk-adjusted return, then thousands of random portfolios of them are drawn to find the efficient frontier and the maximum-Sharpe mix. Daily NEPSE closes on the days every chosen stock traded; a year is 240 sessions. Past returns do not predict future ones.</p></div>
    <div class="ctrls"><button class="btn small ghost" id="rpXls">Excel ⤓</button></div></div>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
      <label>Add a stock<input id="rpAdd" list="rpAll" placeholder="Type a symbol, Enter"></label><datalist id="rpAll">${all.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label>Add a sector<select id="rpSec"><option value="">–</option>${uniq([...secs.values()]).sort().map(s => `<option>${esc(s)}</option>`).join('')}</select></label>
      <label>Period<select id="rpPer">${RP2_PER.map(([v, l]) => `<option value="${v}" ${v === RP2.per ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Risk-free rate (% a year)<input id="rpRf" type="number" step="0.1" value="${fmt(RP2.rf, 2)}" title="Default: latest 91-day Treasury bill rate in the data"></label>
      <label>Random portfolios<select id="rpN">${[1000, 5000, 10000, 20000].map(v => `<option ${v === RP2.n ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Max weight per stock<select id="rpMax">${[[1, 'No limit'], [0.5, '50%'], [0.4, '40%'], [0.3, '30%'], [0.25, '25%']].map(([v, l]) => `<option value="${v}" ${v === RP2.maxW ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="ctrls" id="rpChips" style="flex-wrap:wrap;gap:6px;margin-top:10px"></div>
    <div class="actions"><button class="btn primary" id="rpGo">Rank and optimise</button><button class="btn small ghost" id="rpTop">Top 6 by market value</button><button class="btn small ghost" id="rpClr">Clear</button></div><div class="msg" id="rpMsg"></div></div>
  <div id="rpOut" style="display:grid;gap:18px"></div>`;
  const chips = () => { $('#rpChips').innerHTML = RP2.syms.map(s => `<span class="pill">${esc(s)} <button class="btn small ghost" data-rm="${esc(s)}" style="padding:0 4px" aria-label="Remove ${esc(s)}">✕</button></span>`).join('') || '<span class="sub">No stocks chosen.</span>';
    $('#rpChips').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { RP2.syms = RP2.syms.filter(x => x !== b.dataset.rm); chips(); }); };
  const add = s => { s = String(s || '').toUpperCase().trim(); if (!s) return; if (!all.includes(s)) return msg('#rpMsg', `${s}: no price data.`, 'err'); if (RP2.syms.includes(s)) return; if (RP2.syms.length >= 20) return msg('#rpMsg', 'Up to 20 stocks.', 'err'); RP2.syms.push(s); msg('#rpMsg', ''); chips(); };
  $('#rpAdd').onkeydown = e => { if (e.key === 'Enter') { add(e.target.value); e.target.value = ''; } }; $('#rpAdd').onchange = e => { if (all.includes(e.target.value.toUpperCase())) { add(e.target.value); e.target.value = ''; } };
  $('#rpSec').onchange = e => { [...secs.entries()].filter(([s, x]) => x === e.target.value && all.includes(s)).forEach(([s]) => add(s)); e.target.value = ''; };
  $('#rpTop').onclick = () => { RP2.syms = rp2Defaults(); chips(); }; $('#rpClr').onclick = () => { RP2.syms = []; chips(); };
  $('#rpGo').onclick = () => { RP2.per = +$('#rpPer').value; RP2.rf = +$('#rpRf').value || 0; RP2.n = +$('#rpN').value; RP2.maxW = +$('#rpMax').value;
    try { rp2Run(); msg('#rpMsg', ''); } catch (e) { console.error(e); msg('#rpMsg', e.message, 'err'); } };
  $('#rpXls').onclick = rp2Xls; chips();
  if (RP2.res) rp2Draw(); else if (RP2.syms.length >= 2) $('#rpGo').click();
}
function rp2Run() {
  const S = RP2.syms; if (S.length < 2) throw new Error('Choose at least two stocks.');
  const {dates, px} = rp2Aligned(S, RP2.per); if (dates.length < 60) throw new Error(`Only ${dates.length} days on which all of them traded: remove a recently listed stock or choose a longer period.`);
  const rf = RP2.rf / 100, st = S.map((s, i) => ({sym: s, ...rp2Stats(px[i], rf)})), n = st[0].n, ppy = 240;
  const C = S.map((_, i) => S.map((__, j) => { const a = st[i].r, b = st[j].r, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let c = 0; for (let k = 0; k < n; k++) c += (a[k] - ma) * (b[k] - mb); return c / (n - 1) * ppy; }));
  const mu = st.map(x => x.mu), maxW = Math.max(RP2.maxW, 1 / S.length), cloud = rp2Cloud(mu, C, rf, RP2.n, maxW);
  let opt = null, optMv = null; if (typeof FIN !== 'undefined') { try { const o = {lo: 0, hi: maxW}; opt = FIN.maxSharpe(mu, C, rf, o); optMv = FIN.minVar(C, o); } catch (e) { console.warn(e); } }
  const pstat = w => { if (!w) return null; let ret = 0, v = 0; w.forEach((x, i) => { ret += x * mu[i]; w.forEach((y, j) => { v += x * y * C[i][j]; }); }); const vol = Math.sqrt(v); return {w, ret, vol, sh: (ret - rf) / vol}; };
  /* the max-Sharpe and equal-weight portfolios held through the period: growth and drawdown, for the same table as the stocks */
  const held = (name, w) => { if (!w) return null; const c = [100]; for (let k = 0; k < n; k++) c.push(c[k] * (1 + w.reduce((s, x, i) => s + x * st[i].r[k], 0))); return {sym: name, port: true, ...rp2Stats(c, rf)}; };
  const ports = [held('★ Max Sharpe portfolio', (opt || cloud.ms.w)), held('◆ Min volatility portfolio', (optMv || cloud.mv.w)), held('= Equal weight', S.map(() => 1 / S.length))].filter(Boolean);
  RP2.res = {S, dates, st, ports, C, mu, rf, cloud, opt: pstat(opt), optMv: pstat(optMv), maxW, corr: S.map((_, i) => S.map((__, j) => C[i][j] / Math.sqrt(C[i][i] * C[j][j])))};
  rp2Draw();
}
function rp2Draw() {
  const R = RP2.res, host = $('#rpOut'); if (!R || !host) return; const t = T(), f = (v, k) => k === 'p' ? (isNum(v) ? fmt(v * 100, 1) + '%' : '–') : k === 'd' ? (isNum(v) ? fmt(v, 0) : '–') : (isNum(v) ? fmt(v, 2) : '–');
  const key = RP2.rank, sorted = R.st.slice().sort((a, b) => { const x = a[key], y = b[key]; if (!isNum(x)) return 1; if (!isNum(y)) return -1; return RP2_LOWBAD[key] ? x - y : y - x; });
  const bestOf = k => { const v = R.st.map(s => s[k]).filter(isNum); return v.length ? (RP2_LOWBAD[k] ? Math.min(...v) : Math.max(...v)) : null;   /* drawdowns are negative: the largest is the shallowest */ };
  const row = (s, rank) => `<tr${s.port ? ' style="background:var(--panel-2)"' : ''}><td>${rank ?? ''}</td><td class="txt"><b>${esc(s.sym)}</b></td>${RP2_COLS.map(([k, , ty]) => { const v = k === 'rec' && !s.recovered ? null : s[k], best = !s.port && isNum(v) && v === bestOf(k);
    return `<td class="num${best ? ' pos' : ''}">${k === 'rec' && !s.recovered ? '<span class="neg" title="Still below its earlier peak">not yet</span>' : f(v, ty)}${best ? ' ▲' : ''}</td>`; }).join('')}</tr>`;
  const cs = R.cloud, ms = R.opt || cs.ms, mv = R.optMv || cs.mv;
  const wt = p => R.S.map((s, i) => ({s, w: p.w[i]})).filter(x => x.w > 0.0005).sort((a, b) => b.w - a.w);
  host.innerHTML = `<div class="card wide"><div class="chead"><div><h2>1. Risk-adjusted ranking</h2><p class="sub">${R.dates[0]} to ${last(R.dates)} · ${R.st[0].n} common sessions · risk-free ${fmt(R.rf * 100, 2)}%. ▲ = best stock in the column. Click a heading to rank by it.</p></div></div>
      <div class="tw"><table class="tbl"><thead><tr><th>#</th><th class="txt">Stock</th>${RP2_COLS.map(([k, l]) => `<th class="sortable" data-k="${k}" style="cursor:pointer">${l}${k === key ? ' ▼' : ''}</th>`).join('')}</tr></thead><tbody>
      ${sorted.map((s, i) => row(s, i + 1)).join('')}${R.ports.map(p => row(p, '')).join('')}</tbody></table></div>
      <p class="sub"><b>Sharpe</b> = (annual return − risk-free) ÷ volatility. <b>Sortino</b> uses only the downside volatility (days below the risk-free rate), so upside swings are not punished. <b>Calmar</b> = annual return ÷ maximum drawdown. <b>Recovery</b> = sessions from the deepest point back to the earlier peak.</p>
      <div class="grid2"><div><h3>Growth of Rs 100</h3><div class="cv"><canvas id="rpC1"></canvas></div></div><div><h3>Drawdown from the running peak</h3><div class="cv"><canvas id="rpC2"></canvas></div></div></div></div>
    <div class="card wide"><div class="chead"><div><h2>2. Efficient frontier (${fmt(cs.P.length, 0)} random portfolios)</h2><p class="sub">Each dot is one random long-only mix of the ${R.S.length} stocks${R.maxW < 1 ? ` (no stock above ${fmt(R.maxW * 100, 0)}%)` : ''}, coloured by its Sharpe ratio. The upper edge of the cloud is the efficient frontier: the most return for each level of risk.${R.opt ? ' ★ and ◆ are found exactly by the optimiser; the best dots of the cloud are shown next to them.' : ''}</p></div></div>
      <div class="cv" style="height:440px"><canvas id="rpC3"></canvas></div>
      <div class="grid2" style="margin-top:12px">${[['★ Maximum Sharpe', ms, cs.ms], ['◆ Minimum volatility', mv, cs.mv]].map(([l, p, c]) => `<div><h3>${l}</h3><p class="sub">Expected return ${f(p.ret, 'p')} (average × 240; the ranking above shows the compounded return) · volatility ${f(p.vol, 'p')} · Sharpe <b>${f(p.sh)}</b>${R.opt ? ` (best random dot: ${f(c.sh)})` : ''}</p>
        <div class="tw"><table class="tbl"><thead><tr><th class="txt">Stock</th><th>Weight</th><th></th></tr></thead><tbody>${wt(p).map(x => `<tr><td class="txt">${esc(x.s)}</td><td class="num">${fmt(x.w * 100, 1)}%</td><td style="width:45%"><div style="height:8px;border-radius:4px;background:${t.s[0]};width:${Math.min(100, x.w * 100)}%"></div></td></tr>`).join('')}</tbody></table></div></div>`).join('')}</div>
      <details class="panel"><summary>Correlation between the stocks</summary><div class="tw"><table class="tbl"><thead><tr><th></th>${R.S.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>${R.S.map((s, i) => `<tr><td class="txt"><b>${esc(s)}</b></td>${R.corr[i].map((c, j) => `<td class="num" style="background:rgba(${c > 0 ? '220,38,38' : '22,163,74'},${i === j ? 0 : Math.abs(c) * 0.35})">${fmt(c, 2)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
      <p class="sub">The optimiser uses past average returns, which are noisy: small changes in the period can move the weights a lot. Use it to see the trade-off, not as a forecast.</p></div>`;
  host.querySelectorAll('th[data-k]').forEach(th => th.onclick = () => { RP2.rank = th.dataset.k; rp2Draw(); });
  const L = R.dates, lines = R.st.map((s, i) => line(s.sym, s.curve, t.s[i % 8], {borderWidth: 1.3})), pl = R.ports[0] ? [line(R.ports[0].sym, R.ports[0].curve, t.ink, {borderWidth: 2.2, borderDash: [5, 3]})] : [];
  mk('rpC1', {type: 'line', data: {labels: L, datasets: [...lines, ...pl]}, options: {plugins: {tooltip: tip('', 1)}, scales: {x: xCat(8)}}});
  mk('rpC2', {type: 'line', data: {labels: L, datasets: [...R.st.map((s, i) => line(s.sym, s.dd.map(x => x * 100), t.s[i % 8], {borderWidth: 1.2, fill: false})), ...(R.ports[0] ? [line(R.ports[0].sym, R.ports[0].dd.map(x => x * 100), t.ink, {borderWidth: 2.2, borderDash: [5, 3]})] : [])]}, options: {plugins: {tooltip: tip('%', 1)}, scales: {x: xCat(8), y: {max: 0}}}});
  const shs = cs.P.map(p => p.sh), lo = Math.min(...shs), hi = Math.max(...shs), col = s => { const a = (s - lo) / ((hi - lo) || 1); return `hsla(${Math.round(10 + a * 120)},70%,45%,.55)`; };
  mk('rpC3', {type: 'scatter', data: {datasets: [
    {label: 'Random portfolios', data: cs.P.map(p => ({x: p.vol * 100, y: p.ret * 100, s: p.sh})), pointBackgroundColor: cs.P.map(p => col(p.sh)), pointBorderWidth: 0, pointRadius: 1.6},
    {type: 'line', label: 'Efficient frontier (upper edge)', data: cs.edge.map(p => ({x: p.vol * 100, y: p.ret * 100})), borderColor: t.ink, borderWidth: 2, pointRadius: 0, fill: false},
    {label: 'Stocks', data: R.st.map(s => ({x: s.vol * 100, y: s.mu * 100, n: s.sym})), pointStyle: 'triangle', pointRadius: 6, backgroundColor: t.ink3},
    {label: '★ Max Sharpe', data: [{x: ms.vol * 100, y: ms.ret * 100}], pointStyle: 'star', pointRadius: 12, borderColor: t.crit, borderWidth: 2, backgroundColor: t.crit},
    {label: '◆ Min volatility', data: [{x: mv.vol * 100, y: mv.ret * 100}], pointStyle: 'rectRot', pointRadius: 9, backgroundColor: t.s[0]}]},
    options: {animation: false, parsing: false, plugins: {tooltip: {callbacks: {label: c => { const r = c.raw; return r.n ? ` ${r.n}: risk ${fmt(r.x, 1)}%, return ${fmt(r.y, 1)}%` : ` ${c.dataset.label}: risk ${fmt(r.x, 1)}%, return ${fmt(r.y, 1)}%${isNum(r.s) ? ', Sharpe ' + fmt(r.s, 2) : ''}`; }}}},
      scales: {x: {type: 'linear', title: {display: true, text: 'Volatility (% a year)'}}, y: {title: {display: true, text: 'Expected return (% a year, arithmetic)'}}}}});
}
function rp2Xls() {
  const R = RP2.res; if (!R) return toast('Run it first.'); const wb = XLSX.utils.book_new(), add = (n, a) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), n);
  add('Ranking', [['From', R.dates[0], 'To', last(R.dates), 'Sessions', R.st[0].n, 'Risk-free', R.rf], [], ['Stock', ...RP2_COLS.map(c => c[1])], ...[...R.st, ...R.ports].map(s => [s.sym, ...RP2_COLS.map(([k]) => k === 'rec' && !s.recovered ? 'not yet' : s[k])])]);
  const ms = R.opt || R.cloud.ms, mv = R.optMv || R.cloud.mv;
  add('Optimal weights', [['Stock', 'Max Sharpe', 'Min volatility'], ...R.S.map((s, i) => [s, ms.w[i], mv.w[i]]), [], ['Return', ms.ret, mv.ret], ['Volatility', ms.vol, mv.vol], ['Sharpe', ms.sh, mv.sh]]);
  add('Random portfolios', [['Return', 'Volatility', 'Sharpe', ...R.S], ...R.cloud.P.map(p => [p.ret, p.vol, p.sh, ...p.w])]);
  add('Correlation', [['', ...R.S], ...R.S.map((s, i) => [s, ...R.corr[i]])]);
  add('Growth of 100', [['Date', ...R.S], ...R.dates.map((d, k) => [d, ...R.st.map(s => s.curve[k])])]);
  XLSX.writeFile(wb, 'Risk_portfolio_' + new Date().toISOString().slice(0, 10) + '.xlsx');
}
