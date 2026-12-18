// Backend tests for chat file generation. Run after "npm run build".
import assert from 'node:assert';
import { start, state, token } from './mock.mjs';
import worker from '../dist/worker.js';
const M = 'http://localhost:9913';
const env = { FIREBASE_API_KEY: 'k', FIREBASE_PROJECT_ID: 'demo', JWKS_URL: M + '/jwks', FIRESTORE_BASE: M + '/fs', GEMINI_API_KEY: 'test-secret-gemini', GEMINI_BASE_URL: M + '/gm',
  GROQ_API_KEY: 'test-secret-groq', GROQ_BASE_URL: M + '/gq', OPENROUTER_API_KEY: 'test-secret-or', OPENROUTER_BASE_URL: M + '/or', AI_TIMEOUT_MS: '700' };
start(9913);
let n = 0, passed = 0;
const call = async (tok, path, body) => { const r = await worker.fetch(new Request('https://t.example' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), env); return { status: r.status, json: await r.json().catch(() => ({})) }; };
const test = async (name, fn) => { await fn(); passed++; console.log('PASS ' + name); };
const mk = async () => { const tok = token(`f${++n}@t.co`); return { tok, id: (await call(tok, '/api/projects', { agent: 'pixel', category: 'Business Websites' })).json.id }; };
const ask = (c, text) => call(c.tok, `/api/projects/${c.id}/chat`, { text, agent: 'pixel' });
const modes = (g, q, o) => { state.mode = { gemini: g, groq: q, openrouter: o }; state.hits = []; };
modes('ok', 'ok', 'ok');

await test('detects explicit file requests but not questions', async () => {
  const yes = ['Give me an HTML file.', 'Create a Python script.', 'Generate a CSS file.', 'Create a JavaScript file.', 'Give me a JSON file', 'Create a complete website and give me the ZIP.', 'make me a config.json'];
  const no = ['What is a JSON file?', 'How do I create a python script?', 'Explain this code', 'I want a bakery website for families', 'Change the homepage colour'];
  const { default: vm } = await import('node:vm'); const ctx = vm.createContext({}); vm.runInContext(String(await (await import('node:fs')).promises.readFile(new URL('../src/filedetect.js', import.meta.url))), ctx);
  for (const t of yes) assert.ok(vm.runInContext(`wantsFile(${JSON.stringify(t)}, false)`, ctx), t);
  for (const t of no) assert.ok(!vm.runInContext(`wantsFile(${JSON.stringify(t)}, false)`, ctx), t);
  assert.ok(vm.runInContext(`wantsFile('Please add a footer to it', true)`, ctx)); assert.ok(!vm.runInContext(`wantsFile('Please add a footer to it', false)`, ctx));
});
await test('1. simple HTML file: attachment, text kept short, content exact', async () => {
  const c = await mk(), r = await ask(c, 'Give me an HTML file.'); assert.equal(r.status, 200);
  const m = r.json.reply; assert.equal(m.files.length, 1); assert.equal(m.files[0].path, 'index.html');
  assert.equal(m.files[0].content, '<!doctype html><html><head><title>Hello</title></head><body><h1>Hello file</h1><script>document.body.dataset.ran="1"</script></body></html>\n');
  assert.equal(m.text, 'Here you go.'); assert.ok(!m.text.includes('<html'));
});
await test('2. full website as several files incl. a folder', async () => {
  const c = await mk(), r = await ask(c, 'Create a complete website and give me the ZIP.'); const f = r.json.reply.files;
  assert.deepEqual(f.map(x => x.path), ['index.html', 'style.css', 'script.js', 'assets/logo.svg']); assert.match(r.json.reply.text, /Here is the project/);
});
await test('3. Python keeps tabs, trailing spaces and unicode exactly', async () => {
  const c = await mk(), r = await ask(c, 'Create a Python script.'); assert.equal(r.json.reply.files[0].path, 'app.py');
  assert.equal(r.json.reply.files[0].content, 'def greet(name):\n\treturn f"héllo {name} ✓"  \n\nprint(greet("tatya"))\n');
});
await test('4. JSON file is valid JSON', async () => {
  const c = await mk(), r = await ask(c, 'Give me a JSON file.'); assert.deepEqual(JSON.parse(r.json.reply.files[0].content), { name: 'demo', items: [1, 2, 3] }); assert.equal(r.json.reply.files[0].path, 'config.json');
});
await test('fallback: a plain code block becomes a named file', async () => {
  const c = await mk(), r = await ask(c, 'Write me a python file fence'); assert.equal(r.json.reply.files[0].path, 'app.py'); assert.equal(r.json.reply.files[0].content, 'print("plain fence")\n');
});
await test('6. modifying a generated file sends the previous version and returns an updated one', async () => {
  const c = await mk(); await ask(c, 'Give me an HTML file.');
  const r = await ask(c, 'Please add a footer to it'); assert.equal(r.status, 200);
  assert.match(JSON.stringify(state.bodies.gemini), /Previously generated files/); assert.match(JSON.stringify(state.bodies.gemini), /Hello file/);
  assert.match(r.json.reply.files[0].content, /Hello file[\s\S]*Added footer/); assert.equal(r.json.reply.files[0].path, 'index.html');
  const back = (await call(c.tok, `/api/projects/${c.id}`)).json.messages.filter(m => m.files); assert.equal(back.length, 2, 'files persist with the conversation');
});
await test('normal questions and discovery chat stay plain text', async () => {
  const c = await mk(); for (const q of ['What is a JSON file?', 'A website for my bakery']) { const r = await ask(c, q); assert.equal(r.status, 200); assert.ok(!r.json.reply.files); assert.match(r.json.reply.text, /Lovely idea/); }
});
await test('secrets that appear in generated files are replaced', async () => {
  const c = await mk(), r = await ask(c, 'Give me a JSON file with a secret'); const t = r.json.reply.files[0].content;
  assert.ok(!/sk-or-v1-/.test(t)); assert.match(t, /YOUR_API_KEY/); assert.match(t, /"name": "demo"/);
});
await test('file requests still use the provider failover and keep working', async () => {
  const c = await mk(); modes('429', 'ok', 'ok'); let r = await ask(c, 'Give me an HTML file.'); assert.equal(r.status, 200); assert.equal(r.json.reply.files.length, 1); assert.equal(state.hits.at(-1), 'groq');
  modes('503', '503', 'ok'); r = await ask(c, 'Give me a JSON file.'); assert.equal(r.status, 200); assert.equal(state.hits.at(-1), 'openrouter');
  assert.ok(!JSON.stringify(r.json).match(/gemini|groq|openrouter/i)); modes('ok', 'ok', 'ok');
});
console.log(`\n${passed} file tests passed`); process.exit(0);
