/* Nepal Information Hub — full-screen interactive chart (chart.html#SYMBOL).
   Data: whatever the admin dashboard has published (server: api/db + api/market; file mode: browser storage).
   Rendering: TradingView Lightweight Charts (Apache 2.0). Indicators and the technical rating: ta-core.js (TAI). */
'use strict';
(() => {
const LC = window.LightweightCharts, $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const isN = x => typeof x === 'number' && isFinite(x);
const INDEX_RE = /^(NEPSE|BANKING|SENSITIVE|FLOAT|SENFLOAT|DEVBANK|FINANCE|HOTELS|HYDROPOWER|INVESTMENT|LIFEINSU|MANUFACTURE|MICROFINANCE|MUTUAL|NONLIFEINSU|OTHERS|TRADING|HYDRO)$/;
const LS = {get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }};
const fmtP = v => isN(v) ? v.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '–';
const fmtN = (v, d = 2) => isN(v) ? (Math.abs(v) >= 1e5 ? Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 2}).format(v) : v.toLocaleString('en-IN', {maximumFractionDigits: d})) : '–';
const fmtV = v => isN(v) ? Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 2}).format(v) : '–';
const toast = (m, ms = 2600) => { const t = $('#cxToast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms); };
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || undefined;
const UP = '#089981', DN = '#f23645';

/* ------------------------------ data ------------------------------ */
const D = {mode: 'file', bars: new Map(), syms: [], ver: '', snap: []};
/* footprint / order flow: data/floorsheet/fp/YYYY-MM-DD.json (volume at price per stock, buy/sell split by the tick rule) */
const FP = {ix: null, days: new Map(), tpo: new Map(), busy: false, want: 120};
if (!window.fmt) window.fmt = (v, d = 0) => typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}) : '–';
const OF_TYPES = ['footprint', 'orderflow', 'tpo'], isOF = () => OF_TYPES.includes(ST.type);
async function fpLoad() { if (FP.busy || location.protocol === 'file:') return false; FP.busy = true;
  try { if (!FP.ix) FP.ix = await fetch('data/floorsheet/fp/index.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : []).catch(() => []);
    const need = FP.ix.slice(-FP.want).filter(d => !FP.days.has(d)); let got = 0;
    for (let k = 0; k < need.length; k += 6) await Promise.all(need.slice(k, k + 6).map(d => fetch(`data/floorsheet/fp/${d}.json`, {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(j => { FP.days.set(d, j?.syms || {}); FP.tpo.set(d, j?.tpo || {}); if (j) got++; }).catch(() => FP.days.set(d, {}))));
    return got > 0; } finally { FP.busy = false; } }
function fpAttach(arr, sym) { for (const b of arr) { const tp = FP.tpo.get(b.t)?.[sym]; if (tp) b.tpo = tp; const L = FP.days.get(b.t)?.[sym]; if (L && L.length) { b.fp = L; let bu = 0, se = 0; L.forEach(x => { bu += x[2]; se += x[3]; }); b.fd = bu - se; } } }
const fpWanted = () => isOF() || ST.inds.some(x => TAI.study(x.id)?.fp);
if (!TAI.study('FPDELTA')) {
  TAI.studies.push({id: 'FPDELTA', name: 'Delta (floorsheet order flow)', cat: 'Order flow', fp: true, params: [], levels: [0], calc: B => [{name: 'Delta', data: B.map(b => isN(b.fd) ? b.fd : null), type: 'hist', updown: true}]});
  TAI.studies.push({id: 'CVD', name: 'Cumulative Volume Delta (floorsheet)', cat: 'Order flow', fp: true, params: [], calc: B => { let c = 0, seen = false; return [{name: 'CVD', data: B.map(b => { if (isN(b.fd)) { c += b.fd; seen = true; } return seen ? c : null; }), color: '#7e57c2'}]; }});
  TAI.studies.push({id: 'BSV', name: 'Ask / Bid volume (floorsheet)', cat: 'Order flow', fp: true, params: [], calc: B => [{name: 'Ask', data: B.map(b => b.fp ? b.fp.reduce((s, x) => s + x[2], 0) : null), type: 'hist', color: 'rgba(8,153,129,.7)'}, {name: 'Bid', data: B.map(b => b.fp ? -b.fp.reduce((s, x) => s + x[3], 0) : null), type: 'hist', color: 'rgba(242,54,69,.7)'}]});
}
function idbGet(k) { return new Promise(res => { try { const r = indexedDB.open('nih-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onerror = () => res(null); r.onsuccess = () => { try { const q = r.result.transaction('f').objectStore('f').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }; } catch (e) { res(null); } }); }
async function loadData() {
  let db = null, mkt = null, ver = '';
  try { const r = await fetch('api/db', {cache: 'no-store'}); if (r.ok) { const j = await r.json(); if (j && j.ok) { D.mode = 'server'; db = j.db; ver += j.version; } } } catch (e) {}
  if (D.mode === 'server') { try { const j = await (await fetch('api/market', {cache: 'no-store'})).json(); if (j.ok) { mkt = j.market; ver += '|' + j.version; } } catch (e) {} }
  else if (location.protocol !== 'file:' && await fetch('data/site.json', {cache: 'no-cache'}).then(async r => { if (!r.ok) return false; db = await r.json(); D.mode = 'static'; return true; }).catch(() => false)) {
    const ix = await fetch('data/market/index.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null);
    if (ix && ix.months) { const parts = await Promise.all(ix.months.map(k => fetch(`data/market/${k}.json`, {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null))); mkt = {fields: ix.fields, days: {}}; parts.forEach(p => p && Object.assign(mkt.days, p.days)); }
    else mkt = await fetch('data/market.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null); }
  else { try { const t = localStorage.getItem('nmm-db-v1'); if (t) db = JSON.parse(t); } catch (e) {} mkt = await idbGet('market:store'); }
  if (!db || !db.datasets?.stock_ohlc) db = window.SEED_DB || {datasets: {}};
  D.ver = ver; const by = new Map(), put = (s, b) => { if (!s || !b.t || !isN(b.c) || b.c <= 0) return; let m = by.get(s); if (!m) by.set(s, m = new Map()); m.set(b.t, b); };
  for (const r of db.datasets?.stock_ohlc?.rows || []) { if (r._m) continue; put(r.symbol, {t: String(r.date).slice(0, 10), o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume, to: r.turnover, pc: r.prev_close, vw: r.vwap, tr: r.trans}); }
  if (mkt && mkt.days) { const F = Object.fromEntries((mkt.fields || ['sym', 'o', 'h', 'l', 'c', 'v', 't', 'vw', 'pc', 'tr', 'pct', 'hi52', 'lo52', 'a120', 'a180', 'ltp']).map((f, i) => [f, i]));
    for (const [d, rows] of Object.entries(mkt.days)) for (const r of rows) put(r[F.sym], {t: d, o: r[F.o], h: r[F.h], l: r[F.l], c: r[F.c], v: r[F.v], to: r[F.t], vw: r[F.vw], pc: r[F.pc], tr: r[F.tr], hi52: r[F.hi52], lo52: r[F.lo52]}); }
  D.bars = new Map(); D.snap = [];
  /* NEPSE index rows from the automatic updater have no volume and open = close; rebuild them from the day's stock rows */
  const dayV = new Map(); for (const [s, m] of by) { if (INDEX_RE.test(s)) continue; for (const b of m.values()) { const x = dayV.get(b.t) || {v: 0, to: 0, tr: 0, n: 0}; if (isN(b.v)) x.v += b.v; if (isN(b.to)) x.to += b.to; if (isN(b.tr)) x.tr += b.tr; x.n++; dayV.set(b.t, x); } }
  for (const [s, m] of by) { if (!INDEX_RE.test(s)) continue; const a = [...m.values()].sort((x, y) => x.t < y.t ? -1 : 1);
    a.forEach((b, i) => { const p = a[i - 1]; if (p && isN(p.c) && (!isN(b.o) || Math.abs(b.o - b.c) / b.c < 2e-5)) { b.o = p.c; b.pc = p.c; b.fixed = 1; }
      if (s === 'NEPSE' && !isN(b.v)) { const x = dayV.get(b.t); if (x && x.n > 100 && x.to > 0) { b.v = x.to; b.to = x.to; /* NEPSE history stores turnover (Rs) in the volume column */ b.tr = x.tr || null; b.vsum = 1; } } }); }
  for (const [s, m] of by) { const a = [...m.values()].sort((x, y) => x.t < y.t ? -1 : 1);
    a.forEach(b => { if (!isN(b.o) || b.o <= 0) b.o = b.c; if (!isN(b.h) || b.h <= 0) b.h = Math.max(b.o, b.c); if (!isN(b.l) || b.l <= 0) b.l = Math.min(b.o, b.c); b.h = Math.max(b.h, b.o, b.c); b.l = Math.min(b.l, b.o, b.c); if (!isN(b.v)) b.v = null; });
    D.bars.set(s, a); const L = a[a.length - 1], pc = isN(L.pc) && L.pc > 0 ? L.pc : a.length > 1 ? a[a.length - 2].c : null;
    D.snap.push({s, c: L.c, ch: pc ? (L.c / pc - 1) * 100 : null, t: L.t, v: L.v, to: L.to, idx: INDEX_RE.test(s), n: a.length}); }
  D.syms = [...D.bars.keys()].sort((a, b) => a === 'NEPSE' ? -1 : b === 'NEPSE' ? 1 : (INDEX_RE.test(b) - INDEX_RE.test(a)) || a.localeCompare(b));
  D.last = D.snap.reduce((m, x) => x.t > m ? x.t : m, '');
}

/* ------------------------------ state ------------------------------ */
const DEF_INDS = [{id: 'VOL'}, {id: 'EMA', q: {p: 20}}, {id: 'SMA', q: {p: 50}}, {id: 'SMA', q: {p: 200}, colors: {}}, {id: 'RSI'}];
const ST = Object.assign({tf: 'D', type: 'candle', of: {mode: 'ba', tpo: 15, vpvr: true, stats: true, ab: true, nums: true}, inds: DEF_INDS, scale: 'auto', range: '1Y', magnet: true, mag: 'weak', snapInd: false, stay: false, dlock: false, dhide: false, side: 'info', cmp: [], tpls: {}}, LS.get('nih-chart', {}));
ST.of = Object.assign({mode: 'ba', tpo: 15, vpvr: true, stats: true, ab: true, nums: true}, ST.of || {});
ST.inds = (ST.inds || []).filter(x => TAI.study(x.id) && !x.auto).map((x, i) => ({uid: x.uid || 'i' + Date.now().toString(36) + i, id: x.id, q: {...defaults(x.id), ...(x.q || {})}, colors: x.colors || {}, hidden: !!x.hidden}));
ST.inds.forEach(x => { if (x.id === 'SMA' && x.q.p === 200 && !Object.keys(x.colors).length) x.colors = {[`SMA 200`]: '#f23645'}; });
let SYM = null;
const save = () => LS.set('nih-chart', {tf: ST.tf, type: ST.type, inds: ST.inds, scale: ST.scale, range: ST.range, magnet: ST.magnet, mag: ST.mag, snapInd: ST.snapInd, stay: ST.stay, dlock: ST.dlock, dhide: ST.dhide, side: ST.side, cmp: ST.cmp, tpls: ST.tpls});
function defaults(id) { const s = TAI.study(id); return s ? Object.fromEntries(s.params.map(p => [p.k, p.v])) : {}; }

/* ------------------------------ chart ------------------------------ */
let chart = null, main = null, bars = [], disp = [], plots = [], cmpSeries = [], panesOf = [], futureN = 0;
function themeOpts() {
  const bg = css('--panel') || '#fff', ink = css('--ink-2') || '#333', grid = css('--grid') || '#eee', line = css('--line') || '#ddd';
  return {layout: {background: {type: 'solid', color: bg}, textColor: ink, fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 12, panes: {separatorColor: line, separatorHoverColor: css('--accent-soft'), enableResize: true}},
    grid: {vertLines: {color: grid}, horzLines: {color: grid}}, rightPriceScale: {borderColor: line}, timeScale: {borderColor: line}, crosshair: {mode: LC.CrosshairMode.Normal}};
}
function futureDates(last, n, tf) { const out = []; let d = new Date(last + 'T00:00:00Z');
  while (out.length < n) { if (tf === 'M') d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)); else if (tf === 'W') d = new Date(+d + 7 * 864e5); else { d = new Date(+d + 864e5); const w = d.getUTCDay(); if (w === 5 || w === 6) continue; } out.push(d.toISOString().slice(0, 10)); }
  return out; }
function build(keepView = true) {
  const box = $('#cxChart'); let view = null;
  if (chart && keepView) { try { view = chart.timeScale().getVisibleLogicalRange(); } catch (e) {} }
  if (chart) { chart.remove(); chart = null; }
  const raw = D.bars.get(SYM) || []; $('#cxEmpty').hidden = raw.length > 1;
  if (raw.length < 2) { $('#cxEmpty').innerHTML = `<div><h2>No price history for ${esc(SYM || 'this symbol')}</h2><p>Upload the daily "Today's price" workbook in the admin dashboard (Data › Stock market data). The chart, every indicator and the technical rating update automatically.</p></div>`; }
  if (fpWanted() && ST.tf === 'D') { fpAttach(raw, SYM); if (!FP.loadedFor) { FP.loadedFor = true; fpLoad().then(ok => { if (ok) build(); else if (isOF()) toast('No order-flow data yet: it is saved with each daily floorsheet from now on (scrapers/nepse_update.py).', 6000); }); } }
  else if (isOF() && ST.tf !== 'D') toast('Footprint, order flow and TPO work on the daily (1D) interval.');
  ST.inds = ST.inds.filter(x => !x.auto); if (isOF() && ST.of.ab && !ST.inds.some(x => x.id === 'BSV')) ST.inds.push({uid: 'auto-bsv', id: 'BSV', q: {}, colors: {}, hidden: false, auto: true});
  bars = TAI.resample(raw, ST.tf).map(b => ({...b})); disp = ST.type === 'ha' ? TAI.heikin(bars) : bars;
  chart = LC.createChart(box, {...themeOpts(), autoSize: true, localization: {priceFormatter: p => fmtP(p)}});
  const T = ST.type, base = {priceLineVisible: true, lastValueVisible: true};
  if (['candle', 'hollow', 'ha'].includes(T)) main = chart.addSeries(LC.CandlestickSeries, {...base, upColor: T === 'hollow' ? 'rgba(0,0,0,0)' : UP, downColor: DN, borderUpColor: UP, borderDownColor: DN, wickUpColor: UP, wickDownColor: DN, borderVisible: true});
  else if (T === 'bar') main = chart.addSeries(LC.BarSeries, {...base, upColor: UP, downColor: DN, thinBars: false});
  else if (OF_TYPES.includes(T)) main = chart.addSeries(LC.BarSeries, {...base, upColor: 'rgba(8,153,129,.55)', downColor: 'rgba(242,54,69,.55)', thinBars: true});
  else if (T === 'area') main = chart.addSeries(LC.AreaSeries, {...base, lineColor: '#2962ff', topColor: 'rgba(41,98,255,.28)', bottomColor: 'rgba(41,98,255,.02)', lineWidth: 2});
  else if (T === 'baseline') { const avg = disp.reduce((s, b) => s + b.c, 0) / Math.max(1, disp.length); main = chart.addSeries(LC.BaselineSeries, {...base, baseValue: {type: 'price', price: +avg.toFixed(2)}, topLineColor: UP, bottomLineColor: DN, topFillColor1: 'rgba(8,153,129,.25)', topFillColor2: 'rgba(8,153,129,.03)', bottomFillColor1: 'rgba(242,54,69,.03)', bottomFillColor2: 'rgba(242,54,69,.25)'}); }
  else main = chart.addSeries(LC.LineSeries, {...base, color: '#2962ff', lineWidth: 2, lineType: T === 'step' ? 1 : 0});
  if (OF_TYPES.includes(T)) main.priceScale().applyOptions({scaleMargins: {top: 0.05, bottom: ST.of.stats ? 0.3 : 0.08}});
  const ohlc = ['candle', 'hollow', 'ha', 'bar', ...OF_TYPES].includes(T);
  futureN = Math.max(0, ...ST.inds.map(x => TAI.study(x.id).future ? x.q.d || 26 : 0));
  const fut = bars.length && futureN ? futureDates(bars[bars.length - 1].t, futureN - 1, ST.tf).map(t => ({time: t})) : [];
  main.setData(disp.map(b => ohlc ? {time: b.t, open: b.o, high: b.h, low: b.l, close: b.c} : {time: b.t, value: b.c}).concat(fut));
  const times = bars.map(b => b.t).concat(fut.map(x => x.time));
  /* indicators */
  plots = []; panesOf = [{kind: 'main'}]; const markers = []; let pane = 1;
  for (const ind of ST.inds) { const S = TAI.study(ind.id); let res; try { res = S.calc(bars, ind.q); } catch (e) { console.warn(ind.id, e); continue; }
    const isVol = ind.id === 'VOL', pi = S.overlay || isVol ? 0 : pane++; if (!S.overlay && !isVol) panesOf.push({kind: 'ind', ind});
    const sid = isVol ? 'vol' : undefined; const series = [];
    res.forEach((pl, k) => { if (pl.markers) { if (!ind.hidden) pl.markers.forEach(m => markers.push({time: bars[m.i].t, position: m.up ? 'belowBar' : 'aboveBar', color: m.up ? UP : DN, shape: m.up ? 'arrowUp' : 'arrowDown', text: m.text})); return; }
      const color = ind.colors[pl.name] || pl.color || '#2962ff', vis = !ind.hidden; let s;
      const fpm = isOF() && pi === 0, opts = {priceLineVisible: false, lastValueVisible: !S.overlay || isVol ? vis : false, visible: vis && !(fpm && isVol), title: '', crosshairMarkerVisible: pl.type !== 'hist', ...(sid ? {priceScaleId: sid} : {}), ...(fpm ? {autoscaleInfoProvider: () => null} : {})};
      if (pl.type === 'hist') { s = chart.addSeries(LC.HistogramSeries, {...opts, color, priceFormat: isVol || ind.id === 'TO' ? {type: 'volume'} : {type: 'price', precision: 2, minMove: 0.01}}, pi);
        s.setData(pl.data.map((v, i) => { if (!isN(v)) return {time: times[i]}; let c = color; if (pl.updownBars) c = bars[i].c >= bars[i].o ? 'rgba(8,153,129,.45)' : 'rgba(242,54,69,.45)'; else if (pl.updown || !pl.color) c = v >= 0 ? (i && v >= pl.data[i - 1] ? '#26a69a' : '#b2dfdb') : (i && v <= pl.data[i - 1] ? '#ff5252' : '#ffcdd2'); return {time: times[i], value: v, color: c}; }).filter(x => x.time)); }
      else { s = chart.addSeries(LC.LineSeries, {...opts, color, lineWidth: pl.type === 'dots' ? 1 : 1.5, lineType: pl.type === 'step' ? 1 : 0, lineVisible: pl.type !== 'dots', pointMarkersVisible: pl.type === 'dots', pointMarkersRadius: 1.6}, pi);
        s.setData(pl.data.map((v, i) => isN(v) ? {time: times[i], value: v} : {time: times[i]}).filter(x => x.time)); }
      if (k === 0 && S.levels && !S.overlay) S.levels.forEach(l => s.createPriceLine({price: l, color: css('--ink-3') || '#999', lineWidth: 1, lineStyle: 2, axisLabelVisible: false}));
      if (S.range) s.applyOptions({autoscaleInfoProvider: () => ({priceRange: {minValue: S.range[0], maxValue: S.range[1]}})});
      series.push(s); plots.push({ind, pl, s, pi, color}); });
    if (isVol) chart.priceScale('vol').applyOptions({scaleMargins: {top: 0.82, bottom: 0}, visible: false}); }
  if (markers.length) LC.createSeriesMarkers(main, markers.sort((a, b) => a.time < b.time ? -1 : 1));
  /* compare */
  cmpSeries = ST.cmp.filter(s => D.bars.has(s) && s !== SYM).map((s, k) => { const c = ['#ff6d00', '#ab47bc', '#00897b', '#fbc02d'][k % 4], ser = chart.addSeries(LC.LineSeries, {color: c, lineWidth: 1.5, priceLineVisible: false, title: s});
    const m = new Map(TAI.resample(D.bars.get(s), ST.tf).map(b => [b.t, b.c])); ser.setData(bars.filter(b => m.has(b.t)).map(b => ({time: b.t, value: m.get(b.t)}))); return {s, ser, c}; });
  const ps = chart.panes(); ps.forEach((p, i) => p.setStretchFactor(i ? 1 : Math.max(2.4, ps.length * 0.9)));
  scaleMode();
  chart.subscribeCrosshairMove(p => { CH = isN(p.logical) ? Math.round(p.logical) : null; legends(); ofTip(p); });
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => { queue(); rangeInfo(); });
  if (isOF() && ST.tf === 'D' && (!keepView || !FP.zoomed) && bars.length) { FP.zoomed = true; chart.timeScale().setVisibleLogicalRange({from: bars.length - 9.5, to: bars.length - 0.3}); }
  else if (view && keepView) chart.timeScale().setVisibleLogicalRange(view); else applyRange(ST.range);
  if (!isOF()) FP.zoomed = false;
  setTimeout(() => { layoutLegends(); queue(); }, 30);
}
let CH = null;
function scaleMode() { chart.panes().forEach((p, i) => chart.priceScale('right', i).applyOptions({mode: i ? 0 : {auto: 0, log: 1, pct: 2}[ST.cmp.length ? 'pct' : ST.scale] ?? 0, autoScale: true})); }
function applyRange(r) { ST.range = r; save(); if (!chart || !bars.length) return; const n = bars.length; if (r === 'All') { chart.timeScale().setVisibleLogicalRange({from: -2, to: n + Math.max(4, futureN)}); return; }
  const L = new Date(bars[n - 1].t + 'T00:00:00Z'), m = {'1M': 1, '3M': 3, '6M': 6, '1Y': 12, '3Y': 36}[r]; let from = r === 'YTD' ? new Date(Date.UTC(L.getUTCFullYear(), 0, 1)) : new Date(Date.UTC(L.getUTCFullYear(), L.getUTCMonth() - m, L.getUTCDate()));
  const f = from.toISOString().slice(0, 10); let i = bars.findIndex(b => b.t >= f); if (i < 0) i = 0; if (n - i < 8) i = Math.max(0, n - 8);
  chart.timeScale().setVisibleLogicalRange({from: i - 0.5, to: n - 1 + Math.max(3, Math.round((n - i) * 0.04), futureN)}); segPress('#cxRange', r); }
function rangeInfo() { const r = chart?.timeScale().getVisibleLogicalRange(); if (!r || !bars.length) return; const a = bars[Math.max(0, Math.ceil(r.from))], b = bars[Math.min(bars.length - 1, Math.floor(r.to))]; $('#cxRangeInfo').textContent = a && b ? `${a.t} → ${b.t} · ${bars.length} ${({D: 'sessions', W: 'weeks', M: 'months'})[ST.tf]} · ${D.mode === 'server' ? 'live from the admin dashboard' : D.mode === 'static' ? 'published data' : 'from this browser'}` : ''; }

/* ------------------------------ legends ------------------------------ */
function paneBoxes() { const host = $('#cxChart').getBoundingClientRect(); return chart.panes().map(p => { const el = p.getHTMLElement(); const r = el ? el.getBoundingClientRect() : {top: host.top, left: host.left, width: host.width, height: p.getHeight()}; return {top: r.top - host.top, left: r.left - host.left, width: r.width, height: r.height}; }); }
function layoutLegends() { if (!chart) return; const B = paneBoxes(), L = $('#cxLegends');
  L.innerHTML = B.map((b, i) => `<div class="cx-leg" data-p="${i}" style="top:${b.top + 4}px"></div>`).join(''); legends(); placeDraw(B); }
function val(v, d) { return isN(v) ? (Math.abs(v) >= 1e6 ? fmtV(v) : v.toLocaleString('en-IN', {maximumFractionDigits: d ?? (Math.abs(v) < 10 ? 3 : 2)})) : '∅'; }
function legends() { if (!chart) return; const n = bars.length, i = CH === null || CH >= n ? n - 1 : Math.max(0, CH), b = disp[i], p = i ? disp[i - 1] : null;
  const el0 = $('.cx-leg[data-p="0"]'); if (!el0) return;
  const ch = b && p ? b.c - p.c : null, cls = ch >= 0 ? 'up' : 'dn';
  let h = `<div class="row"><span class="main">${esc(SYM)}</span><span class="nm">· ${({D: '1D', W: '1W', M: '1M'})[ST.tf]} · NEPSE</span>${b ? `<span class="nm">${b.t}</span> <span>O <b class="${cls}">${fmtP(b.o)}</b></span><span>H <b class="${cls}">${fmtP(b.h)}</b></span><span>L <b class="${cls}">${fmtP(b.l)}</b></span><span>C <b class="${cls}">${fmtP(b.c)}</b></span>${ch !== null ? `<b class="${cls}">${ch >= 0 ? '+' : ''}${fmtP(ch)} (${ch >= 0 ? '+' : ''}${(ch / p.c * 100).toFixed(2)}%)</b>` : ''}${isN(bars[i]?.v) ? `<span>Vol <b>${fmtV(bars[i].v)}</b></span>` : ''}` : ''}</div>`;
  cmpSeries.forEach(c => { h += `<div class="row" data-cmp="${esc(c.s)}"><span style="color:${c.c}">● ${esc(c.s)}</span><span class="act"><button data-a="cmpx" title="Remove">×</button></span></div>`; });
  const byInd = new Map(); plots.forEach(x => { if (!byInd.has(x.ind.uid)) byInd.set(x.ind.uid, []); byInd.get(x.ind.uid).push(x); });
  ST.inds.forEach(ind => { const S = TAI.study(ind.id), ps = byInd.get(ind.uid) || [], pi = S.overlay || ind.id === 'VOL' ? 0 : panesOf.findIndex(x => x.ind === ind); if (pi < 0) return;
    const args = S.params.map(p => ind.q[p.k]).join(', ');
    const row = `<div class="row ${ind.hidden ? 'off' : ''}" data-uid="${ind.uid}"><span class="nm">${esc(S.id === 'VOL' ? 'Vol' : S.py ? S.name : S.id)}${args ? ' ' + esc(args) : ''}</span>${ps.map(x => `<b style="color:${x.color}">${val(x.pl.data[i])}</b>`).join(' ')}<span class="act"><button data-a="eye" title="Show / hide">${ind.hidden ? '◌' : '◉'}</button><button data-a="cfg" title="Settings">⚙</button><button data-a="del" title="Remove">×</button></span></div>`;
    if (pi === 0) h += row; else { const el = $(`.cx-leg[data-p="${pi}"]`); if (el) el.innerHTML = row; } });
  el0.innerHTML = h;
}
$('#cxLegends').addEventListener('click', e => { const btn = e.target.closest('button[data-a]'); if (!btn) return; const row = btn.closest('.row'), a = btn.dataset.a;
  if (a === 'cmpx') { ST.cmp = ST.cmp.filter(s => s !== row.dataset.cmp); save(); build(); return; }
  const ind = ST.inds.find(x => x.uid === row.dataset.uid); if (!ind) return;
  if (a === 'del') { ST.inds = ST.inds.filter(x => x !== ind); save(); build(); } else if (a === 'eye') { ind.hidden = !ind.hidden; save(); build(); } else if (a === 'cfg') settingsDlg(ind); });

/* ------------------------------ dialogs ------------------------------ */
function dlg(title, html, onOpen) { document.querySelector('.cx-dlg').classList.remove('wide'); if (window.NIHPy) NIHPy.closed(); $('#cxDlgTitle').textContent = title; $('#cxDlgBody').innerHTML = html; $('#cxModal').hidden = false; onOpen && onOpen($('#cxDlgBody')); }
const closeDlg = () => { $('#cxModal').hidden = true; document.querySelector('.cx-dlg').classList.remove('wide'); if (window.NIHPy) NIHPy.closed(); };
$('#cxDlgX').onclick = closeDlg; $('#cxModal').addEventListener('mousedown', e => { if (e.target.id === 'cxModal') closeDlg(); });
function listPicker(input, list, items, pick) { let hi = 0; const draw = () => { const q = input.value.trim().toUpperCase(); const f = items(q); hi = Math.min(hi, Math.max(0, f.length - 1)); list.innerHTML = f.html(hi); list.querySelectorAll('button[data-k]').forEach((b, k) => b.onclick = () => pick(b.dataset.k)); };
  input.oninput = () => { hi = 0; draw(); }; input.onkeydown = e => { const bs = list.querySelectorAll('button[data-k]'); if (e.key === 'ArrowDown') { hi = Math.min(bs.length - 1, hi + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter' && bs[hi]) pick(bs[hi].dataset.k); }; draw(); input.focus(); }
function symDlg(title, initial, pick) {
  dlg(title, `<input type="search" id="cxQ" placeholder="Search ${D.syms.length} symbols and indices…" autocomplete="off"><div class="cx-list" id="cxL"></div>`, b => { const inp = b.querySelector('#cxQ'); inp.value = initial || '';
    listPicker(inp, b.querySelector('#cxL'), q => { const snap = new Map(D.snap.map(x => [x.s, x])); let f = D.syms.filter(s => !q || s.includes(q)); f.sort((a, c) => (c.startsWith(q) - a.startsWith(q)) || 0); f = f.slice(0, 120);
      const r = f.map(s => snap.get(s)); r.html = hi => r.map((x, k) => `<button data-k="${esc(x.s)}" class="${k === hi ? 'hi' : ''}"><span><b>${esc(x.s)}</b> <small>${x.idx ? 'Index' : 'NEPSE'} · ${x.n} sessions</small></span><span>${fmtP(x.c)} <small class="${x.ch >= 0 ? 'buy' : 'sell'}">${isN(x.ch) ? (x.ch >= 0 ? '+' : '') + x.ch.toFixed(2) + '%' : ''}</small></span></button>`).join('') || '<p class="cx-dim">No match.</p>'; return r; }, k => { closeDlg(); pick(k); }); }); }
function indDlg() {
  dlg(`Indicators (${TAI.studies.length})`, `<input type="search" id="cxQ" placeholder="Search: RSI, MACD, Bollinger, Ichimoku, Supertrend…" autocomplete="off"><button class="cx-pybtn" id="cxPyOpen"><b>🐍 My scripts · Python</b><span>Write your own indicator formula in Python and run it on this chart</span></button><div class="cx-list" id="cxL"></div>`, b => {
    b.querySelector('#cxPyOpen').onclick = () => window.NIHPy ? NIHPy.editor() : toast('Python editor did not load');
    listPicker(b.querySelector('#cxQ'), b.querySelector('#cxL'), q => { const f = [...TAI.studies.filter(x => x.py), ...TAI.studies.filter(x => !x.py)].filter(s => !q || (s.id + ' ' + s.name + ' ' + s.cat).toUpperCase().includes(q)); f.html = hi => { let cat = '', out = ''; f.forEach((s, k) => { if (s.cat !== cat) { cat = s.cat; out += `<div class="cat">${esc(cat)}</div>`; } const n = ST.inds.filter(x => x.id === s.id).length; out += `<button data-k="${s.id}" class="${k === hi ? 'hi' : ''}"><span>${esc(s.name)} <small>${esc(s.id)}</small></span><small>${n ? n + ' on chart · ' : ''}${s.overlay ? 'on price' : 'new pane'}</small></button>`; }); return out; }; return f; },
      id => { ST.inds.push({uid: 'i' + Date.now().toString(36), id, q: defaults(id), colors: {}, hidden: false}); save(); build(); toast(`${TAI.study(id).name} added`); b.querySelector('#cxQ').focus(); }); }); }
function settingsDlg(ind) { const S = TAI.study(ind.id), demo = S.calc(bars.slice(-300), ind.q).filter(p => p.data);
  dlg(S.name, `<div class="cx-form">${S.params.map(p => `<label for="pp-${p.k}">${esc(p.label)}</label><input id="pp-${p.k}" type="number" step="any" value="${ind.q[p.k]}">`).join('')}
    ${demo.map((p, k) => `<label>${esc(p.name)} colour</label><input type="color" data-c="${esc(p.name)}" value="${(ind.colors[p.name] || p.color || '#2962ff').slice(0, 7)}">`).join('')}</div>
    <div class="cx-dlgfoot"><button id="ppDef">Defaults</button><button id="ppNo">Cancel</button><button class="pri" id="ppOk">Apply</button></div>`, b => {
    b.querySelector('#ppNo').onclick = closeDlg; b.querySelector('#ppDef').onclick = () => { ind.q = defaults(ind.id); ind.colors = {}; save(); closeDlg(); build(); };
    b.querySelector('#ppOk').onclick = () => { S.params.forEach(p => { const v = parseFloat(b.querySelector('#pp-' + p.k).value); if (isFinite(v)) ind.q[p.k] = v; }); b.querySelectorAll('[data-c]').forEach(c => ind.colors[c.dataset.c] = c.value); save(); closeDlg(); build(); }; }); }
const TPL = {
  'Default: Volume, EMA 20, SMA 50 / 200, RSI': [{id: 'VOL'}, {id: 'EMA', q: {p: 20}}, {id: 'SMA', q: {p: 50}}, {id: 'SMA', q: {p: 200}, colors: {'SMA 200': '#f23645'}}, {id: 'RSI'}],
  'Trend: Ichimoku, Supertrend, ADX': [{id: 'VOL'}, {id: 'ICHI'}, {id: 'ST'}, {id: 'ADX'}],
  'Momentum: MACD, RSI, Stochastic': [{id: 'VOL'}, {id: 'EMA', q: {p: 20}}, {id: 'MACD'}, {id: 'RSI'}, {id: 'STOCH'}],
  'Volatility: Bollinger, Keltner, ATR, BandWidth': [{id: 'VOL'}, {id: 'BB'}, {id: 'KC'}, {id: 'ATR'}, {id: 'BBW'}],
  'Volume: VWAP, OBV, CMF, MFI': [{id: 'VOL'}, {id: 'VWAP'}, {id: 'OBV'}, {id: 'CMF'}, {id: 'MFI'}],
  'Swing: EMA 9 / 21 cross, Parabolic SAR, Stoch RSI': [{id: 'VOL'}, {id: 'MACROSS', q: {f: 9, s: 21}}, {id: 'PSAR'}, {id: 'SRSI'}],
  'Support & resistance: Pivots, Donchian, ZigZag': [{id: 'VOL'}, {id: 'PIV'}, {id: 'DC'}, {id: 'ZZ'}],
  'Clean chart (price only)': []};
function tplDlg() { const all = {...TPL, ...ST.tpls};
  dlg('Indicator templates', `<div class="cx-list">${Object.keys(all).map(k => `<button data-k="${esc(k)}"><span>${esc(k)}</span><small>${ST.tpls[k] ? 'saved · ' : ''}${all[k].length} studies</small></button>`).join('')}</div>
    <div class="cx-dlgfoot"><input type="text" id="tplName" placeholder="Name for the current set"><button class="pri" id="tplSave">Save current</button></div>`, b => {
    b.querySelectorAll('button[data-k]').forEach(x => x.onclick = () => { ST.inds = all[x.dataset.k].map((y, i) => ({uid: 'i' + Date.now().toString(36) + i, id: y.id, q: {...defaults(y.id), ...(y.q || {})}, colors: {...(y.colors || {})}, hidden: false})); save(); closeDlg(); build(); toast(x.dataset.k.split(':')[0] + ' template applied'); });
    b.querySelector('#tplSave').onclick = () => { const n = b.querySelector('#tplName').value.trim(); if (!n) return; ST.tpls[n] = ST.inds.map(x => ({id: x.id, q: x.q, colors: x.colors})); save(); tplDlg(); toast('Template saved'); }; }); }

/* ------------------------------ drawings ------------------------------ */
const DR = {tool: 'cursor', list: [], draft: null, svg: $('#cxDraw'), box: null, raf: 0, sel: null, drag: null, zoomBox: null};
const dKey = () => 'nih-chart-draw:' + SYM;
const dSave = () => LS.set(dKey(), DR.list);
const queue = () => { if (!DR.raf) DR.raf = requestAnimationFrame(() => { DR.raf = 0; drawAll(); }); };
function placeDraw(B) { const b = (B || paneBoxes())[0]; if (!b) return; DR.box = b; Object.assign(DR.svg.style, {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px'}); DR.svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`); }
function bIdx(t) { let lo = 0, hi = bars.length - 1; if (!bars.length) return 0; if (t > bars[hi].t) return hi; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].t < t) lo = m + 1; else hi = m; } return lo; }
const X = pt => chart.timeScale().logicalToCoordinate(bIdx(pt.t) + (pt.d || 0)), Y = pt => main.priceToCoordinate(pt.p);
function fromXY(x, y, snap) { const ts = chart.timeScale(); let l = ts.coordinateToLogical(x); if (l === null) return null; const n = bars.length; let i = Math.round(l); i = Math.max(0, Math.min(n - 1, i)); let d = l - i, p = main.coordinateToPrice(y);
  if (p === null) return null; if (snap && ST.magnet && Math.abs(d) < 0.5) { const b = disp[i]; const c = [b.o, b.h, b.l, b.c];
    if (ST.snapInd) plots.forEach(x => { if (x.pi === 0 && !x.ind.hidden && isN(x.pl.data[i])) c.push(x.pl.data[i]); });
    let best = p, bd = Infinity; c.forEach(v => { const dy = Math.abs(main.priceToCoordinate(v) - y); if (dy < bd) { bd = dy; best = v; } }); if (ST.mag === 'strong' || bd < 30) { p = best; d = 0; } }
  return {t: bars[i].t, d: Math.round(d * 100) / 100, p: +p.toFixed(4)}; }
const NS = 'http://www.w3.org/2000/svg';
function el(tag, at, parent) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); parent.appendChild(e); return e; }
function drawAll() { const svg = DR.svg; svg.innerHTML = ''; if (!chart || !bars.length || !DR.box) return; const W = DR.box.width, H = DR.box.height, ink = css('--ink') || '#111';
  /* indicator fills (bands, cloud) */
  const vr = chart.timeScale().getVisibleLogicalRange(); if (vr) { const i0 = Math.max(0, Math.floor(vr.from) - 1), i1 = Math.min(bars.length - 1 + futureN, Math.ceil(vr.to) + 1);
    plots.filter(x => x.pl.fill && !x.ind.hidden && x.pi === 0).forEach(x => { const other = plots.find(y => y.ind === x.ind && y.pl.name === x.pl.fill); if (!other) return; const A = x.pl.data, Bd = other.pl.data, cloud = x.ind.id === 'ICHI';
      let seg = [], sign = null; const flush = () => { if (seg.length > 1) { const pts = seg.map(s => `${s[0]},${s[1]}`).concat(seg.slice().reverse().map(s => `${s[0]},${s[2]}`)).join(' '); el('polygon', {points: pts, fill: cloud ? (sign ? 'rgba(8,153,129,.16)' : 'rgba(242,54,69,.16)') : hexA(x.color, .08), stroke: 'none'}, svg); } seg = []; };
      for (let i = i0; i <= i1; i++) { const a = A[i], c = Bd[i]; if (!isN(a) || !isN(c)) { flush(); continue; } const s = a >= c; if (cloud && sign !== null && s !== sign) { const xx = chart.timeScale().logicalToCoordinate(i); seg.push([xx, main.priceToCoordinate(a), main.priceToCoordinate(c)]); flush(); }
        sign = s; const xx = chart.timeScale().logicalToCoordinate(i); if (xx === null) continue; seg.push([xx, main.priceToCoordinate(a), main.priceToCoordinate(c)]); } flush(); }); }
  if (ST.tf === 'D' && isOF()) { if (ST.type === 'footprint') drawFootprint(svg, W, H); else if (ST.type === 'orderflow') drawOrderFlow(svg, W, H); else drawTPO(svg, W, H); if (ST.of.vpvr) drawVPVR(svg, W, H); if (ST.of.stats) drawOFStats(svg, W, H); }
  if (DR.zoomBox) { const z = DR.zoomBox; el('rect', {x: Math.min(z[0], z[1]), y: 0, width: Math.abs(z[1] - z[0]), height: H, fill: 'rgba(41,98,255,.12)', stroke: '#2962ff', 'stroke-dasharray': '4 3'}, svg); }
  const all = (ST.dhide ? [] : DR.list).concat(DR.draft ? [DR.draft] : []), EXT = window.NIHDraw || {R: {}};
  all.forEach((d0, k) => { if (d0 === DR.draft) k = DR.list.length; let d = d0; if (d.type === 'aprofile' && bars.length) d = {...d0, type: 'vprofile', pts: [d0.pts[0], {t: bars[bars.length - 1].t, d: 0, p: d0.pts[0].p}]};
    const g = el('g', {'data-i': k, class: d0.lock || ST.dlock ? 'locked' : ''}, svg), col = d.color || '#2962ff', lw = d.w || 1.6, dash = d.dash ? {'stroke-dasharray': d.dash} : {}, P = d.pts.map(p => [X(p), Y(p)]); if (P.some(p => p[0] === null || p[1] === null)) return;
    const ln = (a, b, at = {}) => { el('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: 'transparent', 'stroke-width': 10, class: 'hit'}, g); return el('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: col, 'stroke-width': lw, ...dash, ...at}, g); };
    const tx = (x, y, s, at = {}) => { const t = el('text', {x, y, fill: at.fill || col, 'text-anchor': at.anchor || 'start', 'font-weight': at.bold ? 600 : 400}, g); t.textContent = s; return t; };
    const [a, b = a, c] = P;
    if (d.type === 'trend') ln(a, b);
    else if (d.type === 'ray') { const dx = b[0] - a[0], dy = b[1] - a[1], k_ = dx ? (W - a[0]) / dx : 0; ln(a, dx > 0 ? [W, a[1] + dy * k_] : dx < 0 ? [0, a[1] - dy * (a[0] / -dx)] : [a[0], dy > 0 ? H : 0]); }
    else if (d.type === 'hline') { ln([0, a[1]], [W, a[1]]); tx(W - 4, a[1] - 4, fmtP(d.pts[0].p), {anchor: 'end'}); }
    else if (d.type === 'vline') { ln([a[0], 0], [a[0], H]); tx(a[0] + 4, 14, d.pts[0].t); }
    else if (d.type === 'rect') { el('rect', {x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]), fill: hexA(col, .12), stroke: col, 'stroke-width': lw, class: 'hit'}, g); }
    else if (d.type === 'channel') { ln(a, b); if (c) { const t_ = b[0] !== a[0] ? (c[0] - a[0]) / (b[0] - a[0]) : 0, yl = a[1] + (b[1] - a[1]) * t_, off = c[1] - yl; ln([a[0], a[1] + off], [b[0], b[1] + off]); el('polygon', {points: `${a[0]},${a[1]} ${b[0]},${b[1]} ${b[0]},${b[1] + off} ${a[0]},${a[1] + off}`, fill: hexA(col, .08)}, g); } }
    else if (d.type === 'fib') { const p0 = d.pts[0].p, p1 = (d.pts[1] || d.pts[0]).p, x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]); const lv = [[0, '#787b86'], [0.236, '#f23645'], [0.382, '#ff9800'], [0.5, '#4caf50'], [0.618, '#089981'], [0.786, '#00bcd4'], [1, '#787b86'], [1.618, '#2962ff']];
      lv.forEach(([f, fc], j) => { const pr = p1 + (p0 - p1) * f, y = main.priceToCoordinate(pr); if (y === null) return; if (j < lv.length - 1) { const pn = p1 + (p0 - p1) * lv[j + 1][0], yn = main.priceToCoordinate(pn); if (yn !== null) el('rect', {x: x0, y: Math.min(y, yn), width: Math.max(1, x1 - x0), height: Math.abs(yn - y), fill: hexA(fc, .07)}, g); } el('line', {x1: x0, y1: y, x2: x1, y2: y, stroke: fc, 'stroke-width': 1}, g); tx(x0 - 4, y + 4, `${f} (${fmtP(pr)})`, {anchor: 'end', fill: fc}); }); ln(a, b, {'stroke-dasharray': '4 4', stroke: '#787b86', 'stroke-width': 1}); }
    else if (d.type === 'measure') { const p0 = d.pts[0].p, p1 = (d.pts[1] || d.pts[0]).p, up = p1 >= p0, n = bIdx(d.pts[1]?.t || d.pts[0].t) - bIdx(d.pts[0].t), fc = up ? '#2962ff' : '#f23645'; el('rect', {x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]), fill: hexA(fc, .15)}, g);
      const bx = (a[0] + b[0]) / 2, by = up ? Math.min(a[1], b[1]) - 26 : Math.max(a[1], b[1]) + 8; el('rect', {x: bx - 80, y: by, width: 160, height: 20, rx: 4, fill: fc}, g); tx(bx, by + 14, `${up ? '+' : ''}${fmtP(p1 - p0)} (${((p1 / p0 - 1) * 100).toFixed(2)}%) · ${n} bars`, {anchor: 'middle', fill: '#fff'}); }
    else if (d.type === 'long' || d.type === 'short') { const e = d.pts[0].p, tg = (d.pts[1] || d.pts[0]).p, sl = e - (tg - e) / 2, ys = main.priceToCoordinate(sl), x0 = a[0], x1 = Math.max(b[0], a[0] + 60); if (ys === null) return;
      el('rect', {x: x0, y: Math.min(a[1], b[1]), width: x1 - x0, height: Math.abs(b[1] - a[1]), fill: 'rgba(8,153,129,.18)'}, g); el('rect', {x: x0, y: Math.min(a[1], ys), width: x1 - x0, height: Math.abs(ys - a[1]), fill: 'rgba(242,54,69,.18)'}, g); el('line', {x1: x0, y1: a[1], x2: x1, y2: a[1], stroke: '#787b86'}, g);
      tx(x0 + 4, b[1] + (b[1] < a[1] ? 14 : -4), `Target ${fmtP(tg)} (${((tg / e - 1) * 100).toFixed(2)}%)`, {fill: UP}); tx(x0 + 4, ys + (ys > a[1] ? -4 : 14), `Stop ${fmtP(sl)} (${((sl / e - 1) * 100).toFixed(2)}%)`, {fill: DN}); tx(x0 + 4, a[1] - 4, `${d.type === 'long' ? 'Long' : 'Short'} @ ${fmtP(e)} · R:R 2.0`, {fill: ink}); }
    else if (d.type === 'forecast') { const i0 = bIdx(d.pts[0].t), p0 = d.pts[0].p, p1 = (d.pts[1] || d.pts[0]).p, nb = Math.max(1, Math.round(bIdx((d.pts[1] || d.pts[0]).t) + ((d.pts[1] || d.pts[0]).d || 0) - i0)), up = p1 >= p0;
      let res = null; if (d.pts[1] && i0 + 1 < bars.length) { const seg_ = bars.slice(i0 + 1, i0 + 1 + nb); if (seg_.some(x => up ? x.h >= p1 : x.l <= p1)) res = 'Success'; else if (i0 + nb < bars.length) res = 'Failure'; }
      const fc = res === 'Failure' ? DN : res === 'Success' ? UP : '#2962ff'; ln(a, b, {stroke: fc, 'stroke-width': 2}); el('circle', {cx: a[0], cy: a[1], r: 4, fill: fc}, g); el('circle', {cx: b[0], cy: b[1], r: 4, fill: '#fff', stroke: fc, 'stroke-width': 2}, g);
      const lbl = `${up ? '+' : ''}${fmtP(p1 - p0)} (${((p1 / p0 - 1) * 100).toFixed(2)}%) · ${nb} bars${res ? ' · ' + res : ''}`, bw = Math.max(150, lbl.length * 6.4); el('rect', {x: b[0] + 8, y: b[1] - 11, width: bw, height: 22, rx: 4, fill: fc}, g); tx(b[0] + 8 + bw / 2, b[1] + 4, lbl, {anchor: 'middle', fill: '#fff'}); }
    else if (d.type === 'bars') { const i0 = Math.min(bIdx(d.pts[0].t), bIdx((d.pts[1] || d.pts[0]).t)), i1 = Math.max(bIdx(d.pts[0].t), bIdx((d.pts[1] || d.pts[0]).t)), xa = chart.timeScale().logicalToCoordinate(i0), xb = chart.timeScale().logicalToCoordinate(i1);
      if (xa !== null && xb !== null) { const src_ = bars.slice(i0, i1 + 1), hi = Math.max(...src_.map(x => x.h)), lo = Math.min(...src_.map(x => x.l)), yh = main.priceToCoordinate(hi), yl = main.priceToCoordinate(lo); el('rect', {x: xa - 4, y: yh, width: xb - xa + 8, height: yl - yh, fill: hexA('#2962ff', .07), stroke: '#2962ff', 'stroke-dasharray': '3 3'}, g);
        if (c) { const sp = Math.max(2, chart.timeScale().options().barSpacing), shift = d.pts[2].p - src_[0].o, w = Math.max(1, sp * 0.6); src_.forEach((x, k) => { const cx = c[0] + k * sp, Yp = v => main.priceToCoordinate(v + shift), yo = Yp(x.o), yc = Yp(x.c), yhh = Yp(x.h), yll = Yp(x.l); if ([yo, yc, yhh, yll].some(v => v === null)) return; const cc = x.c >= x.o ? UP : DN;
          el('line', {x1: cx, y1: yhh, x2: cx, y2: yll, stroke: hexA(cc, .55)}, g); el('rect', {x: cx - w / 2, y: Math.min(yo, yc), width: w, height: Math.max(1, Math.abs(yc - yo)), fill: hexA(cc, .35), stroke: hexA(cc, .7)}, g); });
          tx(c[0], main.priceToCoordinate(Math.max(...src_.map(x => x.h)) + shift) - 6, `Bars pattern · ${src_.length} bars`, {fill: '#2962ff'}); } } }
    else if (d.type === 'ghost') { const p0 = d.pts[0].p, p1 = (d.pts[1] || d.pts[0]).p, sp = Math.max(3, chart.timeScale().options().barSpacing), n = Math.max(2, Math.round(Math.abs(b[0] - a[0]) / sp)), last20 = bars.slice(-20), rng = last20.reduce((s_, x) => s_ + (x.h - x.l), 0) / Math.max(1, last20.length) || Math.abs(p1 - p0) / n, w = Math.max(1, sp * 0.6);
      let prev = p0; for (let k = 1; k <= n; k++) { const base_ = p0 + (p1 - p0) * k / n, wig = Math.sin(k * 1.7) * rng * 0.35, o = prev, cl = k === n ? p1 : base_ + wig, hh = Math.max(o, cl) + rng * 0.25, ll = Math.min(o, cl) - rng * 0.25, cx = a[0] + (b[0] - a[0]) * k / n, cc = cl >= o ? UP : DN, Yp = v => main.priceToCoordinate(v);
        const yo = Yp(o), yc = Yp(cl), yh = Yp(hh), yl = Yp(ll); prev = cl; if ([yo, yc, yh, yl].some(v => v === null)) continue; el('line', {x1: cx, y1: yh, x2: cx, y2: yl, stroke: hexA(cc, .5)}, g); el('rect', {x: cx - w / 2, y: Math.min(yo, yc), width: w, height: Math.max(1, Math.abs(yc - yo)), fill: hexA(cc, .3), stroke: hexA(cc, .6), 'stroke-dasharray': '2 2'}, g); }
      tx(b[0] + 6, b[1] - 6, `Ghost feed ${fmtP(p1)} (${((p1 / p0 - 1) * 100).toFixed(2)}%)`, {fill: '#787b86'}); }
    else if (d.type === 'proj') { ln(a, b, {stroke: '#2962ff'}); if (c) { ln(b, c, {stroke: '#ff9800'}); const pa = d.pts[0].p, pb = d.pts[1].p, pc = d.pts[2].p, pd = pc + (pb - pa), xd = c[0] + (b[0] - a[0]), yd = main.priceToCoordinate(pd);
        if (yd !== null) { ln(c, [xd, yd], {stroke: '#089981', 'stroke-dasharray': '5 4'}); el('rect', {x: Math.min(c[0], xd), y: Math.min(c[1], yd), width: Math.abs(xd - c[0]), height: Math.abs(yd - c[1]), fill: hexA('#089981', .08)}, g);
          [[.618, '#ff9800'], [1, '#089981'], [1.618, '#2962ff']].forEach(([f, fc]) => { const pv = pc + (pb - pa) * f, yv = main.priceToCoordinate(pv); if (yv === null) return; el('line', {x1: c[0], y1: yv, x2: xd + 30, y2: yv, stroke: fc, 'stroke-width': 1, 'stroke-dasharray': f === 1 ? '' : '2 3'}, g); tx(xd + 34, yv + 4, `${f} · ${fmtP(pv)} (${((pv / pc - 1) * 100).toFixed(1)}%)`, {fill: fc}); }); } } }
    else if (d.type === 'avwap') { const i0 = bIdx(d.pts[0].t); let pv = 0, vv = 0, pv2 = 0; const P0 = [], P1 = [], P2 = [];
      for (let i = i0; i < bars.length; i++) { const x = bars[i], tp = (x.h + x.l + x.c) / 3, w = isN(x.v) && x.v > 0 ? x.v : 1; pv += tp * w; vv += w; pv2 += tp * tp * w; const m = pv / vv, sd = Math.sqrt(Math.max(0, pv2 / vv - m * m)), xx = chart.timeScale().logicalToCoordinate(i); if (xx === null) continue;
        const y0 = main.priceToCoordinate(m), y1 = main.priceToCoordinate(m + sd), y2 = main.priceToCoordinate(m - sd); if (y0 !== null) P0.push(`${xx},${y0}`); if (y1 !== null) P1.push(`${xx},${y1}`); if (y2 !== null) P2.push(`${xx},${y2}`); }
      el('polyline', {points: P1.join(' '), fill: 'none', stroke: hexA('#2962ff', .45), 'stroke-dasharray': '3 3'}, g); el('polyline', {points: P2.join(' '), fill: 'none', stroke: hexA('#2962ff', .45), 'stroke-dasharray': '3 3'}, g); el('polyline', {points: P0.join(' '), fill: 'none', stroke: '#2962ff', 'stroke-width': 2}, g);
      el('circle', {cx: a[0], cy: a[1], r: 4, fill: '#2962ff'}, g); tx(a[0] + 6, a[1] + 16, `Anchored VWAP from ${d.pts[0].t}`, {fill: '#2962ff'}); }
    else if (d.type === 'vprofile') { const i0 = Math.min(bIdx(d.pts[0].t), bIdx((d.pts[1] || d.pts[0]).t)), i1 = Math.max(bIdx(d.pts[0].t), bIdx((d.pts[1] || d.pts[0]).t)), src_ = bars.slice(i0, i1 + 1); if (!src_.length) return;
      const hi = Math.max(...src_.map(x => x.h)), lo = Math.min(...src_.map(x => x.l)), R = 24, st = (hi - lo) / R || 1, up = new Array(R).fill(0), dn = new Array(R).fill(0), row = p => Math.max(0, Math.min(R - 1, Math.floor((p - lo) / st)));
      src_.forEach(x => { if (x.fp) x.fp.forEach(L => { const k = row(L[0]), unk = L[1] - L[2] - L[3]; up[k] += L[2] + unk / 2; dn[k] += L[3] + unk / 2; }); else { const v = isN(x.v) ? x.v : 0, k0 = row(x.l), k1 = row(x.h), per = v / (k1 - k0 + 1); for (let k = k0; k <= k1; k++) (x.c >= x.o ? up : dn)[k] += per; } });
      const tot = up.map((u, k) => u + dn[k]), mx = Math.max(...tot) || 1, poc = tot.indexOf(mx), all_ = tot.reduce((s_, v) => s_ + v, 0); let va = new Set([poc]), acc = mx, lo_ = poc, hi_ = poc;
      while (acc < all_ * 0.7 && (lo_ > 0 || hi_ < R - 1)) { const dl = lo_ > 0 ? tot[lo_ - 1] : -1, dh = hi_ < R - 1 ? tot[hi_ + 1] : -1; if (dh >= dl) { hi_++; acc += tot[hi_]; va.add(hi_); } else { lo_--; acc += tot[lo_]; va.add(lo_); } }
      const xa = chart.timeScale().logicalToCoordinate(i0), xb = chart.timeScale().logicalToCoordinate(i1); if (xa === null || xb === null) return; const Wd = Math.max(40, (xb - xa) * 0.7);
      el('rect', {x: xa, y: main.priceToCoordinate(hi), width: Math.max(1, xb - xa), height: main.priceToCoordinate(lo) - main.priceToCoordinate(hi), fill: hexA('#2962ff', .04), stroke: hexA('#2962ff', .4), 'stroke-dasharray': '3 3'}, g);
      for (let k = 0; k < R; k++) { const y0 = main.priceToCoordinate(lo + (k + 1) * st), y1 = main.priceToCoordinate(lo + k * st), h_ = Math.max(1, y1 - y0 - 1), wu = up[k] / mx * Wd, wd = dn[k] / mx * Wd, al = va.has(k) ? .55 : .25;
        el('rect', {x: xa, y: y0, width: wu, height: h_, fill: hexA(UP, al)}, g); el('rect', {x: xa + wu, y: y0, width: wd, height: h_, fill: hexA(DN, al)}, g); }
      const yp = main.priceToCoordinate(lo + (poc + .5) * st); el('line', {x1: xa, y1: yp, x2: xb, y2: yp, stroke: '#ff9800', 'stroke-width': 1.5}, g); tx(xb + 4, yp + 4, `POC ${fmtP(lo + (poc + .5) * st)}`, {fill: '#ff9800'});
      tx(xa, main.priceToCoordinate(hi) - 6, `Volume profile · ${src_.length} bars · VA ${fmtP(lo + lo_ * st)}–${fmtP(lo + (hi_ + 1) * st)}${src_.some(x => x.fp) ? ' · floorsheet prices' : ''}`, {fill: '#2962ff'}); }
    else if (d.type === 'prange') { const p0 = d.pts[0].p, p1 = (d.pts[1] || d.pts[0]).p, fc = p1 >= p0 ? '#2962ff' : DN, x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0], a[0] + 40); el('rect', {x: x0, y: Math.min(a[1], b[1]), width: x1 - x0, height: Math.abs(b[1] - a[1]), fill: hexA(fc, .12)}, g);
      const xm = (x0 + x1) / 2; ln([xm, a[1]], [xm, b[1]], {stroke: fc}); el('path', {d: `M${xm - 5},${b[1] + (p1 >= p0 ? 7 : -7)} L${xm},${b[1]} L${xm + 5},${b[1] + (p1 >= p0 ? 7 : -7)}`, fill: 'none', stroke: fc, 'stroke-width': 1.6}, g);
      const lbl = `${p1 >= p0 ? '+' : ''}${fmtP(p1 - p0)} (${((p1 / p0 - 1) * 100).toFixed(2)}%)`, bw = Math.max(110, lbl.length * 6.6), by = p1 >= p0 ? Math.min(a[1], b[1]) - 26 : Math.max(a[1], b[1]) + 6; el('rect', {x: xm - bw / 2, y: by, width: bw, height: 20, rx: 4, fill: fc}, g); tx(xm, by + 14, lbl, {anchor: 'middle', fill: '#fff'}); }
    else if (d.type === 'drange') { const ia = bIdx(d.pts[0].t), ib = bIdx((d.pts[1] || d.pts[0]).t), i0 = Math.min(ia, ib), i1 = Math.max(ia, ib), fc = '#2962ff', ym = (a[1] + b[1]) / 2, yt = Math.min(a[1], b[1]), hh = Math.max(20, Math.abs(b[1] - a[1]));
      el('rect', {x: Math.min(a[0], b[0]), y: yt, width: Math.abs(b[0] - a[0]), height: hh, fill: hexA(fc, .12)}, g); ln([a[0], ym], [b[0], ym], {stroke: fc});
      const days = Math.round((new Date(bars[i1].t) - new Date(bars[i0].t)) / 864e5), vol = bars.slice(i0 + 1, i1 + 1).reduce((s_, x) => s_ + (isN(x.v) ? x.v : 0), 0), lbl = `${i1 - i0} bars · ${days} days · vol ${fmtV(vol)}`, bw = Math.max(150, lbl.length * 6.4), xm = (a[0] + b[0]) / 2;
      el('rect', {x: xm - bw / 2, y: yt + hh + 6, width: bw, height: 20, rx: 4, fill: fc}, g); tx(xm, yt + hh + 20, lbl, {anchor: 'middle', fill: '#fff'}); }
    else if (d.type === 'text') { const t = tx(a[0], a[1], d.text || '', {fill: d.color || ink, bold: true}); t.setAttribute('class', 'hitall'); if (d.fs) t.setAttribute('font-size', d.fs); }
    else if (EXT.R[d.type]) { try { EXT.R[d.type]({g, d, P, W, H, col, lw, ln, tx, el, hexA, fmtP, fmtV, li: q => bIdx(q.t) + (q.d || 0), lgX: l => chart.timeScale().logicalToCoordinate(l), pY: v => main.priceToCoordinate(v), yP: v => main.coordinateToPrice(v), bars, UP, DN, ink, panel: css('--panel') || '#fff'}); } catch (e) { console.warn('draw', d.type, e); } }
    if (d0 === DR.draft || DR.tool === 'erase' || k === DR.sel) P.forEach((p, h) => el('circle', {cx: p[0], cy: p[1], r: k === DR.sel ? 5 : 3.5, fill: css('--panel') || '#fff', stroke: col, 'stroke-width': 1.5, class: k === DR.sel ? 'hitall handle' : '', 'data-h': h}, g)); });
  propBar();
}
function fpBucketRows(b, minPx) { const bucket = ofRows(b, b.fp, minPx), rows = new Map();
  b.fp.forEach(x => { const k = +(Math.floor(x[0] / bucket + 1e-9) * bucket).toFixed(4), r_ = rows.get(k) || [k, 0, 0, 0]; r_[1] += x[1]; r_[2] += x[2]; r_[3] += x[3]; rows.set(k, r_); });
  return {bucket, R: [...rows.values()].sort((a, c) => a[0] - c[0])}; }
/* footprint: bid (sell, left) and ask (buy, right) boxes per price around the candle; strongest box per side outlined */
function drawFootprint(svg, W, H) {
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return; const sp = ts.options().barSpacing, i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to));
  if (!bars.slice(i0, i1 + 1).some(b => b.fp)) return ofNote(svg, H, 'Footprint: no floorsheet price levels for the visible days (saved from the daily updater onward).');
  const colW = Math.max(10, sp * 0.84), half = colW / 2, gap = Math.min(10, colW * 0.08), cw = half - gap, ink = css('--ink') || '#111', mode = ST.of.mode;
  for (let i = i0; i <= i1; i++) { const b = bars[i]; if (!b.fp) continue; const xc = ts.logicalToCoordinate(i); if (xc === null) continue;
    const {bucket, R} = fpBucketRows(b, cw >= 40 ? 22 : 10), mxB = Math.max(1, ...R.map(x => x[2])), mxS = Math.max(1, ...R.map(x => x[3])), mxV = Math.max(1, ...R.map(x => x[1])), mxD = Math.max(1, ...R.map(x => Math.abs(x[2] - x[3])));
    const topB = R.reduce((a, c) => c[2] > a[2] ? c : a, R[0]), topS = R.reduce((a, c) => c[3] > a[3] ? c : a, R[0]); let bu = 0, se = 0;
    R.forEach((r_, k) => { bu += r_[2]; se += r_[3]; const y0 = main.priceToCoordinate(r_[0] + bucket), y1 = main.priceToCoordinate(r_[0]); if (y0 === null || y1 === null) return; const hgt = Math.max(2, y1 - y0 - 1.5), fs = Math.min(13, Math.max(8, hgt * 0.42), cw / 4.2);
      const box = (x, w, fill, val, bold, outline) => { el('rect', {x, y: y0, width: w, height: hgt, fill}, svg); if (outline) el('rect', {x: x + 1, y: y0 + 1, width: w - 2, height: hgt - 2, fill: 'none', stroke: '#1e40af', 'stroke-width': 2}, svg);
        if (ST.of.nums && w >= 30 && hgt >= 11) { const t = el('text', {x: x + w / 2, y: y0 + hgt / 2 + fs / 2.9, 'text-anchor': 'middle', 'font-size': fs, 'font-family': 'var(--mono, monospace)', 'font-weight': bold ? 700 : 500, fill: ink}, svg); t.textContent = val; } };
      const below = R[k - 1], above = R[k + 1], imbB = below && r_[2] >= 3 * Math.max(1, below[3]) && r_[2] > 0, imbS = above && r_[3] >= 3 * Math.max(1, above[2]) && r_[3] > 0;
      if (mode === 'delta') { const dl = r_[2] - r_[3]; box(xc - half, colW, hexA(dl >= 0 ? UP : DN, .18 + .62 * Math.abs(dl) / mxD), (dl > 0 ? '+' : '') + fmtV(dl), false, false); }
      else if (mode === 'vol') box(xc - half, colW, hexA('#5c7cfa', .12 + .6 * r_[1] / mxV), fmtV(r_[1]), false, r_[1] === mxV);
      else { box(xc - half, cw, hexA(DN, .14 + .62 * r_[3] / mxS), fmtV(r_[3]), imbS, r_ === topS); box(xc + gap, cw, hexA(UP, .14 + .62 * r_[2] / mxB), fmtV(r_[2]), imbB, r_ === topB); } });
    const yl = main.priceToCoordinate(b.l), dl = bu - se; if (yl !== null && colW >= 30) { const t = el('text', {x: xc, y: yl + 16, 'text-anchor': 'middle', 'font-size': 11, 'font-family': 'var(--mono, monospace)', 'font-weight': 600, fill: dl >= 0 ? UP : DN}, svg); t.textContent = (dl > 0 ? '+' : '') + fmtV(dl); } }
  if (!ST.of.stats) ofNote(svg, H, `Footprint ${mode === 'ba' ? 'bid × ask' : mode}: bid = sell-initiated (left), ask = buy-initiated (right), estimated with the tick rule; blue box = largest at each side; bold = 3:1 imbalance.`);
}
/* visible-range volume profile on the right edge */
function drawVPVR(svg, W, H) {
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return; const i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to)), vis = bars.slice(i0, i1 + 1); if (!vis.length) return;
  const hi = Math.max(...vis.map(b => b.h)), lo = Math.min(...vis.map(b => b.l)), N = 34, st = (hi - lo) / N || 1, bu = new Array(N).fill(0), se = new Array(N).fill(0), row = p => Math.max(0, Math.min(N - 1, Math.floor((p - lo) / st)));
  vis.forEach(b => { if (b.fp) b.fp.forEach(L => { const k = row(L[0]), u = L[1] - L[2] - L[3]; bu[k] += L[2] + u / 2; se[k] += L[3] + u / 2; }); else if (isN(b.v)) { const k0 = row(b.l), k1 = row(b.h), per = b.v / (k1 - k0 + 1); for (let k = k0; k <= k1; k++) (b.c >= b.o ? bu : se)[k] += per; } });
  let psw = 0; try { psw = chart.priceScale('right').width() || 0; } catch (e) {} const tot = bu.map((v, k) => v + se[k]), mx = Math.max(...tot) || 1, poc = tot.indexOf(mx), Wd = Math.min(220, (W - psw) * 0.17), xr = W - psw - 2;
  for (let k = 0; k < N; k++) { const y0 = main.priceToCoordinate(lo + (k + 1) * st), y1 = main.priceToCoordinate(lo + k * st); if (y0 === null || y1 === null) continue; const h_ = Math.max(1, y1 - y0 - 1), wb = bu[k] / mx * Wd, ws = se[k] / mx * Wd, al = k === poc ? .85 : .42;
    el('rect', {x: xr - wb - ws, y: y0, width: wb, height: h_, fill: hexA(UP, al)}, svg); el('rect', {x: xr - ws, y: y0, width: ws, height: h_, fill: hexA(DN, al)}, svg); }
  const yp = main.priceToCoordinate(lo + (poc + .5) * st); if (yp !== null) { const t = el('text', {x: xr - (tot[poc] / mx) * Wd - 4, y: yp + 4, 'text-anchor': 'end', 'font-size': 10, 'font-weight': 700, fill: '#2962ff'}, svg); t.textContent = 'POC'; }
}
/* order flow stats table in the bottom of the price pane: volume, delta, delta %, cumulative delta per bar */
function drawOFStats(svg, W, H) {
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return; const sp = ts.options().barSpacing, i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to)), rh = 20, top = H - rh * 4 - 6, ink = css('--ink') || '#111', panel = css('--panel') || '#fff';
  const has = bars.slice(i0, i1 + 1).some(b => b.fp); if (!has) return;
  let cum = 0; const cumAt = []; for (let i = 0; i <= i1; i++) { if (isN(bars[i].fd)) cum += bars[i].fd; cumAt[i] = cum; }
  const vis = []; for (let i = i0; i <= i1; i++) if (bars[i].fp) { const b = bars[i], v = b.fp.reduce((s_, x) => s_ + x[1], 0), d = b.fd || 0; vis.push({i, v, d, dp: v ? d / v * 100 : 0, c: cumAt[i]}); }
  const mv = Math.max(1, ...vis.map(x => x.v)), md = Math.max(1, ...vis.map(x => Math.abs(x.d))), mp = Math.max(1, ...vis.map(x => Math.abs(x.dp))), mc = Math.max(1, ...vis.map(x => Math.abs(x.c)));
  const rows = [['Volume', x => x.v, x => hexA('#26a69a', .15 + .6 * x.v / mv), x => fmt(x.v, 0)], ['Delta', x => x.d, x => hexA(x.d >= 0 ? UP : DN, .15 + .6 * Math.abs(x.d) / md), x => fmt(x.d, 0)], ['Delta %', x => x.dp, x => hexA(x.dp >= 0 ? UP : DN, .15 + .6 * Math.abs(x.dp) / mp), x => x.dp.toFixed(2) + '%'], ['Cum. Delta', x => x.c, x => hexA(x.c >= 0 ? UP : DN, .15 + .6 * Math.abs(x.c) / mc), x => fmt(x.c, 0)]];
  el('rect', {x: 0, y: top - 2, width: W, height: rh * 4 + 6, fill: panel, opacity: .92}, svg);
  rows.forEach(([lab, , col, txt], k) => { const y = top + k * rh;
    vis.forEach(x => { const xc = ts.logicalToCoordinate(x.i); if (xc === null) return; el('rect', {x: xc - sp / 2 + .5, y, width: sp - 1, height: rh - 1, fill: col(x)}, svg); if (sp >= 46) { const t = el('text', {x: xc, y: y + rh / 2 + 4, 'text-anchor': 'middle', 'font-size': Math.min(11.5, sp / 7), 'font-family': 'var(--mono, monospace)', fill: ink}, svg); t.textContent = txt(x); } });
    el('rect', {x: 0, y, width: 78, height: rh - 1, fill: css('--panel-2') || '#eef'}, svg); const t = el('text', {x: 6, y: y + rh / 2 + 4, 'font-size': 11, 'font-weight': 600, fill: ink}, svg); t.textContent = lab; });
  const t = el('text', {x: 84, y: top - 6, 'font-size': 10.5, fill: css('--ink-3') || '#888'}, svg); t.textContent = 'Order flow stats · buy/sell side estimated with the tick rule on the NEPSE floorsheet';
}
/* hover readout for footprint / order flow / TPO cells */
function ofTip(p) { let tip = $('#cxOfTip'); if (!isOF() || !p || !p.point || !isN(p.logical)) { if (tip) tip.hidden = true; return; }
  const b = bars[Math.round(p.logical)]; if (!b || !b.fp) { if (tip) tip.hidden = true; return; }
  const price = main.coordinateToPrice(p.point.y); if (!isN(price)) return; const {bucket, R} = fpBucketRows(b, 22), r_ = R.find(x => price >= x[0] && price < x[0] + bucket); if (!r_) { if (tip) tip.hidden = true; return; }
  if (!tip) { tip = document.createElement('div'); tip.id = 'cxOfTip'; tip.className = 'cx-oftip'; $('.cx-chartwrap').appendChild(tip); }
  tip.innerHTML = `<b>${fmtP(r_[0])}${bucket > 0.11 ? '–' + fmtP(r_[0] + bucket) : ''}</b><div style="color:${UP}">Ask: ${fmt(r_[2], 0)}</div><div style="color:${DN}">Bid: ${fmt(r_[3], 0)}</div><div>Δ: ${r_[2] - r_[3] >= 0 ? '+' : ''}${fmt(r_[2] - r_[3], 0)}</div><div class="cx-dim">Vol: ${fmt(r_[1], 0)} · ${b.t}</div>`;
  tip.hidden = false; const bx = DR.box || {left: 0, top: 0}; tip.style.left = (bx.left + p.point.x + 16) + 'px'; tip.style.top = (bx.top + p.point.y + 12) + 'px'; }
