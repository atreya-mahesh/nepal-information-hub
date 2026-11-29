/* Nepal Information Hub — Macroeconomic Indicators › source pages.
   Everything the online-source updater collected (scrapers/sources_update.py → data/sources/catalog.json) is shown
   here directly, without a manual "publish" step: datasets as charts and tables with a period range and downloads,
   web tables, and downloaded documents (PDF / Excel). Each page is a set of folders: source group → dataset. */
'use strict';
const SRCP = [
  ['gx-data', 'Other datasets', 'IMF, World Bank and National Statistics Office (national data portal, census) data on Nepal.', /nso|national statistics|census|national data|world bank|\bwb|imf|wto/i],
  ['gx-ins', 'Insurance', 'Nepal Insurance Authority: industry statistics, indicators and notices.', /insurance|\bnia\b/i],
  ['gx-px', 'Gold, silver & fuel', 'Daily gold and silver rates (FENEGOSIDA) and fuel prices (Nepal Oil Corporation): petrol, diesel, kerosene, aviation fuel and LP gas.', /^prices\b|gold_silver|fuel_prices|gold-silver|fuel-prices/i],
  ['gx-health', 'Health', 'World Health Organization data on Nepal: the Global Health Observatory and the data files (ZIP) published on who.int, opened and charted.', /\bwho\b|health|\bgho\b/i]];
const SP_ALIAS = {'gx-nso': 'gx-data', 'gx-intl': 'gx-data'};
const SP = {cat: null, sel: {}, cache: new Map(), cats: {}, col: {}, from: {}, to: {}, view: {}, q: {}};
async function spCatalog(force) { if (SP.cat && !force) return SP.cat; SP.cat = (await srcJson('data/sources/catalog.json')) || {datasets: [], tables: [], items: [], sources: []}; return SP.cat; }
function spPageOf(groupText) { const g = groupText || ''; if (/^prices\b|gold_silver|fuel_prices|gold-silver|fuel-prices/i.test(g)) return 'gx-px'; if (/\bwho\b|\bgho\b/i.test(g)) return 'gx-health'; const rx = k => SRCP.find(x => x[0] === k)[3]; if (rx('gx-data').test(g)) return 'gx-data'; if (rx('gx-ins').test(g)) return 'gx-ins'; if (rx('gx-health').test(g)) return 'gx-health'; return null; }
function spContent(key) {
  const c = SP.cat, srcG = Object.fromEntries((c.sources || []).map(s => [s.id, (s.group || '') + ' ' + s.id])), srcName = Object.fromEntries((c.sources || []).map(s => [s.id, s.name || s.id]));
  const dsets = (c.datasets || []).filter(d => spPageOf((d.group || '') + ' ' + d.id) === key);
  const seen = new Set(), tables = (c.tables || []).filter(t => { if (spPageOf(srcG[t.src] || t.src) !== key || t.rows < 2 || t.cols < 2 || /menu|navigation|login|search|contact|footer|copyright/i.test(t.title || '')) return false; const sig = (t.title || '') + '|' + t.rows + '|' + t.cols; if (seen.has(sig)) return false; seen.add(sig); return true; });
  const docs = (c.items || []).filter(x => (x.path || x.url) && spPageOf(srcG[x.src] || x.src) === key && !['zip', 'xlsx', 'xls', 'xlsm', 'csv', 'ods'].includes((x.ext || '').toLowerCase()));   // spreadsheets and zips are shown as data above
  return {dsets, tables, docs, srcName};
}
async function spDs(e) { if (SP.cache.has(e.path)) return SP.cache.get(e.path); const d = await srcJson(e.path); if (!d || !Array.isArray(d.rows)) return null;
  const nd = {id: d.id, title: d.title, group: d.group || 'Other', period: d.period || 'date', cols: d.cols, keys: d.keys || [d.cols[0].k], rows: d.rows, source: d.source || '', unit: d.unit || '', note: d.note || '', updated: d.updated || '', file: d.file || ''}; sortRows(nd); SP.cache.set(e.path, nd); return nd; }
