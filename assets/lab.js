/* Research lab: members-only workspace (sign-up / login approved in the admin portal), survey platform
   (builder, mobile form with optional geo-location, responses, Excel export), "Participate in a survey",
   "Apply as an enumerator", and the admin page. Backend: api/lab.js on the website, server.py locally.
   Loaded before app.js; defines functions only. */
'use strict';

const LABS = {tok: '', user: null, admin: false, ready: false, down: '', authTab: 'login'};
const LAB_TOOLS = ['analysis', 'study', 'quant', 'opt', 'sem', 'sbuild', 'dval', 'esent', 'rebal', 'forensic'];
const LAB_ICONS = {
  analysis: '<path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/>',
  study: '<path d="M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4"/>',
  quant: '<path d="M3 17l5-6 4 3 7-9M3 21h18"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="14" r="1"/>',
  opt: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  sem: '<rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="4" width="6" height="5" rx="1"/><rect x="9" y="15" width="6" height="5" rx="1"/><path d="M6 9v3h12V9M12 12v3"/>',
  sbuild: '<path d="M5 3h14v18H5zM8 8h1M11 8h5M8 12h1M11 12h5M8 16h1M11 16h5"/>',
  esent: '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h2M12 9h4M8 12h6"/>',
  rebal: '<path d="M12 3v18M5 7h14"/><path d="M5 7l-3 7a4 4 0 0 0 6 0zM19 7l-3 7a4 4 0 0 0 6 0z"/>',
  forensic: '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 20 20M8 10h4M10 8v4"/>',
  dval: '<path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/><path d="M12 9.5v2M10.8 10.5h2.4"/>',
  svy: '<path d="M4 5h16v11H8l-4 4zM8 9h8M8 12h5"/>',
  enum: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6M17 4l2 2 3-3"/>'};
const labIcon = (k, s = 28) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LAB_ICONS[k] || ''}</svg>`;
const LAB_DESC = {esent: 'Earnings call sentiment: Claude scores transcripts, hedge words are counted, the 5-day NEPSE reaction is measured and a regression tests the link.', rebal: 'Portfolio rebalancing assistant: say what you want in plain words; trades with risk, sector and factor exposure before and after, every proposal re-checked.', forensic: 'Forensic accounting screen: Beneish M-Score, Altman Z\'\' and accruals, Claude reads the MD&A for gaps with the numbers, and a 12-month backtest.', dval: 'Detailed valuation by industry: NRB-rule bank projections, hydropower project finance with rivers and map, insurance embedded value, trading and manufacturing DCF.', analysis: 'Upload a dataset and run descriptive statistics, tests, regressions and charts.', study: 'Step-by-step research workflow: data, diagnostics, models and a write-up.',
  quant: 'Returns, risk, portfolio and time-series models on NEPSE and your own data.', opt: 'Linear / integer optimisation and allocation problems.', sem: 'Factor analysis and structural equation models for survey data.',
  sbuild: 'Build surveys like Google Forms, collect answers on mobile (with location if you want) and export to Excel.'};
const labLabel = k => ({...BUILTIN, sbuild: 'Survey builder', dval: 'Detailed valuation models', esent: 'Earnings call sentiment', rebal: 'Portfolio rebalancing assistant', forensic: 'Forensic accounting screen'})[k] || k;

function labStoreGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function labStoreSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
async function labApi(a, body, method) {
  const h = {'Content-Type': 'application/json'};
  if (LABS.tok) h.Authorization = 'Bearer ' + LABS.tok;
  if (IS_ADMIN) { Object.assign(h, authHeaders()); const k = labStoreGet('nih-lab-admin'); if (k) h['X-Lab-Admin'] = k; }
  const get = (method || (body ? 'POST' : 'GET')) === 'GET';
  const qs = get && body ? '&' + new URLSearchParams(body).toString() : '';
  let r; try { r = await fetch('api/lab?a=' + encodeURIComponent(a) + qs, {method: get ? 'GET' : 'POST', headers: h, body: get ? undefined : JSON.stringify(body || {})}); }
  catch (e) { throw new Error('Cannot reach the research-lab service. Check your internet connection.'); }
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!j) throw new Error(location.protocol === 'file:' ? 'Open the site through start-windows.bat (server) or the website to use this.' : 'The research-lab service is not available here yet.');
  if (!j.ok) { const e = new Error(j.error || 'Request failed'); e.setup = j.setup; e.status = r.status; throw e; }
  return j;
}
async function labInit() {
  LABS.tok = labStoreGet('nih-lab-token');
  if (LABS.tok) { try { const j = await labApi('me'); LABS.user = j.user; if (!j.user) { LABS.tok = ''; labStoreSet('nih-lab-token', ''); } } catch (e) { if (e.status === 401) { LABS.tok = ''; labStoreSet('nih-lab-token', ''); } else LABS.down = e.message; } }
  if (new URLSearchParams(location.search).get('survey')) document.body.classList.add('solo');
  LABS.ready = true;
}
const labOk = () => IS_ADMIN || LABS.user?.status === 'approved';
function labLogout() { LABS.tok = ''; LABS.user = null; labStoreSet('nih-lab-token', ''); show(cur, true); }

/* ---------- gate + sign-up / login ---------- */
function labGate(k, fn) {
  if (labOk()) return fn();
  const p = document.getElementById('p-' + k) || document.getElementById(paneFor(k)); if (!p) return;
  p.innerHTML = `<div class="lab-wrap">${labAuthCard(`<b>${esc(labLabel(k))}</b> is part of the Research workspace. Sign up or log in to use it.`)}</div>`; labAuthWire(p);
}
function labAuthCard(intro) {
  const u = LABS.user;
  if (u && u.status !== 'approved') return `<div class="card lab-auth"><h2>${u.status === 'rejected' ? 'Access not approved' : 'Waiting for approval'}</h2>
    <p>Hi <b>${esc(u.name)}</b>. ${u.status === 'rejected' ? 'The administrator did not approve this account. Contact the site administrator if you think this is a mistake.' : 'Your account was created and is waiting for the administrator to approve it. Try again later.'}</p>
    <div class="ctrls"><button class="btn small" data-lab="recheck">↻ Check again</button><button class="btn small ghost" data-lab="logout">Log out</button></div><div class="msg" id="labAuthMsg"></div></div>`;
  const t = LABS.authTab;
  return `<div class="card lab-auth"><div class="lab-auth-head">${labIcon('study', 34)}<div><h2>Research workspace</h2><p class="sub">${intro || 'Data analysis, research workflow, quant, optimisation, factor & SEM and the survey builder, for registered members.'}</p></div></div>
    <div class="seg" role="tablist"><button data-lab="tab-login" aria-pressed="${t === 'login'}">Log in</button><button data-lab="tab-signup" aria-pressed="${t === 'signup'}">Sign up</button></div>
    ${t === 'login' ? `<form class="lab-form" id="labLogin" autocomplete="on">
      <label>Gmail / email<input name="email" type="email" inputmode="email" autocomplete="email" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn" type="submit">Log in</button></form>`
    : `<form class="lab-form" id="labSignup" autocomplete="on">${labPersonFields()}
      <label>Password (6+ characters)<input name="password" type="password" minlength="6" autocomplete="new-password" required></label>
      <label>Repeat password<input name="password2" type="password" minlength="6" autocomplete="new-password" required></label>
      <p class="sub">Your details are seen only by the site administrator, who approves new accounts.</p>
      <button class="btn" type="submit">Create account</button></form>`}
    <div class="msg" id="labAuthMsg">${LABS.down ? esc(LABS.down) : ''}</div></div>`;
}
const labPersonFields = () => `<label>Full name<input name="name" autocomplete="name" required maxlength="120"></label>
  <label>Gmail / email<input name="email" type="email" inputmode="email" autocomplete="email" required maxlength="160"></label>
  <label>Age<input name="age" type="number" inputmode="numeric" min="10" max="100" required></label>
  <label>College or university<input name="college" autocomplete="organization" required maxlength="200"></label>
  <label>Subject you are studying<input name="subject" required maxlength="160"></label>`;
const labFormData = f => Object.fromEntries(new FormData(f).entries());
function labAuthWire(root) {
  root.querySelectorAll('[data-lab]').forEach(b => b.onclick = async e => { e.preventDefault(); const a = b.dataset.lab;
    if (a.startsWith('tab-')) { LABS.authTab = a.slice(4); show(cur, true); }
    else if (a === 'logout') labLogout();
    else if (a === 'recheck') { try { const j = await labApi('me'); LABS.user = j.user; show(cur, true); } catch (er) { msg('#labAuthMsg', er.message, 'err'); } } });
  const done = j => { LABS.tok = j.token; LABS.user = j.user; labStoreSet('nih-lab-token', j.token); show(cur, true); };
  const lf = root.querySelector('#labLogin'); if (lf) lf.onsubmit = async e => { e.preventDefault(); msg('#labAuthMsg', 'Logging in…'); try { done(await labApi('login', labFormData(lf))); } catch (er) { msg('#labAuthMsg', er.message, 'err'); } };
  const sf = root.querySelector('#labSignup'); if (sf) sf.onsubmit = async e => { e.preventDefault(); const d = labFormData(sf);
    if (d.password !== d.password2) return msg('#labAuthMsg', 'The two passwords are different.', 'err'); delete d.password2;
    msg('#labAuthMsg', 'Creating your account…'); try { done(await labApi('signup', d)); } catch (er) { msg('#labAuthMsg', er.message, 'err'); } };
}

/* ---------- workspace (single entry for the five tools + survey builder) ---------- */
function renderWorkspace() {
  const p = $('#p-ws');
  if (!labOk()) {   // show what is inside (locked), with sign-up / login beside it
    p.innerHTML = `<div class="lab-split"><div class="card lab-peek"><div><h2>What's inside the Research workspace</h2><p class="sub">${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][LAB_TOOLS.length] || LAB_TOOLS.length} research tools for registered members. ${LABS.user ? 'Your account is waiting for approval.' : 'Sign up free (or log in) to open them.'}</p></div>
      <div class="lab-tiles">${LAB_TOOLS.map(k => `<button class="lab-tile locked" data-peek="${k}" title="Log in to open">${labIcon(k, 34)}<span class="lab-lock" aria-hidden="true">🔒</span><b>${esc(labLabel(k))}</b><span>${esc(LAB_DESC[k])}</span></button>`).join('')}</div></div>
      <div class="lab-side">${labAuthCard('Create a free account or log in. The administrator approves new accounts.')}</div></div>`;
    labAuthWire(p);
    p.querySelectorAll('[data-peek]').forEach(b => b.onclick = () => { const c = p.querySelector('.lab-auth'); c.scrollIntoView({behavior: 'smooth', block: 'center'}); c.classList.remove('lab-flash'); void c.offsetWidth; c.classList.add('lab-flash');
      msg('#labAuthMsg', `Log in or sign up to open ${labLabel(b.dataset.peek)}.`, 'warn'); });
    return; }
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Research workspace</h2><p class="sub">${IS_ADMIN ? 'Admin view: every tool is open.' : `Logged in as <b>${esc(LABS.user.name)}</b> · ${esc(LABS.user.email)}`}</p></div>
    ${IS_ADMIN ? '' : '<div class="ctrls"><button class="btn small ghost" id="labOut">Log out</button></div>'}</div>
    <div class="lab-tiles">${LAB_TOOLS.map(k => `<button class="lab-tile" data-go="${k}">${labIcon(k, 34)}<b>${esc(labLabel(k))}</b><span>${esc(LAB_DESC[k])}</span></button>`).join('')}</div></div>`;
  p.querySelectorAll('[data-go]').forEach(b => b.onclick = () => show(b.dataset.go));
  const o = $('#labOut'); if (o) o.onclick = labLogout;
}