/* shared: merge a bar's price levels into rows at least minPx tall */
function ofRows(b, lv, minPx) { const pxPer = Math.abs((main.priceToCoordinate(b.l) ?? 0) - (main.priceToCoordinate(b.h) ?? 0)) / Math.max(1e-9, b.h - b.l), minStep = minPx / Math.max(1e-9, pxPer);
  let step = lv.length > 1 ? Math.min(...lv.slice(1).map((x, k) => x[0] - lv[k][0]).filter(v => v > 0)) : 1; if (!isFinite(step) || step <= 0) step = 0.1; let mult = 1; while (step * mult < minStep && mult < 4096) mult *= 2; return step * mult; }
function ofNote(svg, H, txt) { const t = el('text', {x: 12, y: H - 10, 'font-size': 11, fill: css('--ink-3') || '#888'}, svg); t.textContent = txt; }
function drawOrderFlow(svg, W, H) {
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return; const sp = ts.options().barSpacing, i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to));
  if (!bars.slice(i0, i1 + 1).some(b => b.fp)) return ofNote(svg, H, 'Order flow: no floorsheet price levels for the visible days (saved from the daily updater onward).');
  const colW = Math.max(8, sp * 0.86); let cvd = 0;
  for (let i = 0; i < bars.length && i < i0; i++) if (isN(bars[i].fd)) cvd += bars[i].fd;
  for (let i = i0; i <= i1; i++) { const b = bars[i]; if (isN(b.fd)) cvd += b.fd; if (!b.fp) continue; const xc = ts.logicalToCoordinate(i); if (xc === null) continue;
    const bucket = ofRows(b, b.fp, 6), rows = new Map(); b.fp.forEach(x => { const k = Math.floor(x[0] / bucket) * bucket, r_ = rows.get(k) || [k, 0, 0, 0]; r_[1] += x[1]; r_[2] += x[2]; r_[3] += x[3]; rows.set(k, r_); });
    const R = [...rows.values()], mxV = Math.max(...R.map(x => x[1])), mxD = Math.max(1, ...R.map(x => Math.abs(x[2] - x[3])));
    el('line', {x1: xc, y1: main.priceToCoordinate(b.h), x2: xc, y2: main.priceToCoordinate(b.l), stroke: css('--line') || '#ccc'}, svg);
    R.forEach(r_ => { const y0 = main.priceToCoordinate(r_[0] + bucket), y1 = main.priceToCoordinate(r_[0]); if (y0 === null || y1 === null) return; const hgt = Math.max(1, y1 - y0 - 1), dl = r_[2] - r_[3], wv = r_[1] / mxV * colW / 2, wd = Math.abs(dl) / mxD * colW / 2;
      el('rect', {x: xc - wv, y: y0, width: wv * 2, height: hgt, fill: hexA('#787b86', .12)}, svg);
      el('rect', {x: dl >= 0 ? xc : xc - wd, y: y0, width: wd, height: hgt, fill: hexA(dl >= 0 ? UP : DN, .75)}, svg);
      if (colW >= 70 && hgt >= 10) { const t = el('text', {x: dl >= 0 ? xc + wd + 2 : xc - wd - 2, y: y0 + hgt / 2 + 4, 'font-size': Math.min(10.5, hgt), 'text-anchor': dl >= 0 ? 'start' : 'end', fill: dl >= 0 ? UP : DN}, svg); t.textContent = (dl > 0 ? '+' : '') + fmtV(dl); } });
    const yb = main.priceToCoordinate(b.l); if (yb !== null && colW >= 34) { const t = el('text', {x: xc, y: yb + 14, 'text-anchor': 'middle', 'font-size': 10.5, 'font-weight': 600, fill: b.fd >= 0 ? UP : DN}, svg); t.textContent = `Δ ${b.fd >= 0 ? '+' : ''}${fmtV(b.fd)}`;
      const t2 = el('text', {x: xc, y: yb + 27, 'text-anchor': 'middle', 'font-size': 10, fill: css('--ink-3') || '#888'}, svg); t2.textContent = `CVD ${fmtV(cvd)}`; } }
  ofNote(svg, H, 'Order flow: delta (buy − sell) at each price · green = buying, red = selling, grey = volume · tick rule on the floorsheet');
}
const TPO_L = 'ABCDEFGHIJKLMNOP';
const tpoTime = (k, mins) => { const m = 11 * 60 + k * mins; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
function tpoPeriods(tp) { const p = tp.p || []; if (ST.of.tpo === 30 && p.length === 16) { const out = []; for (let k = 0; k < 16; k += 2) { const a = p[k], c = p[k + 1]; out.push(a && c ? [Math.min(a[0], c[0]), Math.max(a[1], c[1]), a[2] + c[2]] : a || c); } return {p: out, mins: 30}; } return {p, mins: p.length === 16 ? 15 : 30}; }
function drawTPO(svg, W, H) {
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return; const sp = ts.options().barSpacing, i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to));
  if (!bars.slice(i0, i1 + 1).some(b => b.tpo)) return ofNote(svg, H, 'TPO: no market-profile data for the visible days (saved with each daily floorsheet from the updater onward).');
  let anyOrder = false, minsUsed = ST.of.tpo;
  for (let i = i0; i <= i1; i++) { const b = bars[i], tp = b.tpo; if (!tp) continue; const xc = ts.logicalToCoordinate(i); if (xc === null) continue; if (tp.src === 'order') anyOrder = true;
    const {p: P, mins} = tpoPeriods(tp); minsUsed = mins; const NP = P.length, per = P.map((x, k) => x ? {k, lo: x[0], hi: x[1]} : null).filter(Boolean); if (!per.length) continue;
    const lo = Math.min(...per.map(x => x.lo)), hi = Math.max(...per.map(x => x.hi)), lv = b.fp && b.fp.length > 1 ? b.fp : [[lo], [hi]], bucket = ofRows({h: hi, l: lo}, lv, 12);
    const rows = []; for (let pr = Math.floor(lo / bucket + 1e-9) * bucket; pr <= hi + 1e-9; pr += bucket) rows.push({p: pr, L: per.filter(x => x.lo < pr + bucket && x.hi >= pr).map(x => x.k)});
    const cnt = rows.map(r_ => r_.L.length), mx = Math.max(...cnt), pocI = cnt.indexOf(mx), tot = cnt.reduce((a, c) => a + c, 0); const va = new Set([pocI]); let acc = mx, a_ = pocI, z_ = pocI;
    while (acc < tot * 0.7 && (a_ > 0 || z_ < rows.length - 1)) { const dn = a_ > 0 ? cnt[a_ - 1] : -1, up = z_ < rows.length - 1 ? cnt[z_ + 1] : -1; if (up >= dn) { z_++; acc += cnt[z_]; va.add(z_); } else { a_--; acc += cnt[a_]; va.add(a_); } }
    const x0 = xc - sp * 0.42, avail = sp * 0.9, lw = Math.max(2, Math.min(13, avail / Math.max(6, mx))), col = k => `hsl(${(330 - k * 300 / Math.max(1, NP - 1) + 360) % 360},72%,${46}%)`;
    rows.forEach((r_, k) => { const y0 = main.priceToCoordinate(r_.p + bucket), y1 = main.priceToCoordinate(r_.p); if (y0 === null || y1 === null) return; const hgt = Math.max(1.5, y1 - y0 - 1);
      if (k === pocI) el('rect', {x: x0 - 1, y: y0 - .5, width: r_.L.length * lw + 2, height: hgt + 1, fill: 'none', stroke: '#ff9800', 'stroke-width': 1.5}, svg);
      r_.L.forEach((pk, j) => { el('rect', {x: x0 + j * lw, y: y0, width: lw - 1, height: hgt, fill: col(pk), opacity: va.has(k) ? 1 : .55}, svg);
        if (lw >= 6 && hgt >= 7) { const t = el('text', {x: x0 + j * lw + (lw - 1) / 2, y: y0 + hgt / 2 + 3, 'text-anchor': 'middle', 'font-size': Math.min(9, hgt - 1, lw + 1), 'font-family': 'monospace', 'font-weight': 700, fill: '#fff'}, svg); t.textContent = TPO_L[pk]; } }); });
    const yo = main.priceToCoordinate(b.o); if (yo !== null) el('rect', {x: x0 - 6, y: yo - 4, width: 4, height: 8, fill: '#d500f9'}, svg);
    const yc = main.priceToCoordinate(b.c); if (yc !== null) el('path', {d: `M${x0 - 8},${yc} l5,-4 v8 z`, fill: b.c >= b.o ? UP : DN}, svg);
    const ib = per.filter(x => x.k < 60 / mins); if (ib.length) { const ya = main.priceToCoordinate(Math.max(...ib.map(x => x.hi))), yb = main.priceToCoordinate(Math.min(...ib.map(x => x.lo))); if (ya !== null && yb !== null) el('line', {x1: x0 - 10, y1: ya, x2: x0 - 10, y2: yb, stroke: css('--ink') || '#111', 'stroke-width': 2}, svg); } }
  if (!ST.of.stats) ofNote(svg, H, `TPO ${minsUsed}m: each letter = one ${minsUsed}-minute period from 11:00 (A) · orange = POC · bright = 70% value area · black bar = initial balance (first hour) · magenta = open.${anyOrder ? ' Trade times missing: periods follow the contract order.' : ''}`);
}
function hexA(h, a) { if (!h || h[0] !== '#') return h; const n = h.length === 4 ? h.slice(1).split('').map(x => x + x).join('') : h.slice(1, 7); const v = parseInt(n, 16); return `rgba(${v >> 16 & 255},${v >> 8 & 255},${v & 255},${a})`; }
const NDX = window.NIHDraw || {R: {}, GROUPS: {}, NEED: {}, ASK: {}, HINT: {}};
const NEED = Object.assign({trend: 2, ray: 2, hline: 1, vline: 1, rect: 2, channel: 3, fib: 2, measure: 2, long: 2, short: 2, text: 1, forecast: 2, bars: 3, ghost: 2, proj: 3, avwap: 1, vprofile: 2, prange: 2, drange: 2}, NDX.NEED);
const TOOL_GROUPS = NDX.GROUPS, ASK = NDX.ASK, OPT_TEXT = new Set(['pin', 'flag', 'arrowup', 'arrowdn']);
const TOOL_HINT = Object.assign({bars: 'Bars pattern: click the first and last bar to copy, then where to place it', proj: 'Projection: click A, B, then C — the A→B move is projected from C', vprofile: 'Volume profile: click the first and last bar of the range', avwap: 'Anchored VWAP: click the anchor bar', ghost: 'Ghost feed: click the start and the end of the projected path', forecast: 'Forecast: click the start bar and the target', zoom: 'Zoom: drag across the bars you want to see'}, NDX.HINT);
const grpItems = g => (TOOL_GROUPS[g] || []).flatMap(x => x[1]);
const MAG_OPTS = [['weak', '🧲', 'Weak magnet (snaps when near open/high/low/close)'], ['strong', '🧲', 'Strong magnet (always snaps)'], ['off', '⊘', 'Magnet off']];
function openFly(btn) { const f = $('#cxFly'), g = btn.dataset.g; if (!f.hidden && f.dataset.g === g) { f.hidden = true; return; }
  f.dataset.g = g;
  if (g === 'mag') f.innerHTML = `<h6>Magnet</h6>${MAG_OPTS.map(([m, ic, l]) => `<button data-m="${m}" aria-pressed="${(ST.magnet ? ST.mag : 'off') === m}"><i>${ic}</i>${l}</button>`).join('')}<hr><button data-m="ind" aria-pressed="${!!ST.snapInd}"><i>〽</i>Also snap to indicator lines</button>`;
  else f.innerHTML = TOOL_GROUPS[g].map(([h, items], i) => `${i ? '<hr>' : ''}<h6>${h}</h6>${items.map(([t, ic, l]) => `<button data-t="${t}" aria-pressed="${DR.tool === t}"><i>${ic}</i>${l}</button>`).join('')}`).join('');
  const r = btn.getBoundingClientRect(); f.hidden = false; f.style.left = (r.right + 6) + 'px'; f.style.top = Math.max(8, Math.min(r.top - 6, innerHeight - f.offsetHeight - 8)) + 'px'; }
