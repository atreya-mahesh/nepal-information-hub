/* Relative Rotation Graph (RRG) — Stock market › Relative rotation.
   Built from the price data published in the admin dashboard. RS-Ratio and RS-Momentum follow the widely used open
   approximation of the (proprietary) JdK method: relative strength vs a benchmark, normalised as rolling z-scores
   around 100. Quadrants: Leading (↗ strong & rising), Weakening, Lagging, Improving — rotation is clockwise. */
'use strict';
const RRG = {univ: 'indices', top: 15, q: new Set(['lead', 'weak', 'lag', 'imp']), find: '', auto: '', custom: '', sector: '', bench: 'NEPSE', tf: 'W', n: 10, tail: 6, end: null, play: null, hide: new Set(), cache: null};
const RRG_Q = {lead: ['Leading', '#0ca30c'], weak: ['Weakening', '#c98500'], lag: ['Lagging', '#d03b3b'], imp: ['Improving', '#2a78d6']};
const RRG_IDX_NAME = {NEPSE: 'NEPSE index', SENSITIVE: 'Sensitive index', FLOAT: 'Float index', SENFLOAT: 'Sensitive float', BANKING: 'Banking', DEVBANK: 'Development bank', FINANCE: 'Finance', HOTELS: 'Hotels & tourism', HYDROPOWER: 'Hydropower', HYDRO: 'Hydropower', INVESTMENT: 'Investment', LIFEINSU: 'Life insurance', NONLIFEINSU: 'Non-life insurance', MICROFINANCE: 'Microfinance', MANUFACTURE: 'Manufacturing & processing', MUTUAL: 'Mutual fund', OTHERS: 'Others', TRADING: 'Trading'};
const rrgQuad = (x, y) => x >= 100 ? (y >= 100 ? 'lead' : 'weak') : (y >= 100 ? 'imp' : 'lag');
function rrgData() {
  const key = (ds('stock_ohlc')?.rows.length || 0) + '|' + (Store.db.updated || '') + '|' + Object.keys(Market.data?.days || {}).length;
  if (RRG.cache && RRG.cache.key === key) return RRG.cache;
  const by = tsBarsBySymbol(), last = {}; let maxD = '';
  for (const [s, a] of by) { const L = a[a.length - 1]; last[s] = L; if (L.t > maxD) maxD = L.t; }
  /* equal-weight market composite from every listed stock (daily returns capped at ±20% so bonus/right adjustments do not distort it) */
  const rets = new Map();
  for (const [s, a] of by) { if (INDEX_SYMS.test(s)) continue; for (let i = 1; i < a.length; i++) { const r = a[i].c / a[i - 1].c - 1; if (!isFinite(r) || Math.abs(r) > 0.2) continue; const e = rets.get(a[i].t) || [0, 0]; e[0] += r; e[1]++; rets.set(a[i].t, e); } }
  let lvl = 1000; const comp = [...rets.keys()].sort().filter(d => rets.get(d)[1] >= 20).map(d => { const [s, k] = rets.get(d); lvl *= 1 + s / k; return {t: d, o: lvl, h: lvl, l: lvl, c: lvl}; });
  if (comp.length) by.set('__EW', comp);
  const sec = {}; (ds('stock_fundamentals')?.rows || []).forEach(r => { if (r.symbol && r.sector) sec[r.symbol] = r.sector; }); (ds('company_manual')?.rows || []).forEach(r => { if (r.symbol && r.sector) sec[r.symbol] = r.sector; }); Object.entries(Market.companies || {}).forEach(([k, v]) => { if (v.sector && /equity/i.test(v.type || 'Equity') && by.has(k)) sec[k] = v.sector; });
  RRG.cache = {key, by, last, maxD, sec}; return RRG.cache;
}
const rrgZ = (x, n) => x.map((v, i) => { if (i < n - 1 || !isNum(v)) return null; let s = 0, s2 = 0, k = 0; for (let j = i - n + 1; j <= i; j++) { const w = x[j]; if (!isNum(w)) return null; s += w; s2 += w * w; k++; } const m = s / k, sd = Math.sqrt(Math.max(0, s2 / k - m * m)); return sd > 1e-12 ? 100 + (v - m) / sd : 100; });
/* build a composite (equal-weight, capped daily returns) from member symbols */
function rrgComposite(by, members) { const rets = new Map(); members.forEach(s => { const a = by.get(s); if (!a) return; for (let i = 1; i < a.length; i++) { const r = a[i].c / a[i - 1].c - 1; if (!isFinite(r) || Math.abs(r) > 0.2) continue; const e = rets.get(a[i].t) || [0, 0]; e[0] += r; e[1]++; rets.set(a[i].t, e); } });
  let lvl = 100; return [...rets.keys()].sort().filter(d => rets.get(d)[1] >= Math.min(3, members.length)).map(d => { const [s, k] = rets.get(d); lvl *= 1 + s / k; return {t: d, o: lvl, h: lvl, l: lvl, c: lvl}; }); }
