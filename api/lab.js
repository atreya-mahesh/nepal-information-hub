/* Nepal Information Hub - Research lab backend for the live website (Vercel serverless function).
   Members (sign-up / login, approved in the admin portal), enumerator applications, surveys and their responses.
   Storage: Upstash Redis (Vercel > Storage > Upstash Redis > connect to this project; that sets KV_REST_API_URL and
   KV_REST_API_TOKEN). Environment variables to add in Vercel > Settings > Environment Variables:
     LAB_SECRET     any long random text (signs the login tokens)
     LAB_ADMIN_KEY  the key the admin portal uses to see members, applications and responses (12+ characters)
   The same API is served by server.py on the admin computer (stored in data/lab/lab.json). */
'use strict';
const crypto = require('crypto');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const SECRET = process.env.LAB_SECRET || '';
const ADMIN_KEY = process.env.LAB_ADMIN_KEY || '';

async function kv(...cmds) {   // pipeline: kv(['GET','k'], ['SET','k','v']) -> [result, result]
  const r = await fetch(KV_URL.replace(/\/$/, '') + '/pipeline', {method: 'POST', headers: {Authorization: 'Bearer ' + KV_TOK, 'Content-Type': 'application/json'}, body: JSON.stringify(cmds)});
  if (!r.ok) throw new Error('Storage error ' + r.status);
  const j = await r.json(); return j.map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
const J = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const store = {
  async user(e) { return J((await kv(['GET', 'lab:user:' + e]))[0]); },
  async putUser(u) { await kv(['SET', 'lab:user:' + u.email, JSON.stringify(u)], ['SADD', 'lab:users', u.email]); },
  async delUser(e) { await kv(['DEL', 'lab:user:' + e], ['SREM', 'lab:users', e]); },
  async users() { const ks = (await kv(['SMEMBERS', 'lab:users']))[0] || []; if (!ks.length) return []; return ((await kv(['MGET', ...ks.map(k => 'lab:user:' + k)]))[0] || []).map(J).filter(Boolean); },
  async enums() { return ((await kv(['HVALS', 'lab:enum']))[0] || []).map(J).filter(Boolean); },
  async putEnum(a) { await kv(['HSET', 'lab:enum', a.id, JSON.stringify(a)]); },
  async enumOne(id) { return J((await kv(['HGET', 'lab:enum', id]))[0]); },
  async delEnum(id) { await kv(['HDEL', 'lab:enum', id]); },
  async survey(id) { return J((await kv(['HGET', 'lab:surveys', id]))[0]); },
  async surveys() { return ((await kv(['HVALS', 'lab:surveys']))[0] || []).map(J).filter(Boolean); },
  async putSurvey(s) { await kv(['HSET', 'lab:surveys', s.id, JSON.stringify(s)]); },
  async delSurvey(id) { await kv(['HDEL', 'lab:surveys', id], ['DEL', 'lab:resp:' + id]); },
  async addResp(id, r) { await kv(['RPUSH', 'lab:resp:' + id, JSON.stringify(r)]); },
  async resps(id) { return ((await kv(['LRANGE', 'lab:resp:' + id, 0, -1]))[0] || []).map(J).filter(Boolean); },
  async counts(ids) { if (!ids.length) return {}; const r = await kv(...ids.map(id => ['LLEN', 'lab:resp:' + id])); const o = {}; ids.forEach((id, i) => o[id] = r[i] || 0); return o; },
  async cfg() { return J((await kv(['GET', 'lab:cfg']))[0]) || {auto_approve: false}; },
  async putCfg(c) { await kv(['SET', 'lab:cfg', JSON.stringify(c)]); },
};

/* ---------- shared logic (mirrored in server.py) ---------- */
const now = () => new Date().toISOString();
const rid = () => crypto.randomBytes(6).toString('hex');
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const hashPw = (pw, salt) => crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32, {N: 16384, r: 8, p: 1}).toString('hex');
const token = e => { const p = b64u(JSON.stringify({e, x: Math.floor(Date.now() / 1000) + 30 * 86400})); return p + '.' + hmac(p); };
function readToken(t) {
  if (!t || !t.includes('.')) return null; const [p, s] = t.split('.');
  const a = Buffer.from(hmac(p)), b = Buffer.from(s || ''); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const o = J(unb64u(p)); return o && o.x > Date.now() / 1000 ? o.e : null;
}
const str = (v, n = 200) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function person(b) {
  const o = {name: str(b.name, 120), email: str(b.email, 160).toLowerCase(), age: parseInt(b.age, 10) || null, college: str(b.college, 200), subject: str(b.subject, 160)};
  if (!o.name || !EMAIL.test(o.email) || !o.college || !o.subject) throw new Error('Please fill in name, Gmail / email, college or university and subject.');
  if (!o.age || o.age < 10 || o.age > 100) throw new Error('Please enter a valid age.');
  return o;
}
/* automatic approval of sign-ups, on until a date (or until turned off) */
const autoOn = c => !!(c && c.auto_approve && (!c.until || Date.now() < Date.parse(c.until)));
const pubUser = u => u && ({name: u.name, email: u.email, age: u.age, college: u.college, subject: u.subject, status: u.status, created: u.created, last: u.last});
const QTYPES = ['short', 'para', 'number', 'email', 'phone', 'date', 'time', 'single', 'multi', 'dropdown', 'scale', 'rating', 'yesno', 'section', 'location'];
function cleanSurvey(b, old, owner) {
  const qs = (Array.isArray(b.questions) ? b.questions : []).slice(0, 150).map(q => ({id: str(q.id, 20) || rid(), type: QTYPES.includes(q.type) ? q.type : 'short', label: str(q.label, 500), help: str(q.help, 1000), required: !!q.required,
    options: (Array.isArray(q.options) ? q.options : []).map(x => str(x, 200)).filter(Boolean).slice(0, 60), other: !!q.other, min: Number.isFinite(+q.min) ? +q.min : null, max: Number.isFinite(+q.max) ? +q.max : null,
    minLabel: str(q.minLabel, 60), maxLabel: str(q.maxLabel, 60), showIf: q.showIf && q.showIf.q ? {q: str(q.showIf.q, 20), v: str(q.showIf.v, 200)} : null}));
  const st = b.settings || {};
  return {id: old ? old.id : rid() + rid().slice(0, 4), owner: old ? old.owner : owner, title: str(b.title, 200) || 'Untitled survey', desc: str(b.desc, 4000), questions: qs,
    settings: {open: st.open !== false, listed: !!st.listed, geo: ['off', 'optional', 'required'].includes(st.geo) ? st.geo : 'off', once: !!st.once, thanks: str(st.thanks, 1000), closes: str(st.closes, 10)},
    created: old ? old.created : now(), updated: now()};
}
const isOpen = s => s.settings.open && (!s.settings.closes || s.settings.closes >= now().slice(0, 10));
const pubSurvey = s => ({id: s.id, title: s.title, desc: s.desc, questions: s.questions, settings: s.settings});