$('#cxFly').addEventListener('click', e => { const f = $('#cxFly'), m = e.target.closest('button[data-m]');
  if (m) { const v = m.dataset.m; if (v === 'ind') ST.snapInd = !ST.snapInd; else if (v === 'off') ST.magnet = false; else { ST.magnet = true; ST.mag = v; } save(); magUi(); f.hidden = true; toast(!ST.magnet ? 'Magnet off' : `${ST.mag === 'strong' ? 'Strong' : 'Weak'} magnet${ST.snapInd ? ' · indicators too' : ''}`); return; }
  const b = e.target.closest('button[data-t]'); if (!b) return; const g = f.dataset.g, it = grpItems(g).find(x => x[0] === b.dataset.t), gb = document.querySelector(`#cxTools .cx-grp[data-g="${g}"]`);
  if (gb && it) { gb.textContent = it[1]; gb.title = it[2]; gb.dataset.t = it[0]; } f.hidden = true; setTool(b.dataset.t); if (TOOL_HINT[b.dataset.t]) toast(TOOL_HINT[b.dataset.t], 4500); });
document.addEventListener('mousedown', e => { if (!e.target.closest('#cxFly') && !e.target.closest('.cx-grp')) $('#cxFly').hidden = true; });
function magUi() { const b = $('#cxMagnet'); b.setAttribute('aria-pressed', !!ST.magnet); b.textContent = ST.magnet ? '🧲' : '⊘'; b.title = !ST.magnet ? 'Magnet off' : (ST.mag === 'strong' ? 'Strong magnet' : 'Weak magnet') + (ST.snapInd ? ' · indicators' : '');
  $('#cxStay').setAttribute('aria-pressed', !!ST.stay); $('#cxLock').setAttribute('aria-pressed', !!ST.dlock); $('#cxLock').textContent = ST.dlock ? '🔒' : '🔓'; $('#cxHide').setAttribute('aria-pressed', !!ST.dhide); $('#cxHide').textContent = ST.dhide ? '🙈' : '👁'; }