function rrgCompute() {
  const D = rrgData(), by = D.by, benchKey = RRG.bench === 'EW' ? '__EW' : RRG.bench, bench = by.get(benchKey);
  if (!bench || bench.length < 40) return {err: `Benchmark ${RRG.bench === 'EW' ? 'market composite' : RRG.bench} has too little history.`};
  /* universe */
  let items = []; const cut = rrgCut(D.maxD), active = sy => D.last[sy] && D.last[sy].t >= cut, isStock = sy => !INDEX_SYMS.test(sy) && !sy.startsWith('__');
  if (RRG.univ === 'indices') items = [...by.keys()].filter(sy => INDEX_SYMS.test(sy) && sy !== benchKey && active(sy) && by.get(sy).length >= 30).map(sy => ({name: RRG_IDX_NAME[sy] || sy, bars: by.get(sy), sym: sy, sec: 'Index'}));
  else if (RRG.univ === 'sectors') { const g = {}; Object.entries(D.sec).forEach(([sy, k]) => { if (active(sy)) (g[k] = g[k] || []).push(sy); }); items = Object.entries(g).filter(([, m]) => m.length >= 1).map(([k, m]) => ({name: k, bars: rrgComposite(by, m), n: m.length, sec: k})); }
  else { let syms;
    if (RRG.univ === 'custom') syms = RRG.custom.toUpperCase().split(/[\s,;]+/).filter(sy => by.has(sy));
    else if (RRG.univ === 'sector') syms = [...by.keys()].filter(sy => isStock(sy) && active(sy) && (RRG.sector === '__all' || D.sec[sy] === RRG.sector));
    else if (RRG.univ === 'all') syms = [...by.keys()].filter(sy => isStock(sy) && active(sy));
    else syms = [...by.keys()].filter(sy => isStock(sy) && active(sy)).map(sy => [sy, by.get(sy).slice(-20).reduce((x, b) => x + (b.to || b.c * (b.v || 0) || 0), 0)]).sort((a, b) => b[1] - a[1]).slice(0, RRG.top).map(x => x[0]);
    items = syms.filter(sy => sy !== benchKey).map(sy => ({name: sy, bars: by.get(sy), sym: sy, sec: D.sec[sy] || ''})); }
  /* align on benchmark dates, resample, compute */
  if (!items.length) return {err: 'No symbols for this choice yet: the price store needs symbols traded in the last 30 days.'};
  const bmap = new Map(bench.map(b => [b.t, b.c]));
  let short = 0; const run = (tf, n) => { const out = []; short = 0; for (const it of items) { const al = it.bars.filter(b => bmap.has(b.t)).map(b => ({...b, bc: bmap.get(b.t)}));
    if (al.length < 15) { short++; continue; } const rs = TAI.resample(al.map(b => ({t: b.t, o: b.c / b.bc, h: b.c / b.bc, l: b.c / b.bc, c: 100 * b.c / b.bc})), tf);
    const sm = tf === 'W' ? 3 : 5, rsv = TAI.ema(rs.map(b => b.c), sm), rsr = rrgZ(rsv, n), roc = TAI.ema(rsr.map((v, i) => i && isNum(v) && isNum(rsr[i - 1]) ? 100 * (v / rsr[i - 1] - 1) : null), sm), rsm = rrgZ(roc, n);
    const pts = rs.map((b, i) => ({t: b.t, x: rsr[i], y: rsm[i]})).filter(p => isNum(p.x) && isNum(p.y)); if (pts.length < 2) continue;
    out.push({...it, pts}); } return out; };
  /* short history: fall back to daily periods and a shorter window instead of showing nothing */
  let tf = RRG.tf, n = RRG.n, out = run(tf, n); RRG.auto = '';
  if (out.length < Math.min(3, items.length) && tf === 'W') { const o2 = run('D', n); if (o2.length > out.length) { out = o2; tf = 'D'; RRG.auto = 'Weekly history is still short, so daily periods are shown.'; } }
  for (const n2 of [8, 5]) if (out.length < Math.min(3, items.length) && n > n2) { const o2 = run(tf, n2); if (o2.length > out.length) { out = o2; n = n2; RRG.auto += ` Window shortened to ${n2} because history is short.`; } }
  if (!out.length) return {err: `${short ? `${short} of ${items.length} symbols have fewer than 15 trading days of price history, so they cannot be placed yet. ` : ''}Not enough overlapping history between these symbols and the benchmark yet (about ${tf === 'W' ? 4 * n : 2 * n + 10} ${tf === 'W' ? 'weeks' : 'trading days'} are needed). Load past prices once with: python scrapers\\nepse_update.py --store local --backfill 400`};
  const dates = [...new Set(out.flatMap(o => o.pts.map(p => p.t)))].sort();
  return {out, dates, tf, n, short, total: items.length, maxD: D.maxD, benchName: RRG.bench === 'EW' ? 'Equal-weight market composite' : (RRG_IDX_NAME[RRG.bench] || RRG.bench) + (RRG.bench === 'NEPSE' ? '' : ' index')};
}
const rrgCut = maxD => new Date(new Date(maxD) - 30 * 864e5).toISOString().slice(0, 10);
function renderRRG(host) {
  const b = host || $('#stockBody'), D = rrgData(), secs = [...new Set(Object.values(D.sec))].sort(), hasN = D.by.has('NEPSE') && D.by.get('NEPSE').length > 60;
  const fresh = sy => D.by.has(sy) && D.by.get(sy).length >= 40 && D.by.get(sy).slice(-1)[0].t >= new Date(new Date(D.maxD) - 7 * 864e5).toISOString().slice(0, 10), benches = [...D.by.keys()].filter(sy => INDEX_SYMS.test(sy) && fresh(sy)).sort((a, c) => (a === 'NEPSE' ? -1 : c === 'NEPSE' ? 1 : a.localeCompare(c)));
  if (RRG.bench !== 'EW' && !benches.includes(RRG.bench)) RRG.bench = benches.includes('NEPSE') ? 'NEPSE' : 'EW';
  if (!RRG.sector && secs.length) RRG.sector = secs.includes('Commercial Banks') ? 'Commercial Banks' : secs[0];
  b.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Relative Rotation Graph (RRG)</h2><p class="sub">Who is leading and who is lagging against the benchmark. Relative strength (RS-Ratio, across) and its momentum (RS-Momentum, up) move clockwise through four quadrants: <b style="color:${RRG_Q.imp[1]}">Improving</b> → <b style="color:${RRG_Q.lead[1]}">Leading</b> → <b style="color:${RRG_Q.weak[1]}">Weakening</b> → <b style="color:${RRG_Q.lag[1]}">Lagging</b>. Tails show the path of the last periods. Calculated automatically from the published price data.</p></div></div>
    <div class="ctrls" style="flex-wrap:wrap;gap:8px">
      <label class="sub" for="rgU">Show</label><select id="rgU">${[['indices', 'Sector indices (all)'], ['sectors', 'Sectors (built from their stocks)'], ['all', 'All stocks'], ['sector', 'Stocks in a sector'], ['top', 'Most traded stocks'], ['custom', 'My symbols']].map(([v, l]) => `<option value="${v}" ${RRG.univ === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span id="rgUx"></span>
      <label class="sub" for="rgB">Benchmark</label><select id="rgB">${benches.map(sy => `<option value="${sy}" ${RRG.bench === sy ? 'selected' : ''}>${esc(RRG_IDX_NAME[sy] || sy)}${sy === 'NEPSE' ? '' : ' index'}</option>`).join('')}<option value="EW" ${RRG.bench === 'EW' ? 'selected' : ''}>Market composite (equal-weight)</option></select>
      <div class="seg" id="rgTf"><button data-v="D" aria-pressed="${RRG.tf === 'D'}">Daily</button><button data-v="W" aria-pressed="${RRG.tf === 'W'}">Weekly</button></div>
      <label class="sub" for="rgN">Window</label><input id="rgN" type="number" min="5" max="60" value="${RRG.n}" style="width:60px">
      <label class="sub" for="rgT">Tail</label><input id="rgT" type="number" min="1" max="30" value="${RRG.tail}" style="width:56px">
    </div>
    <div class="ctrls" style="margin-top:8px"><button class="btn small" id="rgPlay">▶ Play</button><input type="range" id="rgEnd" style="flex:1;min-width:200px" aria-label="As of date"><span class="sub" id="rgDate" style="min-width:90px"></span></div>
    <div class="cv" style="height:min(70vh,640px)"><canvas id="cRRG"></canvas></div><p class="sub" id="rgNote"></p></div>
    <div class="card wide"><div class="chead"><h2>Rotation table</h2><div class="ctrls"><input id="rgFind" type="search" placeholder="Find symbol" size="12" value="${esc(RRG.find)}">${Object.entries(RRG_Q).map(([k, [l, c]]) => `<label class="sub"><input type="checkbox" data-q="${k}" ${RRG.q.has(k) ? 'checked' : ''}> <b style="color:${c}">${l}</b></label>`).join('')}<button class="btn small" id="rgCsv">CSV</button></div></div><p class="sub">Distance = how far from the centre (strength of the move). Heading = direction of the last step (0° = straight right, 90° = straight up). Click a symbol for its full chart.</p><div class="tbl" id="rgTbl"></div></div>`;
  const ux = () => { $('#rgUx').innerHTML = RRG.univ === 'top' ? `<label class="sub" for="rgTop">Top</label><input id="rgTop" type="number" min="3" max="400" value="${RRG.top}" style="width:64px">`
      : RRG.univ === 'sector' ? `<select id="rgSec"><option value="__all" ${RRG.sector === '__all' ? 'selected' : ''}>All sectors</option>${secs.map(s => `<option ${s === RRG.sector ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`
      : RRG.univ === 'custom' ? `<input id="rgC" value="${esc(RRG.custom)}" placeholder="NABIL, NICA, HDL, UPPER" size="28" list="rgSyms"><datalist id="rgSyms">${[...D.by.keys()].filter(s => !s.startsWith('__')).sort().map(s => `<option>${esc(s)}</option>`).join('')}</datalist>` : '';
    if ($('#rgTop')) $('#rgTop').onchange = e => { RRG.top = Math.max(3, Math.min(400, +e.target.value || 15)); go(true); };
    if ($('#rgSec')) $('#rgSec').onchange = e => { RRG.sector = e.target.value; go(true); };
    if ($('#rgC')) $('#rgC').onchange = e => { RRG.custom = e.target.value; go(true); }; };
  let R = null;
  const go = reset => { RRG.hide.clear(); R = rrgCompute(); if (R.err) { emptyChart('cRRG'); $('#rgNote').textContent = R.err; $('#rgTbl').innerHTML = ''; return; }
    const sl = $('#rgEnd'); sl.min = Math.min(RRG.tail, R.dates.length - 1); sl.max = R.dates.length - 1; if (reset || RRG.end === null || RRG.end > R.dates.length - 1) RRG.end = R.dates.length - 1; sl.value = RRG.end; draw(); };
  const draw = () => { if (!R || R.err) return; const t = T(), endD = R.dates[RRG.end]; $('#rgDate').textContent = endD;
    const series = R.out.map((o, k) => { const upto = o.pts.filter(p => p.t <= endD), tail = upto.slice(-(RRG.tail + 1)); const L = tail[tail.length - 1]; return {...o, tail, L, col: t.s[k % 8] || '#2a78d6'}; }).filter(o => o.L && o.L.t >= R.dates[Math.max(0, RRG.end - 2)] && RRG.q.has(rrgQuad(o.L.x, o.L.y)));
    const many = series.length > 12, fq = RRG.find.trim().toUpperCase(); if (many) series.forEach(o => { o.col = RRG_Q[rrgQuad(o.L.x, o.L.y)][1]; });
    const labelSet = new Set(series.slice().sort((a, c) => Math.hypot(c.L.x - 100, c.L.y - 100) - Math.hypot(a.L.x - 100, a.L.y - 100)).slice(0, many ? 22 : 99).map(o => o.name)); if (fq) series.forEach(o => { if (o.name.toUpperCase().includes(fq) || (o.sym || '').includes(fq)) labelSet.add(o.name); });
    const xs = series.flatMap(o => o.tail.map(p => p.x)), ys = series.flatMap(o => o.tail.map(p => p.y)), span = Math.ceil(2 * Math.max(1.5, ...xs.map(v => Math.abs(v - 100)), ...ys.map(v => Math.abs(v - 100))) * 1.1) / 2;
    const quad = {id: 'rrgQuad', beforeDraw(c) { const {ctx, chartArea: a, scales: {x, y}} = c; const cx = x.getPixelForValue(100), cy = y.getPixelForValue(100); ctx.save();
        [['imp', a.left, a.top, cx, cy], ['lead', cx, a.top, a.right, cy], ['lag', a.left, cy, cx, a.bottom], ['weak', cx, cy, a.right, a.bottom]].forEach(([q, x0, y0, x1, y1]) => { ctx.fillStyle = RRG_Q[q][1] + '14'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.fillStyle = RRG_Q[q][1]; ctx.font = '600 13px Instrument Sans, sans-serif'; ctx.textAlign = q === 'imp' || q === 'lag' ? 'left' : 'right'; ctx.textBaseline = q === 'imp' || q === 'lead' ? 'top' : 'bottom'; ctx.fillText(RRG_Q[q][0], q === 'imp' || q === 'lag' ? x0 + 8 : x1 - 8, q === 'imp' || q === 'lead' ? y0 + 6 : y1 - 6); });
        ctx.strokeStyle = t.ink3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, a.top); ctx.lineTo(cx, a.bottom); ctx.moveTo(a.left, cy); ctx.lineTo(a.right, cy); ctx.stroke(); ctx.restore(); },
      afterDatasetsDraw(c) { const {ctx} = c; ctx.save(); ctx.font = '600 11.5px Instrument Sans, sans-serif'; ctx.textBaseline = 'middle';
        c.data.datasets.forEach((d, i) => { const m = c.getDatasetMeta(i); if (m.hidden || !m.data.length || !labelSet.has(d.label)) return; const p = m.data[m.data.length - 1]; ctx.fillStyle = d.borderColor; ctx.fillText(d.label, p.x + 8, p.y - 8); }); ctx.restore(); }};
    mk('cRRG', {type: 'scatter', data: {datasets: series.map(o => ({label: o.name, data: o.tail.map(p => ({x: p.x, y: p.y, t: p.t})), showLine: true, borderColor: o.col, backgroundColor: o.col, borderWidth: many ? 1 : 1.6, tension: 0, order: fq && (o.name.toUpperCase().includes(fq) || (o.sym || '').includes(fq)) ? 0 : 1, segment: {borderColor: ctx => o.col + (['55', '77', '99', 'bb', 'dd'][Math.min(4, Math.floor(ctx.p1DataIndex / Math.max(1, o.tail.length - 1) * 5))] || '')},
        pointRadius: o.tail.map((_, i) => i === o.tail.length - 1 ? (fq && (o.name.toUpperCase().includes(fq) || (o.sym || '').includes(fq)) ? 8 : many ? 4 : 5.5) : many ? 1.2 : 2.2), pointHoverRadius: 7, hidden: RRG.hide.has(o.name), sym: o.sym}))},
      plugins: [quad], options: {animation: {duration: 0}, interaction: {mode: 'nearest', intersect: true}, layout: {padding: {right: 40, top: 6}},
        onClick: (e, els, c) => { if (!els.length) return; const d = c.data.datasets[els[0].datasetIndex]; if (d.sym) openChart(d.sym); },
        plugins: {legend: {display: !many, position: 'bottom', onClick: (e, it, lg) => { const d = lg.chart.data.datasets[it.datasetIndex]; RRG.hide.has(d.label) ? RRG.hide.delete(d.label) : RRG.hide.add(d.label); Chart.defaults.plugins.legend.onClick(e, it, lg); }},
          tooltip: {callbacks: {title: c => c[0].dataset.label, label: c => ` ${c.raw.t}: RS-Ratio ${fmt(c.raw.x, 2)} · RS-Momentum ${fmt(c.raw.y, 2)} · ${RRG_Q[rrgQuad(c.raw.x, c.raw.y)][0]}`}}},
        scales: {x: {type: 'linear', min: 100 - span, max: 100 + span, title: {display: true, text: 'JdK RS-Ratio (relative strength) →', color: t.ink2}}, y: {type: 'linear', min: 100 - span, max: 100 + span, title: {display: true, text: 'JdK RS-Momentum →', color: t.ink2}}}}});
    $('#rgNote').textContent = `${series.length} ${RRG.univ === 'sectors' ? 'sectors' : RRG.univ === 'indices' ? 'indices' : 'symbols'} vs ${R.benchName}, ${R.tf === 'W' ? 'weekly' : 'daily'} periods, window ${R.n}, tail ${RRG.tail}.${RRG.auto ? ' ' + RRG.auto : ''}${R.short ? ` ${R.short} of ${R.total} ${RRG.univ === 'indices' ? 'indices' : 'symbols'} are left out: fewer than 15 trading days of history in the price store — load past days once with python scrapers\\nepse_update.py --store local --backfill 400.` : ''}${many ? ' Colours show the quadrant; labels on the 22 strongest moves — use Find to pick out a symbol.' : ''} RS-Ratio and RS-Momentum use an open approximation of the JdK method (rolling z-scores around 100). Prices are not adjusted for bonus or right shares, so a symbol can jump after a book closure.${RRG.univ.startsWith('sector') ? ' Sector membership comes from NEPSE\'s company list, the fundamentals and Company financials (' + Object.keys(rrgData().sec).length + ' companies).' : ''}`;
    const rows = series.map(o => { const L = o.L, P = o.tail.length > 1 ? o.tail[o.tail.length - 2] : null, q = rrgQuad(L.x, L.y), pq = P ? rrgQuad(P.x, P.y) : q, ang = P ? Math.atan2(L.y - P.y, L.x - P.x) * 180 / Math.PI : null;
      return {o, q, pq, x: L.x, y: L.y, dist: Math.hypot(L.x - 100, L.y - 100), ang: ang === null ? null : (ang + 360) % 360}; }).sort((a, b) => ['lead', 'weak', 'imp', 'lag'].indexOf(a.q) - ['lead', 'weak', 'imp', 'lag'].indexOf(b.q) || b.dist - a.dist);
    const arrowOf = a => a === null ? '' : ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'][Math.round(a / 45) % 8];
    $('#rgTbl').innerHTML = `<table><thead><tr><th class="txt">${RRG.univ === 'sectors' ? 'Sector' : RRG.univ === 'indices' ? 'Index' : 'Symbol'}</th>${['sector', 'all', 'top', 'custom'].includes(RRG.univ) ? '<th class="txt">Sector</th>' : ''}<th class="txt">Quadrant</th><th>RS-Ratio</th><th>RS-Momentum</th><th>Distance</th><th>Heading</th><th class="txt">Change</th></tr></thead><tbody>${rows.map(r => `<tr>
      <td class="txt">${r.o.sym ? `<a href="${chartUrl(r.o.sym)}" target="_blank" rel="noopener"><b>${esc(r.o.name)}</b></a>` : `<b>${esc(r.o.name)}</b>${r.o.n ? ` <span class="sub">${r.o.n} cos.</span>` : ''}`}</td>
      ${['sector', 'all', 'top', 'custom'].includes(RRG.univ) ? `<td class="txt sub">${esc(r.o.sec || '')}</td>` : ''}<td class="txt"><b style="color:${RRG_Q[r.q][1]}">${RRG_Q[r.q][0]}</b></td><td class="num">${fmt(r.x, 2)}</td><td class="num">${fmt(r.y, 2)}</td><td class="num">${fmt(r.dist, 2)}</td><td class="num">${r.ang === null ? '–' : arrowOf(r.ang) + ' ' + fmt(r.ang, 0) + '°'}</td>
      <td class="txt">${r.pq !== r.q ? `<span class="sigchip ${r.q === 'lead' || r.q === 'imp' ? 'up' : 'dn'}">${RRG_Q[r.pq][0]} → ${RRG_Q[r.q][0]}</span>` : '<span class="sub">–</span>'}</td></tr>`).join('')}</tbody></table>`;
    $('#rgCsv').onclick = () => download(`rrg-${endD}.csv`, ['Name,Sector,Quadrant,RS-Ratio,RS-Momentum,Distance,Heading', ...rows.map(r => [`"${r.o.name}"`, `"${r.o.sec || ''}"`, RRG_Q[r.q][0], r.x.toFixed(3), r.y.toFixed(3), r.dist.toFixed(3), r.ang === null ? '' : r.ang.toFixed(0)].join(','))].join('\n'), 'text/csv'); };
  ux(); $('#rgU').onchange = e => { RRG.univ = e.target.value; ux(); go(true); }; $('#rgB').onchange = e => { RRG.bench = e.target.value; go(true); };
  seg('#rgTf', v => { RRG.tf = v; go(true); }); $('#rgN').onchange = e => { RRG.n = Math.max(5, Math.min(60, +e.target.value || 10)); go(true); }; $('#rgT').onchange = e => { RRG.tail = Math.max(1, Math.min(30, +e.target.value || 6)); draw(); };
  $('#rgEnd').oninput = e => { RRG.end = +e.target.value; draw(); };
  $('#rgFind').oninput = e => { RRG.find = e.target.value; draw(); };
  b.querySelectorAll('[data-q]').forEach(c => c.onchange = () => { c.checked ? RRG.q.add(c.dataset.q) : RRG.q.delete(c.dataset.q); draw(); });
  $('#rgPlay').onclick = () => { if (RRG.play) { clearInterval(RRG.play); RRG.play = null; $('#rgPlay').textContent = '▶ Play'; return; } if (!R || R.err) return;
    if (RRG.end >= R.dates.length - 1) RRG.end = Math.max(+$('#rgEnd').min, R.dates.length - 1 - (RRG.tf === 'W' ? 52 : 120)); $('#rgPlay').textContent = '❚❚ Pause';
    RRG.play = setInterval(() => { if (!$('#rgEnd')) { clearInterval(RRG.play); RRG.play = null; return; } RRG.end++; if (RRG.end >= R.dates.length - 1) { RRG.end = R.dates.length - 1; clearInterval(RRG.play); RRG.play = null; $('#rgPlay').textContent = '▶ Play'; } $('#rgEnd').value = RRG.end; draw(); }, 450); };
  go(false);
}
