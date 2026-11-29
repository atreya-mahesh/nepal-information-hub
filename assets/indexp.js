/* Nepal Information Hub — Research lab › Indicator explorer.
   One place to find and chart any indicator the hub holds, not only NEPSE: macro tables already in the dashboard
   plus every dataset the online-source updater wrote (World Bank, IMF, WHO, WTO, NSO national data, NRB, MoF, ...).
   Pick series, transform them (level, % change, index, log, z-score), compare, check correlations, download, or send
   them to Data analysis for econometrics. */
'use strict';
const IE = {cat: null, cache: new Map(), q: '', ds: '', cq: '', series: [], tr: 'level', chart: 'line', busy: false};
const IE_TR = [['level', 'Level'], ['pct', '% change (period)'], ['yoy', '% change (year on year)'], ['index', 'Index (first = 100)'], ['log', 'Log'], ['z', 'Z-score']];
async function ieCatalog() {
  if (IE.cat) return IE.cat;
  const c = await srcJson('data/sources/catalog.json'), list = [];
  allDs().filter(d => d.rows?.length && numCols(d).length && freqOf(d) && !['stock_ohlc', 'news_docs'].includes(d.id)).forEach(d => list.push({id: d.id, title: d.title, group: d.group || 'Other', rows: d.rows.length, local: true}));
  (c?.datasets || []).forEach(x => { if (!list.some(y => y.id === x.id)) list.push({id: x.id, title: x.title, group: x.group || 'Online sources', rows: x.rows, path: x.path}); });
  IE.cat = list; return list;
}
async function ieDs(id) {
  const local = ds(id); if (local && local.rows?.length) return local;
  if (IE.cache.has(id)) return IE.cache.get(id);
  const e = IE.cat.find(x => x.id === id); if (!e?.path) return null;
  const d = await srcJson(e.path); if (!d || !Array.isArray(d.rows)) return null;
  const nd = {id: d.id, title: d.title, group: d.group || 'Other', period: d.period || 'date', cols: d.cols, keys: d.keys || [d.cols[0].k], rows: d.rows, source: d.source || '', unit: d.unit || '', auto: true, note: d.note || ''};
  sortRows(nd); IE.cache.set(id, nd); return nd;
}
function ieSeries(s) {   // -> [{k: sort key, l: label, v}]
  const d = IE.cache.get(s.ds) || ds(s.ds); if (!d) return [];
  const ck = catKeys(d), out = new Map();
  d.rows.forEach(r => { if (ck.length && catLabel(d, r) !== s.cat) return; const v = r[s.col]; if (!isNum(v)) return; const l = plabel(d, r); out.set(l, {k: sortKey(d, r), l, v}); });
  return [...out.values()].sort((a, b) => a.k < b.k ? -1 : 1);
}
function ieTransform(pts, tr, freq) {
  if (tr === 'level') return pts;
  if (tr === 'log') return pts.filter(p => p.v > 0).map(p => ({...p, v: Math.log(p.v)}));
  if (tr === 'index') { const b = pts.find(p => p.v); return b ? pts.map(p => ({...p, v: p.v / b.v * 100})) : []; }
  if (tr === 'z') { const v = pts.map(p => p.v), m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)) || 1; return pts.map(p => ({...p, v: (p.v - m) / sd})); }
  const lag = tr === 'yoy' ? ({fym: 12, ym: 12, q: 4, day: 245}[freq] || 1) : 1;
  return pts.slice(lag).map((p, i) => ({...p, v: pts[i].v ? (p.v / pts[i].v - 1) * 100 : null})).filter(p => isNum(p.v));
}
const ieName = s => `${s.cat ? s.cat + ' · ' : ''}${s.colLabel}${s.dsTitle ? ' — ' + s.dsTitle : ''}`;
async function renderIndExplorer() {
  const p = $('#p-ind'); p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Indicator explorer</h2><p class="sub">Every indicator the hub holds — macro tables, NRB, MoF, NSO national data, World Bank, IMF, WHO, WTO and more. Find series, put them on one chart, transform and compare them, then download or analyse them.</p></div></div><p class="sub" id="ieMsg">Loading the catalogue…</p></div><div id="ieBody" style="display:grid;gap:18px"></div>`;
  const cat = await ieCatalog(); $('#ieMsg').textContent = `${fmt(cat.length, 0)} datasets in ${uniq(cat.map(x => x.group)).length} groups.`;
  const b = $('#ieBody');
  b.innerHTML = `<div class="grid2" style="align-items:start">
    <div class="card"><h2>1 · Dataset</h2><input type="search" id="ieQ" placeholder="Search: GDP, inflation, remittance, population, debt…" value="${esc(IE.q)}" style="width:100%"><div class="tbl scroll" style="max-height:380px;margin-top:8px" id="ieList"></div></div>
    <div class="card"><h2>2 · Series</h2><div id="iePick"><div class="empty">Choose a dataset on the left.</div></div></div></div>
    <div class="card wide"><div class="chead"><div><h2>3 · Chart</h2><p class="sub" id="ieSub">Add up to 8 series.</p></div>
      <div class="ctrls"><select id="ieTr" aria-label="Transformation">${IE_TR.map(([v, l]) => `<option value="${v}" ${IE.tr === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="seg" id="ieCh"><button data-v="line" aria-pressed="${IE.chart === 'line'}">Line</button><button data-v="bar" aria-pressed="${IE.chart === 'bar'}">Bars</button></div>
      <button class="btn small" id="ieCsv">CSV</button><button class="btn small accent" id="ieAn">Analyse in Data analysis →</button><button class="btn small" id="ieClr">Clear</button></div></div>
      <div id="ieChips" class="ctrls" style="flex-wrap:wrap;gap:6px"></div><div class="cv tall"><canvas id="ieC"></canvas></div><p class="src" id="ieSrc"></p></div>
    <div class="grid2"><div class="card"><h2>Summary</h2><div class="tbl" id="ieStats"></div></div><div class="card"><h2>Correlation</h2><p class="sub">On common periods, after the chosen transformation.</p><div class="tbl" id="ieCorr"></div></div></div>`;
  const drawList = () => { const q = IE.q.toLowerCase(), hit = cat.filter(x => !q || (x.title + ' ' + x.group + ' ' + x.id).toLowerCase().includes(q)), groups = uniq(hit.map(x => x.group)).sort();
    $('#ieList').innerHTML = `<table><tbody>${groups.map(g => `<tr><th class="txt" colspan="2">${esc(g)}</th></tr>${hit.filter(x => x.group === g).slice(0, 80).map(x => `<tr><td class="txt"><a href="#" data-ds="${esc(x.id)}" ${x.id === IE.ds ? 'style="font-weight:700"' : ''}>${esc(x.title)}</a></td><td class="num sub">${fmt(x.rows, 0)}</td></tr>`).join('')}`).join('') || '<tr><td class="txt">Nothing matches.</td></tr>'}</tbody></table>`;
    $('#ieList').querySelectorAll('[data-ds]').forEach(a => a.onclick = e => { e.preventDefault(); IE.ds = a.dataset.ds; IE.cq = ''; drawList(); drawPick(); }); };
  const drawPick = async () => { const host = $('#iePick'); host.innerHTML = '<p class="sub">Loading…</p>'; const d = await ieDs(IE.ds); if (!d) { host.innerHTML = '<div class="empty">Could not read this dataset.</div>'; return; }
    const ck = catKeys(d), cats = ck.length ? uniq(d.rows.map(r => catLabel(d, r))) : [''], cols = numCols(d), per = periods(d);
    const render = () => { const q = IE.cq.toLowerCase(), list = cats.filter(c => !q || c.toLowerCase().includes(q)).slice(0, 300);
      host.innerHTML = `<p class="sub"><b>${esc(d.title)}</b> · ${esc(PERIOD_TYPES[d.period]?.label || d.period)} · ${esc(per[0] || '')} → ${esc(last(per) || '')}${d.unit ? ' · ' + esc(d.unit) : ''}${d.source ? '<br>Source: ' + esc(d.source) : ''}</p>
        ${cols.length > 1 ? `<label class="sub" for="ieCol">Value</label> <select id="ieCol">${cols.map(c => `<option value="${esc(c.k)}">${esc(c.label || c.k)}</option>`).join('')}</select>` : ''}
        ${ck.length ? `<input type="search" id="ieCq" placeholder="Filter ${cats.length} items" value="${esc(IE.cq)}" style="width:100%;margin-top:6px">` : ''}
        <div class="tbl scroll" style="max-height:300px;margin-top:6px"><table><tbody>${list.map((c, i) => `<tr><td class="txt">${esc(c || d.title)}</td><td class="txt"><button class="btn small" data-add="${i}">Add</button></td></tr>`).join('')}</tbody></table></div>`;
      if ($('#ieCq')) { $('#ieCq').oninput = e => { IE.cq = e.target.value; render(); $('#ieCq').focus(); $('#ieCq').setSelectionRange(IE.cq.length, IE.cq.length); }; }
      host.querySelectorAll('[data-add]').forEach(bt => bt.onclick = () => { if (IE.series.length >= 8) return toast('Up to 8 series at a time.'); const col = $('#ieCol') ? $('#ieCol').value : cols[0].k, c = list[+bt.dataset.add];
        if (IE.series.some(s => s.ds === d.id && s.cat === c && s.col === col)) return; IE.series.push({ds: d.id, dsTitle: d.title, cat: c, col, colLabel: (cols.find(x => x.k === col)?.label || col), freq: freqOf(d), unit: d.unit || '', source: d.source || ''}); drawChart(); }); };
    render(); };
  const drawChart = () => { const t = T(), S = IE.series.map(s => ({s, pts: ieTransform(ieSeries(s), IE.tr, s.freq)}));
    $('#ieChips').innerHTML = IE.series.map((s, i) => `<span class="pill" style="border-left:4px solid ${t.s[i % t.s.length]}">${esc(ieName(s))} <a href="#" data-rm="${i}" aria-label="Remove">×</a></span>`).join('');
    $('#ieChips').querySelectorAll('[data-rm]').forEach(a => a.onclick = e => { e.preventDefault(); IE.series.splice(+a.dataset.rm, 1); drawChart(); });
    if (!S.length) { emptyChart('ieC', 'Add series from step 2.'); $('#ieStats').innerHTML = ''; $('#ieCorr').innerHTML = ''; $('#ieSrc').textContent = ''; $('#ieSub').textContent = 'Add up to 8 series.'; return; }
    const keys = new Map(); S.forEach(x => x.pts.forEach(p => { if (!keys.has(p.l) || keys.get(p.l) > p.k) keys.set(p.l, p.k); })); const labels = [...keys.entries()].sort((a, b) => a[1] < b[1] ? -1 : 1).map(x => x[0]);
    const freqs = uniq(IE.series.map(s => s.freq)); $('#ieSub').textContent = `${S.length} series · ${labels.length} periods · ${IE_TR.find(x => x[0] === IE.tr)[1]}${freqs.length > 1 ? ' · mixed frequencies: periods are shown side by side, convert in Data analysis for a proper join' : ''}`;
    const units = uniq(IE.series.map(s => s.unit).filter(Boolean)), two = IE.tr === 'level' && S.length === 2 && units.length === 2;
    mk('ieC', {type: IE.chart, data: {labels, datasets: S.map((x, i) => { const m = new Map(x.pts.map(p => [p.l, p.v])); return {label: ieName(x.s), data: labels.map(l => m.has(l) ? m.get(l) : null), borderColor: t.s[i % t.s.length], backgroundColor: t.s[i % t.s.length], pointRadius: labels.length > 60 ? 0 : 2, borderWidth: 2, spanGaps: true, yAxisID: two && i ? 'y1' : 'y'}; })},
      options: {interaction: {mode: 'index', intersect: false}, plugins: {legend: {position: 'bottom'}}, scales: {x: {ticks: {maxTicksLimit: 12}}, y: {title: {display: !!units[0] && IE.tr === 'level', text: units[0] || ''}}, ...(two ? {y1: {position: 'right', grid: {drawOnChartArea: false}, title: {display: true, text: units[1]}}} : {})}}});
    $('#ieSrc').textContent = 'Source: ' + uniq(IE.series.map(s => s.source).filter(Boolean)).join('; ');
    const st = x => { const v = x.pts.map(p => p.v); if (!v.length) return null; const m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)), L = x.pts[x.pts.length - 1];
      return {n: v.length, first: x.pts[0].l, last: L.l, lv: L.v, m, sd, mn: Math.min(...v), mx: Math.max(...v)}; };
    $('#ieStats').innerHTML = `<table><thead><tr><th class="txt">Series</th><th>Obs.</th><th class="txt">Latest</th><th>Value</th><th>Mean</th><th>Std. dev.</th><th>Min</th><th>Max</th></tr></thead><tbody>${S.map(x => { const z = st(x); return z ? `<tr><td class="txt">${esc(ieName(x.s))}</td><td class="num">${z.n}</td><td class="txt">${esc(z.last)}</td><td class="num">${fmtAuto(z.lv)}</td><td class="num">${fmtAuto(z.m)}</td><td class="num">${fmtAuto(z.sd)}</td><td class="num">${fmtAuto(z.mn)}</td><td class="num">${fmtAuto(z.mx)}</td></tr>` : ''; }).join('')}</tbody></table>`;
    const M = S.map(x => new Map(x.pts.map(p => [p.l, p.v]))), corr = (a, b) => { const ks = [...a.keys()].filter(k => b.has(k)); if (ks.length < 4) return null; const x = ks.map(k => a.get(k)), y = ks.map(k => b.get(k)), mx = x.reduce((s, v) => s + v, 0) / x.length, my = y.reduce((s, v) => s + v, 0) / y.length;
      let sxy = 0, sxx = 0, syy = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; syy += (y[i] - my) ** 2; }); return sxx && syy ? {r: sxy / Math.sqrt(sxx * syy), n: ks.length} : null; };
    $('#ieCorr').innerHTML = S.length < 2 ? '<p class="sub">Add a second series.</p>' : `<table><thead><tr><th></th>${S.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${S.map((x, i) => `<tr><th class="txt" title="${esc(ieName(x.s))}">${i + 1}. ${esc(ieName(x.s).slice(0, 34))}</th>${S.map((_, j) => { if (i === j) return '<td class="num">1</td>'; const c = corr(M[i], M[j]); return `<td class="num" title="${c ? c.n + ' common periods' : 'too few common periods'}" style="${c ? `background:${c.r >= 0 ? hexAlpha(t.good, Math.abs(c.r) * .35) : hexAlpha(t.crit, Math.abs(c.r) * .35)}` : ''}">${c ? c.r.toFixed(2) : '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table><p class="src">Correlation is not causation; trending series correlate easily — compare % changes too.</p>`;
    $('#ieCsv').onclick = () => download('indicators.csv', [['Period', ...S.map(x => `"${ieName(x.s).replace(/"/g, '""')}"`)].join(','), ...labels.map(l => [l, ...S.map(x => { const p = x.pts.find(q => q.l === l); return p ? p.v : ''; })].join(','))].join('\n'), 'text/csv'); };
  const hexAlpha = (c, a) => { if (!c || c[0] !== '#') return c; const n = parseInt(c.slice(1, 7), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a.toFixed(2)})`; };
  $('#ieQ').oninput = e => { IE.q = e.target.value; drawList(); };
  $('#ieTr').onchange = e => { IE.tr = e.target.value; drawChart(); }; seg('#ieCh', v => { IE.chart = v; drawChart(); });
  $('#ieClr').onclick = () => { IE.series = []; drawChart(); };
  $('#ieAn').onclick = () => { if (!IE.series.length) return toast('Add series first.');
    IE.series.forEach(s => { if (!ds(s.ds) && IE.cache.has(s.ds)) Store.db.datasets[s.ds] = IE.cache.get(s.ds); });
    const used = new Set(); AN.type = 'ts'; AN.tbl = null; AN.step = 'data'; AN.freq = IE.series[0].freq;
    AN.vars = IE.series.map((s, i) => { let n = (s.cat || s.colLabel || 'X').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1').slice(0, 18) || 'X' + (i + 1); while (used.has(n)) n += '_' + (i + 1); used.add(n); return {name: n, ds: s.ds, cat: s.cat, col: s.col}; });
    show('analysis', true); };
  drawList(); if (IE.ds) drawPick(); drawChart();
}