function setTool(t) { DR.tool = t; DR.draft = null; DR.zoomBox = null; if (t !== 'cursor') DR.sel = null;
  document.querySelectorAll('#cxTools button[data-t]:not(.cx-grp)').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
  document.querySelectorAll('#cxTools .cx-grp[data-g]').forEach(b => { if (b.dataset.g !== 'mag') b.setAttribute('aria-pressed', grpItems(b.dataset.g).some(x => x[0] === t)); });
  DR.svg.classList.toggle('active', t !== 'cursor'); DR.svg.classList.toggle('erase', t === 'erase'); DR.svg.classList.toggle('zoom', t === 'zoom'); queue(); }
const afterDraw = e => { if (!ST.stay && !(e && e.shiftKey)) setTool('cursor'); else { DR.draft = null; queue(); } };
$('#cxTools').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  if (b.classList.contains('cx-grp')) { if (b.dataset.t && DR.tool !== b.dataset.t) { setTool(b.dataset.t); if (TOOL_HINT[b.dataset.t]) toast(TOOL_HINT[b.dataset.t], 4500); } openFly(b); return; }
  if (b.dataset.t) { setTool(b.dataset.t); if (TOOL_HINT[b.dataset.t]) toast(TOOL_HINT[b.dataset.t], 3500); }
  else if (b.id === 'cxClear') { if (DR.list.length) { if (ST.dlock || DR.list.some(d => d.lock)) { const keep = DR.list.filter(d => d.lock || ST.dlock); if (ST.dlock) { toast('Drawings are locked; unlock them first'); return; } DR.undo = DR.list; DR.list = keep; } else { DR.undo = DR.list; DR.list = []; } DR.sel = null; dSave(); queue(); toast('Drawings removed (Ctrl+Z restores)'); } }
  else if (b.id === 'cxStay') { ST.stay = !ST.stay; save(); magUi(); toast(ST.stay ? 'Stay in drawing mode: on' : 'Stay in drawing mode: off'); }
  else if (b.id === 'cxLock') { ST.dlock = !ST.dlock; save(); magUi(); queue(); toast(ST.dlock ? 'All drawings locked' : 'Drawings unlocked'); }
  else if (b.id === 'cxHide') { ST.dhide = !ST.dhide; DR.sel = null; save(); magUi(); queue(); toast(ST.dhide ? 'Drawings hidden' : 'Drawings shown'); }
  else if (b.id === 'cxZoomOut') { const ts = chart.timeScale(), r = ts.getVisibleLogicalRange(); if (r) { const w = r.to - r.from, c = (r.from + r.to) / 2; ts.setVisibleLogicalRange({from: c - w, to: c + w}); } } });