async function handle(a, b, auth, adminKey, ua) {
  const isAdmin = !!ADMIN_KEY && ADMIN_KEY.length >= 12 && adminKey && adminKey === ADMIN_KEY;
  const meEmail = readToken(auth);
  const me = meEmail ? await store.user(meEmail) : null;
  const member = me && me.status === 'approved' ? me : null;
  const needAdmin = () => { if (!isAdmin) throw Object.assign(new Error('Admin key required (Admin > Research lab > set the key).'), {code: 401}); };
  const needMember = () => { if (!member && !isAdmin) throw Object.assign(new Error('Please log in with an approved account.'), {code: 401}); };
  switch (a) {
    case 'cfg': { const c = await store.cfg(); return {auto_approve: autoOn(c), storage: true}; }
    case 'signup': {
      const o = person(b), pw = String(b.password || ''); if (pw.length < 6) throw new Error('Password must be at least 6 characters.');
      if (await store.user(o.email)) throw new Error('An account with this email already exists. Log in instead.');
      const c = await store.cfg(), salt = crypto.randomBytes(16).toString('hex');
      const u = {...o, pw: {s: salt, h: hashPw(pw, salt)}, status: autoOn(c) ? 'approved' : 'pending', created: now(), last: null};
      await store.putUser(u); return {user: pubUser(u), token: token(u.email)};
    }
    case 'login': {
      const e = str(b.email, 160).toLowerCase(), u = await store.user(e);
      if (!u || hashPw(String(b.password || ''), u.pw.s) !== u.pw.h) throw new Error('Wrong email or password.');
      u.last = now(); await store.putUser(u); return {user: pubUser(u), token: token(u.email)};
    }
    case 'me': return {user: pubUser(me), admin: isAdmin};
    case 'enum': {
      const o = person(b); const app = {id: rid(), ...o, phone: str(b.phone, 40), district: str(b.district, 120), languages: str(b.languages, 200), experience: str(b.experience, 1000), smartphone: str(b.smartphone, 10), status: 'new', created: now()};
      if (!app.phone) throw new Error('Please enter a phone number.');
      await store.putEnum(app); return {id: app.id};
    }
    case 'surveys': { const l = (await store.surveys()).filter(s => s.settings.listed && isOpen(s)); return {surveys: l.map(s => ({id: s.id, title: s.title, desc: s.desc.slice(0, 300), n: s.questions.filter(q => q.type !== 'section').length, geo: s.settings.geo}))}; }
    case 'survey': {
      const s = await store.survey(str(b.id, 40)); if (!s) throw new Error('Survey not found.');
      const mine = isAdmin || (member && s.owner === member.email);
      if (!isOpen(s) && !mine) throw new Error('This survey is closed.'); return {survey: mine ? s : pubSurvey(s), open: isOpen(s)};
    }
    case 'respond': {
      const s = await store.survey(str(b.id, 40)); if (!s || !isOpen(s)) throw new Error('This survey is closed.');
      const ans = {}, inA = b.answers || {};
      for (const q of s.questions) { if (q.type === 'section' || q.type === 'location') continue; let v = inA[q.id];
        if (Array.isArray(v)) v = v.map(x => str(x, 300)).slice(0, 60); else if (v != null) v = str(v, 5000);
        const empty = v == null || v === '' || (Array.isArray(v) && !v.length); if (!empty) ans[q.id] = v; }
      let geo = null; const g = b.geo; if (g && Number.isFinite(+g.lat) && Number.isFinite(+g.lng)) geo = {lat: +(+g.lat).toFixed(6), lng: +(+g.lng).toFixed(6), acc: Number.isFinite(+g.acc) ? Math.round(+g.acc) : null};
      if (s.settings.geo === 'required' && !geo) throw new Error('This survey needs your location. Tap "Share my location" and allow it.');
      await store.addResp(s.id, {id: rid(), at: now(), answers: ans, geo, by: me ? me.email : null, ua: str(ua, 160)}); return {thanks: s.settings.thanks || 'Thank you! Your response has been recorded.'};
    }
    case 'my': { needMember(); const l = (await store.surveys()).filter(s => isAdmin || s.owner === member.email); const c = await store.counts(l.map(s => s.id)); return {surveys: l.map(s => ({...s, responses: c[s.id] || 0}))}; }
    case 'save': {
      needMember(); const old = b.id ? await store.survey(str(b.id, 40)) : null;
      if (old && !isAdmin && old.owner !== member.email) throw new Error('Not your survey.');
      const s = cleanSurvey(b, old, member ? member.email : 'admin'); await store.putSurvey(s); return {survey: s};
    }
    case 'del': { needMember(); const s = await store.survey(str(b.id, 40)); if (!s) return {}; if (!isAdmin && s.owner !== member.email) throw new Error('Not your survey.'); await store.delSurvey(s.id); return {}; }
    case 'responses': {
      needMember(); const s = await store.survey(str(b.id, 40)); if (!s) throw new Error('Survey not found.');
      if (!isAdmin && s.owner !== member.email) throw new Error('Not your survey.'); return {survey: s, responses: await store.resps(s.id)};
    }
    case 'admin': { needAdmin(); const [us, en, sv, c] = await Promise.all([store.users(), store.enums(), store.surveys(), store.cfg()]); const n = await store.counts(sv.map(s => s.id));
      return {users: us.map(pubUser), enums: en, surveys: sv.map(s => ({id: s.id, title: s.title, owner: s.owner, settings: s.settings, created: s.created, updated: s.updated, n: s.questions.length, responses: n[s.id] || 0})), cfg: c}; }
    case 'admin_user': { needAdmin(); const e = str(b.email, 160).toLowerCase(); if (b.delete) { await store.delUser(e); return {}; } const u = await store.user(e); if (!u) throw new Error('No such member.');
      if (['approved', 'pending', 'rejected'].includes(b.status)) u.status = b.status; await store.putUser(u); return {user: pubUser(u)}; }
    case 'admin_enum': { needAdmin(); const id = str(b.id, 40); if (b.delete) { await store.delEnum(id); return {}; } const x = await store.enumOne(id); if (!x) throw new Error('Not found.'); x.status = str(b.status, 20) || x.status; await store.putEnum(x); return {}; }
    case 'admin_cfg': { needAdmin(); const c = await store.cfg(); c.auto_approve = !!b.auto_approve; c.until = c.auto_approve && b.until && !isNaN(Date.parse(b.until)) ? new Date(b.until).toISOString() : null; await store.putCfg(c); return {cfg: c}; }
    case 'admin_survey': { needAdmin(); const s = await store.survey(str(b.id, 40)); if (!s) throw new Error('Not found.'); if (typeof b.open === 'boolean') s.settings.open = b.open; if (typeof b.listed === 'boolean') s.settings.listed = b.listed; await store.putSurvey(s); return {}; }
    default: throw new Error('Unknown action');
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const send = (code, o) => { res.statusCode = code; res.end(JSON.stringify(o)); };
  if (!KV_URL || !KV_TOK || !SECRET) return send(503, {ok: false, setup: true, error: 'The research lab storage is not set up on the website yet (Vercel: connect Upstash Redis and add LAB_SECRET and LAB_ADMIN_KEY).'});
  try {
    let b = {};
    if (req.method === 'POST') { b = req.body; if (typeof b === 'string') b = J(b) || {}; if (!b || typeof b !== 'object') { let raw = ''; for await (const ch of req) { raw += ch; if (raw.length > 2e6) break; } b = J(raw) || {}; } }
    const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    if (req.method === 'GET') b = {...q, ...b};
    const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const out = await handle(String(q.a || ''), b, auth, req.headers['x-lab-admin'] || '', req.headers['user-agent'] || '');
    send(200, {ok: true, ...out});
  } catch (e) { send(e.code || 400, {ok: false, error: e.message}); }
};
