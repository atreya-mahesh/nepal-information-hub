/* Nepal Information Hub - sector financials sent by the Google Sheets themselves (Vercel serverless function).
   The sheets stay PRIVATE (Share > General access > Restricted): nobody needs a link to them. Each sheet's script
   sends its figures here with the SHEET_KEY; the admin portal reviews and approves them with the LAB_ADMIN_KEY;
   approved statements are served to the website's company pages.
   Storage: the same Upstash Redis as the research lab (KV_REST_API_URL, KV_REST_API_TOKEN).
   Keys:  sh:co:<sector>:<SYM>  figures as sent     sh:hash:<sector>  SYM -> fingerprint of the figures
          sh:meta:<sector>      last send, status   stmt:<SYM>        approved statements (public) */
'use strict';
const crypto = require('crypto');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const ADMIN_KEY = process.env.LAB_ADMIN_KEY || '';
const SHEET_KEY = process.env.SHEET_KEY || '';

const SECTORS = [['commercial-banks', 'Commercial Banks', 'bank'], ['development-banks', 'Development Banks', 'bank'], ['finance', 'Finance', 'bank'],
  ['microfinance', 'Microfinance', 'mfi'], ['life-insurance', 'Life Insurance', 'life'], ['non-life-insurance', 'Non Life Insurance', 'nonlife'],
  ['hydropower', 'Hydro Power', 'hydro'], ['manufacturing', 'Manufacturing And Processing', 'corp'], ['hotels', 'Hotels And Tourism', 'hotel'],
  ['trading', 'Trading', 'corp'], ['investment', 'Investment', 'corp'], ['others', 'Others', 'corp']];
const INFO_KEYS = {'River basin': 'basin', 'Main river': 'river', 'Installed MW': 'mw', 'Under-construction MW': 'uc_mw', 'Licence expiry (year AD)': 'licence_end', 'District': 'district',
  'Embedded value (Rs)': 'ev', 'Value of in-force (Rs)': 'vif', 'New-business value (Rs)': 'nbv', 'Actuarial report year': 'act_fy', 'Class (A/B/C)': 'class', 'Star rating': 'stars',
  'Location': 'location', 'Main products': 'products', 'Website': 'website'};