const evXY = e => { const r = DR.svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const isLocked = d => !!(d && (d.lock || ST.dlock));
function finishDraft(e) { const d = DR.draft; if (!d) return; DR.draft = null;
  if (ASK[d.type]) { const P = d.pts[d.pts.length - 1]; askText(X(P), Y(P), ASK[d.type], '', v => { if (v === null || (!v && !OPT_TEXT.has(d.type))) { queue(); afterDraw(e); return; } d.text = v; DR.list.push(d); dSave(); afterDraw(e); queue(); }); return; }
  DR.list.push(d); dSave(); afterDraw(e); queue(); }
DR.svg.addEventListener('mousedown', e => { if (e.button !== 0) return; const [x, y] = evXY(e);
  if (DR.tool === 'cursor') { const g = e.target.closest('g[data-i]'); if (!g) return; const k = +g.dataset.i; if (!(k < DR.list.length)) return; e.preventDefault(); e.stopPropagation();
    DR.sel = k; const d = DR.list[k]; queue(); if (isLocked(d)) return; const h = e.target.dataset.h; DR.drag = {k, h: h === undefined ? null : +h, x0: x, y0: y, orig: d.pts.map(p => ({...p})), moved: false}; return; }
  e.preventDefault();
  if (DR.tool === 'erase') { const g = e.target.closest('g[data-i]'); if (g) { const i = +g.dataset.i; if (i < DR.list.length) { if (isLocked(DR.list[i])) { toast('That drawing is locked'); return; } DR.list.splice(i, 1); DR.sel = null; dSave(); queue(); } } return; }
  if (DR.tool === 'zoom') { DR.zoomBox = [x, x]; queue(); return; }
  const pt = fromXY(x, y, true); if (!pt) return;
  if (DR.tool === 'text') { askText(x, y, 'Text, then Enter', '', v => { if (v) { DR.list.push({type: 'text', pts: [pt], text: v, color: null}); dSave(); } afterDraw(e); queue(); }); return; }
  if (DR.tool === 'image') { pickImage(x, y, pt, e); return; }
  const need = NEED[DR.tool]; if (need === undefined) return;
  if (!DR.draft) { DR.draft = {type: DR.tool, pts: [pt], color: {fib: '#787b86', long: UP, short: DN, measure: '#2962ff', arrowup: UP, arrowdn: DN, note: '#f5b700'}[DR.tool] || '#2962ff'}; if (need === 1) { finishDraft(e); return; } }
  else DR.draft.pts[DR.draft.pts.length - 1] = pt;
  if (need && DR.draft.pts.length >= need) finishDraft(e); else DR.draft.pts.push({...pt});
  queue(); });
/* path / polyline: double-click (or Enter) finishes */
function finishMulti(e) { const d = DR.draft; if (!d || NEED[d.type] !== 0) return; const same = (p, q) => p && q && p.t === q.t && Math.abs(p.p - q.p) < 1e-9 && (p.d || 0) === (q.d || 0);
  d.pts.pop(); while (d.pts.length > 1 && same(d.pts[d.pts.length - 1], d.pts[d.pts.length - 2])) d.pts.pop(); if (d.pts.length < 2) { DR.draft = null; queue(); return; } finishDraft(e); }
DR.svg.addEventListener('dblclick', e => { if (DR.draft && NEED[DR.draft.type] === 0) { e.preventDefault(); finishMulti(e); return; }
  if (DR.tool !== 'cursor') return; const g = e.target.closest('g[data-i]'); if (!g) return; const k = +g.dataset.i, d = DR.list[k]; if (d && (d.type === 'text' || ASK[d.type])) editText(k); });
DR.svg.addEventListener('mousemove', e => { const [x, y] = evXY(e); if (DR.zoomBox) { DR.zoomBox[1] = x; queue(); return; } if (!DR.draft) return; const pt = fromXY(x, y, true); if (pt) { DR.draft.pts[DR.draft.pts.length - 1] = pt; queue(); } });
document.addEventListener('mousemove', e => { if (!DR.drag) return; const [x, y] = evXY(e), Dg = DR.drag, d = DR.list[Dg.k]; if (!d) return; const ts = chart.timeScale(), l0 = ts.coordinateToLogical(Dg.x0), l1 = ts.coordinateToLogical(x); if (l0 === null || l1 === null) return;
  if (Dg.h !== null) { const r = fromXY(x, y, true); if (r) d.pts[Dg.h] = r; }
  else { const dl = l1 - l0, dy = y - Dg.y0, n = bars.length; d.pts = Dg.orig.map(o => { const l = bIdx(o.t) + (o.d || 0) + dl; let i = Math.max(0, Math.min(n - 1, Math.round(l))); const yy = main.priceToCoordinate(o.p), p = yy === null ? null : main.coordinateToPrice(yy + dy); return {t: bars[i].t, d: Math.round((l - i) * 100) / 100, p: p === null ? o.p : +p.toFixed(4)}; }); }
  Dg.moved = true; queue(); });
document.addEventListener('mouseup', e => { if (DR.drag) { if (DR.drag.moved) dSave(); DR.drag = null; queue(); }
  if (DR.zoomBox) { const [a, b] = DR.zoomBox, ts = chart.timeScale(); DR.zoomBox = null; if (Math.abs(b - a) > 6) { const l0 = ts.coordinateToLogical(Math.min(a, b)), l1 = ts.coordinateToLogical(Math.max(a, b)); if (l0 !== null && l1 !== null) ts.setVisibleLogicalRange({from: l0, to: l1}); } afterDraw(e); queue(); } });
$('#cxChart').addEventListener('mousedown', () => { if (DR.sel !== null && DR.sel !== undefined) { DR.sel = null; queue(); } });
DR.svg.addEventListener('wheel', e => { /* let the chart zoom while a tool is active */ DR.svg.style.pointerEvents = 'none'; clearTimeout(DR.wt); DR.wt = setTimeout(() => DR.svg.style.pointerEvents = '', 250); }, {passive: true});
function askText(x, y, ph, init, cb) { const multi = /note|table/i.test(ph), inp = document.createElement('input'); inp.className = 'cx-textin'; inp.placeholder = ph; inp.value = init || ''; if (multi) inp.style.minWidth = '260px';
  const r = DR.svg.getBoundingClientRect(), w = $('.cx-chartwrap').getBoundingClientRect(); Object.assign(inp.style, {left: Math.min(r.left - w.left + x, w.width - 280) + 'px', top: (r.top - w.top + y - 12) + 'px'}); $('.cx-chartwrap').appendChild(inp); setTimeout(() => inp.focus(), 0);
  let done = false; const end = ok => { if (done) return; done = true; const v = inp.value.trim(); inp.remove(); cb(ok ? v : null); };
  inp.onkeydown = e => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); e.stopPropagation(); }; inp.onblur = () => end(true); inp.onmousedown = e => e.stopPropagation(); }
