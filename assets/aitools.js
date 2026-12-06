/* Nepal Information Hub — AI research tools of the Research workspace (members only).
     esent     Earnings call sentiment: Claude scores each transcript (fixed analyst instruction, api/_prompts.json),
               the hedge words are also counted here, the post-call returns come from the NEPSE price data, and an OLS
               regression tests whether the language explains the returns.
     rebal     Portfolio rebalancing assistant: the portfolio's risk, sector and factor picture is worked out here from
               the price data; Claude proposes trades for the member's objective; every proposal is re-checked here.
     forensic  Forensic accounting screen: Beneish M-Score, Altman Z'' and accruals from the approved statements,
               Claude's MD&A narrative-versus-numbers review, and a 12-month backtest against the sector index.
   Claude is called through api/ai (website: approved members, daily limit) or api/ai/tool (admin computer).
   Numbers are never taken from the AI on trust: anything it reports that can be measured is measured here too. */
'use strict';
const AIT = {es: {items: [], dep: 'dd5', xs: ['hedge_k']}, rb: {pos: [], cash: 0, rf: 4, hist: [], prop: null}, fx: {syms: [], text: {}, ai: {}, lag: 180}};
const HEDGE = ['challenging', 'headwinds', 'softness', 'uncertainty', 'cautious', 'normalization', 'elongated', 'mixed', 'choppy', 'transitory'];
const SECTOR_IDX = {'Commercial Banks': 'BANKING', 'Development Banks': 'DEVBANK', 'Finance': 'FINANCE', 'Hotels And Tourism': 'HOTELS', 'Hydro Power': 'HYDROPOWER', 'Investment': 'INVESTMENT',
  'Life Insurance': 'LIFEINSU', 'Manufacturing And Processing': 'MANUFACTURE', 'Microfinance': 'MICROFINANCE', 'Non Life Insurance': 'NONLIFEINSU', 'Others': 'OTHERS', 'Tradings': 'TRADING', 'Trading': 'TRADING', 'Mutual Fund': 'MUTUAL'};

/* ---------- shared ---------- */
async function aiCall(tool, content, history) {
  const local = Store.mode === 'server';
  const r = await fetch(local ? 'api/ai/tool' : 'api/ai', {method: 'POST', headers: {'Content-Type': 'application/json', ...(LABS.tok ? {Authorization: 'Bearer ' + LABS.tok} : {})}, body: JSON.stringify({tool, content, history: history || []})});
  const j = await r.json().catch(() => ({ok: false, error: r.status === 504 ? 'The analysis took too long. Try a shorter text.' : 'Error ' + r.status}));
  if (!j.ok) throw new Error(j.error || 'The AI analysis failed.');
  return j;
}
function aiJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '').trim(), a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('The answer was not JSON.');
  return JSON.parse(t.slice(a, b + 1));
}
let AI_BARS = null, AI_BARS_KEY = '';
function aiBars() { const k = (ds('stock_ohlc')?.rows || []).length + '|' + (Market.version || 0); if (!AI_BARS || AI_BARS_KEY !== k) { AI_BARS = tsBarsBySymbol(); AI_BARS_KEY = k; } return AI_BARS; }
function aiIdx(bars, date) { let lo = 0, hi = bars.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].t <= date) { r = m; lo = m + 1; } else hi = m - 1; } return r; }   // last bar on or before date
function aiRet(sym, date, days) {   // return from the last close on or before date to the close `days` trading days later
  const b = aiBars().get(sym); if (!b) return null; const i = aiIdx(b, date); if (i < 0 || i + days >= b.length) return null;
  const c0 = b[i].c, w = b.slice(i + 1, i + days + 1); return {r: w[w.length - 1].c / c0 - 1, dd: Math.min(0, ...w.map(x => x.l / c0 - 1)), from: b[i].t, to: w[w.length - 1].t};
}
const aiPct = (v, d = 1) => isNum(v) ? (v * 100).toFixed(d) + '%' : '–';
const aiN = (v, d = 2) => isNum(v) ? fmt(v, d) : '–';
function aiXls(name, sheets) { const wb = XLSX.utils.book_new(); sheets.forEach(([n, aoa]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), n.slice(0, 30))); XLSX.writeFile(wb, name + '_' + new Date().toISOString().slice(0, 10) + '.xlsx'); }
function aiLatestFund() { const m = new Map(); (ds('stock_fundamentals')?.rows || []).forEach(r => { const o = m.get(r.symbol); if (!o || String(r.asof) >= String(o.asof)) m.set(r.symbol, r); }); return m; }
function aiReadText(file) { return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result || '')); fr.onerror = () => rej(new Error('Could not read ' + file.name)); fr.readAsText(file); }); }
function aiHead(title, sub) { return `<div class="card wide"><div class="chead"><div><h2>${title}</h2><p class="sub">${sub}</p></div><div class="ctrls"><button class="btn small ghost" data-ws-back>← Research workspace</button></div></div></div>`; }
function aiWireBack(p) { p.querySelectorAll('[data-ws-back]').forEach(b => b.onclick = () => show('ws')); }
const aiNote = 'Claude reads the text with a fixed analyst instruction. Everything that can be measured (word counts, returns, ratios, the effect of trades) is measured here from the data, and the AI\'s own figures are shown next to it. Research use only, not investment advice.';

