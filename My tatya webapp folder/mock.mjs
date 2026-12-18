// Stand-ins for Google sign-in, Firestore, OpenRouter and Backblaze. Used by tests only; not part of the app.
import http from 'node:http';
import { generateKeyPairSync, createSign } from 'node:crypto';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
export function token(email, extra = {}) {
  const uid = 'u_' + email.replace(/\W/g, ''), now = Math.floor(Date.now() / 1000);
  const body = b({ alg: 'RS256', kid: 'k1' }) + '.' + b({ sub: uid, email, email_verified: email.startsWith('admin'), aud: 'demo', iss: 'https://securetoken.google.com/demo', iat: now, exp: now + 3600, ...extra });
  return body + '.' + createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url');
}
export const docs = new Map(), blobs = new Map();
export const state = { failModel: false, calls: [], hits: [], bodies: {}, mode: { gemini: 'ok', groq: 'ok', openrouter: 'ok' } };
const KEYS = { gemini: 'test-secret-gemini', groq: 'test-secret-groq', openrouter: 'test-secret-or' };
const html = t => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>${t}</title><link rel="stylesheet" href="styles.css"></head><body><h1>${t}</h1><a href="about.html">About</a><script src="app.js"></script></body></html>`;
const block = (p, c) => `<<<FILE ${p}>>>\n${c}\n<<<END>>>`;
function reply(messages) {
  const sys = messages[0].content, last = messages.at(-1).content;
  if (sys.includes('CLIENT FILE REQUEST')) {
    const u = last.toLowerCase(), prev = /<<<FILE index\.html>>>\n([\s\S]*?)<<<END>>>/.exec(sys)?.[1];
    if (/fence/.test(u)) return 'Here is the script:\n```python\nprint("plain fence")\n```';
    if (/secret/.test(u)) return 'Config below.\n' + block('config.json', '{"key": "sk-or-v1-' + 'a1b2c3d4'.repeat(8) + '", "name": "demo"}');
    if (prev && /modify|change|add|update/.test(u)) return 'Updated the page.\n' + block('index.html', prev.replace('</body>', '<footer id="f">Added footer</footer></body>'));
    if (/zip|website/.test(u)) return 'Here is the project.\n' + block('index.html', '<!doctype html><html><head><title>Site</title><link rel="stylesheet" href="style.css"></head><body><h1>Full site</h1><img src="assets/logo.svg" alt=""><script src="script.js"></script></body></html>') + block('style.css', 'h1{color:rgb(1,2,3)}') + block('script.js', 'document.body.dataset.ok="yes";') + block('assets/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>') + '\nDone.';
    if (/python/.test(u)) return 'A small script.\n' + block('app.py', 'def greet(name):\n\treturn f"héllo {name} ✓"  \n\nprint(greet("tatya"))');
    if (/json/.test(u)) return block('config.json', '{\n  "name": "demo",\n  "items": [1, 2, 3]\n}');
    return 'Here you go.\n' + block('index.html', '<!doctype html><html><head><title>Hello</title></head><body><h1>Hello file</h1><script>document.body.dataset.ran="1"</script></body></html>');
  }
  if (sys.includes('Return ONLY a JSON object')) return JSON.stringify({ overview: 'A bakery site', structure: 'Home, About', pages: [{ name: 'Home', purpose: 'Sell' }, { name: 'About', purpose: 'Story' }], features: ['Menu'], userJourney: ['Visit', 'Enquire'], database: [], stack: ['HTML'], apis: [], security: ['No secrets'], stages: ['Build'], openQuestions: [], notInPreview: [] });
  if (sys.includes('Plan the files')) return JSON.stringify({ files: ['styles.css', 'index.html', 'about.html', 'app.js'].map(path => ({ path, owner: path.endsWith('js') ? 'orion' : 'pixel', purpose: path })) });
  if (sys.includes('Modify the existing')) return block('index.html', html('Premium Bakery'));
  const one = /Write ONLY (\S+) now/.exec(last)?.[1];
  if (one) return block(one, one.endsWith('.css') ? 'body{font-family:serif;padding:24px;background:#fdf8f0}' : one.endsWith('.js') ? 'localStorage.setItem("a","1");' : html(one === 'index.html' ? 'Bakery' : 'About us'));
  if (sys.includes('Review the code')) return 'This is a code reading, not a test run. No major defects.';
  return 'Lovely idea. Who will mainly visit the site?\n[[options: Local families | Offices | Other]]';
}
export function start(port) {
  return http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks), url = new URL(req.url, 'http://x'), path = url.pathname;
    const send = (d, s = 200) => { res.writeHead(s, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }); res.end(JSON.stringify(d)); };
    if (req.method === 'OPTIONS') return send({});
    if (path === '/jwks') return send({ keys: [jwk] });
    if (path.startsWith('/auth/accounts:')) { const { email = 'x@y.z' } = JSON.parse(raw); return send({ idToken: token(email), refreshToken: 'r', expiresIn: '3600', email }); }
    if (path === '/or/models') return send({ data: ['good/coder:free', 'busy/deepseek:free'].map(id => ({ id, context_length: 64000, pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text'] } })) });
    // Provider stand-ins. state.mode[provider] = ok | 429 | 503 | 401 | 400 | hang | empty
    const fail = async p => {
      state.hits.push(p); const m = state.mode[p];
      if (m === 'hang') { await new Promise(r => setTimeout(r, 60000)); return true; }
      if (m === 'empty') return 'empty';
      if (/^\d+$/.test(m)) { send({ error: { message: { 429: 'Quota exceeded for metric', 503: 'The model is overloaded', 401: 'Invalid API Key', 400: 'Invalid request' }[m] || 'error' } }, Number(m)); return true; }
      return false;
    };
    if (path.startsWith('/gm/models/')) {
      const body = JSON.parse(raw); state.bodies.gemini = body;
      if (req.headers['x-goog-api-key'] !== KEYS.gemini) return send({ error: { message: 'API key not valid' } }, 400);
      const f = await fail('gemini'); if (f === true) return; if (f === 'empty') return send({ candidates: [{ finishReason: 'SAFETY' }] });
      const messages = [{ role: 'system', content: body.systemInstruction.parts[0].text }, ...body.contents.map(c => ({ role: c.role === 'model' ? 'assistant' : 'user', content: c.parts[0].text }))];
      return send({ candidates: [{ content: { parts: [{ text: reply(messages) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 22 } });
    }
    if (path === '/gq/chat/completions') {
      const body = JSON.parse(raw); state.bodies.groq = body;
      if (req.headers.authorization !== 'Bearer ' + KEYS.groq) return send({ error: { message: 'Invalid API Key' } }, 401);
      const f = await fail('groq'); if (f === true) return; if (f === 'empty') return send({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
      return send({ model: body.model, choices: [{ message: { content: reply(body.messages) }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 23 } });
    }
    if (path === '/or/chat/completions') {
      const body = JSON.parse(raw); state.calls.push(body); state.bodies.openrouter = body;
      if (req.headers.authorization !== 'Bearer ' + KEYS.openrouter) return send({ error: { message: 'Invalid API Key' } }, 401);
      const f = await fail('openrouter'); if (f === true) return; if (f === 'empty') return send({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
      if (state.failModel && body.model === 'good/coder:free') return send({ error: { message: 'rate limited' } }, 429);
      return send({ model: body.model, choices: [{ message: { content: reply(body.messages) }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 20 } });
    }
    if (path.startsWith('/bucket/')) {
      if (req.method === 'PUT') { blobs.set(path, raw); return send({}); }
      return blobs.has(path) ? (res.writeHead(200), res.end(blobs.get(path))) : send({}, 404);
    }
    const m = /^\/fs\/projects\/demo\/databases\/\(default\)\/documents\/(.+)$/.exec(path);
    if (m) {
      // Mimic the published rules: owners only, verified admin may read.
      const who = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'));
      const key = m[1].split('/').map(decodeURIComponent).join('/'), seg = key.split('/');
      const admin = who.email_verified && who.email === 'admin@t.co';
      if (seg[0] === 'users' && seg[1] !== who.sub && !(admin && req.method === 'GET')) return send({}, 403);
      const name = k => ({ name: 'x/' + k, fields: docs.get(k) });
      if (req.method === 'PATCH') { docs.set(key, JSON.parse(raw).fields); return send(name(key)); }
      if (req.method === 'DELETE') { docs.delete(key); return send({}); }
      if (seg.length % 2) return send({ documents: [...docs.keys()].filter(k => k.startsWith(key + '/') && k.split('/').length === seg.length + 1).map(name) });
      return docs.has(key) ? send(name(key)) : send({}, 404);
    }
    send({}, 404);
  }).listen(port);
}