function editText(k) { const d = DR.list[k]; if (!d || isLocked(d)) return; const p = d.pts[d.pts.length - 1]; askText(X(p), Y(p), ASK[d.type] || 'Text', d.text || '', v => { if (v !== null) { d.text = v; dSave(); } queue(); }); }
function pickImage(x, y, pt, e) { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('data-lib', 'own');
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const img = new Image(); img.onload = () => {
      const sc = Math.min(1, 640 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const src = cv.toDataURL(/png|gif|webp/.test(f.type) ? 'image/png' : 'image/jpeg', 0.85), w = Math.min(240, cv.width), h = w * cv.height / cv.width, p2 = fromXY(x + w, y + h, false); if (!p2) return;
      if (src.length > 1.5e6) { toast('Image too large to keep; use a smaller one'); return; } DR.list.push({type: 'image', pts: [pt, p2], src}); dSave(); afterDraw(e); queue(); toast('Image added; drag the corner handle to resize'); }; img.src = rd.result; }; rd.readAsDataURL(f); };
  inp.click(); }
/* floating property bar for the selected drawing */
const SWATCH = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#787b86', '#111111', '#f5b700'];
function propBar() { let pb = $('#cxProp'); const d = DR.sel !== null && DR.sel !== undefined ? DR.list[DR.sel] : null;
  if (!d || DR.tool !== 'cursor' || ST.dhide) { if (pb) pb.hidden = true; return; }
  if (!pb) { pb = document.createElement('div'); pb.id = 'cxProp'; pb.className = 'cx-prop'; $('.cx-chartwrap').appendChild(pb); pb.addEventListener('mousedown', e => e.stopPropagation()); pb.addEventListener('click', propClick); }
  const key = DR.sel + '|' + d.type + '|' + (d.color || '') + '|' + (d.w || '') + '|' + (d.dash || '') + '|' + !!d.lock + '|' + ST.dlock;
  if (pb.dataset.k !== key) { pb.dataset.k = key; const hasText = d.type === 'text' || ASK[d.type];
    pb.innerHTML = `<span class="cx-pname">${esc((grpItems('lines').concat(...Object.keys(TOOL_GROUPS).map(grpItems)).find(x => x[0] === d.type) || [0, 0, d.type])[2])}</span>
      ${SWATCH.map(c => `<button class="sw${(d.color || '#2962ff') === c ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}
      <select data-a="w" title="Line width">${[1, 1.6, 2.5, 4].map(w => `<option value="${w}"${(d.w || 1.6) === w ? ' selected' : ''}>${w === 1.6 ? 2 : w === 2.5 ? 3 : w}px</option>`).join('')}</select>
      <select data-a="dash" title="Line style"><option value="">━ Solid</option><option value="6 4"${d.dash === '6 4' ? ' selected' : ''}>╍ Dashed</option><option value="2 3"${d.dash === '2 3' ? ' selected' : ''}>┅ Dotted</option></select>
      ${hasText ? '<button data-a="text" title="Edit text">✎</button>' : ''}${d.type === 'text' ? '<button data-a="big" title="Bigger text">A+</button><button data-a="small" title="Smaller text">A−</button>' : ''}
      <button data-a="lock" title="${d.lock ? 'Unlock' : 'Lock'} this drawing">${d.lock ? '🔒' : '🔓'}</button><button data-a="clone" title="Clone">⧉</button><button data-a="del" title="Delete (Del)">🗑</button>`;
    pb.querySelectorAll('select').forEach(s => s.onchange = () => { if (isLocked(d)) return; if (s.dataset.a === 'w') d.w = +s.value; else d.dash = s.value || undefined; dSave(); queue(); }); }
  const P = d.pts.map(p => [X(p), Y(p)]).filter(p => p[0] !== null && p[1] !== null); if (!P.length || !DR.box) { pb.hidden = true; return; }
  const x = Math.min(...P.map(p => p[0])), y = Math.min(...P.map(p => p[1])); pb.hidden = false; const wrap = $('.cx-chartwrap').getBoundingClientRect(), bx = DR.box.left, by = DR.box.top;
  pb.style.left = Math.max(4, Math.min(bx + x, wrap.width - pb.offsetWidth - 8)) + 'px'; pb.style.top = Math.max(4, by + y - pb.offsetHeight - 14) + 'px'; }
function propClick(e) { const b = e.target.closest('button'); if (!b) return; const k = DR.sel, d = DR.list[k]; if (!d) return; const a = b.dataset.a;
  if (a === 'lock') { d.lock = !d.lock; dSave(); queue(); return; }
  if (isLocked(d) && a !== 'clone') { toast('Unlock the drawing first'); return; }
  if (b.dataset.c) d.color = b.dataset.c;
  else if (a === 'text') { editText(k); return; } else if (a === 'big') d.fs = Math.min(40, (d.fs || 12) + 2); else if (a === 'small') d.fs = Math.max(8, (d.fs || 12) - 2);
  else if (a === 'clone') { const c = JSON.parse(JSON.stringify(d)); c.lock = false; const ts = chart.timeScale(), sp = 12 / Math.max(1, ts.options().barSpacing); c.pts = c.pts.map(p => ({...p, d: Math.round(((p.d || 0) + sp) * 100) / 100})); DR.list.push(c); DR.sel = DR.list.length - 1; }
  else if (a === 'del') { DR.list.splice(k, 1); DR.sel = null; }
  dSave(); queue(); }
$('#cxUndo').onclick = undo;
function undo() { DR.sel = null; if (DR.draft) DR.draft = null; else if (DR.undo) { DR.list = DR.undo; DR.undo = null; } else DR.list.pop(); dSave(); queue(); }
['mousemove', 'mouseup', 'wheel', 'touchmove'].forEach(ev => $('#cxChart').addEventListener(ev, queue, {passive: true}));
new ResizeObserver(() => { layoutLegends(); queue(); }).observe($('#cxChart'));

/* ------------------------------ side panels ------------------------------ */
function side() { document.querySelectorAll('.cx-tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.p === ST.side)); ['info', 'tech', 'watch'].forEach(p => $('#sp-' + p).hidden = p !== ST.side); ({info: sideInfo, tech: sideTech, watch: sideWatch})[ST.side](); }
document.querySelector('.cx-tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.side = b.dataset.p; save(); side(); };
function perf(a, days) { const n = a.length; if (n < 2) return null; const L = a[n - 1], d = new Date(new Date(L.t + 'T00:00:00Z') - days * 864e5).toISOString().slice(0, 10); const b = a.find(x => x.t >= d); return b && b !== L ? (L.c / b.c - 1) * 100 : null; }
function sideInfo() { const a = D.bars.get(SYM) || [], n = a.length, L = a[n - 1]; if (!L) { $('#sp-info').innerHTML = '<p class="cx-dim">No data.</p>'; return; }
  const P = n > 1 ? a[n - 2] : null, pc = isN(L.pc) && L.pc > 0 ? L.pc : P?.c, ch = pc ? L.c - pc : null, y1 = a.filter(x => x.t >= new Date(new Date(L.t) - 365 * 864e5).toISOString().slice(0, 10));
  const hi = isN(L.hi52) && L.hi52 > 0 ? L.hi52 : Math.max(...y1.map(x => x.h)), lo = isN(L.lo52) && L.lo52 > 0 ? L.lo52 : Math.min(...y1.map(x => x.l)), pos = hi > lo ? (L.c - lo) / (hi - lo) * 100 : 50;
  const rsi = TAI.rsi(a.map(x => x.c), 14), atr = TAI.atr(a, 14), v20 = a.slice(-20).filter(x => isN(x.v)), av = v20.length ? v20.reduce((s, x) => s + x.v, 0) / v20.length : null;
  const ytdS = a.find(x => x.t >= L.t.slice(0, 4) + '-01-01'), ytd = ytdS && ytdS !== L ? (L.c / ytdS.c - 1) * 100 : null;
  const pf = [['1W', perf(a, 7)], ['1M', perf(a, 30)], ['3M', perf(a, 91)], ['6M', perf(a, 182)], ['YTD', ytd], ['1Y', perf(a, 365)]];
  $('#sp-info').innerHTML = `<div class="cx-dim">${INDEX_RE.test(SYM) ? 'Index' : 'Listed security'} · NEPSE · last session ${L.t}</div><div style="font-size:18px;font-weight:700;margin:2px 0">${esc(SYM)}</div>
    <div class="cx-big">${fmtP(L.c)} <span style="font-size:15px" class="${ch >= 0 ? 'buy' : 'sell'}">${isN(ch) ? `${ch >= 0 ? '+' : ''}${fmtP(ch)} (${(ch / pc * 100).toFixed(2)}%)` : ''}</span></div>
    <h3>Session</h3><div class="cx-kv"><span>Open</span><span>${fmtP(L.o)}</span><span>High</span><span>${fmtP(L.h)}</span><span>Low</span><span>${fmtP(L.l)}</span><span>Previous close</span><span>${fmtP(pc)}</span>${isN(L.vw) ? `<span>VWAP</span><span>${fmtP(L.vw)}</span>` : ''}<span>Volume</span><span>${fmtN(L.v, 0)}</span>${isN(L.to) ? `<span>Turnover (Rs)</span><span>${fmtN(L.to, 0)}</span>` : ''}${isN(L.tr) ? `<span>Transactions</span><span>${fmtN(L.tr, 0)}</span>` : ''}</div>
    <h3>52-week range</h3><div class="cx-bar52"><i style="left:${Math.max(0, Math.min(100, pos))}%"></i></div><div class="cx-kv"><span>Low ${fmtP(lo)}</span><span>High ${fmtP(hi)}</span></div>
    <h3>Performance</h3><div class="cx-kv">${pf.map(([k, v]) => `<span>${k}</span><span class="${v >= 0 ? 'buy' : 'sell'}">${isN(v) ? (v >= 0 ? '+' : '') + v.toFixed(2) + '%' : '–'}</span>`).join('')}</div>
    <h3>Key statistics</h3><div class="cx-kv"><span>RSI (14)</span><span>${fmtN(rsi[n - 1], 1)}</span><span>ATR (14)</span><span>${fmtP(atr[n - 1])}</span><span>Avg volume (20)</span><span>${fmtN(av, 0)}</span><span>History</span><span>${n} sessions</span><span>From</span><span>${a[0].t}</span></div>
    <p class="cx-dim" style="margin-top:14px">Computed from the price data published in the admin dashboard. Not investment advice.</p>`; }
function gauge(score, label, size = 200) { const ang = Math.PI * (1 - (score + 1) / 2), cx = size / 2, cy = size / 2, r = size / 2 - 14, col = score > 0.1 ? UP : score < -0.1 ? DN : '#787b86';
  const arc = (a0, a1, c) => { const p = a => [cx + r * Math.cos(a), cy - r * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}" stroke="${c}" stroke-width="9" fill="none"/>`; };
  const seg = [[DN, Math.PI, Math.PI * .8], ['#f7a1a8', Math.PI * .79, Math.PI * .56], ['#b2b5be', Math.PI * .55, Math.PI * .45], ['#8fd1c4', Math.PI * .44, Math.PI * .21], [UP, Math.PI * .2, 0]];
  return `<div class="cx-gauge"><svg width="${size}" height="${size / 2 + 12}" viewBox="0 0 ${size} ${size / 2 + 12}">${seg.map(([c, a, b]) => arc(a, b, c)).join('')}<line x1="${cx}" y1="${cy}" x2="${cx + (r - 18) * Math.cos(ang)}" y2="${cy - (r - 18) * Math.sin(ang)}" stroke="${css('--ink') || '#111'}" stroke-width="2.5"/><circle cx="${cx}" cy="${cy}" r="5" fill="${css('--ink') || '#111'}"/></svg><div class="lbl" style="color:${col}">${label}</div></div>`; }
