// Failover tests against the built worker (dist/worker.js) with stand-in providers. Run after "npm run build".
import assert from 'node:assert';
import { start, state, token, docs } from './mock.mjs';
import worker from '../dist/worker.js';
const M = 'http://localhost:9912', KEYS = ['test-secret-gemini', 'test-secret-groq', 'test-secret-or', 'test-secret-b2'];
const env = { FIREBASE_API_KEY: 'k', FIREBASE_PROJECT_ID: 'demo', JWKS_URL: M + '/jwks', FIRESTORE_BASE: M + '/fs', ADMIN_EMAILS: 'admin@t.co',
  GEMINI_API_KEY: 'test-secret-gemini', GEMINI_BASE_URL: M + '/gm', GROQ_API_KEY: 'test-secret-groq', GROQ_BASE_URL: M + '/gq',
  OPENROUTER_API_KEY: 'test-secret-or', OPENROUTER_BASE_URL: M + '/or', B2_KEY_ID: 'kid', B2_APPLICATION_KEY: 'test-secret-b2', B2_BUCKET: 'b', B2_ENDPOINT: M,
  AI_TIMEOUT_MS: '700', AI_MAX_RETRIES: '1' };
start(9912);
let n = 0, passed = 0;
const call = async (e, tok, path, body, method) => {
  const res = await worker.fetch(new Request('https://t.example' + path, { method: method || (body ? 'POST' : 'GET'), headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), e);
  const text = await res.text(); return { status: res.status, text, json: (() => { try { return JSON.parse(text) } catch { return {} } })() };
};
const test = async (name, fn) => { await fn(); passed++; console.log('PASS ' + name); };
const setup = async (e = env) => { const tok = token(`c${++n}@t.co`); const p = (await call(e, tok, '/api/projects', { agent: 'atlas', category: 'Business Websites' })).json; return { tok, id: p.id, e }; };
const modes = (g, q, o) => { state.mode = { gemini: g, groq: q, openrouter: o }; state.hits = []; };
const chat = (c, text) => call(c.e, c.tok, `/api/projects/${c.id}/chat`, { text, agent: 'atlas' });
const all = []; // every response body, for the key-privacy scan

await test('1. Gemini works and is the only provider called', async () => {
  modes('ok', 'ok', 'ok'); const c = await setup(), r = await chat(c, 'A site for my bakery'); all.push(r.text);
  assert.equal(r.status, 200); assert.match(r.json.reply.text, /Lovely idea/); assert.deepEqual(state.hits, ['gemini']);
});
for (const [label, mode] of [['2. Gemini quota exceeded -> Groq', '429'], ['3. Gemini unavailable (503, retried then switched) -> Groq', '503'], ['3b. Gemini times out (retried then switched) -> Groq', 'hang'], ['3c. Gemini returns nothing -> Groq', 'empty']]) {
  await test(label, async () => {
    modes(mode, 'ok', 'ok'); const c = await setup(), r = await chat(c, 'A site for my bakery'); all.push(r.text);
    assert.equal(r.status, 200); assert.match(r.json.reply.text, /Lovely idea/); assert.ok(state.hits.includes('gemini') && state.hits.at(-1) === 'groq' && !state.hits.includes('openrouter'), state.hits.join());
    if (mode === '503' || mode === 'hang') assert.equal(state.hits.filter(h => h === 'gemini').length >= 2 * 1, true, 'retried with backoff');
    if (mode === '429') assert.equal(state.hits.filter(h => h === 'gemini').length, 1, 'quota errors switch immediately');
  });
}
await test('4. Gemini and Groq unavailable -> OpenRouter', async () => {
  modes('503', '429', 'ok'); const c = await setup(), r = await chat(c, 'A site for my bakery'); all.push(r.text);
  assert.equal(r.status, 200); assert.equal(state.hits.at(-1), 'openrouter');
});
await test('5. All three unavailable -> friendly error, nothing leaked, bounded attempts', async () => {
  modes('503', '503', '429'); const c = await setup(), r = await chat(c, 'hello'); all.push(r.text);
  assert.equal(r.status, 503); assert.match(r.json.error, /very busy/); assert.doesNotMatch(r.text, /gemini|groq|openrouter|quota|overloaded|429|503/i);
  assert.ok(state.hits.length <= 5, 'bounded: ' + state.hits.length);
});
await test('5b. Authentication failure is skipped silently and reported only as a safe setup message', async () => {
  modes('401', 'ok', 'ok'); let c = await setup(), r = await chat(c, 'hi'); assert.equal(r.status, 200); assert.deepEqual(state.hits, ['gemini', 'groq']);
  modes('401', '401', '401'); c = await setup(); r = await chat(c, 'hi'); all.push(r.text);
  assert.equal(r.status, 503); assert.match(r.json.error, /not set up correctly/); assert.doesNotMatch(r.text, /gemini|groq|openrouter|key/i);
});
await test('5c. Invalid input (400) does not switch providers', async () => {
  modes('400', 'ok', 'ok'); const c = await setup(), r = await chat(c, 'hi'); all.push(r.text);
  assert.equal(r.status, 400); assert.deepEqual(state.hits, ['gemini']); assert.doesNotMatch(r.text, /Invalid request/);
});
await test('5d. Missing providers are skipped; no providers configured gives a safe message', async () => {
  modes('ok', 'ok', 'ok'); const noGem = { ...env, GEMINI_API_KEY: '' }; let c = await setup(noGem), r = await chat(c, 'hi'); assert.equal(r.status, 200); assert.deepEqual(state.hits, ['groq']);
  const none = { ...env, GEMINI_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '' }; c = await setup(none); r = await chat(c, 'hi'); assert.equal(r.status, 503); assert.doesNotMatch(r.text, /OPENROUTER|GEMINI|GROQ/);
});
await test('6. Conversation continues across a provider switch with full history and agent personality', async () => {
  modes('ok', 'ok', 'ok'); const c = await setup();
  await chat(c, 'I run a bakery called Sunrise'); modes('429', 'ok', 'ok');
  const r = await chat(c, 'We sell sourdough'); assert.equal(r.status, 200);
  const sent = state.bodies.groq.messages, joined = JSON.stringify(sent);
  assert.equal(sent[0].role, 'system'); assert.match(sent[0].content, /You are Atlas/);
  assert.match(joined, /Sunrise/); assert.match(joined, /Welcome! I'm Atlas/); assert.match(joined, /Lovely idea/); assert.match(joined, /sourdough/);
  modes('ok', 'ok', 'ok'); const back = await call(c.e, c.tok, `/api/projects/${c.id}`); // Gemini sees the same history again afterwards
  assert.equal(back.json.messages.filter(m => m.role === 'user').length, 2);
  await chat(c, 'And pastries'); const g = JSON.stringify(state.bodies.gemini); assert.match(g, /Sunrise/); assert.match(g, /sourdough/);
  assert.equal(state.bodies.gemini.contents[0].role, 'user');
});
await test('7+8. Blueprint, website generation and modification work while only Groq / only OpenRouter is up', async () => {
  modes('ok', 'ok', 'ok'); const c = await setup(); await chat(c, 'A bakery site');
  modes('503', 'ok', 'ok'); assert.equal((await call(c.e, c.tok, `/api/projects/${c.id}/blueprint`, { agent: 'atlas' })).status, 200);
  await call(c.e, c.tok, `/api/projects/${c.id}/approve`, {});
  modes('429', 'ok', 'ok'); const plan = (await call(c.e, c.tok, `/api/projects/${c.id}/plan`, {})).json; assert.equal(plan.plan.length, 4);
  for (const f of plan.plan) assert.equal((await call(c.e, c.tok, `/api/projects/${c.id}/generate`, { path: f.path })).status, 200);
  modes('503', '503', 'ok'); const mod = await call(c.e, c.tok, `/api/projects/${c.id}/modify`, { text: 'more premium', agent: 'atlas' });
  assert.equal(mod.status, 200); assert.equal(state.hits.at(-1), 'openrouter');
  const proj = (await call(c.e, c.tok, `/api/projects/${c.id}`)).json; assert.match(proj.files.find(f => f.path === 'index.html').content, /Premium Bakery/);
  all.push(JSON.stringify(proj));
});
await test('9. Keys never reach the browser, responses, stored messages or admin error log', async () => {
  const cfg = await worker.fetch(new Request('https://t.example/api/config'), env); all.push(await cfg.text());
  docs.clear(); modes('401', '503', '429'); const c = await setup(); await call(c.e, c.tok, '/api/me'); const bad = await chat(c, 'hi'); all.push(bad.text);
  const admin = await call(env, token('admin@t.co'), '/api/admin/overview'); all.push(admin.text);
  assert.ok(admin.json.errors.length > 0, 'admin can see sanitized error details');
  assert.doesNotMatch(admin.text, /Invalid API Key.*test-secret|test-secret/);
  for (const k of KEYS) for (const body of all) assert.ok(!body.includes(k), 'leaked ' + k);
  const fs = await import('node:fs'); for (const f of ['dist/public/index.html', 'tatya.html', 'src/app.js']) for (const k of KEYS) assert.ok(!fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').includes(k));
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../tatya.html', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /localStorage\.setItem\([^)]*(key|secret)/i); assert.doesNotMatch(src, /gemini|groq|openrouter/i, 'no provider names in what users receive');
  const redacted = (await import('node:fs')).readFileSync(new URL('../dist/worker.js', import.meta.url), 'utf8'); assert.doesNotMatch(redacted, /gsk_[A-Za-z0-9]{20}|sk-or-v1-[a-f0-9]{20}|AQ\.[A-Za-z0-9_-]{30}/);
});
console.log(`\n${passed} failover tests passed`); process.exit(0);