async function renderSrcPage(key) {
  key = SP_ALIAS[key] || key;
  const meta = SRCP.find(x => x[0] === key), p = $('#p-' + key);
  Object.keys(R).filter(k => k.startsWith('gx-')).forEach(k => { const o = k !== key && document.getElementById('p-' + k); if (o) o.innerHTML = ''; });   // the pages share element ids
  p.innerHTML = `<div class="card wide"><h2>${esc(meta[1])}</h2><p class="sub">Loading…</p></div>`;
  await spCatalog(); const C = spContent(key);
  if (!C.dsets.length && !C.tables.length && !C.docs.length) { p.innerHTML = `<div class="card wide"><h2>${esc(meta[1])}</h2><p class="sub">${esc(meta[2])}</p><div class="empty">No data collected for this page yet.${IS_ADMIN ? ' Run the online-source updater (Data › Online sources, or update-sources-windows.bat).' : ''}</div></div>`; return; }
  const folders = new Map(), put = (f, item, sub) => { if (!folders.has(f)) folders.set(f, []); item.sub = sub || ''; folders.get(f).push(item); };
  const isX = x => /\/(xls|zip)_[^/]+$/.test(x.path || '');   // came from an Excel / CSV / ZIP file
  const tb = t => ({kind: 'tb', id: 't:' + t.path, title: t.title || 'Table', n: t.rows, e: t}), dsI = d => ({kind: 'ds', id: 'd:' + d.path, title: d.title, n: d.rows, e: d});
  if (key === 'gx-data') {   // IMF → World Bank → NSO (→ WTO), each with its own sub-folders
    const SECS = [['IMF', /imf/i], ['World Bank', /world bank|\bwb/i], ['NSO', /nso|national statistics|census|national data/i], ['WTO', /wto/i]], secOf = txt => (SECS.find(([, rx]) => rx.test(txt)) || ['Other'])[0];
    SECS.forEach(([n]) => folders.set(n, []));
    C.dsets.slice().sort((a, b) => a.title.localeCompare(b.title)).forEach(d => { const sec = secOf((d.group || '') + ' ' + d.id); put(sec, dsI(d), isX(d) ? 'Excel data' : String(d.group || '').replace(/^NSO:\s*/, '').replace(/^(World Bank|IMF|WTO)\s*[:·-]?\s*/i, '') || 'Data'); });
    C.tables.forEach(t => { const g = SP.cat.sources?.find(x => x.id === t.src); put(secOf((g?.group || '') + ' ' + t.src), tb(t), isX(t) ? 'Excel data' : 'Web tables · ' + (C.srcName[t.src] || t.src)); });
    [...folders.keys()].forEach(k => { if (!folders.get(k).length) folders.delete(k); });
  } else {
    C.tables.filter(isX).forEach(t => put('Excel data', tb(t)));
    C.dsets.filter(isX).forEach(d => put('Excel data', dsI(d)));
    C.dsets.filter(d => !isX(d)).sort((a, b) => String(a.group).localeCompare(String(b.group)) || a.title.localeCompare(b.title)).forEach(d => put(String(d.group || 'Datasets').replace(/^NSO:\s*/, 'NSO · '), dsI(d)));
    C.tables.filter(t => !isX(t)).forEach(t => put('Web tables · ' + (C.srcName[t.src] || t.src), tb(t)));
  }
  const all = [...folders.values()].flat(); if (!SP.sel[key] || !all.some(x => x.id === SP.sel[key])) SP.sel[key] = all[0]?.id;
  p.innerHTML = `<div class="card wide"><h2>${esc(meta[1])}</h2><p class="sub">${esc(meta[2])} ${fmt(C.dsets.length + C.tables.length, 0)} data sets · ${fmt(C.docs.length, 0)} documents${SP.cat.updated ? ` · collected ${esc(String(SP.cat.updated).slice(0, 10))}` : ''}.</p></div>
    ${all.length ? `<h3 style="margin:4px 0 -6px">Charts & data <span class="sub">— pick a data set; every chart and table downloads to Excel</span></h3>
    <div style="display:grid;grid-template-columns:minmax(240px,320px) 1fr;gap:18px;align-items:start" class="sp-grid">
      <div class="card" style="position:sticky;top:12px"><input type="search" id="spQ" placeholder="Search data sets" value="${esc(SP.q[key] || '')}" style="width:100%"><div id="spTree" style="max-height:72vh;overflow:auto;margin-top:8px"></div></div>
      <div id="spView" style="display:grid;gap:18px;min-width:0"></div></div>` : ''}
    ${C.docs.length ? `<div class="card wide" id="spDocs"></div>` : ''}`;
  const tree = () => { const q = (SP.q[key] || '').toLowerCase(), link = x => `<a href="#" data-sp="${esc(x.id)}" style="display:block;padding:3px 0;${x.id === SP.sel[key] ? 'font-weight:700' : ''}">${x.kind === 'tb' ? '▦' : '📈'} ${esc(x.title)}${x.n ? ` <span class="sub">${fmt(x.n, 0)}</span>` : ''}</a>`;
    $('#spTree').innerHTML = [...folders.entries()].map(([f, list]) => { const hit = list.filter(x => !q || (x.title + ' ' + f + ' ' + x.sub).toLowerCase().includes(q)); if (!hit.length) return '';
      const open = q || hit.some(x => x.id === SP.sel[key]) || folders.size <= 3, subs = uniq(hit.map(x => x.sub));
      const inner = subs.length > 1 ? subs.map(sb => { const h = hit.filter(x => x.sub === sb); return `<details ${q || h.some(x => x.id === SP.sel[key]) ? 'open' : ''} style="margin:2px 0"><summary style="cursor:pointer;padding:3px 0">📂 ${esc(sb || 'Data')} <span class="sub">(${h.length})</span></summary><div style="padding-left:14px">${h.slice(0, 400).map(link).join('')}</div></details>`; }).join('') : hit.slice(0, 400).map(link).join('');
      return `<details ${open ? 'open' : ''} style="margin-bottom:6px"><summary style="cursor:pointer;font-weight:700;padding:4px 0">📁 ${esc(f)} <span class="sub">(${hit.length})</span></summary><div style="padding-left:12px">${inner}</div></details>`; }).join('') || '<p class="sub">Nothing matches.</p>';
    $('#spTree').querySelectorAll('[data-sp]').forEach(a => a.onclick = e => { e.preventDefault(); SP.sel[key] = a.dataset.sp; tree(); view(); }); };
  const view = async () => { const it = all.find(x => x.id === SP.sel[key]), v = $('#spView'); if (!it || !v) return;
    v.innerHTML = '<div class="card wide"><p class="sub">Loading…</p></div>';
    if (it.kind === 'tb') { const j = await srcJson(it.e.path); if (!j) { v.innerHTML = '<div class="card wide"><div class="empty">Could not read this table.</div></div>'; return; } spTableView(v, j, it); return; }
    const d = await spDs(it.e); if (!d) { v.innerHTML = '<div class="card wide"><div class="empty">Could not read this dataset.</div></div>'; return; } spDsView(v, d, it.id); };
  const docs = () => { const box = $('#spDocs'); if (!box) return; const q = (SP.dq || '').toLowerCase(), list = C.docs.filter(x => !q || ((x.title || '') + ' ' + (C.srcName[x.src] || '') + ' ' + (x.ext || '')).toLowerCase().includes(q)).sort((a, b) => String(b.updated || b.first || '').localeCompare(String(a.updated || a.first || '')));
    box.innerHTML = `<div class="chead"><div><h2>Documents & information</h2><p class="sub">Reports, circulars and files (PDF, Word, Excel) collected from the source websites — ${fmt(C.docs.length, 0)} items, newest first.</p></div><div class="ctrls"><input type="search" id="spDq" placeholder="Search documents" value="${esc(SP.dq || '')}"></div></div>
      <div class="tbl scroll" style="max-height:560px"><table><thead><tr><th class="txt">Title</th><th class="txt">Source</th><th class="txt">Type</th><th>Size</th><th class="txt">Date</th><th class="txt"></th></tr></thead><tbody>${list.slice(0, 600).map(x => `<tr><td class="txt">${esc(x.title || (x.path || x.url).split('/').pop())}</td><td class="txt">${esc(C.srcName[x.src] || x.src)}</td><td class="txt">${esc((x.ext || '').toUpperCase())}</td><td class="num">${fmtSize(x.size)}</td><td class="txt">${esc(x.updated || x.first || '')}</td>
        <td class="txt">${x.path ? `<a class="btn small" href="${esc(x.path)}" target="_blank" rel="noopener" download>Download</a>` : ''} ${x.url ? `<a class="btn small" href="${esc(x.url)}" target="_blank" rel="noopener">Source ↗</a>` : ''}</td></tr>`).join('') || '<tr><td class="txt" colspan="6">Nothing matches.</td></tr>'}</tbody></table></div>`;
    $('#spDq').oninput = e => { SP.dq = e.target.value; const pos = e.target.selectionStart; docs(); const n = $('#spDq'); n.focus(); n.setSelectionRange(pos, pos); }; };
  if (all.length) { $('#spQ').oninput = e => { SP.q[key] = e.target.value; tree(); }; tree(); view(); }
  docs();
}
/* web table: chart when it has numeric columns, table below (top to bottom), Excel first */
function spTableView(v, j, it) {
  const t = T(), toN = x => { const s = String(x ?? '').replace(/[,\s%]/g, '').replace(/^\((.*)\)$/, '-$1'); return s !== '' && isFinite(+s) ? +s : null; };
  const numC = j.cols.map((_, i) => i).filter(i => i > 0 && j.rows.filter(r => toN(r[i]) !== null).length >= Math.max(2, j.rows.length * 0.6));
  v.innerHTML = `<div class="card wide"><div class="chead"><div><h2>${esc(j.title || it.title)}</h2><p class="sub">${fmt(j.rows.length, 0)} rows${j.page ? ` · from <a href="${esc(j.page)}" target="_blank" rel="noopener">${esc(j.page.replace(/^https?:\/\//, '').slice(0, 70))}</a>` : ''}</p></div><div class="ctrls"><button class="btn small accent" id="spXls">Excel</button><button class="btn small" id="spCsv">CSV</button>${j.file ? `<a class="btn small" href="${esc(j.file)}" download target="_blank" rel="noopener">Original file</a>` : ''}</div></div>
    ${numC.length ? '<div class="cv tall"><canvas id="spC"></canvas></div>' : ''}
    <div class="tbl scroll" style="max-height:60vh"><table><thead><tr>${j.cols.map((c, i) => `<th class="${numC.includes(i) ? '' : 'txt'}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${j.rows.slice(0, 2000).map(r => `<tr>${j.cols.map((_, i) => `<td class="${numC.includes(i) ? 'num' : 'txt'}">${typeof r[i] === 'number' ? fmtAuto(r[i]) : esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  if (numC.length) { const rows = j.rows.filter(r => String(r[0] ?? '').trim() && !/^(total|grand total|जम्मा|कुल)/i.test(String(r[0]).trim())).slice(0, 40);
    mk('spC', {type: 'bar', data: {labels: rows.map(r => String(r[0]).slice(0, 40)), datasets: numC.slice(0, 6).map((i, k) => ({label: String(j.cols[i]), data: rows.map(r => toN(r[i])), backgroundColor: t.s[k % t.s.length]}))}, options: {indexAxis: rows.length > 12 ? 'y' : 'x', plugins: {legend: {position: 'bottom'}}, scales: {x: {ticks: {autoSkip: rows.length <= 12}}, y: {ticks: {autoSkip: false}}}}}); }
  const aoa = [j.cols, ...j.rows]; $('#spCsv').onclick = () => spCsv(aoa, j.title); $('#spXls').onclick = () => spXls(aoa, j.title);
}
function spDsView(v, d, sid) {
  const ck = catKeys(d), cats = ck.length ? uniq(d.rows.map(r => catLabel(d, r))) : [], cols = numCols(d), per = periods(d), t = T();
  if (!SP.col[sid] || !cols.some(c => c.k === SP.col[sid])) SP.col[sid] = (cols[0] || {}).k;
  if (!SP.cats[sid]) SP.cats[sid] = cats.slice(0, ck.length ? 3 : 0); SP.cats[sid] = SP.cats[sid].filter(c => cats.includes(c));
  if (!SP.from[sid] || !per.includes(SP.from[sid])) SP.from[sid] = per[Math.max(0, per.length - 30)] || per[0]; if (!SP.to[sid] || !per.includes(SP.to[sid])) SP.to[sid] = last(per);
  v.innerHTML = `<div class="card wide"><div class="chead"><div><h2>${esc(d.title)}</h2><p class="sub">${esc(PERIOD_TYPES[d.period]?.label || d.period)} · ${esc(per[0] || '')} → ${esc(last(per) || '')}${d.unit ? ' · ' + esc(d.unit) : ''}${d.updated ? ' · updated ' + esc(d.updated) : ''}</p>${d.note ? `<p class="sub">${esc(d.note)}</p>` : ''}</div>
      <div class="ctrls"><button class="btn small accent" id="spXls">Excel</button><button class="btn small" id="spCsv">CSV</button>${d.file ? `<a class="btn small" href="${esc(d.file)}" download target="_blank" rel="noopener">Original file</a>` : ''}</div></div>
    <div class="ctrls" style="flex-wrap:wrap;gap:8px"><label class="sub" for="spF">From</label><select id="spF">${per.map(x => `<option ${x === SP.from[sid] ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><label class="sub" for="spT">To</label><select id="spT">${per.map(x => `<option ${x === SP.to[sid] ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      ${cols.length > 1 ? `<label class="sub" for="spCol">Value</label><select id="spCol">${cols.map(c => `<option value="${esc(c.k)}" ${c.k === SP.col[sid] ? 'selected' : ''}>${esc(c.label || c.k)}</option>`).join('')}</select>` : ''}</div>
    ${ck.length ? `<details class="panel" id="spCatBox" ${SP.cats[sid].length ? '' : 'open'}><summary>Indicators: ${SP.cats[sid].length} of ${fmt(cats.length, 0)} selected</summary><div><input type="search" id="spCq" placeholder="Filter indicators" style="width:100%"><div class="opchk" id="spCats" style="max-height:260px"></div><div class="actions"><button class="btn small" id="spNone">Clear</button></div></div></details>` : ''}
    <div id="spOut"></div>${d.source ? `<p class="src">Source: ${esc(d.source)}</p>` : ''}</div>`;
  const rows = () => d.rows.filter(r => { const i = per.indexOf(plabel(d, r)); return i >= per.indexOf(SP.from[sid]) && i <= per.indexOf(SP.to[sid]) && (!ck.length || SP.cats[sid].includes(catLabel(d, r))); });
  const pivot = () => { const ps = per.slice(per.indexOf(SP.from[sid]), per.indexOf(SP.to[sid]) + 1), series = ck.length ? SP.cats[sid] : cols.map(c => c.label || c.k), m = new Map();
    rows().forEach(r => { const l = plabel(d, r); if (ck.length) m.set(l + '|' + catLabel(d, r), r[SP.col[sid]]); else cols.forEach(c => m.set(l + '|' + (c.label || c.k), r[c.k])); });
    return {ps, series, val: (pp, s) => m.get(pp + '|' + s)}; };
  // chart first, then the table with periods running down the rows (vertical) and one column per indicator
  const draw = () => { const out = $('#spOut'), P = pivot();
    if (ck.length && !SP.cats[sid].length) { out.innerHTML = '<div class="empty">Tick one or more indicators above.</div>'; return; }
    out.innerHTML = `<div class="cv tall"><canvas id="spC"></canvas></div><div class="tbl scroll" style="max-height:60vh;margin-top:12px"><table><thead><tr><th class="txt">Period</th>${P.series.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>${P.ps.slice().reverse().map(pp => `<tr><td class="txt">${esc(pp)}</td>${P.series.map(s => { const x = P.val(pp, s); return `<td class="num">${isNum(x) ? fmtAuto(x) : esc(x ?? '')}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
    const sh = P.series.slice(0, 12);
    mk('spC', {type: P.ps.length < 4 ? 'bar' : 'line', data: {labels: P.ps, datasets: sh.map((s, i) => ({label: s, data: P.ps.map(pp => { const x = P.val(pp, s); return isNum(x) ? x : null; }), borderColor: t.s[i % t.s.length], backgroundColor: t.s[i % t.s.length], pointRadius: P.ps.length > 60 ? 0 : 2, borderWidth: 2, spanGaps: true}))},
      options: {plugins: {legend: {position: 'bottom'}}, scales: {x: {ticks: {maxTicksLimit: 14}}, y: {}}}}); };
  const drawCats = () => { const box = $('#spCats'); if (!box) return; const q = ($('#spCq')?.value || '').toLowerCase(), list = cats.filter(c => !q || c.toLowerCase().includes(q)).slice(0, 500);
    box.innerHTML = list.map(c => `<label><input type="checkbox" value="${esc(c)}" ${SP.cats[sid].includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('');
    box.querySelectorAll('input').forEach(i => i.onchange = () => { if (i.checked) { if (SP.cats[sid].length >= 12) { i.checked = false; return toast('Up to 12 indicators at a time.'); } SP.cats[sid].push(i.value); } else SP.cats[sid] = SP.cats[sid].filter(x => x !== i.value); $('#spCatBox summary').textContent = `Indicators: ${SP.cats[sid].length} of ${fmt(cats.length, 0)} selected`; draw(); }); };
  $('#spF').onchange = e => { SP.from[sid] = e.target.value; draw(); }; $('#spT').onchange = e => { SP.to[sid] = e.target.value; draw(); };
  if ($('#spCol')) $('#spCol').onchange = e => { SP.col[sid] = e.target.value; draw(); };
  if ($('#spCq')) { $('#spCq').oninput = drawCats; $('#spNone').onclick = () => { SP.cats[sid] = []; drawCats(); draw(); }; }
  const aoa = () => { const P = pivot(); return [['Period', ...P.series], ...P.ps.map(pp => [pp, ...P.series.map(s => P.val(pp, s) ?? '')])]; };
  $('#spCsv').onclick = () => spCsv(aoa(), d.title); $('#spXls').onclick = () => spXls(aoa(), d.title);
  drawCats(); draw();
}
const spFile = s => String(s || 'data').replace(/[^\w\-]+/g, '_').slice(0, 60);
function spCsv(aoa, title) { download(spFile(title) + '.csv', aoa.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'text/csv'); }
function spXls(aoa, title) { if (typeof XLSX === 'undefined') return spCsv(aoa, title); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Data'); XLSX.writeFile(wb, spFile(title) + '.xlsx'); }