function sideTech() { const R = TAI.rating(bars); if (!R) { $('#sp-tech').innerHTML = `<p class="cx-dim">At least 60 ${({D: 'daily', W: 'weekly', M: 'monthly'})[ST.tf]} bars are needed for the rating.</p>`; return; }
  const cnt = it => ({b: it.filter(x => x.v > 0).length, n: it.filter(x => x.v === 0).length, s: it.filter(x => x.v < 0).length}), all = R.ma.items.concat(R.osc.items), c = cnt(all), cm = cnt(R.ma.items), co = cnt(R.osc.items);
  const tbl = it => `<table class="cx-sig">${it.map(x => `<tr><td>${esc(x.name)}</td><td>${val(x.val)}</td><td class="${x.v > 0 ? 'buy' : x.v < 0 ? 'sell' : 'neu'}">${x.v > 0 ? 'Buy' : x.v < 0 ? 'Sell' : 'Neutral'}</td></tr>`).join('')}</table>`;
  const cn = k => `<div class="cx-cnt"><div>Sell<b class="sell">${k.s}</b></div><div>Neutral<b>${k.n}</b></div><div>Buy<b class="buy">${k.b}</b></div></div>`;
  $('#sp-tech').innerHTML = `<div class="cx-dim">${esc(SYM)} · ${({D: 'daily', W: 'weekly', M: 'monthly'})[ST.tf]} bars · as of ${bars[bars.length - 1].t}</div><h3>Summary</h3>${gauge(R.summary.score, R.summary.label, 230)}${cn(c)}
    <h3>Oscillators</h3>${gauge(R.osc.score, R.osc.label, 170)}${cn(co)}${tbl(R.osc.items)}<h3>Moving averages</h3>${gauge(R.ma.score, R.ma.label, 170)}${cn(cm)}${tbl(R.ma.items)}
    <p class="cx-dim" style="margin-top:12px">Same rules as TradingView's Technicals: each moving average votes Buy when price is above it; oscillators vote from overbought/oversold and direction. The summary averages both groups. A screening aid, not advice.</p>`; }
