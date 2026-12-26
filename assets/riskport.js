/* Stock market › Risk & Portfolio.
   3. Future simulation: geometric Brownian motion fitted to each stock / portfolio, fan chart, VaR, chance of loss and of a target.
   4. Statistical factors (PCA): the hidden directions behind the co-movement, named by what they track, signal kept and noise dropped.
   1. Risk-adjusted ranking: for a handful of tickers, daily returns from the NEPSE closes → annualised return and volatility,
      Sharpe, Sortino, Calmar, maximum drawdown and how long it took to recover, ranked side by side (no eyeballing equity curves:
      a smoother path with a lower return often wins over the long run).
   2. Monte Carlo efficient frontier: thousands of random long-only weightings, each portfolio's return and volatility, the cloud
      plotted, its upper edge traced as the efficient frontier, and the maximum-Sharpe and minimum-volatility portfolios found
      (in the cloud, and exactly by the optimiser in fin-core.js).
   All on the dates every chosen ticker traded, NEPSE year = 240 sessions. Uses priceSeries (stock.js), FIN (fin-core.js). */
'use strict';
const RP2 = {syms: null, per: 240, rf: null, n: 5000, maxW: 1, rank: 'sharpe', res: null, pk: null, g: {subj: 0, H: 240, paths: 2000, amt: 100000, tgt: 20}};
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
  host.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Risk &amp; Portfolio</h2><p class="sub">Pick 2 to 50 stocks: they are ranked by risk-adjusted return, then thousands of random portfolios of them are drawn to find the efficient frontier and the maximum-Sharpe mix. Daily NEPSE closes on the days every chosen stock traded; a year is 240 sessions. Past returns do not predict future ones.</p></div>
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
  const add = s => { s = String(s || '').toUpperCase().trim(); if (!s) return; if (!all.includes(s)) return msg('#rpMsg', `${s}: no price data.`, 'err'); if (RP2.syms.includes(s)) return; if (RP2.syms.length >= 50) return msg('#rpMsg', 'Up to 50 stocks.', 'err'); RP2.syms.push(s); msg('#rpMsg', ''); chips(); };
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
  RP2.pk = null; RP2.res = {S, dates, st, ports, C, mu, rf, cloud, opt: pstat(opt), optMv: pstat(optMv), maxW, corr: S.map((_, i) => S.map((__, j) => C[i][j] / Math.sqrt(C[i][i] * C[j][j])))};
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
      <p class="sub">The optimiser uses past average returns, which are noisy: small changes in the period can move the weights a lot. Use it to see the trade-off, not as a forecast.</p></div>
    <div class="card wide" id="rpGbm"></div>
    <div class="card wide" id="rpPca"></div>`;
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
  rp2Gbm(); rp2Pca();
}
/* ---------- 3. future simulation: geometric Brownian motion, dS = μS dt + σS dW ----------
   μ and σ from the daily log returns of the period; ln S(T) is normal with mean ln S0 + (μ − σ²/2)T and variance σ²T,
   so the comparison table is exact (lognormal); the chosen subject is also simulated path by path for the fan chart. */
function rp2Ncdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
function rp2Rng(seed) { let a = seed >>> 0; const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let spare = null; return () => { if (spare != null) { const v = spare; spare = null; return v; } let x, y, r; do { x = 2 * u() - 1; y = 2 * u() - 1; r = x * x + y * y; } while (!r || r >= 1); const f = Math.sqrt(-2 * Math.log(r) / r); spare = y * f; return x * f; }; }
function rp2Fit(r) { const l = r.map(x => Math.log(1 + x)), n = l.length, m = l.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return {m: m * 240, sig: sd * Math.sqrt(240), mu: m * 240 + sd * sd * 240 / 2}; }   // m = drift of ln S, μ = m + σ²/2
function rp2Lognorm(F, T, S0, g) { const a = F.m * T, b = F.sig * Math.sqrt(T), z95 = 1.6448536, z99 = 2.3263479;
  return {median: S0 * Math.exp(a), mean: S0 * Math.exp(F.mu * T), pLoss: rp2Ncdf(-a / b), var95: S0 * (1 - Math.exp(a - z95 * b)), var99: S0 * (1 - Math.exp(a - z99 * b)), pTgt: 1 - rp2Ncdf((Math.log(1 + g) - a) / b), p5: S0 * Math.exp(a - z95 * b), p95: S0 * Math.exp(a + z95 * b)}; }
function rp2Gbm() {
  const R = RP2.res, G = RP2.g, host = $('#rpGbm'); if (!R || !host) return;
  const subs = [...R.ports.map(p => ({name: p.sym, r: p.r})), ...R.st.map(s => ({name: s.sym, r: s.r}))]; G.subj = Math.min(G.subj, subs.length - 1);
  const t = T(), f0 = v => isNum(v) ? fmt(v, 0) : '–', fp = v => isNum(v) ? fmt(v * 100, 1) + '%' : '–', T_ = G.H / 240, g = G.tgt / 100;
  host.innerHTML = `<div class="chead"><div><h2>3. Future simulation (geometric Brownian motion)</h2><p class="sub">dS = μS dt + σS dW, with μ and σ from the daily log returns of the same period. It shows the range of outcomes if the past drift and volatility simply continued; real NEPSE prices have fatter tails, daily price limits and changing volatility, so the extremes are likely understated.</p></div></div>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))"><label>Simulate<select id="rgS">${subs.map((x, i) => `<option value="${i}" ${i === G.subj ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>Horizon<select id="rgH">${[[60, '3 months'], [120, '6 months'], [240, '1 year'], [480, '2 years'], [720, '3 years']].map(([v, l]) => `<option value="${v}" ${v === G.H ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Paths<select id="rgP">${[500, 2000, 5000, 10000].map(v => `<option ${v === G.paths ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Amount invested (Rs)<input id="rgA" type="number" min="1" value="${G.amt}"></label><label>Target gain (%)<input id="rgT" type="number" step="1" value="${G.tgt}"></label></div>
    <div class="kpis" id="rgK" style="margin-top:12px"></div>
    <div class="grid2"><div><h3>Price fan: 5-95% and 25-75% bands, median, 20 sample paths</h3><div class="cv" style="height:340px"><canvas id="rgC1"></canvas></div></div><div><h3>Value at the end of the horizon</h3><div class="cv" style="height:340px"><canvas id="rgC2"></canvas></div></div></div>
    <h3>All of them over ${G.H} sessions (exact lognormal figures)</h3><div class="tw" id="rgTbl"></div>`;
  const rerun = () => { G.subj = +$('#rgS').value; G.H = +$('#rgH').value; G.paths = +$('#rgP').value; G.amt = Math.max(1, +$('#rgA').value || 100000); G.tgt = +$('#rgT').value || 0; rp2Gbm(); };
  ['#rgS', '#rgH', '#rgP', '#rgA', '#rgT'].forEach(id => { $(id).onchange = rerun; });
  /* the chosen one, path by path */
  const S = subs[G.subj], F = rp2Fit(S.r), S0 = G.amt, H = G.H, N = G.paths, dt = 1 / 240, drift = F.m * dt, vol = F.sig * Math.sqrt(dt), z = rp2Rng(20261226 + G.subj * 7919 + H);
  const pct = [0.05, 0.25, 0.5, 0.75, 0.95], band = pct.map(() => new Float64Array(H + 1)), col = new Float64Array(N), fin = new Float64Array(N), samp = [];
  const cur = new Float64Array(N).fill(S0); for (let k = 0; k <= H; k++) { if (k) for (let p = 0; p < N; p++) cur[p] *= Math.exp(drift + vol * z());
    if (k % Math.max(1, Math.floor(H / 120)) === 0 || k === H) { col.set(cur); col.sort(); pct.forEach((q, i) => { band[i][k] = col[Math.min(N - 1, Math.floor(q * (N - 1)))]; }); } }
  fin.set(cur); for (let s2 = 0; s2 < 20; s2++) { const rr = rp2Rng(99 + s2 + G.subj * 31), path = [S0]; let v = S0; for (let k = 1; k <= H; k++) { v *= Math.exp(drift + vol * rr()); path.push(v); } samp.push(path); }
  const sorted = Array.from(fin).sort((a, b) => a - b), q = p => sorted[Math.min(N - 1, Math.floor(p * (N - 1)))], loss = sorted.filter(x => x < S0).length / N, hit = sorted.filter(x => x >= S0 * (1 + g)).length / N;
  const v95 = S0 - q(0.05), tail = sorted.slice(0, Math.max(1, Math.floor(0.05 * N))), es95 = S0 - tail.reduce((a, b) => a + b, 0) / tail.length, L = rp2Lognorm(F, T_, S0, g);
  kpis('#rgK', [{k: 'Median value', v: 'Rs ' + f0(q(0.5)), chip: fp(q(0.5) / S0 - 1)}, {k: 'Mean value (Itô)', v: 'Rs ' + f0(sorted.reduce((a, b) => a + b, 0) / N), chip: 'formula S₀e^(μT): ' + f0(L.mean)}, {k: 'Chance of a loss', v: fp(loss), dir: loss > 0.5 ? 'dn' : 'up'},
    {k: 'VaR 95% (loss)', v: v95 > 0 ? 'Rs ' + f0(v95) : 'no loss', chip: v95 > 0 ? fp(v95 / S0) : 'even the 5th percentile gains'}, {k: 'Expected shortfall 95%', v: 'Rs ' + f0(es95), chip: 'average of the worst 5%'}, {k: `Chance of +${fmt(G.tgt, 0)}% or more`, v: fp(hit)}]);
  const xs = Array.from({length: H + 1}, (_, k) => k), keep = xs.filter(k => band[0][k] > 0 || k === 0), lab = keep.map(k => k === 0 ? 'now' : k + 'd');
  const bd = i => keep.map(k => k === 0 ? S0 : band[i][k]);
  mk('rgC1', {type: 'line', data: {labels: lab, datasets: [
    ...samp.map(pth => ({label: '', data: keep.map(k => pth[k]), borderColor: 'rgba(120,120,120,.18)', borderWidth: 1, pointRadius: 0})),
    {label: '95th', data: bd(4), borderColor: t.s[0], borderWidth: 1, pointRadius: 0, fill: false}, {label: '5th', data: bd(0), borderColor: t.s[0], borderWidth: 1, pointRadius: 0, fill: '-1', backgroundColor: 'rgba(37,99,235,.10)'},
    {label: '75th', data: bd(3), borderColor: t.s[0], borderWidth: 1, pointRadius: 0, fill: false}, {label: '25th', data: bd(1), borderColor: t.s[0], borderWidth: 1, pointRadius: 0, fill: '-1', backgroundColor: 'rgba(37,99,235,.18)'},
    {label: 'Median', data: bd(2), borderColor: t.ink, borderWidth: 2.2, pointRadius: 0}, {label: 'Amount invested', data: keep.map(() => S0), borderColor: t.crit, borderDash: [5, 4], borderWidth: 1.3, pointRadius: 0}]},
    options: {animation: false, plugins: {legend: {labels: {filter: it => !!it.text}}, tooltip: {filter: it => !!it.dataset.label, callbacks: {label: c => ` ${c.dataset.label}: Rs ${fmt(c.parsed.y, 0)}`}}}, scales: {x: {ticks: {maxTicksLimit: 8}}, y: {min: 0, max: Math.max(...bd(4)) * 1.15}}}});   /* sample paths beyond the 95% band are cut, not the band */
  const lo = q(0.005), hi = q(0.995), B = 40, w = (hi - lo) / B || 1, hist = new Array(B).fill(0); sorted.forEach(x => { if (x >= lo && x <= hi) hist[Math.min(B - 1, Math.floor((x - lo) / w))]++; });
  mk('rgC2', {type: 'bar', data: {labels: hist.map((_, i) => fmtBig(lo + (i + 0.5) * w)), datasets: [bar('Paths', hist, hist.map((_, i) => lo + (i + 0.5) * w < S0 ? t.crit : t.good))]},
    options: {animation: false, plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => ` ${c.parsed.y} paths (${fmt(c.parsed.y / N * 100, 1)}%)`}}}, scales: {x: {grid: {display: false}, ticks: {maxTicksLimit: 8}}}}});
  $('#rgTbl').innerHTML = `<table class="tbl"><thead><tr><th class="txt"></th><th>μ (a year)</th><th>σ (a year)</th><th>Median value</th><th>5-95% range</th><th>Chance of a loss</th><th>VaR 95%</th><th>VaR 99%</th><th>Chance of +${fmt(G.tgt, 0)}%</th></tr></thead><tbody>${subs.map((x, i) => { const Fi = rp2Fit(x.r), Li = rp2Lognorm(Fi, T_, S0, g);
    return `<tr${i === G.subj ? ' style="background:var(--panel-2)"' : ''}><td class="txt"><b>${esc(x.name)}</b></td><td class="num">${fp(Fi.mu)}</td><td class="num">${fp(Fi.sig)}</td><td class="num">${f0(Li.median)}</td><td class="num">${f0(Li.p5)} – ${f0(Li.p95)}</td><td class="num ${Li.pLoss > 0.5 ? 'neg' : ''}">${fp(Li.pLoss)}</td><td class="num">${Li.var95 > 0 ? f0(Li.var95) : '<span class="sub">no loss</span>'}</td><td class="num">${Li.var99 > 0 ? f0(Li.var99) : '<span class="sub">no loss</span>'}</td><td class="num">${fp(Li.pTgt)}</td></tr>`; }).join('')}</tbody></table>
    <p class="sub">Simulated ${esc(S.name)}: median ${f0(q(0.5))} vs exact ${f0(L.median)}, chance of a loss ${fp(loss)} vs exact ${fp(L.pLoss)}: the ${fmt(N, 0)} paths agree with the formula within sampling error. VaR = amount invested − the 5th (1st) percentile value.</p>`;
}
function rp2Xls() {
  const R = RP2.res; if (!R) return toast('Run it first.'); const wb = XLSX.utils.book_new(), add = (n, a) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), n);
  add('Ranking', [['From', R.dates[0], 'To', last(R.dates), 'Sessions', R.st[0].n, 'Risk-free', R.rf], [], ['Stock', ...RP2_COLS.map(c => c[1])], ...[...R.st, ...R.ports].map(s => [s.sym, ...RP2_COLS.map(([k]) => k === 'rec' && !s.recovered ? 'not yet' : s[k])])]);
  const ms = R.opt || R.cloud.ms, mv = R.optMv || R.cloud.mv;
  add('Optimal weights', [['Stock', 'Max Sharpe', 'Min volatility'], ...R.S.map((s, i) => [s, ms.w[i], mv.w[i]]), [], ['Return', ms.ret, mv.ret], ['Volatility', ms.vol, mv.vol], ['Sharpe', ms.sh, mv.sh]]);
  add('Random portfolios', [['Return', 'Volatility', 'Sharpe', ...R.S], ...R.cloud.P.map(p => [p.ret, p.vol, p.sh, ...p.w])]);
  add('Correlation', [['', ...R.S], ...R.S.map((s, i) => [s, ...R.corr[i]])]);
  add('Growth of 100', [['Date', ...R.S], ...R.dates.map((d, k) => [d, ...R.st.map(s => s.curve[k])])]);
  const G = RP2.g, T_ = G.H / 240; add('GBM simulation', [['Horizon (sessions)', G.H, 'Amount', G.amt, 'Target %', G.tgt], [], ['', 'mu', 'sigma', 'Median', '5th pct', '95th pct', 'P(loss)', 'VaR 95%', 'VaR 99%', 'P(target)'],
    ...[...R.ports.map(p => [p.sym, p.r]), ...R.st.map(x => [x.sym, x.r])].map(([nm, r]) => { const F = rp2Fit(r), L = rp2Lognorm(F, T_, G.amt, G.tgt / 100); return [nm, F.mu, F.sig, L.median, L.p5, L.p95, L.pLoss, L.var95, L.var99, L.pTgt]; })]);
  if (R.pca) { const P = R.pca, m = R.S.length; add('PCA', [['Marchenko-Pastur noise ceiling', P.mp, 'Signal components', P.signal], [], ['Component', 'Eigenvalue', 'Share', 'Looks like'], ...P.E.values.map((v, k) => ['PC' + (k + 1), v, P.share[k], P.ident[k]?.name || '']), [],
    ['Stock', 'Sector', ...P.E.values.map((_, k) => 'PC' + (k + 1) + ' loading')], ...R.S.map((s, i) => [s, P.sec.get(s) || '', ...P.E.vectors[i]])]); }
  XLSX.writeFile(wb, 'Risk_portfolio_' + new Date().toISOString().slice(0, 10) + '.xlsx');
}

/* ---------- 4. principal components: factors found from the data alone ----------
   Correlation matrix of the daily returns (each stock standardised) → eigenvectors (loadings) and eigenvalues (share of all
   movement). Random-matrix theory gives the largest eigenvalue pure noise would produce, (1 + √(m/n))² (Marchenko–Pastur):
   components above it are common forces, the rest is the private noise of single stocks. */
const RP2_SIDX = {'Commercial Banks': 'BANKING', 'Development Banks': 'DEVBANK', 'Finance': 'FINANCE', 'Hotels And Tourism': 'HOTELS', 'Hydro Power': 'HYDROPOWER', 'Investment': 'INVESTMENT', 'Life Insurance': 'LIFEINSU',
  'Manufacturing And Processing': 'MANUFACTURE', 'Microfinance': 'MICROFINANCE', 'Non Life Insurance': 'NONLIFEINSU', 'Others': 'OTHERS', 'Tradings': 'TRADING', 'Trading': 'TRADING', 'Mutual Fund': 'MUTUAL'};
function rp2Eig(A) {   // cyclic Jacobi for a symmetric matrix: {values (descending), vectors[i][k] = component k of stock i}
  const n = A.length, a = A.map(r => r.slice()), V = A.map((_, i) => A.map((__, j) => i === j ? 1 : 0));
  for (let sweep = 0; sweep < 100; sweep++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q]; if (off < 1e-20) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-15) continue; const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - sn * y; a[k][q] = sn * x + c * y; } for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - sn * y; a[q][k] = sn * x + c * y; }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - sn * y; V[k][q] = sn * x + c * y; } } }
  const ord = a.map((r, i) => [r[i], i]).sort((x, y) => y[0] - x[0]);
  return {values: ord.map(o => o[0]), vectors: V.map(row => ord.map(o => row[o[1]]))};
}
function rp2Corr(a, b) { const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n; let c = 0, va = 0, vb = 0; for (let i = 0; i < n; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; } return va && vb ? c / Math.sqrt(va * vb) : null; }
function rp2Pca() {
  const R = RP2.res, host = $('#rpPca'); if (!R || !host) return; const m = R.S.length, t = T();
  if (m < 3) { host.innerHTML = '<h2>4. Statistical factors (PCA)</h2><div class="empty">Choose at least 3 stocks; PCA becomes telling with 10 or more (try a whole sector or the top 30 by market value).</div>'; return; }
  if (!R.pca) {
    const n = R.st[0].n, Z = R.st.map(s => { const mu = s.r.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(s.r.reduce((a, b) => a + (b - mu) ** 2, 0) / (n - 1)) || 1; return s.r.map(x => (x - mu) / sd); });
    const Cm = R.S.map((_, i) => R.S.map((__, j) => { let c = 0; for (let k = 0; k < n; k++) c += Z[i][k] * Z[j][k]; return c / (n - 1); })), E = rp2Eig(Cm);
    for (let k = 0; k < m; k++) { const sgn = Math.sign(E.vectors.reduce((s, r) => s + r[k], 0)) || 1; E.vectors.forEach(r => { r[k] *= sgn; }); }   // loadings mostly positive
    const tot = E.values.reduce((a, b) => a + b, 0), share = E.values.map(v => v / tot), mp = (1 + Math.sqrt(m / n)) ** 2, signal = Math.max(1, E.values.filter(v => v > mp).length);
    /* factor returns: the component's score each day, and an "eigen-portfolio" (weights ∝ loading / volatility) to plot */
    const scores = E.values.slice(0, Math.min(6, m)).map((_, k) => Array.from({length: n}, (_, d) => R.S.reduce((s, __, i) => s + E.vectors[i][k] * Z[i][d], 0)));
    const sec = new Map(); (ds('stock_fundamentals')?.rows || []).forEach(r => { if (r.sector) sec.set(r.symbol, r.sector); });
    const idxRet = sym => { const S = priceSeries(sym), mp_ = new Map(S.date.map((d, i) => [d, S.c[i]])); const out = []; for (let d = 1; d < R.dates.length; d++) { const a = mp_.get(R.dates[d - 1]), b = mp_.get(R.dates[d]); out.push(a > 0 && b > 0 ? b / a - 1 : null); } return out.some(x => x == null) ? null : out; };
    const idx = {NEPSE: idxRet('NEPSE')}; uniq(R.S.map(s => RP2_SIDX[sec.get(s)]).filter(Boolean)).forEach(x => { const r = idxRet(x); if (r) idx[x] = r; });
    const ident = scores.map((sc, k) => { const cs = Object.entries(idx).filter(([, r]) => r).map(([nm, r]) => [nm, rp2Corr(sc, r)]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), L = E.vectors.map(r => r[k]);
      const same = L.filter(x => x > 0).length / m, top = R.S.map((s, i) => ({s, l: L[i], sec: sec.get(s) || '?'})).sort((a, b) => Math.abs(b.l) - Math.abs(a.l)).slice(0, Math.max(3, Math.ceil(m / 4)));
      const secCount = {}; top.forEach(x => { secCount[x.sec] = (secCount[x.sec] || 0) + Math.sign(x.l); }); const ent = Object.entries(secCount), posS = ent.filter(e => e[1] >= 2).sort((a, b) => b[1] - a[1])[0], negS = ent.filter(e => e[1] <= -2).sort((a, b) => a[1] - b[1])[0], domSec = ent.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      const nep = cs.find(c => c[0] === 'NEPSE');
      const name = k === 0 && same >= 0.9 && nep && nep[1] > 0.6 ? 'Market (NEPSE)' : k === 0 && same >= 0.9 ? 'Common market force' : posS && negS ? posS[0] + ' vs ' + negS[0] : domSec && Math.abs(domSec[1]) >= 2 ? (domSec[1] > 0 ? '' : 'against ') + domSec[0] : cs[0] && Math.abs(cs[0][1]) > 0.4 ? cs[0][0] + ' index' : 'unnamed';
      return {name, cs, top, same}; });
    const dates = R.dates.slice(1), ev = scores.map((_, k) => { const w = R.S.map((__, i) => Math.max(0, E.vectors[i][k])), sw = w.reduce((a, b) => a + b, 0) || 1, c = [100]; for (let d = 0; d < n; d++) c.push(c[d] * (1 + R.S.reduce((s, __, i) => s + w[i] / sw * R.st[i].r[d], 0))); return c; });
    R.pca = {E, share, mp, signal, scores, ident, sec, dates, ev, nepse: idx.NEPSE, n};
  }
  const P = R.pca, k = Math.min(m, Math.max(1, RP2.pk ?? P.signal)), L = P.E.vectors, val = P.E.values, show = Math.min(m, Math.max(k, 3));
  const r2 = R.S.map((_, i) => { let s = 0; for (let c = 0; c < k; c++) s += val[c] * L[i][c] ** 2; return Math.min(1, s); }), cum = P.share.reduce((a, x, i) => (a.push((a[i - 1] || 0) + x), a), []);
  const f1 = v => isNum(v) ? fmt(v, 2) : '–', fp = v => isNum(v) ? fmt(v * 100, 1) + '%' : '–', heat = v => `<td class="num" style="background:rgba(${v > 0 ? '37,99,235' : '220,38,38'},${Math.min(0.5, Math.abs(v) * 0.9)})">${f1(v)}</td>`;
  host.innerHTML = `<div class="chead"><div><h2>4. Statistical factors (PCA)</h2><p class="sub">Factors found from the data alone, with no names or assumptions (Fama–French and APT, in the Quant lab, start from an idea instead). The correlation of every pair of the ${m} stocks over ${P.n} sessions is decomposed into components: the first is the mix that swings the most, each next one the most left over at a right angle. <b>Loadings</b> say how strongly a stock moves with a component (like a beta); the <b>share</b> says how much of all movement it explains (like an R² for the whole table).</p></div></div>
    <div class="kpis" id="pcK"></div>
    <p class="sub">Pure noise from ${m} stocks and ${P.n} days would give no eigenvalue above <b>${f1(P.mp)}</b> (Marchenko–Pastur), so <b>${P.signal}</b> component${P.signal > 1 ? 's are' : ' is'} common force${P.signal > 1 ? 's' : ''} and the other ${m - P.signal} look like the private noise of single stocks.${m < 10 ? ' With fewer than 10 stocks the split is rough.' : ''}</p>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))"><label>Components to keep<select id="pcK2">${Array.from({length: Math.min(m, 10)}, (_, i) => `<option value="${i + 1}" ${i + 1 === k ? 'selected' : ''}>${i + 1}${i + 1 === P.signal ? ' (signal, suggested)' : ''}</option>`).join('')}</select></label></div>
    <div class="grid2"><div><h3>Share of all movement by component</h3><div class="cv"><canvas id="pcC1"></canvas></div></div><div><h3>Loadings: PC1 against PC2 (stocks that sit together move together)</h3><div class="cv"><canvas id="pcC2"></canvas></div></div></div>
    <h3>What each component tracks</h3><div class="tw"><table class="tbl"><thead><tr><th class="txt">Component</th><th>Share</th><th>Cumulative</th><th>Eigenvalue</th><th class="txt">Looks like</th><th class="txt">Closest index (correlation)</th><th class="txt">Strongest stocks</th></tr></thead><tbody>
      ${P.ident.slice(0, show).map((d, c) => `<tr${c < k ? '' : ' class="sub"'}><td class="txt"><b>PC${c + 1}</b>${c < P.signal ? '' : ' <span class="sub">(noise level)</span>'}</td><td class="num">${fp(P.share[c])}</td><td class="num">${fp(cum[c])}</td><td class="num">${f1(val[c])}</td><td class="txt"><b>${esc(d.name)}</b>${c === 0 ? ` <span class="sub">(${fmt(d.same * 100, 0)}% of loadings positive)</span>` : ''}</td>
        <td class="txt">${d.cs.slice(0, 2).map(([nm, v]) => `${esc(nm)} ${f1(v)}`).join(', ') || '–'}</td><td class="txt" style="white-space:normal">${d.top.slice(0, 5).map(x => `${esc(x.s)} <span class="${x.l < 0 ? 'neg' : 'pos'}">${x.l > 0 ? '+' : ''}${f1(x.l)}</span>`).join(', ')}</td></tr>`).join('')}</tbody></table></div>
    <h3>Keeping ${k} component${k > 1 ? 's' : ''}: common force vs noise per stock</h3><div class="tw" style="max-height:420px;overflow:auto"><table class="tbl"><thead><tr><th class="txt">Stock</th><th class="txt">Sector</th>${Array.from({length: show}, (_, c) => `<th>PC${c + 1}</th>`).join('')}<th>Explained by ${k} (R²)</th><th>Own noise</th></tr></thead><tbody>
      ${R.S.map((s, i) => ({s, i, r2: r2[i]})).sort((a, b) => b.r2 - a.r2).map(({s, i}) => `<tr><td class="txt"><b>${esc(s)}</b></td><td class="txt sub">${esc(P.sec.get(s) || '')}</td>${Array.from({length: show}, (_, c) => heat(L[i][c] * Math.sqrt(val[c]))).join('')}<td class="num"><b>${fp(r2[i])}</b></td><td class="num">${fp(1 - r2[i])}</td></tr>`).join('')}</tbody></table></div>
    <p class="sub">Cells are each stock's correlation with the component (loading × √eigenvalue). R² is how much of the stock's daily movement the kept components explain; the rest is its own news. Across all ${m} stocks the kept components explain <b>${fp(cum[k - 1])}</b>.</p>
    <div class="grid2"><div><h3>Component portfolios: growth of Rs 100</h3><p class="sub">Each component turned into a long-only portfolio (weights from its positive loadings), against NEPSE.</p><div class="cv"><canvas id="pcC3"></canvas></div></div>
      <div><h3>PC1 loadings by stock</h3><p class="sub">Nearly equal loadings mean one force moves them all: the market.</p><div class="cv"><canvas id="pcC4"></canvas></div></div></div>`;
  kpis('#pcK', [{k: 'PC1 share', v: fp(P.share[0]), chip: P.ident[0].name}, {k: 'PC2 share', v: fp(P.share[1]), chip: P.ident[1]?.name || ''}, {k: 'Signal components', v: String(P.signal), chip: 'above ' + f1(P.mp)}, {k: `Explained by ${k} kept`, v: fp(cum[k - 1]), chip: 'rest = single-stock noise'}]);
  $('#pcK2').onchange = e => { RP2.pk = +e.target.value; rp2Pca(); };
  const lab = P.share.slice(0, Math.min(m, 15)).map((_, i) => 'PC' + (i + 1)), noiseShare = P.mp / m;
  mk('pcC1', {type: 'bar', data: {labels: lab, datasets: [bar('Share of movement', P.share.slice(0, lab.length).map(v => v * 100), lab.map((_, i) => i < P.signal ? t.s[0] : t.ink3)),
    line('Cumulative', cum.slice(0, lab.length).map(v => v * 100), t.s[1], {type: 'line'}), line('Noise ceiling (Marchenko–Pastur)', lab.map(() => noiseShare * 100), t.crit, {type: 'line', borderDash: [5, 4], borderWidth: 1.2, pointRadius: 0})]},
    options: {plugins: {tooltip: tip('%', 1)}, scales: {x: {grid: {display: false}}, y: {max: 100}}}});
  const secs = uniq(R.S.map(s => P.sec.get(s) || '?'));
  mk('pcC2', {type: 'scatter', data: {datasets: secs.map((sc, j) => ({label: sc, data: R.S.map((s, i) => ({s, i})).filter(x => (P.sec.get(x.s) || '?') === sc).map(({s, i}) => ({x: L[i][0] * Math.sqrt(val[0]), y: (L[i][1] ?? 0) * Math.sqrt(val[1] ?? 0), n: s})), backgroundColor: t.s[j % 8], pointRadius: 5}))},
    options: {plugins: {tooltip: {callbacks: {label: c => ` ${c.raw.n}: PC1 ${fmt(c.raw.x, 2)}, PC2 ${fmt(c.raw.y, 2)}`}}}, scales: {x: {type: 'linear', title: {display: true, text: 'PC1 (correlation)'}}, y: {title: {display: true, text: 'PC2 (correlation)'}}}}});
  const nepC = P.nepse ? (() => { const c = [100]; P.nepse.forEach((x, d) => c.push(c[d] * (1 + x))); return c; })() : null;
  mk('pcC3', {type: 'line', data: {labels: R.dates, datasets: [...P.ev.slice(0, Math.min(3, Math.max(k, 2))).map((c, j) => line(`PC${j + 1} (${P.ident[j].name})`, c, t.s[j % 8], {borderWidth: 1.6})), ...(nepC ? [line('NEPSE index', nepC, t.ink, {borderWidth: 2, borderDash: [5, 3]})] : [])]}, options: {plugins: {tooltip: tip('', 1)}, scales: {x: xCat(8)}}});
  const o1 = R.S.map((s, i) => ({s, v: L[i][0] * Math.sqrt(val[0])})).sort((a, b) => b.v - a.v);
  mk('pcC4', {type: 'bar', data: {labels: o1.map(x => x.s), datasets: [bar('PC1 correlation', o1.map(x => x.v), o1.map(x => t.s[secs.indexOf(P.sec.get(x.s) || '?') % 8]))]}, options: {plugins: {legend: {display: false}, tooltip: tip('', 2)}, scales: {x: {grid: {display: false}}, y: {min: Math.min(0, ...o1.map(x => x.v)), max: 1}}}});
}