/* ---------- survey builder ---------- */
const SB = {view: 'list', list: null, edit: null, resp: null, busy: false};
const Q_TYPES = [['short', 'Short answer'], ['para', 'Paragraph'], ['single', 'Multiple choice (one)'], ['multi', 'Checkboxes (many)'], ['dropdown', 'Dropdown'], ['scale', 'Linear scale'], ['rating', 'Star rating'],
  ['yesno', 'Yes / No'], ['number', 'Number'], ['email', 'Email'], ['phone', 'Phone'], ['date', 'Date'], ['time', 'Time'], ['section', 'Section title / text']];
const qTypeName = t => (Q_TYPES.find(x => x[0] === t) || [t, t])[1];
const isChoice = t => ['single', 'multi', 'dropdown', 'yesno'].includes(t);
const qid = () => Math.random().toString(36).slice(2, 9);
const SB_TPL = {
  blank: () => ({title: 'Untitled survey', desc: '', settings: {open: true, listed: false, geo: 'off', once: false, thanks: '', closes: ''}, questions: [{id: qid(), type: 'short', label: 'Question 1', required: false, options: []}]}),
  household: () => ({title: 'Household survey', desc: 'A short survey for field enumerators. Location is recorded with each response.', settings: {open: true, listed: false, geo: 'required', once: false, thanks: '', closes: ''},
    questions: [{id: qid(), type: 'section', label: 'Household', help: ''}, {id: qid(), type: 'short', label: 'Name of respondent', required: true}, {id: qid(), type: 'number', label: 'Household size', required: true, min: 1, max: 30},
      {id: qid(), type: 'dropdown', label: 'Province', required: true, options: ['Koshi', 'Madhesh', 'Bagmati', 'Gandaki', 'Lumbini', 'Karnali', 'Sudurpashchim']}, {id: qid(), type: 'single', label: 'Main source of income', required: true, options: ['Agriculture', 'Wages / salary', 'Business', 'Remittance'], other: true},
      {id: qid(), type: 'yesno', label: 'Does anyone in the household use a digital wallet?', required: true, options: ['Yes', 'No']}, {id: qid(), type: 'multi', label: 'Which ones?', options: ['Khalti', 'eSewa', 'IME Pay', 'Mobile banking'], showIf: null}]}),
  feedback: () => ({title: 'Feedback survey', desc: 'Tell us what you think.', settings: {open: true, listed: true, geo: 'off', once: true, thanks: '', closes: ''},
    questions: [{id: qid(), type: 'rating', label: 'Overall, how satisfied are you?', required: true, max: 5}, {id: qid(), type: 'scale', label: 'How likely are you to recommend us?', required: true, min: 0, max: 10, minLabel: 'Not likely', maxLabel: 'Very likely'},
      {id: qid(), type: 'para', label: 'What could be better?'}]})};
function sbNormalize(s) { s.questions.forEach(q => { q.options = q.options || []; if (q.type === 'yesno' && !q.options.length) q.options = ['Yes', 'No']; }); return s; }