/* ================= A. earnings call sentiment ================= */
function esCount(text) {
  const words = (text.match(/[A-Za-zऀ-ॿ']+/g) || []).length, low = text.toLowerCase(), by = {};
  HEDGE.forEach(w => { by[w] = (low.match(new RegExp('\\b' + w + '\\b', 'g')) || []).length; });
  const n = Object.values(by).reduce((a, b) => a + b, 0); return {words, hedge: n, hedge_k: words ? n / words * 1000 : null, by};
}
function esReturns(it) {
  const a = aiRet(it.ticker, it.date, 5), m = aiRet('NEPSE', it.date, 5);
  it.ret5 = it.ret5_manual ?? a?.r ?? null; it.dd5 = a?.dd ?? null; it.ex5 = isNum(it.ret5) && m ? it.ret5 - m.r : null; it.win = a ? a.from + ' → ' + a.to : '';
}
function renderEsent() {
  const p = $('#p-esent'), S = AIT.es;
  p.innerHTML = aiHead('Earnings call sentiment', 'Score earnings call or AGM transcripts with Claude, count hedge words, measure the 5-day reaction in the NEPSE price data and test the link with a regression. ' + aiNote) + `
  <div class="card wide"><h2>1. Transcripts</h2><p class="sub">Upload text files (name them <code>SYMBOL_YYYY-MM-DD.txt</code>, e.g. <code>NABIL_2026-10-28.txt</code>, to fill the symbol and date), or paste one below. The date is the day of the call: the reaction is measured from that day's close.</p>
    <div class="grid2"><label class="drop" for="esFiles"><b>Drop .txt / .md transcripts</b> or click to choose<input id="esFiles" type="file" data-lib="own" multiple accept=".txt,.md,.text" hidden></label>
      <div class="form"><label>Symbol<input id="esSym" list="esSyms" placeholder="NABIL"></label><datalist id="esSyms">${symbols().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
        <label>Call date<input id="esDate" type="date"></label><label class="wide">Transcript text<textarea id="esText" rows="5" placeholder="Paste the transcript…"></textarea></label>
        <div class="actions"><button class="btn small" id="esAdd">Add transcript</button></div></div></div><div class="msg" id="esMsg"></div></div>
  <div class="card wide"><div class="chead"><div><h2>2. Results</h2><p class="sub" id="esSub"></p></div><div class="ctrls"><button class="btn small primary" id="esRun">Score with Claude</button><button class="btn small ghost" id="esXls">Excel ⤓</button><button class="btn small ghost" id="esClear">Clear all</button></div></div>
    <div class="prog" id="esProg" hidden><i></i></div><div class="tw" id="esTbl"></div></div>
  <div class="card wide"><div class="chead"><div><h2>3. Does the language explain the returns?</h2><p class="sub">OLS regression across the transcripts. With fewer than about 20 calls the result is fragile: read the p-value and the sample size, and remember that a correlation is not a cause.</p></div></div>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))"><label>Explain (dependent)<select id="esDep"><option value="dd5">5-day drawdown (worst low vs call-day close)</option><option value="ret5">5-day return</option><option value="ex5">5-day return minus NEPSE</option></select></label>
      <div><b class="sub">With (regressors)</b><div class="opchk" id="esXs">${[['hedge_k', 'Hedge words per 1,000 words (counted)'], ['sent', 'Sentiment score (Claude, 0-10)'], ['defn', 'Q&A defensiveness (Claude, 0-10)'], ['caut', 'Cautious tone % (Claude)']].map(([k, l]) => `<label><input type="checkbox" value="${k}" ${S.xs.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div></div>
    <div id="esReg"></div><div class="cv" id="esCv" style="height:300px" hidden><canvas id="esChart"></canvas></div></div>`;
  aiWireBack(p);
  const add = (ticker, date, text, name) => { if (!text || text.trim().length < 200) return msg('#esMsg', (name ? name + ': ' : '') + 'the text is too short for a transcript.', 'err');
    const it = {id: Math.random().toString(36).slice(2, 9), ticker: String(ticker || '').toUpperCase().trim(), date: date || '', text, name: name || '', ...esCount(text)}; esReturns(it); S.items.push(it); };
  $('#esFiles').onchange = async e => { for (const f of e.target.files) { const m = /([A-Z][A-Z0-9]{1,9})[_\- ]+(20\d{2}-\d{2}-\d{2})/i.exec(f.name); try { add(m ? m[1] : '', m ? m[2] : '', await aiReadText(f), f.name); } catch (er) { msg('#esMsg', er.message, 'err'); } } e.target.value = ''; esDraw(); };
  $('#esAdd').onclick = () => { add($('#esSym').value, $('#esDate').value, $('#esText').value); $('#esText').value = ''; esDraw(); };
  $('#esClear').onclick = () => { S.items = []; esDraw(); };
  $('#esRun').onclick = esRun;
  $('#esDep').value = S.dep; $('#esDep').onchange = e => { S.dep = e.target.value; esReg(); };
  $('#esXs').onchange = () => { S.xs = [...$('#esXs').querySelectorAll('input:checked')].map(x => x.value); esReg(); };
  $('#esXls').onclick = () => aiXls('Earnings_sentiment', [['Transcripts', [['Symbol', 'Call date', 'Words', 'Hedge words (counted)', 'Hedge per 1,000', 'Hedge words (Claude)', 'Sentiment', 'Positive %', 'Neutral %', 'Cautious %', 'Guidance', 'Capex tone', 'Q&A defensiveness', 'Specificity', 'Narrative shift', '5-day return', '5-day drawdown', '5-day excess vs NEPSE', 'Window'],
    ...S.items.map(it => { const a = it.ai || {}, tb = a.tone_breakdown || {}; return [it.ticker, it.date, it.words, it.hedge, it.hedge_k, a.hedge_word_count, a.overall_sentiment_score, tb.positive ?? tb['positive%'], tb.neutral ?? tb['neutral%'], tb.cautious ?? tb['cautious%'], a.guidance_direction, a.capex_tone, a.q_and_a_defensiveness_score, a.forward_looking_specificity, a.biggest_narrative_shift_vs_prior_quarter, it.ret5, it.dd5, it.ex5, it.win]; })]],
    ['Cautious phrases', [['Symbol', 'Call date', 'Quote', 'Speaker', 'Time'], ...S.items.flatMap(it => ((it.ai || {}).top_three_cautious_phrases || []).map(q => [it.ticker, it.date, typeof q === 'string' ? q : q.quote || q.text || JSON.stringify(q), q.speaker || '', q.timestamp || '']))]],
    ['Regression', S.regAoa || [['Run the regression first']]]]);
  esDraw();
}
const esTone = (a, k) => { const tb = (a || {}).tone_breakdown || {}; return tb[k] ?? tb[k + '%'] ?? tb[k + '_pct'] ?? null; };
function esDraw() {
  const S = AIT.es, host = $('#esTbl'); if (!host) return; const done = S.items.filter(i => i.ai).length;
  $('#esSub').textContent = S.items.length ? `${S.items.length} transcripts, ${done} scored by Claude. Returns from the NEPSE daily prices (call-day close to 5 trading days later).` : 'Add transcripts above.';
  host.innerHTML = S.items.length ? `<table class="tbl"><thead><tr><th class="txt">Symbol</th><th>Date</th><th>Words</th><th title="Counted here">Hedge</th><th title="Counted by Claude">Hedge (AI)</th><th>Per 1k</th><th>Sentiment</th><th>Pos / neu / caut %</th><th>Guidance</th><th>Capex</th><th>Q&A def.</th><th>5-day ret.</th><th>5-day DD</th><th>vs NEPSE</th><th></th></tr></thead><tbody>
    ${S.items.map((it, i) => { const a = it.ai; return `<tr><td class="txt"><b>${esc(it.ticker || '?')}</b></td><td>${esc(it.date || '?')}</td><td class="num">${fmt(it.words, 0)}</td><td class="num">${it.hedge}</td><td class="num">${a ? esc(String(a.hedge_word_count ?? '–')) : it.err ? `<span class="neg" title="${esc(it.err)}">error</span>` : '–'}</td><td class="num">${aiN(it.hedge_k, 1)}</td>
      <td class="num">${a ? aiN(+a.overall_sentiment_score, 1) : '–'}</td><td class="num">${a ? [esTone(a, 'positive'), esTone(a, 'neutral'), esTone(a, 'cautious')].map(v => isNum(+v) ? fmt(+v, 0) : '–').join(' / ') : '–'}</td><td>${a ? esc(a.guidance_direction || '') : ''}</td><td>${a ? esc(a.capex_tone || '') : ''}</td><td class="num">${a ? aiN(+a.q_and_a_defensiveness_score, 1) : '–'}</td>
      <td class="num">${aiPct(it.ret5)}</td><td class="num">${aiPct(it.dd5)}</td><td class="num">${aiPct(it.ex5)}</td><td><button class="btn small ghost" data-del="${i}" title="Remove">✕</button></td></tr>
      ${a ? `<tr><td colspan="15" class="sub" style="white-space:normal">${a.biggest_narrative_shift_vs_prior_quarter ? '<b>Shift:</b> ' + esc(a.biggest_narrative_shift_vs_prior_quarter) + ' ' : ''}${(a.top_three_cautious_phrases || []).map(q => `<br>“${esc(typeof q === 'string' ? q : q.quote || q.text || '')}”${q.speaker ? ' — ' + esc(q.speaker) : ''}`).join('')}</td></tr>` : ''}`; }).join('')}</tbody></table>` : '<div class="empty">No transcripts yet.</div>';
  host.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { S.items.splice(+b.dataset.del, 1); esDraw(); });
  esReg();
}
async function esRun() {
  const S = AIT.es, todo = S.items.filter(i => !i.ai); if (!todo.length) return msg('#esMsg', S.items.length ? 'All transcripts are scored.' : 'Add transcripts first.', 'err');
  const pr = $('#esProg'); pr.hidden = false; $('#esRun').disabled = true;
  for (let k = 0; k < todo.length; k++) { const it = todo[k]; pr.firstElementChild.style.width = (100 * k / todo.length) + '%'; msg('#esMsg', `Scoring ${it.ticker || it.name} (${k + 1} of ${todo.length})…`);
    try { const j = await aiCall('esent', `Company: ${it.ticker} (NEPSE, Nepal). Call date: ${it.date || 'not given'}.\n\nTRANSCRIPT\n${it.text}`); it.ai = aiJson(j.text); it.err = null; }
    catch (e) { it.err = e.message; if (/limit|log in|approved|not set up/i.test(e.message)) { msg('#esMsg', e.message, 'err'); break; } }
    esDraw(); }
  pr.firstElementChild.style.width = '100%'; setTimeout(() => { pr.hidden = true; }, 400); $('#esRun').disabled = false;
  const bad = S.items.filter(i => i.err).length; if (!$('#esMsg').classList.contains('err')) msg('#esMsg', bad ? `${bad} transcript(s) failed: hover "error" to see why.` : 'Done.', bad ? 'err' : 'ok');
}
function esReg() {
  const S = AIT.es, host = $('#esReg'); if (!host) return;
  const val = (it, k) => k === 'hedge_k' ? it.hedge_k : k === 'sent' ? +it.ai?.overall_sentiment_score : k === 'defn' ? +it.ai?.q_and_a_defensiveness_score : k === 'caut' ? +esTone(it.ai, 'cautious') : it[k];
  const rows = S.items.map(it => ({it, y: it[S.dep], x: S.xs.map(k => val(it, k))})).filter(r => isNum(r.y) && r.x.every(isNum));
  const lab = {hedge_k: 'Hedge words per 1,000', sent: 'Sentiment', defn: 'Q&A defensiveness', caut: 'Cautious %'}, depL = $('#esDep').selectedOptions[0].textContent;
  if (!S.xs.length) { host.innerHTML = '<div class="empty">Tick at least one regressor.</div>'; return; }
  if (rows.length < S.xs.length + 3) { host.innerHTML = `<div class="empty">${rows.length} usable transcripts (need a return and every regressor). Add more transcripts${S.xs.some(k => k !== 'hedge_k') ? ' or score them with Claude' : ''}; at least ${S.xs.length + 3} are needed.</div>`; if (charts.esChart) { charts.esChart.destroy(); delete charts.esChart; } $('#esCv').hidden = true; S.regAoa = null; return; }
  try {
    const R = QC.ols(rows.map(r => r.y), rows.map(r => [1, ...r.x]), ['(Intercept)', ...S.xs.map(k => lab[k])]);
    const stars = p => p < 0.01 ? '***' : p < 0.05 ? '**' : p < 0.1 ? '*' : '';
    host.innerHTML = `<p class="sub"><b>${esc(depL)}</b> on ${S.xs.map(k => esc(lab[k])).join(', ')} · n = ${R.n} · R² = <b>${fmt(R.r2, 3)}</b> · adjusted R² = ${fmt(R.adjR2, 3)}${isNum(R.Fp) ? ` · F-test p = ${fmt(R.Fp, 4)}` : ''}${R.n < 20 ? ' · <span class="neg">small sample: treat as indicative</span>' : ''}</p>
      <div class="tw"><table class="tbl"><thead><tr><th class="txt">Term</th><th>Coefficient</th><th>Std. error</th><th>t</th><th>p-value</th></tr></thead><tbody>${R.names.map((n, i) => `<tr><td class="txt">${esc(n)}</td><td class="num">${fmt(R.coef[i], 5)}</td><td class="num">${fmt(R.se[i], 5)}</td><td class="num">${fmt(R.t[i], 2)}</td><td class="num">${fmt(R.p[i], 4)} ${stars(R.p[i])}</td></tr>`).join('')}</tbody></table></div>
      <p class="sub">*** p &lt; 0.01, ** p &lt; 0.05, * p &lt; 0.1. ${R.p[1] < 0.05 ? `The first regressor is statistically significant at 5%: one more ${esc(lab[S.xs[0]])} goes with a ${aiPct(R.coef[1], 2)} change in ${esc(depL.toLowerCase())}.` : 'No regressor is significant at 5% with this sample.'}</p>`;
    S.regAoa = [['Dependent', depL], ['n', R.n], ['R2', R.r2], ['Adjusted R2', R.adjR2], ['F p-value', R.Fp], [], ['Term', 'Coefficient', 'Std. error', 't', 'p-value'], ...R.names.map((n, i) => [n, R.coef[i], R.se[i], R.t[i], R.p[i]])];
    $('#esCv').hidden = false; const t = T(), xs = rows.map(r => r.x[0]), lo = Math.min(...xs), hi = Math.max(...xs), b0 = R.coef[0] + S.xs.slice(1).reduce((s, k, j) => s + R.coef[j + 2] * QC.mean(rows.map(r => r.x[j + 1])), 0);
    mk('esChart', {type: 'scatter', data: {datasets: [{label: 'Transcripts', data: rows.map(r => ({x: r.x[0], y: r.y * 100, s: r.it.ticker + ' ' + r.it.date})), backgroundColor: t.s[0]},
      {type: 'line', label: 'Fitted', data: [{x: lo, y: (b0 + R.coef[1] * lo) * 100}, {x: hi, y: (b0 + R.coef[1] * hi) * 100}], borderColor: t.s[1] || t.neutral, pointRadius: 0}]},
      options: {plugins: {tooltip: {callbacks: {label: c => c.raw.s ? ` ${c.raw.s}: ${fmt(c.parsed.x, 2)}, ${fmt(c.parsed.y, 2)}%` : ''}}}, scales: {x: {type: 'linear', title: {display: true, text: lab[S.xs[0]]}}, y: {title: {display: true, text: depL + ' (%)'}}}}});
  } catch (e) { host.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ================= B. portfolio rebalancing ================= */
function rbParse(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => l.split(/[,\t;]+|\s{2,}|\s(?=\d)/).map(x => x.trim()).filter(Boolean))
    .filter(a => /^[A-Za-z][A-Za-z0-9.&-]{0,11}$/.test(a[0]) && isNum(+String(a[1]).replace(/,/g, ''))).map(a => ({sym: a[0].toUpperCase(), sh: +String(a[1]).replace(/,/g, ''), cost: isNum(+a[2]) ? +a[2] : null}));
}
function rbRets(sym, n) { const b = aiBars().get(sym); if (!b || b.length < 30) return null; const s = b.slice(-(n + 1)), m = new Map(); for (let i = 1; i < s.length; i++) m.set(s[i].t, s[i].c / s[i - 1].c - 1); return m; }
/* everything the assistant needs, measured from the data: weights, sectors vs the market, risk, factor tilts, liquidity */
function rbState(pos, cash, rf) {
  const F = aiLatestFund(), rows = pos.map(p => { const px = mktPx(p.sym), f = F.get(p.sym) || {}; const price = px?.c ?? f.ltp ?? null; return {...p, price, value: isNum(price) ? price * p.sh : null, sector: f.sector || '?', f, date: px?.date || f.asof}; });
  const inv = rows.reduce((s, r) => s + (r.value || 0), 0), total = inv + (cash || 0); rows.forEach(r => { r.w = total ? (r.value || 0) / total : 0; });
  /* the market's sector weights: market capitalisation of every listed company (an approximation of the NEPSE index) */
  const bm = {}; let mc = 0; F.forEach(f => { if (isNum(f.mcap) && f.mcap > 0 && f.sector) { bm[f.sector] = (bm[f.sector] || 0) + f.mcap; mc += f.mcap; } }); Object.keys(bm).forEach(k => bm[k] /= mc || 1);
  const sec = {}; rows.forEach(r => { sec[r.sector] = (sec[r.sector] || 0) + r.w; });
  /* daily returns over the last year, on the dates every name traded */
  const idx = rbRets('NEPSE', 250), R = rows.map(r => rbRets(r.sym, 250)), dates = idx ? [...idx.keys()].filter(d => R.every(m => !m || m.has(d))) : [];
  const ser = R.map(m => m ? dates.map(d => m.get(d)) : null), ix = dates.map(d => idx.get(d));
  const stats = w => { if (dates.length < 40) return null; const wr = rows.map((r, i) => ser[i] ? w[i] : 0), port = dates.map((_, t) => wr.reduce((s, x, i) => s + (x ? x * ser[i][t] : 0), 0));
    const m = QC.mean(port), sd = QC.sd(port), down = Math.sqrt(QC.mean(port.map(x => Math.min(0, x) ** 2))), act = port.map((x, t) => x - ix[t]);
    let peak = 1, v = 1, mdd = 0; port.forEach(x => { v *= 1 + x; peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1); });
    const er = m * 245, vol = sd * Math.sqrt(245); return {expected_return: er, volatility: vol, sharpe_ratio: vol ? (er - rf / 100) / vol : null, sortino_ratio: down ? (er - rf / 100) / (down * Math.sqrt(245)) : null,
      max_drawdown_estimate: mdd, tracking_error_vs_benchmark: QC.sd(act) * Math.sqrt(245), beta: QC.beta ? QC.beta(port, ix) : null, concentration_risk: w.slice().sort((a, b) => b - a).slice(0, 5).reduce((s, x) => s + x, 0)}; };
  rows.forEach((r, i) => { if (ser[i] && dates.length >= 40) { r.beta = QC.beta ? QC.beta(ser[i], ix) : null; r.vol = QC.sd(ser[i]) * Math.sqrt(245); } const b = aiBars().get(r.sym) || [], L = b.slice(-20);
    r.adv = L.length ? QC.mean(L.map(x => x.to ?? (x.v != null ? x.v * x.c : null)).filter(isNum)) : null; const y = b.slice(-250, -20); r.mom = y.length > 100 ? b[b.length - 21].c / y[0].c - 1 : null; });
  /* factor tilts: each name's z-score in the listed universe, weighted by the portfolio (0 = like the market) */
  const uni = [...F.values()], z = (get, v) => { const xs = uni.map(get).filter(isNum), m = QC.mean(xs), s = QC.sd(xs); return isNum(v) && s ? (v - m) / s : null; };
  const fac = {value: r => z(f => f.pe > 0 ? 1 / f.pe : null, r.f.pe > 0 ? 1 / r.f.pe : null), growth: r => z(f => f.eps_growth, r.f.eps_growth), momentum: r => r.mom == null ? null : r.mom, quality: r => z(f => f.roe, r.f.roe), 'low-vol': r => isNum(r.vol) ? -r.vol : null, size: r => z(f => f.mcap > 0 ? Math.log(f.mcap) : null, r.f.mcap > 0 ? Math.log(r.f.mcap) : null)};
  const tilt = w => Object.fromEntries(Object.entries(fac).map(([k, g]) => { let s = 0, ws = 0; rows.forEach((r, i) => { const v = g(r); if (isNum(v)) { s += w[i] * v; ws += w[i]; } }); return [k, ws ? s / ws : null]; }));
  const corr = []; rows.forEach((a, i) => rows.forEach((b, j) => { if (j > i && ser[i] && ser[j]) corr.push({pair: a.sym + '/' + b.sym, corr_90d: QC.corr(ser[i].slice(-90), ser[j].slice(-90))}); }));
  return {rows, inv, total, cash: cash || 0, bm, sec, dates, stats, tilt, corr, rf};
}
function renderRebal() {
  const p = $('#p-rebal'), S = AIT.rb;
  p.innerHTML = aiHead('Portfolio rebalancing assistant', 'Describe what you want in plain words; Claude proposes the trades, with the risk, sector and factor picture before and after. ' + aiNote) + `
  <div class="card wide"><h2>1. Portfolio</h2><p class="sub">One holding per line: <code>SYMBOL, shares, cost per share</code> (cost is optional and only used for the tax note). Prices are the latest NEPSE closes.</p>
    <div class="form" style="grid-template-columns:2fr 1fr"><label>Holdings<textarea id="rbPos" rows="8" placeholder="NABIL, 500, 520\nUPPER, 1200\nNLIC, 300, 610">${esc(S.pos.map(r => [r.sym, r.sh, r.cost ?? ''].filter(x => x !== '').join(', ')).join('\n'))}</textarea></label>
      <div><label>Cash (Rs)<input id="rbCash" type="number" min="0" value="${S.cash || 0}"></label><label>Risk-free rate (% a year)<input id="rbRf" type="number" step="0.1" value="${S.rf}"></label><label class="drop" for="rbFile" style="margin-top:8px"><b>Or upload Excel / CSV</b><input id="rbFile" type="file" data-lib="own" accept=".xlsx,.xls,.csv" hidden></label>
      <div class="actions"><button class="btn small primary" id="rbLoad">Analyse portfolio</button></div></div></div><div class="msg" id="rbMsg"></div></div>
  <div id="rbNow"></div>
  <div class="card wide"><h2>2. Ask the assistant</h2><p class="sub">Examples: “Bring hydropower below 20% and keep beta under 1”, “Raise Rs 5 lakh with the least tracking error”, “Cut the top holding to 15% and add banks”.</p>
    <div class="form"><label class="wide">Your objective or constraint<textarea id="rbAsk" rows="3"></textarea></label><div class="actions"><button class="btn small primary" id="rbGo">Propose trades</button>${S.hist.length ? '<button class="btn small ghost" id="rbNew">Start over</button>' : ''}<button class="btn small ghost" id="rbXls">Excel ⤓</button></div></div>
    <div class="msg" id="rbAskMsg"></div><div id="rbOut"></div></div>`;
  aiWireBack(p);
  const load = () => { S.pos = rbParse($('#rbPos').value); S.cash = +$('#rbCash').value || 0; S.rf = +$('#rbRf').value || 0;
    if (!S.pos.length) return msg('#rbMsg', 'Write at least one holding: SYMBOL, shares.', 'err'); if (S.pos.length > 60) return msg('#rbMsg', 'Up to 60 holdings.', 'err');
    S.st = rbState(S.pos, S.cash, S.rf); const miss = S.st.rows.filter(r => !isNum(r.price)).map(r => r.sym); msg('#rbMsg', miss.length ? 'No price for ' + miss.join(', ') + ' (check the symbol).' : '', miss.length ? 'err' : ''); rbDrawNow(); };
  $('#rbLoad').onclick = load;
  $('#rbFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const sh = await parseFileBuffer(f.name, await f.arrayBuffer()), aoa = sh[0]?.aoa || []; $('#rbPos').value = aoa.filter(r => r && r[0] && isNum(+r[1])).map(r => [r[0], r[1], r[2] ?? ''].join(', ')).join('\n'); load(); } catch (er) { msg('#rbMsg', er.message, 'err'); } };
  $('#rbGo').onclick = rbAsk; if ($('#rbNew')) $('#rbNew').onclick = () => { S.hist = []; S.prop = null; renderRebal(); };
  $('#rbXls').onclick = () => { if (!S.st) return; const W = S.st.rows.map(r => r.w), st = S.st.stats(W); aiXls('Rebalancing', [['Portfolio', [['Symbol', 'Shares', 'Price', 'Value', 'Weight', 'Sector', 'Beta', 'Volatility', 'Avg daily turnover'], ...S.st.rows.map(r => [r.sym, r.sh, r.price, r.value, r.w, r.sector, r.beta, r.vol, r.adv])]],
    ['Metrics', [['Metric', 'Now'], ...Object.entries(st || {}).map(([k, v]) => [k, v])]], ...(S.prop ? [['Proposed trades', [['Ticker', 'Action', 'Shares', 'Amount (Rs)', 'Weight change', 'Rationale'], ...(S.prop.proposed_trades || []).map(t => [t.ticker, t.action, t.share_count, t.notional_usd ?? t.notional_npr, t.percent_of_portfolio_delta, t.rationale])]],
      ['Checked here', [['Metric', 'Before', 'After'], ...Object.entries(S.chk?.pre || {}).map(([k, v]) => [k, v, S.chk.post?.[k]])]]] : [])]); };
  if (S.pos.length && !S.st) load(); else if (S.st) rbDrawNow(); if (S.prop) rbDrawProp();
}
function rbMetricRows(pre, post, ai) {
  const L = {expected_return: ['Expected return (1-yr history)', 'p'], volatility: ['Volatility', 'p'], sharpe_ratio: ['Sharpe', 'n'], sortino_ratio: ['Sortino', 'n'], max_drawdown_estimate: ['Max drawdown (1 yr)', 'p'], tracking_error_vs_benchmark: ['Tracking error vs NEPSE', 'p'], beta: ['Beta vs NEPSE', 'n'], concentration_risk: ['Top 5 holdings', 'p']};
  const f = (v, t) => t === 'p' ? aiPct(v) : aiN(v); const aiV = (k, w) => { const o = ai?.[k]; if (o == null) return '–'; const v = typeof o === 'object' ? o[w] ?? o[w + '_value'] : null; return isNum(+v) ? esc(String(v)) : '–'; };
  return Object.entries(L).map(([k, [l, t]]) => `<tr><td class="txt">${l}</td><td class="num">${f(pre?.[k], t)}</td>${post !== undefined ? `<td class="num"><b>${f(post?.[k], t)}</b></td>${ai ? `<td class="num sub">${aiV(k, 'pre')} → ${aiV(k, 'post')}</td>` : ''}` : ''}</tr>`).join('');
}
function rbDrawNow() {
  const S = AIT.rb, st = S.st, host = $('#rbNow'); if (!st) return; const W = st.rows.map(r => r.w), m = st.stats(W), tl = st.tilt(W);
  const secs = [...new Set([...Object.keys(st.sec), ...Object.keys(st.bm)])].filter(k => (st.sec[k] || 0) > 0 || (st.bm[k] || 0) > 0.02).sort((a, b) => (st.sec[b] || 0) - (st.sec[a] || 0));
  host.innerHTML = `<div class="card wide"><h2>Now</h2><p class="sub">Rs ${fmtBig(st.total)} (${fmtBig(st.inv)} in ${st.rows.length} holdings, ${fmtBig(st.cash)} cash). Risk from ${st.dates.length} common trading days${st.dates.length < 120 ? ' <span class="neg">(short history: rough)</span>' : ''}.</p>
    <div class="grid2"><div class="tw"><table class="tbl"><thead><tr><th class="txt">Metric</th><th>Now</th></tr></thead><tbody>${m ? rbMetricRows(m) : '<tr><td colspan="2" class="empty">Too little common price history.</td></tr>'}</tbody></table>
      <table class="tbl" style="margin-top:10px"><thead><tr><th class="txt">Factor tilt (z, 0 = market)</th><th>Now</th></tr></thead><tbody>${Object.entries(tl).map(([k, v]) => `<tr><td class="txt">${esc(k)}</td><td class="num">${aiN(v)}</td></tr>`).join('')}</tbody></table></div>
    <div class="tw"><table class="tbl"><thead><tr><th class="txt">Sector</th><th>Portfolio</th><th>Market</th><th>Difference</th></tr></thead><tbody>${secs.map(k => `<tr><td class="txt">${esc(k)}</td><td class="num">${aiPct(st.sec[k] || 0)}</td><td class="num">${aiPct(st.bm[k] || 0)}</td><td class="num ${(st.sec[k] || 0) - (st.bm[k] || 0) > 0 ? 'pos' : 'neg'}">${aiPct((st.sec[k] || 0) - (st.bm[k] || 0))}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="tw" style="margin-top:10px"><table class="tbl"><thead><tr><th class="txt">Symbol</th><th>Shares</th><th>Price</th><th>Value</th><th>Weight</th><th class="txt">Sector</th><th>Beta</th><th>Volatility</th><th>Avg turnover (20 d)</th></tr></thead><tbody>${st.rows.map(r => `<tr><td class="txt"><b>${esc(r.sym)}</b></td><td class="num">${fmt(r.sh, 0)}</td><td class="num">${aiN(r.price)}</td><td class="num">${fmtBig(r.value)}</td><td class="num">${aiPct(r.w)}</td><td class="txt">${esc(r.sector)}</td><td class="num">${aiN(r.beta)}</td><td class="num">${aiPct(r.vol)}</td><td class="num">${isNum(r.adv) ? fmtBig(r.adv) : '–'}</td></tr>`).join('')}</tbody></table></div></div>`;
}
async function rbAsk() {
  const S = AIT.rb, q = $('#rbAsk').value.trim(); if (!S.st) return msg('#rbAskMsg', 'Analyse the portfolio first.', 'err'); if (q.length < 5) return msg('#rbAskMsg', 'Write what you want the rebalancing to do.', 'err');
  const st = S.st, W = st.rows.map(r => r.w), r4 = v => isNum(v) ? Math.round(v * 1e4) / 1e4 : null;
  const state = {currency: 'NPR', total_value: Math.round(st.total), cash: st.cash, positions: st.rows.map(r => ({ticker: r.sym, shares: r.sh, price: r.price, value: Math.round(r.value || 0), weight: r4(r.w), sector: r.sector, cost_basis_per_share: r.cost, pe: r.f.pe, pb: r.f.pb, roe: r.f.roe, dividend_yield: r.f.dy})),
    sector_exposures: Object.fromEntries(Object.entries(st.sec).map(([k, v]) => [k, r4(v)])), benchmark_sector_weights: Object.fromEntries(Object.entries(st.bm).map(([k, v]) => [k, r4(v)])), factor_exposures: Object.fromEntries(Object.entries(st.tilt(W)).map(([k, v]) => [k, r4(v)])),
    risk_metrics: Object.fromEntries(Object.entries(st.stats(W) || {}).map(([k, v]) => [k, r4(v)])), risk_free_rate: st.rf / 100};
  const market = {as_of: st.rows.map(r => r.date).filter(Boolean).sort().pop(), names: st.rows.map(r => ({ticker: r.sym, price: r.price, beta_1y: r4(r.beta), volatility_1y: r4(r.vol), avg_daily_turnover_npr_20d: isNum(r.adv) ? Math.round(r.adv) : null})), correlations_90d: st.corr.map(c => ({...c, corr_90d: r4(c.corr_90d)}))};
  const content = `PORTFOLIO STATE\n${JSON.stringify(state)}\n\nMARKET DATA\n${JSON.stringify(market)}\n\nUSER REQUEST\n${q}`;
  $('#rbGo').disabled = true; msg('#rbAskMsg', 'Claude is working on a proposal (up to a minute)…');
  try { const j = await aiCall('rebal', S.hist.length ? `Follow-up request: ${q}\n\nCurrent data again:\n${content}` : content, S.hist);
    S.prop = aiJson(j.text); S.hist.push({role: 'user', content: S.hist.length ? 'Follow-up: ' + q : content}, {role: 'assistant', content: j.text}); msg('#rbAskMsg', ''); rbDrawProp(); }
  catch (e) { msg('#rbAskMsg', e.message, 'err'); }
  $('#rbGo').disabled = false;
}
/* the proposal applied to the holdings here, so its effect is measured rather than taken from the AI */
function rbDrawProp() {
  const S = AIT.rb, P = S.prop, st = S.st, host = $('#rbOut'); if (!P || !st || !host) return;
  if (P.constraint_relaxation_proposal && !(P.proposed_trades || []).length) { host.innerHTML = `<div class="msg warn">The request cannot be met as stated. Claude suggests:</div><pre class="sub" style="white-space:pre-wrap">${esc(typeof P.constraint_relaxation_proposal === 'string' ? P.constraint_relaxation_proposal : JSON.stringify(P.constraint_relaxation_proposal, null, 2))}</pre>`; return; }
  const sh = new Map(st.rows.map(r => [r.sym, r.sh])), warn = []; let cash = st.cash;
  (P.proposed_trades || []).forEach(t => { const sym = String(t.ticker || '').toUpperCase(), n = Math.round(+t.share_count || 0), px = mktPx(sym)?.c ?? st.rows.find(r => r.sym === sym)?.price, buy = /buy/i.test(t.action);
    if (!isNum(px)) { warn.push(`${sym}: no price found`); return; } if (!buy && n > (sh.get(sym) || 0)) warn.push(`${sym}: sells ${n}, only ${sh.get(sym) || 0} held`); if (n % 10) warn.push(`${sym}: ${n} shares is not a multiple of 10`);
    const r = st.rows.find(x => x.sym === sym); if (r && isNum(r.adv) && n * px > 0.2 * r.adv) warn.push(`${sym}: the order is more than 20% of its average daily turnover`);
    sh.set(sym, (sh.get(sym) || 0) + (buy ? n : -n)); cash += (buy ? -1 : 1) * n * px; });
  if (cash < -1) warn.push(`Cash would be Rs ${fmtBig(cash)}: the buys cost more than the sells and the cash`);
  const post = rbState([...sh].filter(([, n]) => n > 0).map(([sym, n]) => ({sym, sh: n, cost: S.pos.find(p => p.sym === sym)?.cost ?? null})), Math.max(0, cash), st.rf);
  const preM = st.stats(st.rows.map(r => r.w)), postM = post.stats(post.rows.map(r => r.w)); S.chk = {pre: preM, post: postM};
  const ppm = P.pre_post_metrics || {}, cc = P.constraint_compliance_check, ex = P.execution_notes, tx = P.tax_impact_estimate;
  const block = (t, v) => v == null ? '' : `<details class="panel" ${t === 'Constraint check' ? 'open' : ''}><summary>${t}</summary><div><pre class="sub" style="white-space:pre-wrap">${esc(typeof v === 'string' ? v : JSON.stringify(v, null, 2))}</pre></div></details>`;
  host.innerHTML = `${P.one_paragraph_rationale ? `<p style="white-space:pre-wrap">${esc(P.one_paragraph_rationale)}</p>` : ''}
    <div class="tw"><table class="tbl"><thead><tr><th class="txt">Ticker</th><th>Action</th><th>Shares</th><th>Amount (Rs)</th><th>Weight change</th><th class="txt">Why</th></tr></thead><tbody>${(P.proposed_trades || []).map(t => `<tr><td class="txt"><b>${esc(t.ticker)}</b></td><td class="${/buy/i.test(t.action) ? 'pos' : 'neg'}">${esc(t.action)}</td><td class="num">${fmt(+t.share_count, 0)}</td><td class="num">${fmtBig(+(t.notional_usd ?? t.notional_npr))}</td><td class="num">${esc(String(t.percent_of_portfolio_delta ?? ''))}</td><td class="txt" style="white-space:normal">${esc(t.rationale || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No trades proposed.</td></tr>'}</tbody></table></div>
    ${warn.length ? `<div class="msg err">Checked here: ${warn.map(esc).join(' · ')}</div>` : '<div class="msg ok">Checked here: every trade is possible with the holdings and cash.</div>'}
    <h3>Before and after (measured here from the price data)</h3><div class="tw"><table class="tbl"><thead><tr><th class="txt">Metric</th><th>Before</th><th>After</th><th>Claude said</th></tr></thead><tbody>${rbMetricRows(preM, postM, ppm)}</tbody></table></div>
    ${block('Constraint check', cc)}${block('Sector exposures (Claude)', P.sector_exposures_pre_post)}${block('Factor tilts (Claude)', P.factor_exposures)}${block('Tax note', tx)}${block('Execution', ex)}${block('Full answer (JSON)', P)}
    <p class="sub">Ask a follow-up above to change the proposal; the conversation continues from this answer.</p>`;
}

/* ================= C. forensic accounting screen ================= */
const FX_FIN = k => ['bankA', 'bankB', 'bankC', 'mfi', 'life', 'nonlife', 'invest'].includes(k);
const fyEnd = fy => { const m = /^(\d{4})\/(\d{2})$/.exec(fy || ''); return m ? (+m[1] + 1 - 57) + '-07-16' : null; };   // BS fiscal year ends mid-July (Asar end)
function fxPanel(sym) {
  const rows = (ds('company_financials')?.rows || []).filter(r => r.symbol === sym && r.approved !== false).sort((a, b) => a.fy < b.fy ? -1 : 1);
  const by = new Map(); rows.forEach(r => by.set(r.fy, {...(by.get(r.fy) || {}), ...r})); const ys = [...by.values()].slice(-6);
  const g = (r, k) => isNum(r[k]) ? r[k] : null, sga = r => isNum(r.sga) ? r.sga : isNum(r.personnel) || isNum(r.other_opex) ? (r.personnel || 0) + (r.other_opex || 0) : null;
  const div = (a, b) => isNum(a) && isNum(b) && b !== 0 ? a / b : null;
  return ys.map((r, i) => { const p = ys[i - 1] || null, rev = g(r, 'revenue') ?? g(r, 'op_income'), revP = p && (g(p, 'revenue') ?? g(p, 'op_income'));
    const gm = r2 => { const rv = g(r2, 'revenue'), c = g(r2, 'cogs'); return isNum(rv) && isNum(c) && rv ? (rv - c) / rv : isNum(r2.gross_profit) && rv ? r2.gross_profit / rv : null; };
    const o = {fy: r.fy, revenue: rev, net_profit: g(r, 'net_profit'), cfo: g(r, 'cfo'), total_assets: g(r, 'total_assets'), gross_margin: gm(r), sga_pct: div(sga(r), rev),
      dso: div(g(r, 'receivables'), rev) != null ? div(g(r, 'receivables'), rev) * 365 : null, dio: div(g(r, 'inventories'), g(r, 'cogs')) != null ? div(g(r, 'inventories'), g(r, 'cogs')) * 365 : null, dpo: div(g(r, 'payables'), g(r, 'cogs')) != null ? div(g(r, 'payables'), g(r, 'cogs')) * 365 : null,
      cash_conversion: div(g(r, 'cfo'), g(r, 'net_profit')), accruals: isNum(r.net_profit) && isNum(r.cfo) && isNum(r.total_assets) ? (r.net_profit - r.cfo) / ((r.total_assets + (p && isNum(p.total_assets) ? p.total_assets : r.total_assets)) / 2) : null};
    /* Altman Z'' (emerging-market / non-manufacturer version, no market value): 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4 */
    const ta = g(r, 'total_assets'), x1 = div(isNum(r.current_assets) && isNum(r.current_liabilities) ? r.current_assets - r.current_liabilities : null, ta), x2 = div(g(r, 'retained_earnings'), ta),
      x3 = div(g(r, 'ebit') ?? (isNum(r.pbt) && isNum(r.finance_cost) ? r.pbt + r.finance_cost : null), ta), x4 = div(g(r, 'total_equity'), g(r, 'total_liabilities'));
    o.z = [x1, x2, x3, x4].every(isNum) ? 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4 : null;
    /* Beneish M-Score, 8 variables (Beneish 1999): needs this year and the year before */
    if (p) { const recS = (a) => div(g(a, 'receivables'), g(a, 'revenue')), aq = a => isNum(a.current_assets) && isNum(a.ppe) && isNum(a.total_assets) ? 1 - (a.current_assets + a.ppe) / a.total_assets : null,
        dep = a => isNum(a.depreciation) && isNum(a.ppe) ? a.depreciation / (a.depreciation + a.ppe) : null, lev = a => isNum(a.current_liabilities) && isNum(a.total_assets) ? (a.current_liabilities + (a.borrowings || 0)) / a.total_assets : null;
      const v = {DSRI: div(recS(r), recS(p)), GMI: div(gm(p), gm(r)), AQI: div(aq(r), aq(p)), SGI: div(g(r, 'revenue'), g(p, 'revenue')), DEPI: div(dep(p), dep(r)), SGAI: div(div(sga(r), g(r, 'revenue')), div(sga(p), g(p, 'revenue'))), LVGI: div(lev(r), lev(p)), TATA: o.accruals != null && isNum(r.total_assets) ? (r.net_profit - r.cfo) / r.total_assets : null};
      o.beneish = v; o.m = Object.values(v).every(isNum) ? -4.84 + 0.92 * v.DSRI + 0.528 * v.GMI + 0.404 * v.AQI + 0.892 * v.SGI + 0.115 * v.DEPI - 0.172 * v.SGAI + 4.679 * v.TATA - 0.327 * v.LVGI : null; o.mMissing = Object.entries(v).filter(([, x]) => !isNum(x)).map(([k]) => k); }
    o.revenue_growth = div(rev, revP) != null ? div(rev, revP) - 1 : null; return o; });
}
function fxFlags(sym, panel, useAi = true) {
  const f = aiLatestFund().get(sym) || {}, kind = FH_KIND(f.sector), L = panel[panel.length - 1] || {}, fl = [];
  if (!FX_FIN(kind)) { if (isNum(L.m) && L.m > -1.78) fl.push(`M-Score ${fmt(L.m, 2)} > -1.78`); if (isNum(L.z) && L.z < 1.1) fl.push(`Z'' ${fmt(L.z, 2)} < 1.1 (distress)`); }
  if (isNum(L.accruals) && L.accruals > 0.1) fl.push(`accruals ${aiPct(L.accruals)} of assets`); if (isNum(L.cash_conversion) && L.net_profit > 0 && L.cash_conversion < 0.5) fl.push(`cash conversion ${fmt(L.cash_conversion, 2)}`);
  const a = useAi ? AIT.fx.ai[sym] : null; if (a && isNum(+a.composite_risk_score) && +a.composite_risk_score >= 7) fl.push(`AI risk ${a.composite_risk_score}/10`);
  return {flags: fl, high: fl.length >= 2 || (a && +a.composite_risk_score >= 7), kind, sector: f.sector};
}
function renderForensic() {
  const p = $('#p-forensic'), S = AIT.fx, all = uniq([...(ds('company_financials')?.rows || []).filter(r => r.approved !== false).map(r => r.symbol)]).sort();
  p.innerHTML = aiHead('Forensic accounting screen', 'Beneish M-Score, Altman Z\'\' and accruals from the approved statements; Claude compares the management commentary with the numbers; a backtest checks what the flagged names did next. ' + aiNote) + `
  <div class="card wide"><h2>1. Universe (up to 20 companies)</h2><p class="sub">${all.length} companies have approved annual statements. Beneish and Altman need sales, receivables, current assets and liabilities, PP&E, depreciation, retained earnings and cash flow: they suit manufacturing, trading, hotels and hydropower, not banks or insurers (shown as n/a, the AI review still works).</p>
    <div class="form" style="grid-template-columns:2fr 1fr"><label>Companies<input id="fxPick" list="fxAll" placeholder="Type a symbol and press Enter"></label><datalist id="fxAll">${all.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label>Add a whole sector<select id="fxSec"><option value="">–</option>${uniq([...aiLatestFund().values()].filter(f => all.includes(f.symbol)).map(f => f.sector).filter(Boolean)).sort().map(s => `<option>${esc(s)}</option>`).join('')}</select></label></div>
    <div class="ctrls" id="fxChips" style="flex-wrap:wrap;gap:6px;margin-top:8px"></div><div class="msg" id="fxMsg"></div></div>
  <div class="card wide"><div class="chead"><div><h2>2. Screen</h2><p class="sub">Latest year of each company. High risk = two or more red flags, or an AI risk score of 7+. Thresholds: M-Score above -1.78 (Beneish 1999), Z'' below 1.1 (Altman, non-manufacturers), accruals above 10% of assets, operating cash below half of profit.</p></div><div class="ctrls"><button class="btn small ghost" id="fxXls">Excel ⤓</button></div></div><div class="tw" id="fxTbl"></div></div>
  <div class="card wide"><h2>3. Management commentary (MD&A) and AI review</h2><p class="sub">Paste the directors' report / MD&A or call notes for a company (or upload .txt), then let Claude look for gaps between what management says and the numbers.</p>
    <div class="form"><label>Company<select id="fxSym"></select></label><label class="wide">Commentary<textarea id="fxText" rows="6"></textarea></label><label class="wide">Restatements or audit qualifications (optional)<input id="fxRest" placeholder="e.g. 2080/81 figures restated; auditor emphasis of matter on receivables"></label>
      <div class="actions"><label class="btn small ghost" for="fxFile">Upload .txt<input id="fxFile" type="file" data-lib="own" accept=".txt,.md" hidden></label><button class="btn small primary" id="fxRun">Review with Claude</button></div></div><div class="msg" id="fxRMsg"></div><div id="fxAi"></div></div>
  <div class="card wide"><div class="chead"><div><h2>4. Backtest: what did flagged names do next?</h2><p class="sub">For each company-year, the 12 months after the annual report was likely public (fiscal-year end + the lag below), against its NEPSE sector index (NEPSE if none).</p></div>
    <div class="ctrls"><label class="sub">Report lag (days) <input id="fxLag" type="number" value="${S.lag}" style="width:80px"></label></div></div><div id="fxBt"></div></div>`;
  aiWireBack(p);
  const addSym = s => { s = String(s || '').toUpperCase().trim(); if (!s) return; if (!all.includes(s)) return msg('#fxMsg', `${s} has no approved annual statements.`, 'err'); if (S.syms.includes(s)) return; if (S.syms.length >= 20) return msg('#fxMsg', 'Up to 20 companies.', 'err'); S.syms.push(s); msg('#fxMsg', ''); fxDraw(); };
  $('#fxPick').onkeydown = e => { if (e.key === 'Enter') { addSym(e.target.value); e.target.value = ''; } }; $('#fxPick').onchange = e => { if (all.includes(e.target.value.toUpperCase())) { addSym(e.target.value); e.target.value = ''; } };
  $('#fxSec').onchange = e => { [...aiLatestFund().values()].filter(f => f.sector === e.target.value && all.includes(f.symbol)).forEach(f => addSym(f.symbol)); e.target.value = ''; };
  $('#fxFile').onchange = async e => { const f = e.target.files[0]; if (f) $('#fxText').value = await aiReadText(f); e.target.value = ''; };
  $('#fxSym').onchange = () => { $('#fxText').value = S.text[$('#fxSym').value] || ''; fxDrawAi(); };
  $('#fxText').oninput = () => { S.text[$('#fxSym').value] = $('#fxText').value; };
  $('#fxRun').onclick = fxRun; $('#fxLag').onchange = e => { S.lag = +e.target.value || 180; fxBacktest(); };
  $('#fxXls').onclick = () => aiXls('Forensic_screen', [['Screen', [['Symbol', 'Sector', 'FY', 'M-Score', 'Z\'\'', 'Accruals', 'Cash conversion', 'DSO', 'DIO', 'DPO', 'Gross margin', 'SG&A %', 'AI risk', 'Flags', 'High risk'],
    ...S.syms.map(s => { const P = fxPanel(s), L = P[P.length - 1] || {}, F = fxFlags(s, P); return [s, F.sector, L.fy, L.m, L.z, L.accruals, L.cash_conversion, L.dso, L.dio, L.dpo, L.gross_margin, L.sga_pct, S.ai[s]?.composite_risk_score, F.flags.join('; '), F.high ? 'yes' : '']; })]],
    ['Ratio panels', [['Symbol', 'FY', 'Revenue', 'Net profit', 'CFO', 'M-Score', 'DSRI', 'GMI', 'AQI', 'SGI', 'DEPI', 'SGAI', 'LVGI', 'TATA', 'Z\'\'', 'Accruals', 'DSO', 'DIO', 'DPO', 'Gross margin', 'SG&A %', 'Cash conversion'],
      ...S.syms.flatMap(s => fxPanel(s).map(o => [s, o.fy, o.revenue, o.net_profit, o.cfo, o.m, ...['DSRI', 'GMI', 'AQI', 'SGI', 'DEPI', 'SGAI', 'LVGI', 'TATA'].map(k => o.beneish?.[k]), o.z, o.accruals, o.dso, o.dio, o.dpo, o.gross_margin, o.sga_pct, o.cash_conversion]))]],
    ['AI gaps', [['Symbol', 'Gap', 'Metric trend', 'Management claim', 'Severity', 'Pattern', 'Diligence step'], ...S.syms.flatMap(s => (S.ai[s]?.gaps || []).map(g => [s, g.gap_id, g.metric_trend, typeof g.contradictory_management_claim === 'string' ? g.contradictory_management_claim : JSON.stringify(g.contradictory_management_claim), g.severity_score, g.fraud_pattern_match, g.recommended_diligence_step]))]],
    ['Backtest', S.btAoa || [['Run the screen first']]]]);
  fxDraw();
}
function fxDraw() {
  const S = AIT.fx, host = $('#fxTbl'); if (!host) return;
  $('#fxChips').innerHTML = S.syms.map(s => `<span class="pill">${esc(s)} <button class="btn small ghost" data-rm="${esc(s)}" style="padding:0 4px">✕</button></span>`).join('') || '<span class="sub">No companies yet.</span>';
  $('#fxChips').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.syms = S.syms.filter(x => x !== b.dataset.rm); fxDraw(); });
  const sel = $('#fxSym'), cur = sel.value; sel.innerHTML = S.syms.map(s => `<option ${s === cur ? 'selected' : ''}>${esc(s)}</option>`).join(''); if (sel.value !== cur) $('#fxText').value = S.text[sel.value] || '';
  const R = S.syms.map(s => { const P = fxPanel(s); return {s, P, L: P[P.length - 1] || {}, F: fxFlags(s, P)}; }), nHigh = R.filter(r => r.F.high).length;
  host.innerHTML = S.syms.length ? `<p class="sub"><b>${nHigh}</b> of ${R.length} companies flagged high risk.</p><table class="tbl"><thead><tr><th class="txt">Symbol</th><th>FY</th><th>M-Score</th><th>Z''</th><th>Accruals</th><th>Cash conv.</th><th>DSO</th><th>DIO</th><th>DPO</th><th>Gross margin</th><th>SG&A %</th><th>AI risk</th><th class="txt">Flags</th></tr></thead><tbody>
    ${R.map(({s, L, F}) => { const fin = FX_FIN(F.kind); return `<tr${F.high ? ' style="background:var(--neg-soft, rgba(220,38,38,.08))"' : ''}><td class="txt"><b>${esc(s)}</b><div class="sub">${esc(F.sector || '')}</div></td><td>${esc(L.fy || '–')}</td>
      <td class="num ${!fin && isNum(L.m) && L.m > -1.78 ? 'neg' : ''}" title="${L.mMissing?.length ? 'Missing: ' + L.mMissing.join(', ') : ''}">${fin ? 'n/a' : aiN(L.m)}</td><td class="num ${fin || !isNum(L.z) ? '' : L.z < 1.1 ? 'neg' : L.z > 2.6 ? 'pos' : ''}">${fin ? 'n/a' : aiN(L.z)}</td><td class="num ${isNum(L.accruals) && L.accruals > 0.1 ? 'neg' : ''}">${aiPct(L.accruals)}</td><td class="num">${aiN(L.cash_conversion)}</td>
      <td class="num">${aiN(L.dso, 0)}</td><td class="num">${aiN(L.dio, 0)}</td><td class="num">${aiN(L.dpo, 0)}</td><td class="num">${aiPct(L.gross_margin)}</td><td class="num">${aiPct(L.sga_pct)}</td><td class="num">${S.ai[s] ? esc(String(S.ai[s].composite_risk_score ?? '–')) : '–'}</td>
      <td class="txt" style="white-space:normal">${F.flags.length ? `<span class="neg">${F.flags.map(esc).join(' · ')}</span>` : '<span class="sub">none</span>'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">Add companies above.</div>';
  fxDrawAi(); fxBacktest();
}
async function fxRun() {
  const S = AIT.fx, sym = $('#fxSym').value, text = ($('#fxText').value || '').trim(); if (!sym) return msg('#fxRMsg', 'Add a company first.', 'err'); if (text.length < 200) return msg('#fxRMsg', 'Paste the management commentary (at least a few paragraphs).', 'err');
  S.text[sym] = text; const P = fxPanel(sym), F = fxFlags(sym, P), r4 = v => isNum(v) ? Math.round(v * 1e4) / 1e4 : null;
  const panel = P.map(o => ({fiscal_year: o.fy, revenue: o.revenue, net_profit: o.net_profit, operating_cash_flow: o.cfo, total_assets: o.total_assets, beneish_m_score: r4(o.m), beneish_components: o.beneish ? Object.fromEntries(Object.entries(o.beneish).map(([k, v]) => [k, r4(v)])) : null,
    altman_z_double_prime: r4(o.z), accruals_ratio: r4(o.accruals), dso_days: r4(o.dso), dio_days: r4(o.dio), dpo_days: r4(o.dpo), gross_margin: r4(o.gross_margin), sga_pct_revenue: r4(o.sga_pct), cash_conversion_ratio: r4(o.cash_conversion), revenue_growth: r4(o.revenue_growth)}));
  const content = `Company: ${sym} (NEPSE), sector: ${F.sector || 'unknown'}${FX_FIN(F.kind) ? ' (a financial company: Beneish and Altman do not apply; judge with the other figures)' : ''}.\n\nQUANTITATIVE RATIO PANEL (fiscal years in Bikram Sambat, ending mid-July)\n${JSON.stringify(panel)}\n\nRESTATEMENT HISTORY\n${$('#fxRest').value.trim() || 'None reported'}\n\nMANAGEMENT COMMENTARY (MD&A / directors' report / call notes)\n${text}`;
  $('#fxRun').disabled = true; msg('#fxRMsg', `Claude is reviewing ${sym} (up to a minute)…`);
  try { const j = await aiCall('forensic', content); S.ai[sym] = aiJson(j.text); msg('#fxRMsg', ''); fxDraw(); } catch (e) { msg('#fxRMsg', e.message, 'err'); }
  $('#fxRun').disabled = false;
}
function fxDrawAi() {
  const S = AIT.fx, sym = $('#fxSym')?.value, a = S.ai[sym], host = $('#fxAi'); if (!host) return;
  if (!a) { host.innerHTML = ''; return; } const gaps = a.gaps || [];
  host.innerHTML = `<h3>${esc(sym)}: AI risk ${esc(String(a.composite_risk_score ?? '–'))}/10</h3>${a.recommendation ? `<p style="white-space:pre-wrap"><b>Short thesis or pass:</b> ${esc(a.recommendation)}</p>` : ''}
    ${gaps.length ? `<div class="tw"><table class="tbl"><thead><tr><th>#</th><th class="txt">Numbers</th><th class="txt">Management said</th><th>Severity</th><th class="txt">Pattern</th><th class="txt">How to check</th></tr></thead><tbody>${gaps.map(g => `<tr><td>${esc(String(g.gap_id ?? ''))}</td><td class="txt" style="white-space:normal">${esc(g.metric_trend || '')}</td><td class="txt" style="white-space:normal">${esc(typeof g.contradictory_management_claim === 'string' ? g.contradictory_management_claim : [g.contradictory_management_claim?.quote, g.contradictory_management_claim?.context, g.contradictory_management_claim?.source].filter(Boolean).join(' · '))}</td>
      <td class="num ${+g.severity_score >= 7 ? 'neg' : ''}">${esc(String(g.severity_score ?? ''))}</td><td class="txt">${esc(String(g.fraud_pattern_match || '').replace(/_/g, ' '))}</td><td class="txt" style="white-space:normal">${esc(g.recommended_diligence_step || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">No narrative-versus-numbers gaps found.</p>'}
    <p class="sub">The quotes come from the text you pasted; check each one against the source before relying on it.</p>`;
}
function fxBacktest() {
  const S = AIT.fx, host = $('#fxBt'); if (!host) return; const out = [];
  S.syms.forEach(s => { const P = fxPanel(s), F = aiLatestFund().get(s) || {}, idx = SECTOR_IDX[F.sector] && aiBars().get(SECTOR_IDX[F.sector]) ? SECTOR_IDX[F.sector] : 'NEPSE';
    P.forEach((o, i) => { const end = fyEnd(o.fy); if (!end) return; const d0 = new Date(Date.parse(end) + S.lag * 864e5).toISOString().slice(0, 10), a = aiRet(s, d0, 245), b = aiRet(idx, d0, 245);
      const fl = fxFlags(s, P.slice(0, i + 1), false); /* what the numbers said then: the AI review is about today's text */ out.push({s, fy: o.fy, d0, idx, r: a?.r, ri: b?.r, ex: a && b ? a.r - b.r : null, high: fl.high, flags: fl.flags.join('; ')}); }); });
  const done = out.filter(o => isNum(o.ex)), fl = done.filter(o => o.high), under = fl.filter(o => o.ex < -0.25), rest = done.filter(o => !o.high);
  S.btAoa = [['Symbol', 'FY', 'From', 'Index', '12-month return', 'Index return', 'Excess', 'Flagged', 'Flags'], ...out.map(o => [o.s, o.fy, o.d0, o.idx, o.r, o.ri, o.ex, o.high ? 'yes' : '', o.flags])];
  host.innerHTML = !S.syms.length ? '<div class="empty">Add companies above.</div>' : !done.length ? '<div class="empty">No company-year has 12 months of price data after its report date yet.</div>' :
    `<p class="sub"><b>${fl.length}</b> flagged company-years with a full 12 months afterwards: <b>${under.length}</b> underperformed their sector by more than 25 points; average excess return ${aiPct(QC.mean(fl.map(o => o.ex)))} (not flagged: ${aiPct(QC.mean(rest.map(o => o.ex)))} over ${rest.length}). ${fl.length < 10 ? 'Too few cases to conclude anything statistically.' : ''}</p>
    <div class="tw" style="max-height:360px;overflow:auto"><table class="tbl"><thead><tr><th class="txt">Symbol</th><th>FY</th><th>From</th><th>Index</th><th>12-mo return</th><th>Index</th><th>Excess</th><th class="txt">Flags then</th></tr></thead><tbody>${out.map(o => `<tr${o.high ? ' style="background:var(--neg-soft, rgba(220,38,38,.08))"' : ''}><td class="txt"><b>${esc(o.s)}</b></td><td>${esc(o.fy)}</td><td>${o.d0}</td><td>${esc(o.idx)}</td><td class="num">${aiPct(o.r)}</td><td class="num">${aiPct(o.ri)}</td><td class="num ${!isNum(o.ex) ? '' : o.ex < -0.25 ? 'neg' : o.ex > 0 ? 'pos' : ''}">${aiPct(o.ex)}</td><td class="txt" style="white-space:normal">${esc(o.flags || '–')}</td></tr>`).join('')}</tbody></table></div>`;
}
