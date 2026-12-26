/* Nepal Information Hub — "My scripts": user-written Python indicators for the technical chart.
   Python runs in the visitor's own browser (Pyodide / WebAssembly, in a Web Worker), never on the server.
   Scripts are saved in this browser only (localStorage). Each script becomes an indicator in the Indicators list. */
(function () {
'use strict';
const PYO = 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/';
const KEY = 'nih-chart-py', CAT = 'My scripts (Python)', TIMEOUT = 25000;
const LSg = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const LSs = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const toast = (m, ms) => (window.NIHChart && NIHChart.toast) ? NIHChart.toast(m, ms) : console.log(m);

/* ---------------- python side: helpers available to every script ---------------- */
const PRELUDE = String.raw`
import numpy as np, math, json, sys
from numpy.lib.stride_tricks import sliding_window_view as _sw
np.seterr(all='ignore')
def _a(x):
    a = np.asarray(x, dtype=float)
    return np.full(len(close), float(a)) if a.ndim == 0 else a.ravel()
def _pad(v, n):
    return np.concatenate([np.full(n - len(v), np.nan), v]) if len(v) < n else v
def sma(x, n):
    x = _a(x); n = int(n)
    return _pad(_sw(x, n).mean(axis=1), len(x)) if 0 < n <= len(x) else np.full(len(x), np.nan)
def ema(x, n):
    x = _a(x); out = np.full(len(x), np.nan); k = 2.0 / (int(n) + 1); prev = np.nan
    for i, v in enumerate(x):
        if np.isnan(v): out[i] = prev; continue
        prev = v if np.isnan(prev) else prev + k * (v - prev); out[i] = prev
    return out
def rma(x, n):
    x = _a(x); out = np.full(len(x), np.nan); n = int(n); prev = np.nan
    for i in range(len(x)):
        if i < n - 1: continue
        prev = np.nanmean(x[i - n + 1:i + 1]) if np.isnan(prev) else (prev * (n - 1) + x[i]) / n; out[i] = prev
    return out
def wma(x, n):
    x = _a(x); n = int(n); w = np.arange(1, n + 1, dtype=float)
    return _pad(_sw(x, n) @ w / w.sum(), len(x)) if 0 < n <= len(x) else np.full(len(x), np.nan)
def stdev(x, n):
    x = _a(x); n = int(n)
    return _pad(_sw(x, n).std(axis=1), len(x)) if 0 < n <= len(x) else np.full(len(x), np.nan)
def highest(x, n):
    x = _a(x); n = int(n)
    return _pad(_sw(x, n).max(axis=1), len(x)) if 0 < n <= len(x) else np.full(len(x), np.nan)
def lowest(x, n):
    x = _a(x); n = int(n)
    return _pad(_sw(x, n).min(axis=1), len(x)) if 0 < n <= len(x) else np.full(len(x), np.nan)
def shift(x, n=1):
    x = _a(x); n = int(n); out = np.full(len(x), np.nan)
    if n >= 0: out[n:] = x[:len(x) - n] if n else x
    else: out[:n] = x[-n:]
    return out
def change(x, n=1): return _a(x) - shift(x, n)
def roc(x, n=1): return (_a(x) / shift(x, n) - 1) * 100
def rsi(x, n=14):
    d = np.diff(_a(x), prepend=np.nan); up = rma(np.where(d > 0, d, 0.0), n); dn = rma(np.where(d < 0, -d, 0.0), n)
    return 100 - 100 / (1 + up / dn)
def tr():
    pc = shift(close, 1); return np.nanmax(np.vstack([high - low, np.abs(high - pc), np.abs(low - pc)]), axis=0)
def atr(n=14): return rma(tr(), n)
def crossover(a, b): a, b = _a(a), _a(b); return (a > b) & (shift(a) <= shift(b))
def crossunder(a, b): a, b = _a(a), _a(b); return (a < b) & (shift(a) >= shift(b))
def dataframe():
    import pandas as pd
    return pd.DataFrame({'open': open, 'high': high, 'low': low, 'close': close, 'volume': volume}, index=pd.to_datetime(time))
_out = {'plots': [], 'levels': [], 'markers': []}
_STY = {'line': 'line', 'hist': 'hist', 'histogram': 'hist', 'columns': 'hist', 'dots': 'dots', 'circles': 'dots', 'step': 'step', 'stepline': 'step'}
def indicator(name=None, overlay=True, **kw): pass
def param(name, default=0): return float(_q.get(name, default))
def plot(series, title=None, color=None, style='line'):
    a = _a(series) if not hasattr(series, 'to_numpy') else np.asarray(series.to_numpy(), dtype=float)
    if len(a) != len(close): raise ValueError(f"plot('{title}'): {len(a)} values but the chart has {len(close)} bars")
    _out['plots'].append({'name': str(title or f'Plot {len(_out["plots"]) + 1}'), 'data': [None if not math.isfinite(v) else float(v) for v in a.tolist()], 'color': color, 'type': _STY.get(str(style).lower(), 'line')})
def hline(value, title=None, color=None): _out['levels'].append(float(value))
def signal(cond, side='buy', text=''):
    c = np.asarray(cond.to_numpy() if hasattr(cond, 'to_numpy') else cond, dtype=bool).ravel()
    for i in np.nonzero(c)[0][-400:]: _out['markers'].append({'i': int(i), 'up': str(side).lower() in ('buy', 'long', 'up', 'bull'), 'text': str(text)})
`;
const WORKER = `
let py = null, ready = null;
async function init() { importScripts('${PYO}pyodide.js'); py = await loadPyodide({indexURL: '${PYO}'}); await py.loadPackage('numpy'); }
onmessage = async e => { const m = e.data, logs = [];
  try { if (!ready) ready = init(); await ready; py.setStdout({batched: s => logs.push(s)}); py.setStderr({batched: s => logs.push(s)});
    if (/\\b(import|from)\\s+pandas/.test(m.code) || /dataframe\\(/.test(m.code)) await py.loadPackage('pandas');
    if (/\\b(import|from)\\s+scipy/.test(m.code)) await py.loadPackage('scipy');
    const g = py.globals; ['open', 'high', 'low', 'close', 'volume'].forEach(k => g.set(k, py.toPy(m.data[k])));
    g.set('time', py.toPy(m.data.time)); g.set('_q', py.toPy(m.q));
    py.runPython(m.prelude + "\\nopen = np.asarray(open, dtype=float); high = np.asarray(high, dtype=float); low = np.asarray(low, dtype=float); close = np.asarray(close, dtype=float); volume = np.asarray(volume, dtype=float); time = list(time); _q = dict(_q)");
    const t0 = performance.now(); await py.runPythonAsync(m.code);
    const out = JSON.parse(py.runPython('json.dumps(_out)')); postMessage({id: m.id, out, logs, ms: Math.round(performance.now() - t0)}); }
  catch (err) { postMessage({id: m.id, error: String(err && err.message || err).split('\\n').filter(Boolean).slice(-6).join('\\n'), logs}); } };`;

let W = null, seq = 0; const WAIT = new Map();
function worker() { if (W) return W; W = new Worker(URL.createObjectURL(new Blob([WORKER], {type: 'text/javascript'})));
  W.onmessage = e => { const r = WAIT.get(e.data.id); if (r) { WAIT.delete(e.data.id); clearTimeout(r.t); r.res(e.data); } };
  W.onerror = e => { WAIT.forEach(r => r.res({error: 'Python could not start: ' + (e.message || 'network blocked?')})); WAIT.clear(); W = null; }; return W; }
let firstRun = true;
function runPy(code, bars, q) { return new Promise(res => { const id = ++seq, w = worker();
    if (firstRun) { firstRun = false; log('Loading Python in your browser (about 10 MB, first time only)…'); }
    const t = setTimeout(() => { WAIT.delete(id); try { W.terminate(); } catch (e) {} W = null; firstRun = true; res({error: `Stopped after ${TIMEOUT / 1000} s (endless loop?)`}); }, TIMEOUT + (W && W.__ok ? 0 : 60000));
    WAIT.set(id, {res: x => { if (W) W.__ok = true; res(x); }, t});
    w.postMessage({id, code, q, prelude: PRELUDE, data: {open: bars.map(b => b.o), high: bars.map(b => b.h), low: bars.map(b => b.l), close: bars.map(b => b.c), volume: bars.map(b => b.v ?? NaN), time: bars.map(b => b.t)}}); }); }

/* ---------------- scripts → indicators ---------------- */
let SCRIPTS = LSg(KEY, []); const CACHE = new Map(), PENDING = new Set(); let chain = Promise.resolve(), rebuildT = 0;
function meta(code) { const params = [], seen = new Set(); let m; const rx = /param\(\s*["']([^"']+)["']\s*(?:,\s*([-+]?\d*\.?\d+))?/g;
  while ((m = rx.exec(code))) if (!seen.has(m[1])) { seen.add(m[1]); params.push({k: 'p' + params.length, label: m[1], v: m[2] !== undefined ? +m[2] : 0}); }
  const ov = /indicator\([^)]*overlay\s*=\s*(True|False)/.exec(code); return {params, overlay: ov ? ov[1] === 'True' : true}; }
function study(sc) { const md = meta(sc.code);
  return {id: 'PY_' + sc.id, name: sc.name || 'My script', cat: CAT, overlay: md.overlay, params: md.params, py: true,
    calc(bars, q) { if (!bars.length) return []; const L = bars[bars.length - 1], qn = Object.fromEntries(md.params.map(p => [p.label, q[p.k] ?? p.v]));
      const key = `${sc.id}|${hash(sc.code)}|${bars.length}|${bars[0].t}|${L.t}|${L.c}|${JSON.stringify(qn)}`, c = CACHE.get(key);
      if (c) { if (c.error) return []; this.levels = c.out.levels.length ? c.out.levels : undefined; return c.out.plots.concat(c.out.markers.length ? [{markers: c.out.markers.filter(x => x.i < bars.length)}] : []); }
      if (!PENDING.has(key)) { PENDING.add(key); const snap = bars.map(b => ({t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v}));
        chain = chain.then(() => runPy(sc.code, snap, qn)).then(r => { PENDING.delete(key); CACHE.set(key, r); if (CACHE.size > 60) CACHE.delete(CACHE.keys().next().value);
          report(sc, r, snap.length); if (!r.error) { clearTimeout(rebuildT); rebuildT = setTimeout(() => window.NIHChart && NIHChart.build(true), 30); } }); }
      return []; }}; }
function register() { const S = TAI.studies; for (let i = S.length - 1; i >= 0; i--) if (S[i].py) S.splice(i, 1); SCRIPTS.forEach(sc => S.push(study(sc))); }
function saveAll() { if (!LSs(KEY, SCRIPTS)) toast('Could not save: browser storage is full'); register(); }
function report(sc, r, n) { if (r.error) { if (!ED.open || ED.cur !== sc.id) toast(`${sc.name}: ${r.error.split('\n').pop()}`, 6000); }
  if (ED.open && ED.cur === sc.id) { (r.logs || []).forEach(l => log(l)); log(r.error ? '✖ ' + r.error : `✔ Done in ${r.ms} ms on ${n} bars · ${r.out.plots.length} plot(s), ${r.out.markers.length} signal(s), ${r.out.levels.length} level(s)`, r.error ? 'err' : 'ok'); } }

/* ---------------- examples ---------------- */
const EX = [
  ['RSI with buy/sell signals', `indicator("RSI signals", overlay=False)
n = param("Length", 14)
r = rsi(close, n)
plot(r, "RSI", color="#7e57c2")
hline(70); hline(30)
signal(crossover(r, 30), "buy", "RSI↑")
signal(crossunder(r, 70), "sell", "RSI↓")`],
  ['EMA crossover', `indicator("EMA cross", overlay=True)
fast = ema(close, param("Fast", 9))
slow = ema(close, param("Slow", 21))
plot(fast, "EMA fast", color="#2962ff")
plot(slow, "EMA slow", color="#ff9800")
signal(crossover(fast, slow), "buy", "Buy")
signal(crossunder(fast, slow), "sell", "Sell")`],
  ['Z-score of price', `indicator("Z-score", overlay=False)
n = param("Window", 50)
z = (close - sma(close, n)) / stdev(close, n)
plot(z, "Z-score", color="#089981", style="hist")
hline(2); hline(-2); hline(0)`],
  ['Volume spike', `indicator("Volume spike", overlay=True)
k = param("Times average", 2.5)
avg = sma(volume, 20)
spike = volume > k * avg
signal(spike & (close > open), "buy", "Vol")
signal(spike & (close < open), "sell", "Vol")
print("Spikes found:", int(np.nansum(spike)))`],
  ['ATR bands (Keltner style)', `indicator("ATR bands", overlay=True)
mid = ema(close, param("EMA", 20))
a = atr(param("ATR length", 14)) * param("Multiplier", 2)
plot(mid, "Mid", color="#787b86")
plot(mid + a, "Upper", color="#f23645")
plot(mid - a, "Lower", color="#089981")`],
  ['Pandas: rolling Sharpe', `indicator("Rolling Sharpe (pandas)", overlay=False)
import pandas as pd
df = dataframe()
ret = df["close"].pct_change()
n = int(param("Window (days)", 60))
sharpe = ret.rolling(n).mean() / ret.rolling(n).std() * (240 ** 0.5)
plot(sharpe, "Sharpe", color="#2962ff")
hline(0)
print(df.tail(3))`]];
const BLANK = `indicator("My script", overlay=True)
# Data: open, high, low, close, volume (numpy arrays), time (dates)
# Helpers: sma ema rma wma stdev highest lowest shift change roc rsi atr crossover crossunder dataframe()
n = param("Length", 20)
plot(sma(close, n), "SMA", color="#2962ff")`;

/* ---------------- editor ---------------- */
const ED = {open: false, cur: null};
function log(s, cls) { const o = document.getElementById('pyOut'); if (!o) return; const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = s; o.appendChild(d); o.scrollTop = o.scrollHeight; }
function editor(id) { const C = window.NIHChart; if (!C) return; ED.cur = id || (SCRIPTS[0] && SCRIPTS[0].id) || null;
  C.dlg('Python scripts — your own indicators', `<div class="py-ed">
    <aside class="py-side"><button class="pri" id="pyNew">＋ New script</button><h6>My scripts</h6><div id="pyList"></div><h6>Examples</h6><div id="pyEx">${EX.map((e, i) => `<button data-ex="${i}">${esc(e[0])}</button>`).join('')}</div></aside>
    <section class="py-main"><div class="py-top"><input type="text" id="pyName" placeholder="Script name" maxlength="60"><button class="pri" id="pyRun" title="Save and run on the chart (Ctrl+Enter)">▶ Run on chart</button><button id="pySave">Save</button><button id="pyRemove" title="Take it off the chart">Remove from chart</button><button id="pyDel" title="Delete script">🗑</button><button id="pyHelpB" title="How to write a script">?</button></div>
      <div class="py-help" id="pyHelp" hidden><b>How it works.</b> Your Python runs in this browser (Pyodide), on the bars of the symbol and timeframe shown. Scripts are kept in this browser only.<br>
        <b>Data:</b> <code>open high low close volume</code> (numpy arrays, oldest first), <code>time</code> (dates), <code>dataframe()</code> = pandas DataFrame.<br>
        <b>Output:</b> <code>plot(values, "name", color="#hex", style="line|hist|dots|step")</code> · <code>hline(70)</code> · <code>signal(condition, "buy"|"sell", "text")</code> · <code>print()</code> shows below.<br>
        <b>Settings:</b> <code>indicator("Name", overlay=True|False)</code> (False = own pane) · <code>param("Length", 14)</code> becomes an editable setting.<br>
        <b>Helpers:</b> <code>sma ema rma wma stdev highest lowest shift change roc rsi atr tr crossover crossunder</code>. <code>import pandas</code> and <code>import scipy</code> also work.</div>
      <div class="py-code"><pre id="pyGut">1</pre><textarea id="pyCode" spellcheck="false" autocomplete="off" wrap="off"></textarea></div>
      <div class="py-out" id="pyOut"></div></section></div>`, b => {
    b.closest('.cx-dlg').classList.add('wide'); ED.open = true;
    const code = b.querySelector('#pyCode'), gut = b.querySelector('#pyGut'), name = b.querySelector('#pyName');
    const lines = () => { gut.textContent = Array.from({length: code.value.split('\n').length}, (_, i) => i + 1).join('\n'); gut.scrollTop = code.scrollTop; };
    const cur = () => SCRIPTS.find(s => s.id === ED.cur);
    const list = () => { b.querySelector('#pyList').innerHTML = SCRIPTS.length ? SCRIPTS.map(s => `<button data-s="${s.id}" class="${s.id === ED.cur ? 'on' : ''}">${esc(s.name)}${C.ST.inds.some(x => x.id === 'PY_' + s.id) ? ' <small>on chart</small>' : ''}</button>`).join('') : '<p class="py-dim">No scripts yet. Start with ＋ New script or an example.</p>';
      b.querySelectorAll('[data-s]').forEach(x => x.onclick = () => { keep(); ED.cur = x.dataset.s; load(); }); };
    const load = () => { const s = cur(); name.value = s ? s.name : ''; code.value = s ? s.code : ''; code.disabled = name.disabled = !s; lines(); list(); b.querySelector('#pyOut').innerHTML = ''; if (!s) log('Create a script or open an example on the left.'); };
    const keep = () => { const s = cur(); if (!s) return false; const n = name.value.trim() || 'My script', changed = s.code !== code.value || s.name !== n; s.name = n; s.code = code.value; s.updated = Date.now(); if (changed) saveAll(); return true; };
    const create = (n, c) => { keep(); const s = {id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: n, code: c, updated: Date.now()}; SCRIPTS.push(s); saveAll(); ED.cur = s.id; load(); code.focus(); };
    const onChart = s => C.ST.inds.some(x => x.id === 'PY_' + s.id);
    const run = () => { if (!keep()) return; const s = cur(), S = TAI.study('PY_' + s.id); log('▶ Running ' + s.name + ' …');
      if (!onChart(s)) { C.ST.inds.push({uid: 'i' + Date.now().toString(36), id: 'PY_' + s.id, q: Object.fromEntries(S.params.map(p => [p.k, p.v])), colors: {}, hidden: false}); C.save(); }
      else C.ST.inds.forEach(x => { if (x.id === 'PY_' + s.id) S.params.forEach(p => { if (!(p.k in x.q)) x.q[p.k] = p.v; }); });
      C.build(true); list(); };
    b.querySelector('#pyNew').onclick = () => create('My script ' + (SCRIPTS.length + 1), BLANK);
    b.querySelectorAll('[data-ex]').forEach(x => x.onclick = () => { const e = EX[+x.dataset.ex]; create(e[0], e[1]); log('Example loaded. Press ▶ Run on chart.'); });
    b.querySelector('#pySave').onclick = () => { if (keep()) { toast('Script saved'); list(); if (onChart(cur())) C.build(true); } };
    b.querySelector('#pyRun').onclick = run;
    b.querySelector('#pyRemove').onclick = () => { const s = cur(); if (!s) return; C.ST.inds = C.ST.inds.filter(x => x.id !== 'PY_' + s.id); C.save(); C.build(true); list(); log('Removed from the chart.'); };
    b.querySelector('#pyDel').onclick = () => { const s = cur(); if (!s) return; if (b.querySelector('#pyDel').dataset.sure !== s.id) { b.querySelector('#pyDel').dataset.sure = s.id; log('Press 🗑 again to delete "' + s.name + '".', 'err'); return; }
      C.ST.inds = C.ST.inds.filter(x => x.id !== 'PY_' + s.id); SCRIPTS = SCRIPTS.filter(x => x.id !== s.id); saveAll(); C.save(); C.build(true); ED.cur = SCRIPTS[0] ? SCRIPTS[0].id : null; load(); toast('Script deleted'); };
    b.querySelector('#pyHelpB').onclick = () => { const h = b.querySelector('#pyHelp'); h.hidden = !h.hidden; };
    code.addEventListener('input', lines); code.addEventListener('scroll', () => gut.scrollTop = code.scrollTop);
    code.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Tab') { e.preventDefault(); const a = code.selectionStart; code.setRangeText('    ', a, code.selectionEnd, 'end'); lines(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
      else if (e.key === 'Enter') { const a = code.selectionStart, ln = code.value.slice(0, a).split('\n').pop(), ind = (ln.match(/^\s*/) || [''])[0] + (/:\s*$/.test(ln) ? '    ' : ''); e.preventDefault(); code.setRangeText('\n' + ind, a, code.selectionEnd, 'end'); lines(); }
      if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); b.querySelector('#pySave').click(); } });
    name.addEventListener('keydown', e => e.stopPropagation());
    load(); }); }

register();
window.NIHPy = {editor, register, scripts: () => SCRIPTS, CAT, closed() { ED.open = false; }};
})();