function renderSurveyBuilder() {
  const p = $('#p-sbuild');
  p.innerHTML = `<div id="sbBody" style="display:grid;gap:18px"></div>`;
  if (SB.view === 'edit' && SB.edit) return sbEditor();
  if (SB.view === 'resp' && SB.resp) return sbResponses();
  sbList();
}
async function sbList() {
  const b = $('#sbBody'); b.innerHTML = `<div class="card wide"><div class="chead"><div><h2>My surveys</h2><p class="sub">Build a survey, share the link (works on Android and iPhone), watch responses come in, export to Excel.</p></div>
    <div class="ctrls"><select id="sbTpl"><option value="blank">Blank survey</option><option value="household">Template: household survey (with location)</option><option value="feedback">Template: feedback survey</option></select><button class="btn small" id="sbNew">+ New survey</button><button class="btn small ghost" data-go="ws">← Workspace</button></div></div>
    <div id="sbList"><div class="empty">Loading…</div></div><div class="msg" id="sbMsg"></div></div>`;
  $('#sbNew').onclick = () => { SB.edit = sbNormalize(SB_TPL[$('#sbTpl').value]()); SB.view = 'edit'; renderSurveyBuilder(); };
  b.querySelector('[data-go]').onclick = () => show('ws');
  try { const j = await labApi('my'); SB.list = j.surveys.sort((x, y) => (y.updated || '').localeCompare(x.updated || '')); }
  catch (e) { $('#sbList').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const L = SB.list; if (!L.length) { $('#sbList').innerHTML = '<div class="empty">No surveys yet. Choose a template and press <b>+ New survey</b>.</div>'; return; }
  $('#sbList').innerHTML = `<div class="tw"><table class="tbl"><thead><tr><th>Survey</th>${IS_ADMIN ? '<th>Owner</th>' : ''}<th>Status</th><th class="num">Questions</th><th class="num">Responses</th><th>Updated</th><th></th></tr></thead><tbody>
    ${L.map(s => `<tr><td><b>${esc(s.title)}</b>${s.settings.geo !== 'off' ? ' <span class="pill">📍 location</span>' : ''}${s.settings.listed ? ' <span class="pill">listed</span>' : ''}</td>${IS_ADMIN ? `<td>${esc(s.owner)}</td>` : ''}
      <td>${s.settings.open ? '<span class="chip up">Open</span>' : '<span class="chip nt">Closed</span>'}</td><td class="num">${s.questions.filter(q => q.type !== 'section').length}</td><td class="num"><b>${s.responses}</b></td><td>${esc((s.updated || '').slice(0, 10))}</td>
      <td style="white-space:nowrap"><button class="btn small" data-a="resp" data-id="${s.id}">Responses</button> <button class="btn small ghost" data-a="edit" data-id="${s.id}">Edit</button> <button class="btn small ghost" data-a="link" data-id="${s.id}">Copy link</button> <button class="btn small ghost" data-a="del" data-id="${s.id}" title="Delete">✕</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#sbList').querySelectorAll('[data-a]').forEach(btn => btn.onclick = async () => { const s = SB.list.find(x => x.id === btn.dataset.id); if (!s) return;
    if (btn.dataset.a === 'edit') { SB.edit = sbNormalize(JSON.parse(JSON.stringify(s))); SB.view = 'edit'; renderSurveyBuilder(); }
    else if (btn.dataset.a === 'resp') { SB.resp = {id: s.id}; SB.view = 'resp'; renderSurveyBuilder(); }
    else if (btn.dataset.a === 'link') { await labCopy(svyLink(s.id)); toast('Survey link copied'); }
    else if (btn.dataset.a === 'del') { if (!confirm(`Delete "${s.title}" and all ${s.responses} responses? This cannot be undone.`)) return; try { await labApi('del', {id: s.id}); sbList(); } catch (e) { msg('#sbMsg', e.message, 'err'); } } });
}
const svyLink = id => location.origin + location.pathname.replace(/admin\.html$/, 'index.html') + '?survey=' + encodeURIComponent(id) + '#svy';
async function labCopy(t) { try { await navigator.clipboard.writeText(t); } catch (e) { prompt('Copy this link:', t); } }