async function kv(...cmds) {
  const r = await fetch(KV_URL.replace(/\/$/, '') + '/pipeline', {method: 'POST', headers: {Authorization: 'Bearer ' + KV_TOK, 'Content-Type': 'application/json'}, body: JSON.stringify(cmds)});
  if (!r.ok) throw new Error('Storage error ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
const J = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const nz = x => String(x || '').trim().toLowerCase().replace(/s$/, '');
const sectorKey = s => { const k = String(s || '').trim(); const m = SECTORS.find(x => x[0] === k || nz(x[1]) === nz(k)); return m ? m[0] : null; };
const SYM = s => String(s || '').replace(/[^\w.&-]/g, '').toUpperCase().slice(0, 20);
const PER = /^\d{4}\/\d{2}(?: Q[1-4])?$/;
const fp = o => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 16);
const safeEq = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

function cleanCompany(c) {   // {name, unit, periods: {"2081/82": {code: number}}} with nothing else in it
  const periods = {};
  Object.entries((c && c.periods) || {}).forEach(([lab, items]) => {
    if (!PER.test(lab) || !items || typeof items !== 'object') return; const o = {};
    Object.entries(items).forEach(([k, v]) => { if (/^[a-z][a-z0-9_]{0,40}$/.test(k) && typeof v === 'number' && isFinite(v)) o[k] = v; });
    if (Object.keys(o).length) periods[lab] = o;
  });
  return {name: String((c && c.name) || '').slice(0, 160), unit: String((c && c.unit) || 'rs').slice(0, 20), periods};
}
const cleanVal = v => typeof v === 'number' ? (isFinite(v) ? v : null) : String(v == null ? '' : v).slice(0, 300);

const toHash = flat => { const h = {}; for (let j = 0; j < (flat || []).length; j += 2) h[flat[j]] = flat[j + 1]; return h; };
const autoOn = c => !!(c && c.auto_approve && (!c.until || Date.now() < Date.parse(c.until)));
/* publishes the figures of these companies as their statements (what the company pages show) */
async function approveSyms(key, m, hash, list) {
  const syms = list.map(SYM).filter(x => hash[x]).slice(0, 400); if (!syms.length) return 0;
  const got = [], cmds = [], when = new Date().toISOString().slice(0, 16); m.approved = m.approved || {};
  for (let i = 0; i < syms.length; i += 100) got.push(...(((await kv(['MGET', ...syms.slice(i, i + 100).map(x => `sh:co:${key}:${x}`)]))[0]) || []));
  syms.forEach((sym, k) => {
    const c = J(got[k]); if (!c) return; const rows = [], quarters = [];
    Object.entries(c.periods).forEach(([lab, items]) => { const mm = /^(\d{4}\/\d{2})(?: Q([1-4]))?$/.exec(lab); if (!mm) return; (mm[2] ? quarters : rows).push({...items, fy: mm[1], ...(mm[2] ? {q: +mm[2]} : {})}); });
    const info = Object.fromEntries(Object.entries((m.info || {})[sym] || {}).filter(([kk]) => !['Symbol', 'Company', 'Sector'].includes(kk)).map(([kk, v]) => [INFO_KEYS[kk] || kk, v]));
    const full = {symbol: sym, source: 'Google Sheets', updated: when, rows: rows.sort((x, y) => x.fy < y.fy ? -1 : 1),
      quarters: quarters.sort((x, y) => (x.fy + x.q) < (y.fy + y.q) ? -1 : 1), info, projects: (m.projects || []).filter(p => p.Symbol === sym)};
    cmds.push(['SET', `stmt:${sym}`, JSON.stringify(full)], ['HSET', 'stmt:sum', sym, JSON.stringify({updated: when, rows: full.rows.slice(-6), quarters: full.quarters.slice(-4), info})]);
    m.approved[sym] = hash[sym];
  });
  cmds.push(['SET', `sh:meta:${key}`, JSON.stringify(m)]); await kv(...cmds);
  return syms.filter(x => m.approved[x] === hash[x]).length;
}

async function handle(a, b, h) {
  const isAdmin = ADMIN_KEY.length >= 12 && safeEq(h['x-lab-admin'], ADMIN_KEY);
  const isSheet = SHEET_KEY.length >= 12 && safeEq(h['x-nih-key'], SHEET_KEY);
  const need = ok => { if (!ok) throw Object.assign(new Error('Not allowed (wrong or missing key).'), {code: 403}); };
  switch (a) {
    /* ---------- from a sheet's script ---------- */
    case 'push': {
      need(isSheet); const key = sectorKey(b.sector); if (!key) throw new Error('Unknown sector: ' + String(b.sector || '(empty)').slice(0, 60));
      const cmds = [], hs = [];
      Object.entries(b.companies || {}).slice(0, 60).forEach(([s, c]) => { const sym = SYM(s); if (!sym) return; const d = cleanCompany(c);
        cmds.push(['SET', `sh:co:${key}:${sym}`, JSON.stringify(d)]); hs.push(sym, fp(d.periods)); });
      if (hs.length) cmds.push(['HSET', `sh:hash:${key}`, ...hs]);
      if (b.meta) {
        const m = b.meta, old = J((await kv(['GET', `sh:meta:${key}`]))[0]) || {};
        const info = {}; Object.entries(m.info || {}).slice(0, 400).forEach(([s, o]) => { const sym = SYM(s); if (sym && o && typeof o === 'object') info[sym] = Object.fromEntries(Object.entries(o).slice(0, 40).map(([k, v]) => [String(k).slice(0, 60), cleanVal(v)])); });
        const projects = (Array.isArray(m.projects) ? m.projects : []).slice(0, 800).map(p => Object.fromEntries(Object.entries(p || {}).slice(0, 30).map(([k, v]) => [String(k).slice(0, 60), cleanVal(v)]))).map(p => ({...p, Symbol: SYM(p.Symbol)}));
        const symbols = (Array.isArray(m.symbols) ? m.symbols : []).map(SYM).filter(Boolean).slice(0, 400);
        const auto = Object.fromEntries(Object.entries(m.auto || {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 40), cleanVal(v)]));
        const meta = {read: new Date().toISOString().slice(0, 16), symbols, info, projects, auto, problems: (m.problems || []).slice(0, 50).map(x => String(x).slice(0, 200)), approved: old.approved || {}, sector: key};
        cmds.push(['SET', `sh:meta:${key}`, JSON.stringify(meta)]);
        if (cmds.length) await kv(...cmds);
        /* automatic approval is on: publish every company whose figures changed since its last approval */
        const [cr, flat] = await kv(['GET', 'sh:cfg'], ['HGETALL', `sh:hash:${key}`]);
        if (autoOn(J(cr))) { const hash = toHash(flat), todo = symbols.filter(x => hash[x] && meta.approved[x] !== hash[x]); return {saved: hs.length / 2, sector: key, auto_approved: await approveSyms(key, meta, hash, todo)}; }
        return {saved: hs.length / 2, sector: key};
      }
      if (cmds.length) await kv(...cmds);
      return {saved: hs.length / 2, sector: key};
    }
    /* ---------- for the admin portal ---------- */
    case 'list': {
      need(isAdmin);
      const r = await kv(...SECTORS.map(s => ['GET', `sh:meta:${s[0]}`]), ...SECTORS.map(s => ['HGETALL', `sh:hash:${s[0]}`]), ['GET', 'sh:cfg']);
      const cfg = J(r[2 * SECTORS.length]) || {auto_approve: false};
      const staged = {};
      SECTORS.forEach((s, i) => {
        const m = J(r[i]); if (!m) return; const flat = r[SECTORS.length + i] || [], hash = {}; for (let j = 0; j < flat.length; j += 2) hash[flat[j]] = flat[j + 1];
        const syms = m.symbols.filter(x => hash[x]), ap = m.approved || {};
        staged[s[0]] = {read: m.read, companies: syms, projects: (m.projects || []).length, problems: m.problems || [], auto: m.auto || null,
          approved: Object.fromEntries(syms.filter(x => ap[x] && ap[x] === hash[x]).map(x => [x, true])), changed: syms.filter(x => ap[x] && ap[x] !== hash[x]).length};
      });
      return {sectors: SECTORS.map(([key, name, family]) => ({key, name, family})), staged, storage: true, cfg: {...cfg, active: autoOn(cfg)}};
    }
    case 'get': {
      need(isAdmin); const key = sectorKey(b.key); if (!key) throw new Error('Unknown sector.');
      const [mr, flat] = await kv(['GET', `sh:meta:${key}`], ['HGETALL', `sh:hash:${key}`]); const m = J(mr); if (!m) throw new Error('This sheet has not sent anything yet (in the sheet: NIH › Update now).');
      const hash = {}; for (let j = 0; j < (flat || []).length; j += 2) hash[flat[j]] = flat[j + 1];
      const syms = m.symbols.filter(x => hash[x]), companies = {};
      for (let i = 0; i < syms.length; i += 100) { const part = syms.slice(i, i + 100), got = (await kv(['MGET', ...part.map(x => `sh:co:${key}:${x}`)]))[0] || []; part.forEach((x, k) => { const c = J(got[k]); if (c) companies[x] = c; }); }
      return {data: {sector_key: key, read: m.read, companies, info: m.info || {}, projects: m.projects || [], problems: m.problems || [], approved: m.approved || {}, hash, auto: m.auto || null}};
    }
    case 'approve': {
      need(isAdmin); const key = sectorKey(b.key); if (!key) throw new Error('Unknown sector.');
      const [mr, flat] = await kv(['GET', `sh:meta:${key}`], ['HGETALL', `sh:hash:${key}`]); const m = J(mr); if (!m) throw new Error('Nothing sent from this sheet yet.');
      return {approved: await approveSyms(key, m, toHash(flat), b.symbols || [])};
    }
    case 'admin_cfg': {      // automatic approval for a while, or manual approval
      need(isAdmin); const c = {auto_approve: !!b.auto_approve, until: b.auto_approve && b.until && !isNaN(Date.parse(b.until)) ? new Date(b.until).toISOString() : null, set: new Date().toISOString()};
      await kv(['SET', 'sh:cfg', JSON.stringify(c)]); return {cfg: c};
    }
    case 'unapprove': {
      need(isAdmin); const key = sectorKey(b.key), sym = SYM(b.symbol); if (!key || !sym) throw new Error('Unknown sector or symbol.');
      const m = J((await kv(['GET', `sh:meta:${key}`]))[0]); if (m && m.approved) delete m.approved[sym];
      await kv(['DEL', `stmt:${sym}`], ['HDEL', 'stmt:sum', sym], ...(m ? [['SET', `sh:meta:${key}`, JSON.stringify(m)]] : [])); return {};
    }
    /* ---------- for the website (approved statements only) ---------- */
    case 'stmt': { const sym = SYM(b.sym); if (!sym) throw new Error('Symbol?'); return {statement: J((await kv(['GET', `stmt:${sym}`]))[0])}; }
    /* the last 6 years and 4 quarters of every approved company, so peers, screeners and sector pages have them all */
    case 'stmt_all': {
      let flat = (await kv(['HGETALL', 'stmt:sum']))[0] || []; const out = {};
      if (!flat.length) {      // companies approved before this summary existed: build it once from their statements
        const keys = (((await kv(['KEYS', 'stmt:*']))[0]) || []).filter(k => k !== 'stmt:sum').slice(0, 600);
        for (let i = 0; i < keys.length; i += 100) { const part = keys.slice(i, i + 100), got = (await kv(['MGET', ...part]))[0] || [], hs = [];
          part.forEach((k, j) => { const f = J(got[j]); if (f) hs.push(k.slice(5), JSON.stringify({updated: f.updated, rows: (f.rows || []).slice(-6), quarters: (f.quarters || []).slice(-4), info: f.info || {}})); });
          if (hs.length) { await kv(['HSET', 'stmt:sum', ...hs]); flat = flat.concat(hs); } }
      }
      for (let j = 0; j < flat.length; j += 2) { const v = J(flat[j + 1]); if (v) out[flat[j]] = v; }
      return {companies: out};
    }
    default: throw new Error('Unknown action');
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const send = (code, o) => { res.statusCode = code; res.end(JSON.stringify(o)); };
  if (!KV_URL || !KV_TOK) return send(503, {ok: false, setup: true, error: 'Storage is not set up on the website (Vercel: connect Upstash Redis).'});
  try {
    let b = {};
    if (req.method === 'POST') { b = req.body; if (typeof b === 'string') b = J(b) || {}; if (!b || typeof b !== 'object') { let raw = ''; for await (const ch of req) { raw += ch; if (raw.length > 4e6) break; } b = J(raw) || {}; } }
    const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    if (req.method === 'GET') b = {...q, ...b};
    send(200, {ok: true, ...(await handle(String(q.a || ''), b, req.headers))});
  } catch (e) { send(e.code || 400, {ok: false, error: e.message}); }
};
