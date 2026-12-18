// Calls the Netlify function entry point directly. Run after "npm run build".
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import handler, { config } from '../netlify/functions/api.mjs';
const res = await handler(new Request('https://example.netlify.app/api/config'));
assert.equal(res.status, 200); assert.equal(typeof (await res.json()).ai, 'boolean');
assert.equal((await handler(new Request('https://example.netlify.app/api/projects'))).status, 401);
assert.equal(config.path, '/api/*');
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png']) assert.ok(existsSync(new URL('../dist/public/' + f, import.meta.url)), f);
console.log('PASS Netlify function and publish folder');

const firebase = async env => { Object.assign(process.env, env); return (await (await handler(new Request('https://example.netlify.app/api/config'))).json()).firebase; };
const builtIn = JSON.parse(readFileSync(new URL('../src/firebase-config.json', import.meta.url))).apiKey;
delete process.env.FIREBASE_API_KEY;
if (!builtIn) assert.equal(await firebase({}), null);
const got = await firebase({ FIREBASE_API_KEY: ' "AIza-test-key", ' });
assert.equal(got.apiKey, 'AIza-test-key'); assert.equal(got.projectId, 'tatya-data-analytics');
console.log('PASS Firebase key is picked up and built-in project values apply');