function sbEditor() {
  const s = SB.edit, b = $('#sbBody'), st = s.settings;
  const choiceQs = (i) => s.questions.slice(0, i).filter(q => isChoice(q.type));
  b.innerHTML = `<div class="card wide"><div class="chead"><div><h2>${s.id ? 'Edit survey' : 'New survey'}</h2><p class="sub">Changes are saved when you press Save. Respondents always see the latest saved version.</p></div>
    <div class="ctrls"><button class="btn small ghost" id="sbBack">← My surveys</button><button class="btn small ghost" id="sbPrev">Preview</button><button class="btn small" id="sbSave">Save</button></div></div>
    <div class="msg" id="sbMsg"></div>
    <div class="lab-form wide"><label>Title<input id="sbTitle" value="${esc(s.title)}" maxlength="200"></label>
      <label>Description (shown at the top of the form)<textarea id="sbDesc" rows="3" maxlength="4000">${esc(s.desc || '')}</textarea></label></div>
    <div class="sb-settings">
      <label class="opchk"><input type="checkbox" id="sbOpen" ${st.open ? 'checked' : ''}> Accepting responses</label>
      <label class="opchk"><input type="checkbox" id="sbListed" ${st.listed ? 'checked' : ''}> Show in "Participate in a survey"</label>
      <label class="opchk"><input type="checkbox" id="sbOnce" ${st.once ? 'checked' : ''}> One response per device</label>
      <label>Location (GPS) <select id="sbGeo"><option value="off">Do not collect</option><option value="optional">Ask, optional</option><option value="required">Required</option></select></label>
      <label>Closes on <input type="date" id="sbCloses" value="${esc(st.closes || '')}"></label>
      <label style="flex:1 1 260px">Thank-you message <input id="sbThanks" value="${esc(st.thanks || '')}" placeholder="Thank you! Your response has been recorded."></label></div></div>
  <div id="sbQs" style="display:grid;gap:12px">${s.questions.map((q, i) => sbQCard(q, i, choiceQs(i))).join('')}</div>
  <div class="card wide"><div class="ctrls" style="justify-content:flex-start"><select id="sbAddType">${Q_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button class="btn small" id="sbAdd">+ Add question</button>
    <span class="sub">${s.questions.filter(q => q.type !== 'section').length} questions</span></div></div>`;
  $('#sbGeo').value = st.geo || 'off';
  const bind = (id, f) => { const el = $(id); el.oninput = el.onchange = () => f(el); };
  bind('#sbTitle', el => s.title = el.value); bind('#sbDesc', el => s.desc = el.value); bind('#sbOpen', el => st.open = el.checked); bind('#sbListed', el => st.listed = el.checked); bind('#sbOnce', el => st.once = el.checked);
  bind('#sbGeo', el => st.geo = el.value); bind('#sbCloses', el => st.closes = el.value); bind('#sbThanks', el => st.thanks = el.value);
  $('#sbBack').onclick = () => { if (confirm('Leave without saving?')) { SB.view = 'list'; renderSurveyBuilder(); } };
  $('#sbAdd').onclick = () => { const t = $('#sbAddType').value; s.questions.push({id: qid(), type: t, label: t === 'section' ? 'New section' : 'New question', required: false, options: isChoice(t) ? (t === 'yesno' ? ['Yes', 'No'] : ['Option 1', 'Option 2']) : [], min: t === 'scale' ? 1 : null, max: t === 'scale' ? 5 : t === 'rating' ? 5 : null}); sbEditor(); document.querySelector('#sbQs .sbq:last-child')?.scrollIntoView({behavior: 'smooth', block: 'center'}); };
  $('#sbPrev').onclick = () => { const w = $('#sbBody'); const host = document.createElement('div'); host.className = 'card wide'; host.innerHTML = '<div class="chead"><h2>Preview</h2><button class="btn small ghost" id="sbPrevX">Close preview</button></div><div id="sbPrevF"></div>'; w.prepend(host); svyForm($('#sbPrevF'), s, {preview: true}); $('#sbPrevX').onclick = () => host.remove(); host.scrollIntoView({behavior: 'smooth'}); };
  $('#sbSave').onclick = async () => { const bad = s.questions.find(q => isChoice(q.type) && !q.options.length); if (bad) return msg('#sbMsg', `"${bad.label}" needs at least one option.`, 'err');
    msg('#sbMsg', 'Saving…'); try { const j = await labApi('save', s); SB.edit = sbNormalize(j.survey); msg('#sbMsg', 'Saved. Share link: ' + svyLink(j.survey.id), 'ok'); } catch (e) { msg('#sbMsg', e.message, 'err'); } };
  $('#sbQs').querySelectorAll('.sbq').forEach(card => sbQWire(card, s));
}
function sbQCard(q, i, prior) {
  const t = q.type, sec = t === 'section';
  const showIfQ = prior.find(x => x.id === q.showIf?.q);
  return `<div class="card wide sbq${sec ? ' sec' : ''}" data-i="${i}"><div class="sbq-top"><span class="sbq-n">${sec ? '§' : 'Q' + (i + 1)}</span>
      <select data-f="type">${Q_TYPES.map(([k, l]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${sec ? '' : `<label class="opchk"><input type="checkbox" data-f="required" ${q.required ? 'checked' : ''}> Required</label>`}
      <span style="flex:1"></span><button class="btn small ghost" data-m="up" title="Move up">↑</button><button class="btn small ghost" data-m="down" title="Move down">↓</button><button class="btn small ghost" data-m="dup" title="Duplicate">⧉</button><button class="btn small ghost" data-m="del" title="Delete">✕</button></div>
    <div class="lab-form wide"><label>${sec ? 'Section title' : 'Question'}<input data-f="label" value="${esc(q.label || '')}" maxlength="500"></label>
      <label>${sec ? 'Text under the title (optional)' : 'Help text (optional)'}<input data-f="help" value="${esc(q.help || '')}" maxlength="1000"></label>
      ${isChoice(t) ? `<label>Options (one per line)<textarea data-f="options" rows="${Math.min(8, Math.max(3, q.options.length + 1))}">${esc(q.options.join('\n'))}</textarea></label>${t !== 'yesno' && t !== 'dropdown' ? `<label class="opchk"><input type="checkbox" data-f="other" ${q.other ? 'checked' : ''}> Add an "Other (please specify)" option</label>` : ''}` : ''}
      ${t === 'scale' ? `<div class="sb-row"><label>From<input type="number" data-f="min" value="${q.min ?? 1}"></label><label>To<input type="number" data-f="max" value="${q.max ?? 5}"></label><label>Label at start<input data-f="minLabel" value="${esc(q.minLabel || '')}"></label><label>Label at end<input data-f="maxLabel" value="${esc(q.maxLabel || '')}"></label></div>` : ''}
      ${t === 'rating' ? `<div class="sb-row"><label>Number of stars<input type="number" min="3" max="10" data-f="max" value="${q.max ?? 5}"></label></div>` : ''}
      ${t === 'number' ? `<div class="sb-row"><label>Minimum (optional)<input type="number" data-f="min" value="${q.min ?? ''}"></label><label>Maximum (optional)<input type="number" data-f="max" value="${q.max ?? ''}"></label></div>` : ''}
      ${!sec && prior.length ? `<div class="sb-row"><label>Show only if<select data-f="siq"><option value="">(always show)</option>${prior.map(x => `<option value="${x.id}" ${x.id === q.showIf?.q ? 'selected' : ''}>${esc((x.label || '').slice(0, 60))}</option>`).join('')}</select></label>
        ${showIfQ ? `<label>answer is<select data-f="siv">${showIfQ.options.map(o => `<option ${o === q.showIf.v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>` : ''}</div>` : ''}
    </div></div>`;
}
function sbQWire(card, s) {
  const i = +card.dataset.i, q = s.questions[i];
  card.querySelectorAll('[data-f]').forEach(el => { const f = el.dataset.f; const h = () => {
    if (f === 'type') { q.type = el.value; if (isChoice(q.type) && !q.options.length) q.options = q.type === 'yesno' ? ['Yes', 'No'] : ['Option 1', 'Option 2']; if (q.type === 'scale') { q.min = q.min ?? 1; q.max = q.max ?? 5; } if (q.type === 'rating') q.max = q.max || 5; return sbEditor(); }
    if (f === 'required' || f === 'other') q[f] = el.checked;
    else if (f === 'options') q.options = el.value.split('\n').map(x => x.trim()).filter(Boolean);
    else if (f === 'min' || f === 'max') q[f] = el.value === '' ? null : +el.value;
    else if (f === 'siq') { q.showIf = el.value ? {q: el.value, v: (s.questions.find(x => x.id === el.value)?.options || [])[0] || ''} : null; return sbEditor(); }
    else if (f === 'siv') { if (q.showIf) q.showIf.v = el.value; }
    else q[f] = el.value; };
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', h); if (f === 'options') el.addEventListener('change', () => sbEditor()); });
  card.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const m = b.dataset.m, Q = s.questions;
    if (m === 'up' && i > 0) [Q[i - 1], Q[i]] = [Q[i], Q[i - 1]]; else if (m === 'down' && i < Q.length - 1) [Q[i + 1], Q[i]] = [Q[i], Q[i + 1]];
    else if (m === 'dup') Q.splice(i + 1, 0, {...JSON.parse(JSON.stringify(q)), id: qid()}); else if (m === 'del') { if (!confirm('Delete this question?')) return; Q.splice(i, 1); Q.forEach(x => { if (x.showIf?.q === q.id) x.showIf = null; }); }
    sbEditor(); });
}

/* ---------- responses, summary, Excel ---------- */
const npt = iso => { if (!iso) return ''; const d = new Date(new Date(iso).getTime() + 5.75 * 3600e3); return d.toISOString().slice(0, 16).replace('T', ' '); };
const ansText = (q, v) => v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v);
function svyTable(s, R) {
  const qs = s.questions.filter(q => q.type !== 'section');
  const head = ['#', 'Submitted (Nepal time)', 'Respondent', ...qs.map(q => q.label || q.id)].concat(s.settings.geo !== 'off' || R.some(r => r.geo) ? ['Latitude', 'Longitude', 'Accuracy (m)', 'Map link'] : []);
  const rows = R.map((r, i) => [i + 1, npt(r.at), r.by || '', ...qs.map(q => ansText(q, r.answers[q.id]))].concat(head.length > qs.length + 3 ? (r.geo ? [r.geo.lat, r.geo.lng, r.geo.acc ?? '', `https://maps.google.com/?q=${r.geo.lat},${r.geo.lng}`] : ['', '', '', '']) : []));
  return {head, rows, qs};
}
function svyExcel(s, R) {
  const {head, rows, qs} = svyTable(s, R), wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]); ws['!cols'] = head.map((h, i) => ({wch: Math.min(50, Math.max(8, String(h).length + 2, ...rows.slice(0, 200).map(r => String(r[i] ?? '').length + 1)))}));
  XLSX.utils.book_append_sheet(wb, ws, 'Responses');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['#', 'Question', 'Type', 'Required', 'Options'], ...qs.map((q, i) => [i + 1, q.label, qTypeName(q.type), q.required ? 'Yes' : 'No', (q.options || []).join('; ')])]), 'Questions');
  const sum = [['Question', 'Answer', 'Count', 'Share']]; qs.filter(q => isChoice(q.type) || q.type === 'scale' || q.type === 'rating').forEach(q => { const c = svyCounts(q, R); const n = R.filter(r => r.answers[q.id] != null).length || 1; c.forEach(([k, v]) => sum.push([q.label, k, v, +(v / n).toFixed(4)])); });
  if (sum.length > 1) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'Summary');
  XLSX.writeFile(wb, (s.title || 'Survey').replace(/[^A-Za-z0-9]+/g, '_').slice(0, 50) + '_responses.xlsx');
}
function svyCounts(q, R) {
  const c = new Map(); const keys = q.type === 'scale' ? Array.from({length: Math.max(0, (q.max ?? 5) - (q.min ?? 1) + 1)}, (_, i) => String((q.min ?? 1) + i)) : q.type === 'rating' ? Array.from({length: q.max || 5}, (_, i) => String(i + 1)) : (q.options || []).slice();
  keys.forEach(k => c.set(k, 0)); R.forEach(r => { const v = r.answers[q.id]; (Array.isArray(v) ? v : v == null ? [] : [v]).forEach(x => { const k = keys.includes(String(x)) ? String(x) : 'Other: ' + x; c.set(k, (c.get(k) || 0) + 1); }); });
  return [...c.entries()];
}
async function sbResponses() {
  const b = $('#sbBody'); b.innerHTML = '<div class="card wide"><div class="empty">Loading responses…</div></div>';
  let j; try { j = await labApi('responses', {id: SB.resp.id}, 'GET'); } catch (e) { b.innerHTML = `<div class="card wide"><div class="empty">${esc(e.message)}</div></div>`; return; }
  const s = j.survey, R = j.responses.slice().sort((x, y) => (x.at || '').localeCompare(y.at || '')); SB.resp.data = j;
  svyResultsView(b, s, R, () => { SB.view = 'list'; renderSurveyBuilder(); });
}
function svyResultsView(b, s, R, back) {
  const {head, rows, qs} = svyTable(s, R), geo = R.filter(r => r.geo), last7 = R.filter(r => Date.now() - new Date(r.at) < 7 * 864e5).length;
  b.innerHTML = `<div class="card wide"><div class="chead"><div><h2>${esc(s.title)} · responses</h2><p class="sub">Share link: <a href="${esc(svyLink(s.id))}" target="_blank" rel="noopener">${esc(svyLink(s.id))}</a></p></div>
    <div class="ctrls">${back ? '<button class="btn small ghost" id="svBack">← Back</button>' : ''}<button class="btn small ghost" id="svCopy">Copy link</button><button class="btn small ghost" id="svRef">↻ Refresh</button><button class="btn small" id="svXls">Excel ⤓</button><button class="btn small ghost" id="svCsv">CSV ⤓</button></div></div>
    <div class="kpis" id="svK"></div></div>
    ${R.length ? `<div class="grid2" id="svSum"></div>
    ${geo.length ? `<div class="card wide"><h2>Where responses came from</h2><p class="sub">${geo.length} responses with GPS location. Points are plotted by latitude / longitude; open any row's map link for the exact spot.</p><div class="cv"><canvas id="svMap"></canvas></div></div>` : ''}
    <div class="card wide"><h2>All responses</h2><div class="tw" style="max-height:520px;overflow:auto"><table class="tbl"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice().reverse().slice(0, 1000).map(r => `<tr>${r.map((v, i) => `<td>${head[i] === 'Map link' && v ? `<a href="${esc(v)}" target="_blank" rel="noopener">map ↗</a>` : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length > 1000 ? '<p class="sub">Showing the newest 1,000. Excel has all of them.</p>' : ''}</div>` : '<div class="card wide"><div class="empty">No responses yet. Share the link to start collecting.</div></div>'}`;
  kpis('#svK', [{k: 'Responses', v: fmt(R.length, 0), chip: R.length ? 'last ' + npt(last(R).at) : ''}, {k: 'Last 7 days', v: fmt(last7, 0)}, {k: 'With location', v: fmt(geo.length, 0), chip: s.settings.geo !== 'off' ? 'location ' + s.settings.geo : 'location off'}, {k: 'Status', v: s.settings.open ? 'Open' : 'Closed', chip: s.settings.closes ? 'closes ' + s.settings.closes : ''}]);
  if ($('#svBack')) $('#svBack').onclick = back;
  $('#svCopy').onclick = async () => { await labCopy(svyLink(s.id)); toast('Survey link copied'); };
  $('#svRef').onclick = () => back ? sbResponses() : null;
  $('#svXls').onclick = () => svyExcel(s, R);
  $('#svCsv').onclick = () => download((s.title || 'survey').replace(/[^A-Za-z0-9]+/g, '_') + '_responses.csv', '﻿' + csvOf([head, ...rows]), 'text/csv');
  if (!R.length) return;
  const t = T(), sum = $('#svSum');
  sum.innerHTML = qs.map((q, i) => `<div class="card"><h3>${esc(q.label)}</h3><p class="sub">${qTypeName(q.type)} · ${R.filter(r => r.answers[q.id] != null).length} answered</p><div id="svq${i}"></div></div>`).join('');
  qs.forEach((q, i) => { const host = $('#svq' + i), ans = R.map(r => r.answers[q.id]).filter(v => v != null && v !== '');
    if (isChoice(q.type) || q.type === 'scale' || q.type === 'rating') { const c = svyCounts(q, R); host.innerHTML = `<div class="cv short"><canvas id="svc${i}"></canvas></div>`;
      mk('svc' + i, {type: 'bar', data: {labels: c.map(x => x[0]), datasets: [bar('Responses', c.map(x => x[1]), t.s[0], {maxBarThickness: 18})]}, options: {indexAxis: q.type === 'scale' || q.type === 'rating' ? 'x' : 'y', plugins: {legend: {display: false}}, scales: {x: {beginAtZero: true, grid: {display: false}, ticks: {precision: 0}}, y: {beginAtZero: true, grid: {display: false}, ticks: {precision: 0}}}}}); }
    else if (q.type === 'number') { const nums = ans.map(Number).filter(isFinite); host.innerHTML = nums.length ? `<div class="readout"><span>Average <b>${fmt(avg(nums), 2)}</b></span><span>Min <b>${fmt(Math.min(...nums), 2)}</b></span><span>Max <b>${fmt(Math.max(...nums), 2)}</b></span><span>n <b>${nums.length}</b></span></div>` : '<div class="empty">No answers</div>'; }
    else host.innerHTML = ans.length ? `<div style="max-height:220px;overflow:auto">${ans.slice(-25).reverse().map(v => `<div style="padding:5px 0;border-bottom:1px solid var(--grid)">${esc(ansText(q, v))}</div>`).join('')}</div>` : '<div class="empty">No answers</div>'; });
  if (geo.length && $('#svMap')) mk('svMap', {type: 'scatter', data: {datasets: [{label: 'Response', data: geo.map(r => ({x: r.geo.lng, y: r.geo.lat})), backgroundColor: t.s[1] || t.s[0], pointRadius: 5}]},
    options: {plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => ` ${c.parsed.y.toFixed(5)}, ${c.parsed.x.toFixed(5)}`}}}, scales: {x: {title: {display: true, text: 'Longitude', color: t.ink3}}, y: {title: {display: true, text: 'Latitude', color: t.ink3}}}}});
}

