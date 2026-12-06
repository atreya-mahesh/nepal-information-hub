/* Nepal Information Hub - AI research tools of the Research workspace (Vercel serverless function).
   POST /api/ai {tool, content, history?}  with  Authorization: Bearer <Research workspace login token>
   Only approved members may call it; each tool has a fixed instruction (api/_prompts.json), so the website cannot be used
   as a free general chatbot. A daily limit per member and for the whole site keeps the cost under control.
   Environment variables (Vercel > Settings > Environment Variables):
     ANTHROPIC_API_KEY  the Claude API key (console.anthropic.com)          required
     AI_MODEL           model name, default claude-sonnet-5-5               optional
     AI_DAILY_LIMIT     calls per member per day, default 40                  optional
     AI_SITE_LIMIT      calls for the whole site per day, default 400        optional
   Also uses LAB_SECRET and the Upstash storage of the Research lab (api/lab.js). */
'use strict';
const crypto = require('crypto');
const PROMPTS = require('./_prompts.json');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const SECRET = process.env.LAB_SECRET || '';
const KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.AI_MODEL || 'claude-sonnet-5-5';
const PER_USER = parseInt(process.env.AI_DAILY_LIMIT, 10) || 40, PER_SITE = parseInt(process.env.AI_SITE_LIMIT, 10) || 400;

async function kv(...cmds) {
  const r = await fetch(KV_URL.replace(/\/$/, '') + '/pipeline', {method: 'POST', headers: {Authorization: 'Bearer ' + KV_TOK, 'Content-Type': 'application/json'}, body: JSON.stringify(cmds)});
  if (!r.ok) throw new Error('Storage error ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
const J = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
function readToken(t) {      // same login token as api/lab.js
  if (!SECRET || !t || !t.includes('.')) return null; const [p, s] = t.split('.');
  const a = Buffer.from(hmac(p)), b = Buffer.from(s || ''); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const o = J(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); return o && o.x > Date.now() / 1000 ? o.e : null;
}
const fail = (res, code, error) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ok: false, error})); };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  if (!KEY) return fail(res, 503, 'The AI tools are not set up yet (ANTHROPIC_API_KEY missing in Vercel).');
  if (!KV_URL || !KV_TOK) return fail(res, 503, 'Storage not set up.');
  try {
    let b = req.body; if (typeof b === 'string') b = J(b); if (!b) { let raw = ''; for await (const c of req) raw += c; b = J(raw) || {}; }
    const tool = PROMPTS[b.tool]; if (!tool) return fail(res, 400, 'Unknown tool.');
    const email = readToken((req.headers.authorization || '').replace(/^Bearer\s+/i, '')); if (!email) return fail(res, 401, 'Log in to the Research workspace first.');
    const u = J((await kv(['GET', 'lab:user:' + email]))[0]); if (!u || u.status !== 'approved') return fail(res, 403, 'Your account is not approved yet.');
    const content = String(b.content || '').slice(0, 180000); if (content.length < 20) return fail(res, 400, 'Nothing to analyse.');
    const hist = (Array.isArray(b.history) ? b.history : []).slice(-8).map(m => ({role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 40000)})).filter(m => m.content);
    const day = new Date().toISOString().slice(0, 10), ku = `ai:n:${email}:${day}`, ks = `ai:n:site:${day}`;
    const [nu, ns] = await kv(['INCR', ku], ['INCR', ks], ['EXPIRE', ku, 172800], ['EXPIRE', ks, 172800]);
    if (nu > PER_USER) return fail(res, 429, `Daily limit reached (${PER_USER} analyses per member). Try again tomorrow.`);
    if (ns > PER_SITE) return fail(res, 429, 'The website reached its daily limit of AI analyses. Try again tomorrow.');
    const r = await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', headers: {'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
      body: JSON.stringify({model: MODEL, max_tokens: tool.max_tokens || 3000, system: tool.system + (tool.context ? '\n\n' + tool.context : ''), messages: [...hist, {role: 'user', content}]})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return fail(res, 502, (j.error && j.error.message) || ('AI service error ' + r.status));
    const text = (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ok: true, text, model: j.model || MODEL, left: Math.max(0, PER_USER - nu), usage: j.usage || null}));
  } catch (e) { fail(res, 500, e.message); }
};