const WL = {q: '', sort: 'to', dir: -1, f: 'all'};
function sideWatch() { const p = $('#sp-watch'); if (!p.querySelector('.cx-wl')) { p.innerHTML = `<div class="cx-wl"><input type="search" id="wlQ" placeholder="Filter symbols"><div class="cx-seg" id="wlF" style="margin-top:6px"><button data-v="all">All</button><button data-v="stk">Stocks</button><button data-v="idx">Indices</button><button data-v="up">Gainers</button><button data-v="dn">Losers</button></div><div id="wlT"></div></div>`;
    p.querySelector('#wlQ').oninput = e => { WL.q = e.target.value.toUpperCase(); wl(); }; p.querySelector('#wlF').onclick = e => { const b = e.target.closest('button'); if (b) { WL.f = b.dataset.v; wl(); } }; }
  wl(); }
function wl() { segPress('#wlF', WL.f); let r = D.snap.filter(x => (!WL.q || x.s.includes(WL.q)) && x.t === D.last || x.idx && (!WL.q || x.s.includes(WL.q)));
  r = r.filter(x => WL.f === 'all' || (WL.f === 'idx' ? x.idx : WL.f === 'stk' ? !x.idx : WL.f === 'up' ? x.ch > 0 && !x.idx : x.ch < 0 && !x.idx));
  const k = WL.sort; r.sort((a, b) => k === 's' ? WL.dir * a.s.localeCompare(b.s) : WL.dir * ((a[k] ?? -1e18) - (b[k] ?? -1e18)));
  const th = (k_, l) => `<th data-k="${k_}">${l}${WL.sort === k_ ? (WL.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('#wlT').innerHTML = `<table><thead><tr>${th('s', 'Symbol')}${th('c', 'Last')}${th('ch', 'Chg%')}${th('to', 'Turnover')}</tr></thead><tbody>${r.slice(0, 600).map(x => `<tr data-s="${esc(x.s)}" class="${x.s === SYM ? 'cur' : ''}"><td>${esc(x.s)}</td><td>${fmtP(x.c)}</td><td class="${x.ch >= 0 ? 'buy' : 'sell'}">${isN(x.ch) ? x.ch.toFixed(2) : '–'}</td><td>${fmtV(x.to)}</td></tr>`).join('')}</tbody></table><p class="cx-dim">${r.length} symbols · session ${D.last}</p>`;
  $('#wlT').querySelectorAll('th').forEach(t => t.onclick = () => { if (WL.sort === t.dataset.k) WL.dir *= -1; else { WL.sort = t.dataset.k; WL.dir = t.dataset.k === 's' ? 1 : -1; } wl(); });
  $('#wlT').querySelectorAll('tr[data-s]').forEach(t => t.onclick = () => setSym(t.dataset.s)); }

/* ------------------------------ toolbar ------------------------------ */
function segPress(sel, v) { document.querySelectorAll(sel + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); }
function setSym(s, fresh = true) { if (!s) return; SYM = s; $('#cxSymTxt').textContent = s; document.title = `${s} · Chart · Nepal Information Hub`; if (decodeURIComponent(location.hash.slice(1)) !== s) history.replaceState(null, '', '#' + encodeURIComponent(s));
  LS.set('nih-chart-sym', s); DR.list = LS.get(dKey(), []); DR.draft = null; DR.undo = null; DR.sel = null; build(!fresh); side(); }
$('#cxSym').onclick = () => symDlg('Symbol search', '', setSym);
$('#cxTf').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.tf = b.dataset.v; save(); segPress('#cxTf', ST.tf); build(false); side(); };
$('#cxType').onchange = e => { ST.type = e.target.value; save(); build(); };
function ofUi() { const on = isOF(); $('#cxOfOpts').hidden = !on; document.querySelectorAll('#cxOfTabs button').forEach(b => b.setAttribute('aria-pressed', ST.type === b.dataset.v || (b.dataset.v === 'footprint' && ST.type === 'orderflow')));
  $('#cxFpMode').hidden = ST.type === 'tpo'; $('#cxTpoP').hidden = ST.type !== 'tpo'; $('#cxFpMode').value = ST.type === 'orderflow' ? 'delta' : ST.of.mode; $('#cxTpoP').value = String(ST.of.tpo);
  document.querySelectorAll('#cxOfMenu [data-o]').forEach(c => { c.checked = !!ST.of[c.dataset.o]; }); $('#cxFloor').href = 'index.html#stk-broker'; $('#cxType').value = ST.type; }
$('#cxOfTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ST.type = b.dataset.v; if (ST.tf !== 'D') { ST.tf = 'D'; segPress('#cxTf', 'D'); } FP.zoomed = false; save(); ofUi(); build(); });
$('#cxFpMode').onchange = e => { ST.of.mode = e.target.value; if (ST.type === 'orderflow') ST.type = 'footprint'; save(); ofUi(); build(); };
$('#cxTpoP').onchange = e => { ST.of.tpo = +e.target.value; save(); queue(); };
$('#cxOfDisp').onclick = e => { e.stopPropagation(); $('#cxOfMenu').hidden = !$('#cxOfMenu').hidden; };
document.addEventListener('click', e => { if (!e.target.closest('.cx-dd')) $('#cxOfMenu').hidden = true; });
$('#cxOfMenu').addEventListener('change', e => { const c = e.target.closest('[data-o]'); if (!c) return; ST.of[c.dataset.o] = c.checked; save(); build(); });
$('#cxCandles').onclick = () => { ST.type = 'candle'; save(); ofUi(); build(); };
$('#cxType').addEventListener('change', ofUi);
$('#cxInd').onclick = indDlg; $('#cxTpl').onclick = tplDlg;
$('#cxCmp').onclick = () => symDlg('Compare with…', '', s => { if (s !== SYM && !ST.cmp.includes(s)) { ST.cmp.push(s); save(); build(); toast('Percent scale on while comparing'); } });
$('#cxRange').onclick = e => { const b = e.target.closest('button'); if (b) applyRange(b.dataset.v); };
$('#cxScale').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.scale = ST.scale === b.dataset.v ? 'auto' : b.dataset.v; save(); segPress('#cxScale', ST.scale); scaleMode(); queue(); };
$('#cxTheme').onclick = () => { const de = document.documentElement, dark = de.getAttribute('data-theme') === 'dark' || (!de.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches); const m = dark ? 'light' : 'dark'; de.setAttribute('data-theme', m); try { localStorage.setItem('nmm-theme', m); } catch (e) {} chart.applyOptions(themeOpts()); queue(); side(); };
$('#cxFull').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
$('#cxShot').onclick = async () => { const cv = chart.takeScreenshot(true), sc = cv.width / $('#cxChart').clientWidth, out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height + 34 * sc; const g = out.getContext('2d');
  g.fillStyle = css('--panel') || '#fff'; g.fillRect(0, 0, out.width, out.height); g.drawImage(cv, 0, 34 * sc); g.fillStyle = css('--ink') || '#111'; g.font = `${600} ${15 * sc}px sans-serif`; const b = bars[bars.length - 1]; g.fillText(`${SYM} · ${({D: 'Daily', W: 'Weekly', M: 'Monthly'})[ST.tf]} · ${b ? b.t + ' close ' + fmtP(b.c) : ''} · Nepal Information Hub`, 10 * sc, 22 * sc);
  try { const s = new XMLSerializer().serializeToString(DR.svg).replace('<svg', `<svg xmlns="${NS}"`), img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); }); g.drawImage(img, DR.box.left * sc, (DR.box.top + 34) * sc, DR.box.width * sc, DR.box.height * sc); } catch (e) {}
  const a = document.createElement('a'); a.download = `${SYM}_${ST.tf}_${b ? b.t : ''}.png`; a.href = out.toDataURL('image/png'); a.click(); toast('Snapshot saved'); };
document.addEventListener('keydown', e => { const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') { if (!$('#cxModal').hidden) closeDlg(); else { DR.sel = null; setTool('cursor'); } return; }
  if (typing || !$('#cxModal').hidden) return;
  if (e.key === 'Enter' && DR.draft && NEED[DR.draft.type] === 0) { e.preventDefault(); DR.draft.pts.push({...DR.draft.pts[DR.draft.pts.length - 1]}); finishMulti(e); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && DR.sel !== null && DR.sel !== undefined && DR.list[DR.sel]) { e.preventDefault(); if (isLocked(DR.list[DR.sel])) { toast('That drawing is locked'); return; } DR.undo = DR.list.slice(); DR.list.splice(DR.sel, 1); DR.sel = null; dSave(); queue(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.key === '/') { e.preventDefault(); indDlg(); return; }
  if (e.altKey && e.key.toLowerCase() === 't') { setTool('trend'); return; } if (e.altKey && e.key.toLowerCase() === 'h') { setTool('hline'); return; } if (e.altKey && e.key.toLowerCase() === 'f') { setTool('fib'); return; }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/i.test(e.key)) { e.preventDefault(); symDlg('Symbol search', e.key.toUpperCase(), setSym); } });
window.addEventListener('hashchange', () => { const h = decodeURIComponent(location.hash.slice(1)).toUpperCase(); if (h && h !== SYM && D.bars.has(h)) setSym(h); });

/* ------------------------------ boot + live refresh ------------------------------ */
(async () => {
  await loadData(); segPress('#cxTf', ST.tf); segPress('#cxScale', ST.scale); $('#cxType').value = ST.type; ofUi(); magUi();
  if (!D.syms.length) { $('#cxEmpty').hidden = false; $('#cxEmpty').innerHTML = '<div><h2>No market data yet</h2><p>Publish price data from the admin dashboard (Data › Stock market data), then reload this tab.</p></div>'; return; }
  const h = decodeURIComponent(location.hash.slice(1)).toUpperCase(), s = D.bars.has(h) ? h : D.bars.has(LS.get('nih-chart-sym', '')) ? LS.get('nih-chart-sym', '') : D.syms[0];
  setSym(s); if (h && !D.bars.has(h)) toast(`${h} not found in the published data; showing ${s}`, 4000);
  if (D.mode === 'server') setInterval(async () => { try { const [a, b] = await Promise.all([fetch('api/db/version', {cache: 'no-store'}).then(r => r.json()), fetch('api/market/version', {cache: 'no-store'}).then(r => r.json())]);
    if (`${a.version}|${b.version}` !== D.ver) { await loadData(); build(true); side(); toast('New data published; chart updated'); } } catch (e) {} }, 60000);
})();
window.NIHChart = {get chart() { return chart; }, get sym() { return SYM; }, setSym, ST, D, DR, build, dlg, closeDlg, save, toast};
})();