/* ---------- the form respondents fill in (mobile first) ---------- */
function svyForm(host, s, opt = {}) {
  const st = s.settings || {}, A = {}, G = {geo: null};
  const doneKey = 'nih-svy-done-' + s.id;
  if (!opt.preview && st.once && labStoreGet(doneKey)) { host.innerHTML = `<div class="svy-card"><h2>${esc(s.title)}</h2><p>You have already answered this survey on this device. Thank you!</p></div>`; return; }
  const visible = q => { if (!q.showIf?.q) return true; const v = A[q.showIf.q]; return Array.isArray(v) ? v.includes(q.showIf.v) : v === q.showIf.v; };
  const field = q => { const n = 'f_' + q.id, req = q.required ? ' required' : '';
    switch (q.type) {
      case 'para': return `<textarea name="${n}" rows="4"${req}></textarea>`;
      case 'number': return `<input name="${n}" type="number" inputmode="decimal"${q.min != null ? ` min="${q.min}"` : ''}${q.max != null ? ` max="${q.max}"` : ''} step="any"${req}>`;
      case 'email': return `<input name="${n}" type="email" inputmode="email" autocomplete="email"${req}>`;
      case 'phone': return `<input name="${n}" type="tel" inputmode="tel" autocomplete="tel"${req}>`;
      case 'date': return `<input name="${n}" type="date"${req}>`;
      case 'time': return `<input name="${n}" type="time"${req}>`;
      case 'dropdown': return `<select name="${n}"${req}><option value="">Choose…</option>${q.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
      case 'single': case 'yesno': case 'multi': { const ty = q.type === 'multi' ? 'checkbox' : 'radio';
        return `<div class="svy-opts${q.type === 'yesno' ? ' row' : ''}">${q.options.map(o => `<label class="svy-opt"><input type="${ty}" name="${n}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}${q.other ? `<label class="svy-opt"><input type="${ty}" name="${n}" value="__other"><span>Other</span></label><input class="svy-other" name="${n}_other" placeholder="Please specify" hidden>` : ''}</div>`; }
      case 'scale': { const a = q.min ?? 1, z = q.max ?? 5; return `<div class="svy-scale">${Array.from({length: Math.max(0, z - a + 1)}, (_, i) => `<label class="svy-pt"><input type="radio" name="${n}" value="${a + i}"><span>${a + i}</span></label>`).join('')}</div>${q.minLabel || q.maxLabel ? `<div class="svy-scale-l"><span>${esc(q.minLabel || '')}</span><span>${esc(q.maxLabel || '')}</span></div>` : ''}`; }
      case 'rating': return `<div class="svy-stars">${Array.from({length: q.max || 5}, (_, i) => `<label class="svy-star"><input type="radio" name="${n}" value="${i + 1}"><span aria-label="${i + 1} stars">★</span></label>`).join('')}</div>`;
      default: return `<input name="${n}"${req}>`;
    } };
  host.innerHTML = `<form class="svy-card" novalidate><h2>${esc(s.title)}</h2>${s.desc ? `<p class="svy-desc">${esc(s.desc).replace(/\n/g, '<br>')}</p>` : ''}${opt.preview ? '<p class="msg warn">Preview: answers are not saved.</p>' : ''}
    ${s.questions.map(q => q.type === 'section' ? `<div class="svy-sec" data-q="${q.id}"><h3>${esc(q.label)}</h3>${q.help ? `<p>${esc(q.help)}</p>` : ''}</div>`
      : `<div class="svy-q" data-q="${q.id}"><div class="svy-l">${esc(q.label)}${q.required ? ' <span class="svy-req">*</span>' : ''}</div>${q.help ? `<div class="svy-h">${esc(q.help)}</div>` : ''}${field(q)}<div class="svy-err" hidden></div></div>`).join('')}
    ${st.geo && st.geo !== 'off' ? `<div class="svy-q svy-geo"><div class="svy-l">Your location${st.geo === 'required' ? ' <span class="svy-req">*</span>' : ' (optional)'}</div><div class="svy-h">Tap the button and allow location access when your phone asks.</div>
      <button type="button" class="btn" id="svyGeoBtn">📍 Share my location</button><div class="svy-geo-out" id="svyGeoOut"></div><div class="svy-err" hidden></div></div>` : ''}
    <button class="btn svy-submit" type="submit">Submit</button><div class="msg" id="svyMsg"></div></form>`;
  const form = host.querySelector('form');
  const read = () => { s.questions.forEach(q => { if (q.type === 'section') return; const n = 'f_' + q.id; const els = [...form.querySelectorAll(`[name="${n}"]`)];
    if (q.type === 'multi') { let v = els.filter(e => e.checked).map(e => e.value); if (v.includes('__other')) { const o = form.querySelector(`[name="${n}_other"]`).value.trim(); v = v.filter(x => x !== '__other'); if (o) v.push(o); } A[q.id] = v; }
    else if (['single', 'yesno', 'scale', 'rating'].includes(q.type)) { const c = els.find(e => e.checked); let v = c ? c.value : ''; if (v === '__other') v = form.querySelector(`[name="${n}_other"]`).value.trim(); A[q.id] = v; }
    else A[q.id] = (els[0]?.value || '').trim(); });
    form.querySelectorAll('.svy-other').forEach(o => { const n = o.name.replace(/_other$/, ''); o.hidden = !form.querySelector(`[name="${n}"][value="__other"]`)?.checked; });
    s.questions.forEach(q => { const el = form.querySelector(`[data-q="${q.id}"]`); if (el) el.hidden = !visible(q); });
    form.querySelectorAll('.svy-star').forEach(l => { const grp = [...l.parentNode.children], k = grp.findIndex(x => x.querySelector('input').checked); grp.forEach((x, j) => x.classList.toggle('on', j <= k)); }); };
  const clr = e => { const box = e.target.closest('.svy-q')?.querySelector('.svy-err'); if (box) box.hidden = true; };
  form.addEventListener('input', e => { read(); clr(e); }); form.addEventListener('change', e => { read(); clr(e); }); read();
  const gb = form.querySelector('#svyGeoBtn'); if (gb) gb.onclick = () => { const out = form.querySelector('#svyGeoOut');
    if (!navigator.geolocation) { out.textContent = 'This browser cannot share location.'; return; }
    out.textContent = 'Getting your location…'; gb.disabled = true;
    navigator.geolocation.getCurrentPosition(p => { G.geo = {lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy}; out.innerHTML = `✓ Location captured (${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}, ±${Math.round(p.coords.accuracy)} m)`; gb.disabled = false; gb.textContent = '📍 Update location'; },
      e => { gb.disabled = false; out.textContent = e.code === 1 ? 'Location permission was denied. On iPhone: Settings › Privacy › Location Services › Safari Websites › While Using. On Android: tap the lock icon in the address bar › Permissions › Location.' : 'Could not get the location. Move to an open area and try again.'; },
      {enableHighAccuracy: true, timeout: 20000, maximumAge: 60000}); };
  form.onsubmit = async e => { e.preventDefault(); read(); let first = null;
    form.querySelectorAll('.svy-err').forEach(x => { x.hidden = true; x.textContent = ''; });
    const err = (el, t) => { const box = el.querySelector('.svy-err'); box.textContent = t; box.hidden = false; first = first || el; };
    s.questions.forEach(q => { if (q.type === 'section' || !visible(q)) return; const el = form.querySelector(`[data-q="${q.id}"]`), v = A[q.id], empty = v == null || v === '' || (Array.isArray(v) && !v.length);
      if (q.required && empty) return err(el, 'This question is required.');
      if (!empty && q.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return err(el, 'Enter a valid email.');
      if (!empty && q.type === 'number') { const x = +v; if (!isFinite(x)) return err(el, 'Enter a number.'); if (q.min != null && x < q.min) return err(el, `Must be at least ${q.min}.`); if (q.max != null && x > q.max) return err(el, `Must be at most ${q.max}.`); } });
    if (st.geo === 'required' && !G.geo) err(form.querySelector('.svy-geo'), 'Please share your location to submit.');
    if (first) { first.scrollIntoView({behavior: 'smooth', block: 'center'}); return; }
    const ans = {}; s.questions.forEach(q => { if (q.type !== 'section' && visible(q)) ans[q.id] = A[q.id]; });
    if (opt.preview) { msg('#svyMsg', 'Preview: everything looks valid. Nothing was saved.', 'ok'); return; }
    const btn = form.querySelector('.svy-submit'); btn.disabled = true; msg('#svyMsg', 'Sending…');
    try { const j = await labApi('respond', {id: s.id, answers: ans, geo: G.geo}); if (st.once) labStoreSet(doneKey, '1');
      host.innerHTML = `<div class="svy-card svy-done"><div class="svy-tick">✓</div><h2>${esc(s.title)}</h2><p>${esc(j.thanks)}</p>${st.once ? '' : '<button class="btn ghost" id="svyAgain">Submit another response</button>'}</div>`;
      const ag = host.querySelector('#svyAgain'); if (ag) ag.onclick = () => svyForm(host, s, opt); host.scrollIntoView({behavior: 'smooth'}); }
    catch (er) { btn.disabled = false; msg('#svyMsg', er.message, 'err'); } };
}

/* ---------- Participate in a survey (public) ---------- */
async function renderParticipate() {
  const p = $('#p-svy'), id = new URLSearchParams(location.search).get('survey');
  if (id) { p.innerHTML = '<div class="svy-wrap"><div class="svy-card"><p>Loading survey…</p></div></div>';
    try { const j = await labApi('survey', {id}, 'GET'); svyForm(p.querySelector('.svy-wrap'), j.survey); }
    catch (e) { p.querySelector('.svy-wrap').innerHTML = `<div class="svy-card"><h2>Survey unavailable</h2><p>${esc(e.message)}</p><a class="btn ghost" href="${esc(location.pathname)}#svy">See open surveys</a></div>`; }
    return; }
  p.innerHTML = `<div class="svy-wrap"><div class="svy-card"><div class="lab-auth-head">${labIcon('svy', 32)}<div><h2>Participate in a survey</h2><p class="svy-desc">Open surveys from researchers using this site. Each takes a few minutes and works on any phone.</p></div></div>
    <form class="svy-code" id="svyCode"><input name="c" placeholder="Have a survey link or code? Paste it here" aria-label="Survey link or code"><button class="btn" type="submit">Open</button></form></div><div id="svyList"><div class="svy-card"><p>Loading…</p></div></div></div>`;
  $('#svyCode').onsubmit = e => { e.preventDefault(); const v = e.target.c.value.trim(); if (!v) return; const m = v.match(/survey=([A-Za-z0-9]+)/); location.href = location.pathname + '?survey=' + encodeURIComponent(m ? m[1] : v) + '#svy'; };
  try { const j = await labApi('surveys');
    $('#svyList').innerHTML = j.surveys.length ? j.surveys.map(s => `<a class="svy-card svy-item" href="?survey=${encodeURIComponent(s.id)}#svy"><h3>${esc(s.title)}</h3>${s.desc ? `<p>${esc(s.desc)}</p>` : ''}<span class="sub">${s.n} questions${s.geo !== 'off' ? ' · asks for your location' : ''}</span><span class="svy-go">Start →</span></a>`).join('')
      : '<div class="svy-card"><p>No open surveys right now. Check back later.</p></div>'; }
  catch (e) { $('#svyList').innerHTML = `<div class="svy-card"><p>${esc(e.message)}</p></div>`; }
}

/* ---------- Apply as an enumerator (public) ---------- */
function renderEnumApply() {
  const p = $('#p-enum');
  p.innerHTML = `<div class="svy-wrap"><form class="svy-card lab-form" id="enForm"><div class="lab-auth-head">${labIcon('enum', 32)}<div><h2>Apply as an enumerator</h2><p class="svy-desc">Enumerators collect survey data in the field for research projects. Fill in the form and the team will contact you.</p></div></div>
    ${labPersonFields()}
    <label>Phone number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="40"></label>
    <label>District / area where you can work<input name="district" maxlength="120"></label>
    <label>Languages you speak<input name="languages" placeholder="e.g. Nepali, English, Maithili" maxlength="200"></label>
    <div><div class="svy-l">Do you have a smartphone?</div><div class="svy-opts row"><label class="svy-opt"><input type="radio" name="smartphone" value="Yes"><span>Yes</span></label><label class="svy-opt"><input type="radio" name="smartphone" value="No"><span>No</span></label></div></div>
    <label>Previous survey / field experience (optional)<textarea name="experience" rows="3" maxlength="1000"></textarea></label>
    <label class="opchk"><input type="checkbox" name="agree" required> I agree that the site administrator may store and use these details to contact me.</label>
    <button class="btn svy-submit" type="submit">Submit application</button><div class="msg" id="enMsg"></div></form></div>`;
  $('#enForm').onsubmit = async e => { e.preventDefault(); const f = e.target; if (!f.reportValidity()) return; const d = labFormData(f); delete d.agree;
    msg('#enMsg', 'Sending…'); try { await labApi('enum', d); f.outerHTML = `<div class="svy-card svy-done"><div class="svy-tick">✓</div><h2>Application received</h2><p>Thank you, ${esc(d.name)}. We will contact you at ${esc(d.email)} or ${esc(d.phone)}.</p></div>`; } catch (er) { msg('#enMsg', er.message, 'err'); } };
}

/* ---------- admin: members, enumerators, surveys ---------- */
const LA = {tab: 'users', data: null, q: ''};
async function renderLabAdmin() {
  const p = $('#p-alab'), key = labStoreGet('nih-lab-admin');
  p.innerHTML = `<div class="card wide"><div class="chead"><div><h2>Research lab: members, enumerators, surveys</h2><p class="sub">Approve who can use the Research workspace, review enumerator applications, and see every survey and its responses.</p></div>
    <div class="ctrls"><button class="btn small ghost" id="laRef">↻ Refresh</button></div></div>
    ${Store.mode === 'server' ? '' : `<div class="form" style="grid-template-columns:1fr auto"><div class="f"><label for="laKey">Lab admin key (the LAB_ADMIN_KEY you set in Vercel; kept in this browser only)</label><input id="laKey" type="password" value="${esc(key)}" autocomplete="off"></div><div class="f" style="align-self:end"><button class="btn small" id="laKeySave">Save key</button></div></div>`}
    <div class="subnav" id="laTabs">${[['users', 'Members'], ['enums', 'Enumerator applications'], ['surveys', 'Surveys'], ['setup', 'Setup guide']].map(([k, l]) => `<button data-t="${k}" aria-selected="${LA.tab === k}">${l}</button>`).join('')}</div>
    <div class="msg" id="laMsg"></div><div id="laBody"></div></div>`;
  $('#laTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; LA.tab = b.dataset.t; renderLabAdmin(); };
  $('#laRef').onclick = () => { LA.data = null; renderLabAdmin(); };
  const ks = $('#laKeySave'); if (ks) ks.onclick = () => { labStoreSet('nih-lab-admin', $('#laKey').value.trim()); LA.data = null; renderLabAdmin(); };
  if (LA.tab === 'setup') return laSetup();
  if (!LA.data) { $('#laBody').innerHTML = '<div class="empty">Loading…</div>'; try { LA.data = await labApi('admin'); } catch (e) { $('#laBody').innerHTML = `<div class="empty">${esc(e.message)}${e.setup || e.status === 401 || e.status === 503 ? '<br>See the <b>Setup guide</b> tab.' : ''}</div>`; return; } }
  ({users: laUsers, enums: laEnums, surveys: laSurveys})[LA.tab]();
}
function laXls(name, head, rows) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...rows]), name.slice(0, 30)); XLSX.writeFile(wb, name.replace(/\s+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.xlsx'); }
function laUsers() {
  const D = LA.data, U = D.users.slice().sort((a, b) => (b.created || '').localeCompare(a.created || '')), pend = U.filter(u => u.status === 'pending').length;
  $('#laBody').innerHTML = `<div class="readout"><span>Members <b>${U.length}</b></span><span>Waiting for approval <b>${pend}</b></span><span>Approved <b>${U.filter(u => u.status === 'approved').length}</b></span>
    ${pend ? `<button class="btn small primary" id="laApAll">Approve all ${pend} waiting</button>` : ''}<button class="btn small ghost" id="laUX">Excel ⤓</button></div><div id="laMode"></div>
    ${U.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Name</th><th>Gmail / email</th><th class="num">Age</th><th>College / university</th><th>Subject</th><th>Status</th><th>Signed up</th><th>Last login</th><th></th></tr></thead><tbody>
    ${U.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td class="num">${esc(u.age ?? '')}</td><td>${esc(u.college)}</td><td>${esc(u.subject)}</td>
      <td>${u.status === 'approved' ? '<span class="chip up">Approved</span>' : u.status === 'pending' ? '<span class="chip nt">Pending</span>' : '<span class="chip dn">Rejected</span>'}</td><td>${esc(npt(u.created))}</td><td>${esc(npt(u.last))}</td>
      <td style="white-space:nowrap">${u.status !== 'approved' ? `<button class="btn small" data-u="approved" data-e="${esc(u.email)}">Approve</button> ` : ''}${u.status !== 'rejected' ? `<button class="btn small ghost" data-u="rejected" data-e="${esc(u.email)}">${u.status === 'approved' ? 'Remove access' : 'Reject'}</button> ` : ''}<button class="btn small ghost" data-u="delete" data-e="${esc(u.email)}" title="Delete">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No sign-ups yet.</div>'}`;
  approvalMode('#laMode', D.cfg, async c => { const j = await labApi('admin_cfg', c); LA.data.cfg = j.cfg || c; }, 'sign-ups');
  if ($('#laApAll')) $('#laApAll').onclick = async () => { const list = U.filter(u => u.status === 'pending'); $('#laApAll').disabled = true;
    try { for (const u of list) await labApi('admin_user', {email: u.email, status: 'approved'}); toast(list.length + ' approved'); } catch (e) { msg('#laMsg', e.message, 'err'); } LA.data = null; renderLabAdmin(); };
  $('#laUX').onclick = () => laXls('Research lab members', ['Name', 'Gmail / email', 'Age', 'College / university', 'Subject', 'Status', 'Signed up (NPT)', 'Last login (NPT)'], U.map(u => [u.name, u.email, u.age, u.college, u.subject, u.status, npt(u.created), npt(u.last)]));
  $('#laBody').querySelectorAll('[data-u]').forEach(b => b.onclick = async () => { const a = b.dataset.u, e = b.dataset.e; if (a === 'delete' && !confirm(`Delete the account ${e}?`)) return;
    try { await labApi('admin_user', a === 'delete' ? {email: e, delete: true} : {email: e, status: a}); LA.data = null; renderLabAdmin(); } catch (er) { msg('#laMsg', er.message, 'err'); } });
}
function laEnums() {
  const E = LA.data.enums.slice().sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  const ST = [['new', 'New'], ['shortlisted', 'Shortlisted'], ['selected', 'Selected'], ['rejected', 'Rejected']];
  $('#laBody').innerHTML = `<div class="readout"><span>Applications <b>${E.length}</b></span>${ST.map(([k, l]) => `<span>${l} <b>${E.filter(x => x.status === k).length}</b></span>`).join('')}<button class="btn small ghost" id="laEX">Excel ⤓</button></div>
    ${E.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Name</th><th>Gmail / email</th><th>Phone</th><th class="num">Age</th><th>College / university</th><th>Subject</th><th>District / area</th><th>Languages</th><th>Smartphone</th><th>Experience</th><th>Applied</th><th>Status</th><th></th></tr></thead><tbody>
    ${E.map(x => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.email)}</td><td>${esc(x.phone)}</td><td class="num">${esc(x.age ?? '')}</td><td>${esc(x.college)}</td><td>${esc(x.subject)}</td><td>${esc(x.district)}</td><td>${esc(x.languages)}</td><td>${esc(x.smartphone)}</td><td style="max-width:260px">${esc(x.experience)}</td><td>${esc(npt(x.created))}</td>
      <td><select data-en="${x.id}">${ST.map(([k, l]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td><button class="btn small ghost" data-end="${x.id}" title="Delete">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No applications yet. The public form is under Research lab › Apply as an enumerator.</div>'}`;
  $('#laEX').onclick = () => laXls('Enumerator applications', ['Name', 'Gmail / email', 'Phone', 'Age', 'College / university', 'Subject', 'District / area', 'Languages', 'Smartphone', 'Experience', 'Applied (NPT)', 'Status'], E.map(x => [x.name, x.email, x.phone, x.age, x.college, x.subject, x.district, x.languages, x.smartphone, x.experience, npt(x.created), x.status]));
  $('#laBody').querySelectorAll('[data-en]').forEach(s => s.onchange = async () => { try { await labApi('admin_enum', {id: s.dataset.en, status: s.value}); LA.data.enums.find(x => x.id === s.dataset.en).status = s.value; toast('Saved'); } catch (er) { msg('#laMsg', er.message, 'err'); } });
  $('#laBody').querySelectorAll('[data-end]').forEach(b => b.onclick = async () => { if (!confirm('Delete this application?')) return; try { await labApi('admin_enum', {id: b.dataset.end, delete: true}); LA.data = null; renderLabAdmin(); } catch (er) { msg('#laMsg', er.message, 'err'); } });
}
function laSurveys() {
  const S = LA.data.surveys.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  $('#laBody').innerHTML = `<div class="readout"><span>Surveys <b>${S.length}</b></span><span>Responses <b>${fmt(S.reduce((a, s) => a + s.responses, 0), 0)}</b></span><button class="btn small" id="laNewS">Open survey builder</button></div>
    ${S.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Survey</th><th>Owner</th><th class="num">Questions</th><th class="num">Responses</th><th>Open</th><th>Listed</th><th>Updated</th><th></th></tr></thead><tbody>
    ${S.map(s => `<tr><td><b>${esc(s.title)}</b>${s.settings.geo !== 'off' ? ' <span class="pill">📍</span>' : ''}</td><td>${esc(s.owner)}</td><td class="num">${s.n}</td><td class="num"><b>${s.responses}</b></td>
      <td><input type="checkbox" data-so="${s.id}" ${s.settings.open ? 'checked' : ''} aria-label="Open"></td><td><input type="checkbox" data-sl="${s.id}" ${s.settings.listed ? 'checked' : ''} aria-label="Listed"></td><td>${esc((s.updated || '').slice(0, 10))}</td>
      <td style="white-space:nowrap"><button class="btn small" data-sr="${s.id}">Responses</button> <button class="btn small ghost" data-sd="${s.id}" title="Delete">✕</button></td></tr>`).join('')}</tbody></table></div><div id="laResp" style="display:grid;gap:18px;margin-top:14px"></div>` : '<div class="empty">No surveys yet.</div>'}`;
  $('#laNewS').onclick = () => { SB.view = 'list'; show('sbuild'); };
  const upd = async (id, o) => { try { await labApi('admin_survey', {id, ...o}); toast('Saved'); } catch (er) { msg('#laMsg', er.message, 'err'); } };
  $('#laBody').querySelectorAll('[data-so]').forEach(c => c.onchange = () => upd(c.dataset.so, {open: c.checked}));
  $('#laBody').querySelectorAll('[data-sl]').forEach(c => c.onchange = () => upd(c.dataset.sl, {listed: c.checked}));
  $('#laBody').querySelectorAll('[data-sd]').forEach(b => b.onclick = async () => { const s = S.find(x => x.id === b.dataset.sd); if (!confirm(`Delete "${s.title}" and its ${s.responses} responses?`)) return; try { await labApi('del', {id: s.id}); LA.data = null; renderLabAdmin(); } catch (er) { msg('#laMsg', er.message, 'err'); } });
  $('#laBody').querySelectorAll('[data-sr]').forEach(b => b.onclick = async () => { const host = $('#laResp'); host.innerHTML = '<div class="empty">Loading…</div>';
    try { const j = await labApi('responses', {id: b.dataset.sr}, 'GET'); svyResultsView(host, j.survey, j.responses.slice().sort((x, y) => (x.at || '').localeCompare(y.at || '')), null); host.scrollIntoView({behavior: 'smooth'}); } catch (er) { host.innerHTML = `<div class="empty">${esc(er.message)}</div>`; } });
}
function laSetup() {
  $('#laBody').innerHTML = `<div class="lab-setup">
    <p><b>On your computer (start-windows.bat)</b> nothing is needed: members, applications and responses are saved in <code>data/lab/lab.json</code>, which is private and never published.</p>
    <p><b>On the live website (Vercel)</b> do this once:</p>
    <ol><li>Open <a href="https://vercel.com/dashboard" target="_blank" rel="noopener">vercel.com</a> › your project › <b>Storage</b> › <b>Create database</b> › choose <b>Upstash for Redis</b> (free plan) › connect it to this project. Vercel adds <code>KV_REST_API_URL</code> and <code>KV_REST_API_TOKEN</code> by itself.</li>
      <li>Project › <b>Settings</b> › <b>Environment Variables</b>: add <code>LAB_SECRET</code> (any long random text) and <code>LAB_ADMIN_KEY</code> (a password of 12+ characters only you know).</li>
      <li>Push the code (<code>python scrapers\\push_to_github.py --code</code>) or press <b>Redeploy</b> in Vercel.</li>
      <li>Here in the admin portal, type the same <code>LAB_ADMIN_KEY</code> in the box above and press <b>Save key</b>.</li></ol>
    <p class="sub">Passwords are stored as salted scrypt hashes; nobody, including the admin, can read them. Data stays in your Upstash database.</p></div>`;
}
