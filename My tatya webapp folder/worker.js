import { AGENTS, SCOPE, CHAT_RULES, FILE_CHAT_RULES, BLUEPRINT_RULES, PLAN_RULES, FILE_RULES } from './agents.js';
/*__FILEDETECT__*/
/*__APP_ASSETS__*/
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (v, msg, s = 400) => { if (!v) throw new ApiError(s, msg); return v; };
const enc = new TextEncoder();
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
const clip = (s, n) => String(s ?? '').slice(0, n);
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const PATH = /^(?!.*\.\.)[A-Za-z0-9_-][A-Za-z0-9_.-]*(\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)?$/;

/* ---------- Firebase web settings: host variables first, then src/firebase-config.json ---------- */
// These are public identifiers (the browser needs them), not secrets.
const clean = v => { const s = String(v ?? '').trim().replace(/,$/, '').replace(/^["']|["']$/g, '').trim(); return /^YOUR_|PASTE/i.test(s) ? '' : s; };
function withFirebase(env) {
  const d = typeof FIREBASE_DEFAULTS === 'undefined' ? {} : FIREBASE_DEFAULTS;
  const pick = (name, key) => clean(env[name]) || clean(env['VITE_' + name]) || clean(env['NEXT_PUBLIC_' + name]) || clean(d[key]);
  return { ...env, FIREBASE_API_KEY: pick('FIREBASE_API_KEY', 'apiKey'), FIREBASE_PROJECT_ID: pick('FIREBASE_PROJECT_ID', 'projectId'),
    FIREBASE_AUTH_DOMAIN: pick('FIREBASE_AUTH_DOMAIN', 'authDomain'), FIREBASE_APP_ID: pick('FIREBASE_APP_ID', 'appId') };
}

/* ---------- Firebase ID token verification ---------- */
let jwks = { at: 0, keys: [], url: '' };
async function verifyToken(req, env) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  need(token, 'Please sign in.', 401);
  need(env.FIREBASE_PROJECT_ID, 'Firebase is not configured on the server.', 503);
  let h, p, sig;
  const [a, b, c] = token.split('.');
  try { h = JSON.parse(new TextDecoder().decode(b64u(a))); p = JSON.parse(new TextDecoder().decode(b64u(b))); sig = b64u(c); }
  catch { throw new ApiError(401, 'Invalid session.'); }
  const url = env.JWKS_URL || 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
  if (jwks.url !== url || Date.now() - jwks.at > 36e5 || !jwks.keys.some(k => k.kid === h.kid)) {
    const r = await fetch(url); need(r.ok, 'Could not reach Google to verify your session.', 502);
    jwks = { at: Date.now(), url, keys: (await r.json()).keys };
  }
  const jwk = jwks.keys.find(k => k.kid === h.kid);
  need(jwk && h.alg === 'RS256', 'Invalid session.', 401);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, enc.encode(a + '.' + b));
  const now = Date.now() / 1000;
  need(ok && p.aud === env.FIREBASE_PROJECT_ID && p.iss === 'https://securetoken.google.com/' + env.FIREBASE_PROJECT_ID && p.exp > now && p.iat < now + 300 && ID.test(p.sub || ''), 'Your session expired. Please sign in again.', 401);
  const admins = (env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  return { uid: p.sub, email: p.email || '', name: p.name || '', token, admin: !!(p.email_verified && admins.includes((p.email || '').toLowerCase())) };
}

/* ---------- Firestore over REST, using the caller's own token so security rules apply ---------- */
function store(env, user) {
  const root = `${env.FIRESTORE_BASE || 'https://firestore.googleapis.com/v1'}/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const call = async (method, path, body) => {
    const r = await fetch(`${root}/${path}`, { method, headers: { authorization: 'Bearer ' + user.token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    if (r.status === 404) return null;
    if (r.status === 403) throw new ApiError(403, 'Database refused access. Check that firestore.rules has been published.');
    if (!r.ok) throw new ApiError(502, 'Database error (' + r.status + ').');
    return r.json();
  };
  const decode = d => ({ ...JSON.parse(d.fields?.json?.stringValue || '{}'), id: d.name.split('/').pop() });
  return {
    async get(p) { const d = await call('GET', p); return d && decode(d); },
    async set(p, data) {
      const s = JSON.stringify(data); need(enc.encode(s).length < 900000, 'That item is too large to save.', 413);
      await call('PATCH', p, { fields: { json: { stringValue: s } } }); return data;
    },
    async list(p, pages = 3) {
      let out = [], t = '';
      for (let i = 0; i < pages; i++) {
        const r = await call('GET', `${p}?pageSize=300${t ? '&pageToken=' + encodeURIComponent(t) : ''}`);
        out.push(...(r?.documents || []).map(decode)); t = r?.nextPageToken; if (!t) break;
      }
      return out;
    },
    async del(p) { await call('DELETE', p); }
  };
}

/* ---------- Rate limit (per server instance) ---------- */
const hits = new Map();
function rateLimit(key, max) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < 60000);
  need(list.length < max, 'Too many requests. Please wait a minute.', 429);
  list.push(now); hits.set(key, list); if (hits.size > 5000) hits.clear();
}

/* ---------- OpenRouter free-model discovery (used by the OpenRouter adapter and the admin page) ---------- */
let catalog = { at: 0, ids: [], base: '' };
const orBase = env => (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
async function freeModels(env) {
  if (catalog.base === orBase(env) && Date.now() - catalog.at < 6e5 && catalog.ids.length) return catalog.ids;
  const r = await fetch(orBase(env) + '/models'); need(r.ok, 'Could not load the OpenRouter model list.', 502);
  const ids = (await r.json()).data.filter(m => Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0 &&
      (m.architecture?.output_modalities || ['text']).join() === 'text' && !/guard|safety|embed|rerank/i.test(m.id) && (m.context_length || 0) >= 16000)
    .sort((a, b) => (b.context_length || 0) - (a.context_length || 0)).map(m => m.id);
  catalog = { at: Date.now(), ids, base: orBase(env) }; return ids;
}
async function chooseModels(env, agent, override) {
  const forced = [override, ...(env.OPENROUTER_MODELS || '').split(',')].map(s => s && s.trim()).filter(Boolean);
  let free = []; try { free = await freeModels(env); } catch (e) { if (!forced.length) free = []; }
  const rank = id => { if (/coder|code/i.test(id)) return -1; const i = AGENTS[agent].prefer.findIndex(p => id.includes(p)); return i < 0 ? 99 : i; };
  const auto = [...free].filter(id => id !== 'openrouter/free').sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  return [...new Set([...forced, ...auto, 'openrouter/free'])].slice(0, 4);
}
/* ---------- Centralized AI provider manager: Gemini -> Groq -> OpenRouter, silent failover ---------- */
// Keys come only from server environment variables. Nothing here is ever sent to the browser.
const list = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
const gmBase = env => (env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
const gqBase = env => (env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
const SECRET_NAMES = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'B2_APPLICATION_KEY', 'B2_KEY_ID'];
function redact(env, text) {
  let t = String(text ?? '');
  for (const n of SECRET_NAMES) if (env[n] && env[n].length > 5) t = t.split(env[n]).join('[hidden]');
  return t.replace(/(sk-or-v1-|sk-ant-|sk-|gsk_|AIza|AQ\.)[A-Za-z0-9_.-]{8,}/g, '[hidden]').replace(/\s+/g, ' ').trim();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Separate adapters: each turns the same neutral {system, user/assistant} messages into its provider's format.
const ADAPTERS = {
  gemini: {
    configured: env => !!env.GEMINI_API_KEY,
    models: env => list(env.GEMINI_MODELS).length ? list(env.GEMINI_MODELS) : ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    async call(env, model, messages, o) {
      const contents = [];
      for (const m of messages.filter(x => x.role !== 'system')) {
        const role = m.role === 'assistant' ? 'model' : 'user', last = contents.at(-1);
        if (last && last.role === role) last.parts[0].text += '\n\n' + m.content; else contents.push({ role, parts: [{ text: m.content }] });
      }
      if (contents[0]?.role === 'model') contents.unshift({ role: 'user', parts: [{ text: '(conversation continues)' }] });
      const r = await fetch(`${gmBase(env)}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: o.signal, headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: messages.filter(x => x.role === 'system').map(x => x.content).join('\n\n') }] }, contents,
          generationConfig: { temperature: o.temp, maxOutputTokens: Math.min(65000, o.maxTokens * 2) } })
      });
      const d = await r.json().catch(() => ({})), c = d.candidates?.[0];
      return { status: r.status, message: d.error?.message || '', text: (c?.content?.parts || []).map(p => p.text || '').join('').trim(), truncated: c?.finishReason === 'MAX_TOKENS',
        usage: [d.usageMetadata?.promptTokenCount || 0, d.usageMetadata?.candidatesTokenCount || 0] };
    }
  },
  groq: {
    configured: env => !!env.GROQ_API_KEY,
    models: env => list(env.GROQ_MODELS).length ? list(env.GROQ_MODELS) : ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'],
    call: (env, model, messages, o) => openAiStyle(gqBase(env), env.GROQ_API_KEY, model, messages, o)
  },
  openrouter: {
    configured: env => !!env.OPENROUTER_API_KEY,
    models: (env, o) => chooseModels(env, o.agent, o.override),
    call: (env, model, messages, o) => openAiStyle(orBase(env), env.OPENROUTER_API_KEY, model, messages, o, { 'x-title': 'tatya' })
  }
};
async function openAiStyle(base, key, model, messages, o, extra = {}) {
  const r = await fetch(base + '/chat/completions', {
    method: 'POST', signal: o.signal, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', ...extra },
    body: JSON.stringify({ model, messages, temperature: o.temp, max_tokens: o.maxTokens })
  });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, message: typeof d.error === 'string' ? d.error : d.error?.message || '', text: d.choices?.[0]?.message?.content?.trim() || '',
    truncated: d.choices?.[0]?.finish_reason === 'length', usage: [d.usage?.prompt_tokens || 0, d.usage?.completion_tokens || 0], model: d.model };
}
// limit = quota/rate/size (switch provider now) · transient = retry then switch · auth/model = configuration problem (skip, report to admin only)
// client = the request itself is invalid (do not switch) · empty = no usable text (switch)
function classify(status, message) {
  if (status === 429 || status === 413 || /quota|rate.?limit|resource.?exhausted|too many requests/i.test(message)) return 'limit';
  if (status === 401 || status === 403 || /api key not valid|invalid api key|api_key_invalid|permission denied|unauthorized/i.test(message)) return 'auth';
  if (status === 404) return 'model';
  if (status === 0 || status === 408 || status >= 500) return 'transient';
  if (status >= 400) return 'client';
  return 'empty';
}
async function ai(ctx, agent, messages, { maxTokens = 1500 } = {}) {
  const { env, db, user, cfg } = ctx;
  const chain = ['gemini', 'groq', 'openrouter'].filter(p => ADAPTERS[p].configured(env));
  need(chain.length, 'The AI assistant is not available yet. The administrator needs to finish the AI setup.', 503);
  const deadline = Date.now() + (Number(env.AI_DEADLINE_MS) || 6e5), perCall = Number(env.AI_TIMEOUT_MS) || 90000;
  const retries = Math.max(0, Math.min(3, env.AI_MAX_RETRIES === undefined || env.AI_MAX_RETRIES === '' ? 1 : Number(env.AI_MAX_RETRIES)));
  const failures = []; let clientError = false;
  const note = (provider, kind, status, message) => failures.push({ provider, kind, status, message: redact(env, message).slice(0, 160) });
  providers: for (const [pi, provider] of chain.entries()) {
    const ad = ADAPTERS[provider];
    let models = [];
    try { models = (await ad.models(env, { agent, override: cfg.models?.[agent] })).slice(0, provider === 'openrouter' ? 4 : 2); } catch { note(provider, 'transient', 0, 'model list unavailable'); }
    for (const model of models) {
      for (let attempt = 0; attempt <= retries; attempt++) {
        const left = deadline - Date.now();
        if (left < 3000) break providers;
        const share = Math.max(8000, left / (chain.length - pi));
        let res;
        try { res = await ad.call(env, model, messages, { agent, temp: AGENTS[agent].temp, maxTokens, signal: AbortSignal.timeout(Math.min(perCall, share, left)) }); }
        catch (e) { res = { status: 0, message: e.name === 'TimeoutError' ? 'timed out' : 'network error', text: '' }; }
        if (res.status >= 200 && res.status < 300 && res.text) {
          await db.set(`users/${user.uid}/usage/${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, { at: Date.now(), agent, provider, model: res.model || model, prompt: res.usage[0], completion: res.usage[1] }).catch(() => {});
          return { text: res.text, truncated: res.truncated, provider };
        }
        const kind = res.status >= 200 && res.status < 300 ? 'empty' : classify(res.status, res.message);
        note(provider, kind, res.status, res.message || 'empty reply');
        if (kind === 'client') { clientError = true; break providers; }   // invalid input: switching would not help
        if (kind === 'transient' && attempt < retries && deadline - Date.now() > 6000) { await sleep(Math.min(4000, 500 * 2 ** attempt) + Math.random() * 150); continue; }
        if (kind === 'auth' || kind === 'limit' || kind === 'transient') continue providers;  // bad key, quota or outage (retries used up): next provider
        break;                                                             // try next model, then next provider
      }
    }
  }
  const detail = failures.map(f => `${f.provider} ${f.kind} ${f.status}: ${f.message}`).join(' | ');
  await db.set(`users/${user.uid}/errors/${Date.now()}`, { at: Date.now(), agent, detail: detail.slice(0, 900) }).catch(() => {});
  if (clientError) throw new ApiError(400, "The AI couldn't process that request. Please shorten or rephrase it and try again.");
  if (failures.length && failures.every(f => f.kind === 'auth' || f.kind === 'model')) throw new ApiError(503, 'The AI assistant is not set up correctly. Please contact the administrator.');
  throw new ApiError(503, 'The AI assistant is very busy right now. Please try again in a minute.');
}
function parseJson(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  try { return JSON.parse(text.slice(s, e + 1)); } catch { throw new ApiError(502, 'The AI returned an unreadable plan. Please try again.'); }
}
function parseFiles(text) {
  const out = []; const re = /<<<FILE ([^\n>]+)>>>\r?\n([\s\S]*?)\r?\n?<<<END>>>/g; let m;
  while ((m = re.exec(text))) {
    const path = m[1].trim();
    if (PATH.test(path)) out.push({ path, content: m[2].replace(/^```[a-z]*\n/, '').replace(/\n```\s*$/, '') + '\n' });
  }
  return out;
}

/* ---------- Files the client asked for in chat ---------- */
const CHAT_EXT = 'html|htm|css|js|mjs|json|py|txt|md|csv|svg|xml|yml|yaml|sql|sh|ts|tsx|jsx|php|java|c|cpp|h|go|rb|rs';
const CHAT_PATH = new RegExp('^(?!.*\\.\\.)(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*/){0,3}[A-Za-z0-9_-][A-Za-z0-9_.-]*\\.(?:' + CHAT_EXT + ')$', 'i');
const FILE_BLOCK = /<<<FILE ([^\n>]+)>>>\r?\n([\s\S]*?)\r?\n?<<<END>>>/g;
const scrub = (env, text) => {   // keeps formatting; only removes things that look like secrets
  let t = String(text);
  for (const n of SECRET_NAMES) if (env[n] && env[n].length > 5) t = t.split(env[n]).join('YOUR_API_KEY');
  return t.replace(/(?:sk-or-v1-|sk-ant-|gsk_|sk_live_)[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|AQ\.Ab[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, 'YOUR_API_KEY');
};
function parseChatFiles(text) {
  const byPath = new Map(); let m; FILE_BLOCK.lastIndex = 0;
  while ((m = FILE_BLOCK.exec(text))) {
    const path = m[1].trim().replace(/^\.?\//, '');
    if (CHAT_PATH.test(path)) byPath.set(path, (m[2].startsWith('```') ? m[2].replace(/^```[^\n]*\n/, '').replace(/\n```\s*$/, '') : m[2]) + '\n');
  }
  return [...byPath].map(([path, content]) => ({ path, content }));
}
function guessName(userText, lang, code) {
  const map = { html: 'index.html', css: 'style.css', javascript: 'script.js', js: 'script.js', python: 'app.py', py: 'app.py', json: 'config.json', typescript: 'main.ts', ts: 'main.ts', sql: 'query.sql', xml: 'data.xml', yaml: 'config.yml', yml: 'config.yml', bash: 'script.sh', sh: 'script.sh', markdown: 'README.md', md: 'README.md', csv: 'data.csv', svg: 'image.svg', php: 'index.php' };
  const l = String(lang || '').toLowerCase(); if (map[l]) return map[l];
  const w = /\b(html|css|javascript|python|json|typescript|sql|xml|yaml|markdown|csv|svg|php)\b/i.exec(userText); if (w) return map[w[1].toLowerCase()];
  return /^\s*[{[]/.test(code) ? 'data.json' : 'file.txt';
}
function packFiles(env, res, userText) {
  let text = res.text, files = parseChatFiles(text);
  if (files.length) text = text.replace(FILE_BLOCK, '').replace(/<<<FILE[\s\S]*$/, '').trim();
  else {
    const fence = /```([A-Za-z0-9+#-]*)[^\n]*\n([\s\S]*?)\n```/.exec(text);
    if (fence && fence[2].trim()) { files = [{ path: guessName(userText, fence[1], fence[2]), content: fence[2] + '\n' }]; text = text.replace(fence[0], '').trim(); }
  }
  if (res.truncated) text = (files.length ? text + '\n\n' : '') + 'The last file was too large to finish in one go, so it was left out. Ask for it again as a smaller version or in parts.';
  files = files.slice(0, 20).map(f => ({ path: f.path, content: scrub(env, f.content).slice(0, 300000) }));
  if (JSON.stringify(files).length > 800000) { files = []; text = 'Those files are too large to attach in one reply. Ask for them in smaller parts.'; }
  if (files.length && !text) text = files.length > 1 ? 'Here are your files.' : 'Here is your file.';
  return files.length ? { text, files } : { text };
}
function previousFiles(all) {
  const seen = new Map();
  for (const m of [...all].reverse()) for (const f of m.files || []) if (!seen.has(f.path)) seen.set(f.path, f.content);
  let out = '', used = 0;
  for (const [p, c] of seen) { const block = `<<<FILE ${p}>>>\n${c}<<<END>>>\n`; if (used + block.length > 60000) break; out += block; used += block.length; }
  return out ? 'Previously generated files (latest versions):\n' + out : '';
}

/* ---------- Backblaze B2 (S3 SigV4) ---------- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const hmac = async (k, s) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof k === 'string' ? enc.encode(k) : k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(s));
const uriEnc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const b2Ready = env => !!(env.B2_KEY_ID && env.B2_APPLICATION_KEY && env.B2_BUCKET && env.B2_ENDPOINT);
export async function presign(env, method, key, expires = 300, now = new Date()) {
  const u = new URL(env.B2_ENDPOINT), region = env.B2_REGION || u.hostname.split('.')[1];
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = stamp.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`;
  const path = '/' + [env.B2_BUCKET, ...key.split('/')].filter(Boolean).map(uriEnc).join('/');
  const q = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${env.B2_KEY_ID}/${scope}`, 'X-Amz-Date': stamp, 'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': 'host' };
  const query = Object.keys(q).sort().map(k => `${uriEnc(k)}=${uriEnc(q[k])}`).join('&');
  const canonical = [method, path, query, `host:${u.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  let k = await hmac('AWS4' + env.B2_APPLICATION_KEY, day);
  for (const part of [region, 's3', 'aws4_request']) k = await hmac(k, part);
  const sig = hex(await hmac(k, ['AWS4-HMAC-SHA256', stamp, scope, await sha(canonical)].join('\n')));
  return `${u.origin}${path}?${query}&X-Amz-Signature=${sig}`;
}

/* ---------- Routes ---------- */
const statuses = ['Discovery', 'Planning', 'Awaiting Approval', 'Development', 'Testing', 'Ready for Review', 'Completed'];
const log = (p, text) => { p.log = [...(p.log || []), { at: Date.now(), text }].slice(-80); p.updatedAt = Date.now(); };

function integrations(env) {
  return [
    ['AI provider 1 (Gemini)', !!env.GEMINI_API_KEY, 'Primary'],
    ['AI provider 2 (Groq)', !!env.GROQ_API_KEY, 'Used when the primary fails'],
    ['AI provider 3 (OpenRouter)', !!env.OPENROUTER_API_KEY, 'Last resort'],
    ['Firebase Auth + Firestore', !!(env.FIREBASE_API_KEY && env.FIREBASE_PROJECT_ID), 'Accounts and project data'],
    ['Backblaze B2 storage', b2Ready(env), 'Uploads and source archives'],
    ...['Supabase', 'PostgreSQL / MySQL / MongoDB', 'Razorpay', 'Stripe', 'PayPal', 'Direct OpenAI / Anthropic / Gemini / DeepSeek', 'One-click deployment (Vercel, Netlify, Cloudflare, VPS)'].map(n => [n, false, 'No connector built yet'])
  ].map(([name, available, note]) => ({ name, available, note }));
}

async function api(req, env, url) {
  const parts = url.pathname.slice(5).split('/').filter(Boolean), method = req.method;
  if (parts[0] === 'config') return json({
    firebase: env.FIREBASE_API_KEY && env.FIREBASE_PROJECT_ID ? {
      apiKey: env.FIREBASE_API_KEY, projectId: env.FIREBASE_PROJECT_ID, authDomain: env.FIREBASE_AUTH_DOMAIN || `${env.FIREBASE_PROJECT_ID}.firebaseapp.com`,
      appId: env.FIREBASE_APP_ID || '', authBase: env.AUTH_BASE || 'https://identitytoolkit.googleapis.com/v1', tokenBase: env.TOKEN_BASE || 'https://securetoken.googleapis.com/v1' } : null,
    ai: !!(env.GEMINI_API_KEY || env.GROQ_API_KEY || env.OPENROUTER_API_KEY), storage: b2Ready(env)
  });

  const user = await verifyToken(req, env);
  rateLimit(user.uid, Number(env.RATE_LIMIT_PER_MIN) || 90);
  const db = store(env, user), home = `users/${user.uid}`;
  if (Number(req.headers.get('content-length')) > 11e6) throw new ApiError(413, 'Upload is larger than 10 MB.');

  if (parts[0] === 'me') {
    if (method === 'GET') {
      let profile = await db.get(home);
      if (!profile) profile = await db.set(home, { email: user.email, name: user.name, createdAt: Date.now(), prefs: {} });
      return json({ ...profile, uid: user.uid, admin: user.admin });
    }
    const body = await req.json(), profile = (await db.get(home)) || { email: user.email, createdAt: Date.now() };
    delete profile.id;
    await db.set(home, { ...profile, name: clip(body.name, 80), prefs: { company: clip(body.prefs?.company, 120) } });
    return json({ ok: true });
  }

  if (parts[0] === 'admin') {
    need(user.admin, 'Administrator access only.', 403);
    if (parts[1] === 'settings' && method === 'POST') {
      const b = await req.json(), pick = o => Object.fromEntries(Object.keys(AGENTS).map(k => [k, clip(o?.[k], 4000)]).filter(x => x[1]));
      await db.set('config/agents', { models: pick(b.models), extra: pick(b.extra) });
      return json({ ok: true });
    }
    const users = (await db.list('users', 1)), projects = [], usage = [], errors = [];
    for (const u of users.slice(0, 12)) {
      for (const p of await db.list(`users/${u.id}/projects`, 1)) projects.push({ owner: u.email, name: p.name, status: p.status, agent: p.agent, updatedAt: p.updatedAt });
      usage.push(...await db.list(`users/${u.id}/usage`, 1));
      errors.push(...(await db.list(`users/${u.id}/errors`, 1)).map(e => ({ ...e, owner: u.email })));
    }
    let models = [], modelError = '';
    try { models = await freeModels(env); } catch (e) { modelError = e.message; }
    return json({ users: users.map(u => ({ email: u.email, name: u.name, createdAt: u.createdAt })), shown: Math.min(users.length, 12), projects, usage, errors: errors.sort((a, b) => b.at - a.at).slice(0, 50), models, modelError, settings: (await db.get('config/agents')) || {}, integrations: integrations(env) });
  }

  need(parts[0] === 'projects', 'Not found.', 404);

  if (parts.length === 1) {
    if (method === 'GET') return json((await db.list(home + '/projects')).sort((a, b) => b.updatedAt - a.updatedAt));
    const b = await req.json();
    need(AGENTS[b.agent], 'Choose an agent.');
    const id = crypto.randomUUID(), now = Date.now();
    const p = { id, name: clip(b.name || 'New project', 80), category: clip(b.category || 'Custom', 80), agent: b.agent, status: 'Discovery', createdAt: now, updatedAt: now, approved: false, blueprint: null, plan: [], log: [], attachments: [] };
    log(p, `Project created with ${AGENTS[b.agent].name}`);
    await db.set(`${home}/projects/${id}`, p);
    const a = AGENTS[b.agent];
    await db.set(`${home}/projects/${id}/messages/${now}-a`, { role: 'assistant', agent: b.agent, at: now, system: true,
      text: `Welcome! I'm ${a.name}, your ${a.role} specialist. You picked "${p.category}".\n\nWhat would you like to build? Describe the idea in your own words.` });
    return json(p, 201);
  }

  const pid = parts[1]; need(ID.test(pid), 'Not found.', 404);
  const base = `${home}/projects/${pid}`, project = await db.get(base);
  need(project, 'Project not found.', 404);
  const save = () => db.set(base, project);
  const fileDocs = async () => (await db.list(base + '/files')).map(f => ({ path: f.path, content: f.content }));
  const messages = async () => (await db.list(base + '/messages')).map(({ model, provider, ...m }) => m).sort((a, b) => a.id.localeCompare(b.id));
  const addMessage = async m => { const at = Date.now(); await db.set(`${base}/messages/${at}-${m.role[0]}`, { ...m, at }); return { ...m, at }; };
  const writeFiles = async (files, agent) => {
    for (const f of files) {
      const key = `${base}/files/${encodeURIComponent(encodeURIComponent(f.path))}`;
      const old = await db.get(key);
      await db.set(key, { path: f.path, content: f.content, previous: old?.content ?? null, by: agent, at: Date.now() });
    }
  };
  const cfg = async () => (await db.get('config/agents').catch(() => null)) || {};
  const system = (agent, config, extra) => [AGENTS[agent].prompt, SCOPE, config.extra?.[agent], extra].filter(Boolean).join('\n\n');
  const context = () => `Project: ${project.name}\nCategory: ${project.category}\n${project.blueprint ? 'Blueprint: ' + clip(JSON.stringify(project.blueprint), 7000) : ''}\nAttached files:\n${(project.attachments || []).map(a => `- ${a.name}${a.text ? '\n' + clip(a.text, 4000) : ' (contents not readable by the agent)'}`).join('\n') || 'none'}`;
  const transcript = async () => clip((await messages()).filter(m => !m.system).slice(-30).map(m => `${m.role === 'user' ? 'Client' : AGENTS[m.agent]?.name}: ${m.text}`).join('\n'), 16000);
  const action = parts[2];

  if (!action && method === 'GET') return json({ project, messages: await messages(), files: await fileDocs() });
  if (!action && method === 'DELETE') {
    // Deletes in batches to stay within per-request limits; the client repeats until done.
    let budget = 35;
    for (const c of ['messages', 'files']) for (const d of await db.list(`${base}/${c}`, 1)) {
      if (!budget--) return json({ more: true });
      await db.del(`${base}/${c}/${encodeURIComponent(d.id)}`);
    }
    await db.del(base); return json({ ok: true });
  }

  if (action === 'files' && parts[3] === 'download' && method === 'GET') {
    need(b2Ready(env), 'File storage is not configured.', 503);
    const att = (project.attachments || []).find(a => a.id === url.searchParams.get('id'));
    need(att?.key, 'File not found.', 404);
    return json({ url: await presign(env, 'GET', att.key) });
  }
  need(method === 'POST', 'Not found.', 404);

  if (action === 'upload') {
    const form = await req.formData(), file = form.get('file');
    need(file && typeof file !== 'string', 'No file received.');
    need(file.size <= 10e6, 'Upload is larger than 10 MB.', 413);
    const name = file.name.replace(/[^A-Za-z0-9_. -]/g, '_').slice(-80);
    need(/\.(txt|md|csv|json|html|css|js|pdf|png|jpe?g|webp|gif|svg|docx|xlsx|zip)$/i.test(name), 'That file type is not allowed.', 415);
    const readable = /\.(txt|md|csv|json|html|css|js)$/i.test(name);
    need(readable || b2Ready(env), 'File storage (Backblaze) is not configured, so only text files can be attached.', 503);
    const att = { id: crypto.randomUUID(), name, size: file.size, at: Date.now() };
    if (readable) att.text = clip(await file.text(), 8000);
    if (b2Ready(env)) {
      att.key = `${user.uid}/${pid}/uploads/${att.id}-${name}`;
      const r = await fetch(await presign(env, 'PUT', att.key), { method: 'PUT', body: await file.arrayBuffer() });
      need(r.ok, `Storage upload failed (${r.status}).`, 502);
    }
    project.attachments = [...(project.attachments || []), att].slice(-12); log(project, 'File attached: ' + name); await save();
    return json(att);
  }
  if (action === 'archive') {
    need(b2Ready(env), 'File storage (Backblaze) is not configured.', 503);
    const att = { id: crypto.randomUUID(), name: `source-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.zip`, at: Date.now() };
    const body = await req.arrayBuffer(); need(body.byteLength <= 10e6, 'Archive is larger than 10 MB.', 413);
    att.size = body.byteLength; att.key = `${user.uid}/${pid}/archives/${att.name}`;
    const r = await fetch(await presign(env, 'PUT', att.key), { method: 'PUT', body });
    need(r.ok, `Storage upload failed (${r.status}).`, 502);
    project.attachments = [...(project.attachments || []), att].slice(-12); log(project, 'Source backup saved'); await save();
    return json(att);
  }

  const body = await req.json().catch(() => ({}));
  const agent = AGENTS[body.agent] ? body.agent : project.agent;
  const config = await cfg(), ctx = { env, db, user, cfg: config };

  if (action === 'chat') {
    const text = clip(body.text, 6000).trim(); need(text, 'Type a message first.');
    rateLimit(user.uid + ':ai', 15);
    const all = await messages(), fileMode = wantsFile(text, all.slice(-8).some(m => m.files?.length));
    const history = all.slice(-24).map(m => m.role === 'user' ? { role: 'user', content: m.text } :
      { role: 'assistant', content: (m.agent !== agent ? `[${AGENTS[m.agent]?.name}] ` : '') + m.text + (m.files?.length ? `\n[Files provided: ${m.files.map(f => f.path).join(', ')}]` : '') });
    const built = fileMode ? FILE_CHAT_RULES + '\n\n' + previousFiles(all) : project.plan?.length ? 'The website is already built. Answer questions about it; to change code the client uses "Change the website".' : CHAT_RULES;
    const res = await ai(ctx, agent, [{ role: 'system', content: system(agent, config, built + '\n\n' + context()) }, ...history, { role: 'user', content: text }], { maxTokens: fileMode ? 8000 : 900 });
    const mine = await addMessage({ role: 'user', agent, text });
    await new Promise(r => setTimeout(r, 2));
    const reply = await addMessage({ role: 'assistant', agent, ...(fileMode ? packFiles(env, res, text) : { text: res.text }) });
    project.updatedAt = Date.now(); await save();
    return json({ user: mine, reply, project });
  }
  if (action === 'blueprint') {
    rateLimit(user.uid + ':ai', 15);
    const convo = await transcript(); need(convo.includes('Client:'), 'Tell the agent about your idea first.');
    const res = await ai(ctx, agent, [{ role: 'system', content: system(agent, config, BLUEPRINT_RULES) },
      { role: 'user', content: context() + '\n\nConversation:\n' + convo + (body.changes ? '\n\nClient asks for these changes to the plan: ' + clip(body.changes, 2000) : '') }], { maxTokens: 3500 });
    const bp = parseJson(res.text); need(bp.overview && Array.isArray(bp.pages), 'The AI returned an incomplete plan. Please try again.', 502);
    project.blueprint = bp; project.approved = false; project.status = 'Awaiting Approval'; log(project, `${AGENTS[agent].name} prepared the blueprint`); await save();
    return json(project);
  }
  if (action === 'approve') {
    need(project.blueprint, 'There is no blueprint to approve.');
    project.approved = true; project.status = 'Development'; log(project, 'Client approved the plan'); await save();
    return json(project);
  }
  if (action === 'plan') {
    need(project.approved, 'Approve the project plan before building.', 409);
    rateLimit(user.uid + ':ai', 15);
    const res = await ai(ctx, agent, [{ role: 'system', content: system(agent, config, PLAN_RULES) }, { role: 'user', content: context() }], { maxTokens: 1500 });
    const seen = new Set();
    let files = (parseJson(res.text).files || []).filter(f => PATH.test(f.path || '') && !seen.has(f.path) && seen.add(f.path)).slice(0, 9)
      .map(f => ({ path: f.path, owner: AGENTS[f.owner] ? f.owner : agent, purpose: clip(f.purpose, 300), done: false }));
    need(files.some(f => f.path === 'index.html'), 'The AI plan had no home page. Please try again.', 502);
    project.plan = files; project.status = 'Development'; log(project, `Plan: ${files.length} files`); await save();
    return json(project);
  }
  if (action === 'generate') {
    need(project.approved, 'Approve the project plan before building.', 409);
    const item = (project.plan || []).find(f => f.path === body.path); need(item, 'That file is not in the plan.', 404);
    rateLimit(user.uid + ':ai', 15);
    const existing = (await fileDocs()).filter(f => f.path !== item.path);
    const reference = clip(existing.map(f => `--- ${f.path} ---\n${clip(f.content, 6000)}`).join('\n'), 20000);
    const res = await ai(ctx, item.owner, [{ role: 'system', content: system(item.owner, config, `You are building one file. Your area: ${AGENTS[item.owner].owns}.\n${FILE_RULES}`) },
      { role: 'user', content: `${context()}\n\nAll planned files:\n${project.plan.map(f => `${f.path}: ${f.purpose}`).join('\n')}\n\nAlready written:\n${reference || 'nothing yet'}\n\nWrite ONLY ${item.path} now. Purpose: ${item.purpose}` }], { maxTokens: 8000 });
    const file = parseFiles(res.text).find(f => f.path === item.path);
    need(file, res.truncated ? `${item.path} was cut off by the AI. Press Retry.` : `The agent did not return ${item.path} correctly. Press Retry.`, 502);
    await writeFiles([file], item.owner);
    item.done = true; if (project.plan.every(f => f.done)) project.status = 'Testing';
    log(project, `${AGENTS[item.owner].name} wrote ${item.path}`); await save();
    return json({ project, file });
  }
  if (action === 'modify') {
    need(project.plan?.length && project.approved, 'Build the website first.', 409);
    const request = clip(body.text, 4000).trim(); need(request, 'Describe the change.');
    rateLimit(user.uid + ':ai', 15);
    const files = await fileDocs();
    const all = files.map(f => `<<<FILE ${f.path}>>>\n${f.content}<<<END>>>`).join('\n');
    need(all.length < 90000, 'This project is too large for AIs to edit at once.', 413);
    const res = await ai(ctx, agent, [{ role: 'system', content: system(agent, config, `Modify the existing website. Return ONLY the files that must change or be added, keeping everything else intact.\n${FILE_RULES}`) },
      { role: 'user', content: `${context()}\n\nCurrent files:\n${all}\n\nRequested change: ${request}` }], { maxTokens: 12000 });
    const changed = parseFiles(res.text);
    need(changed.length, res.truncated ? 'The change was too large for the AI. Ask for a smaller step.' : 'The agent did not return any file changes. Please rephrase.', 502);
    need(!res.truncated, 'The reply was cut off, so nothing was changed. Ask for a smaller step.', 502);
    await writeFiles(changed, agent);
    for (const f of changed) if (!project.plan.some(x => x.path === f.path)) project.plan.push({ path: f.path, owner: agent, purpose: request.slice(0, 200), done: true });
    await addMessage({ role: 'user', agent, text: 'Change request: ' + request });
    await new Promise(r => setTimeout(r, 2));
    await addMessage({ role: 'assistant', agent, text: `I updated ${changed.map(f => f.path).join(', ')}. Check the preview, and use Undo if it isn't what you wanted.` });
    project.status = 'Testing'; log(project, `Change applied: ${clip(request, 100)}`); await save();
    return json({ project, changed: changed.map(f => f.path) });
  }
  if (action === 'review') {
    need(project.plan?.length, 'Build the website first.', 409);
    rateLimit(user.uid + ':ai', 15);
    const all = clip((await fileDocs()).map(f => `--- ${f.path} ---\n${f.content}`).join('\n'), 60000);
    const res = await ai(ctx, 'sentinel', [{ role: 'system', content: system('sentinel', config, 'Review the code. List real defects by priority with file and fix, in short plain language. State that this is a code reading, not a test run.') }, { role: 'user', content: all }], { maxTokens: 2500 });
    await addMessage({ role: 'assistant', agent: 'sentinel', text: res.text });
    log(project, 'Sentinel reviewed the code'); await save();
    return json({ project });
  }
  if (action === 'undo') {
    let n = 0;
    for (const f of await db.list(base + '/files')) if (f.previous != null) {
      await db.set(`${base}/files/${encodeURIComponent(encodeURIComponent(f.path))}`, { path: f.path, content: f.previous, previous: null, by: f.by, at: Date.now() }); n++;
    }
    need(n, 'Nothing to undo.'); log(project, `Restored previous version of ${n} file(s)`); await save();
    return json({ project });
  }
  if (action === 'status') {
    // Client reports the result of checks run in its browser.
    need(project.plan?.length && project.plan.every(f => f.done), 'Finish building first.', 409);
    need(statuses.slice(4).includes(body.status), 'Invalid status.');
    project.status = body.status; if (body.checks) project.checks = body.checks.slice(0, 40).map(c => ({ name: clip(c.name, 200), ok: !!c.ok }));
    project.updatedAt = Date.now(); await save();
    return json(project);
  }
  throw new ApiError(404, 'Not found.');
}

export default {
  async fetch(req, rawEnv) {
    const env = withFirebase(rawEnv);
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = origin && allowed.includes(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,DELETE', vary: 'origin' } : {};
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      let res;
      try { res = await api(req, env, url); }
      catch (e) {
        if (!(e instanceof ApiError)) console.error('server error', e.name);
        res = json({ error: e instanceof ApiError ? e.message : 'Something went wrong on the server.' }, e.status || 500);
      }
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    }
    if (typeof ASSETS === 'undefined') return new Response('Run "node scripts/build.mjs" first.', { status: 500 });
    const a = ASSETS[url.pathname] || ASSETS['/'];
    return new Response(a.b64 ? b64u(a.body) : a.body, { headers: { 'content-type': a.type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY' } });
  }
};
