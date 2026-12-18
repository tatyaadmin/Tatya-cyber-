// Builds dist/worker.js (single file: website + secure backend) and tatya.html. No dependencies.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
// Create the parent folder first: a fresh checkout (Netlify, CI) has no dist/.
const write = (p, c) => {
  const file = new URL('../' + p, import.meta.url);
  mkdirSync(new URL('.', file), { recursive: true });
  writeFileSync(file, c);
};
const icon = n => readFileSync(new URL(`../src/icon-${n}.png`, import.meta.url)).toString('base64');
const detect = read('src/filedetect.js');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>tatya | Website builder</title><meta name="description" content="Your AI development team. Describe your idea and build your website.">
<meta name="theme-color" content="#fbfbf9"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="data:image/png;base64,${icon(192)}"><link rel="icon" href="data:image/png;base64,${icon(192)}">
<style>
${read('src/style.css')}</style></head><body><div id="app"></div><div id="toast" role="status"></div>
<script>
${read('src/app.js').replace('/*__FILEDETECT__*/', () => detect)}</script></body></html>
`;
write('tatya.html', html);
const assets = {
  '/': { type: 'text/html; charset=utf-8', body: html },
  '/manifest.webmanifest': { type: 'application/manifest+json', body: JSON.stringify({ name: 'tatya Website builder', short_name: 'tatya', start_url: '/', display: 'standalone', background_color: '#fbfbf9', theme_color: '#fbfbf9', icons: [192, 512].map(n => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) }) },
  '/sw.js': { type: 'text/javascript', body: "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<h1>tatya is offline</h1><p>Reconnect and try again.</p>',{headers:{'content-type':'text/html'}})))});" },
  '/icon-192.png': { type: 'image/png', b64: 1, body: icon(192) },
  '/icon-512.png': { type: 'image/png', b64: 1, body: icon(512) }
};
const agents = read('src/agents.js').replace(/^export /gm, '');
const worker = read('src/worker.js').replace(/^import .*agents\.js';\n/m, () => agents).replace('/*__FILEDETECT__*/', () => detect).replace('/*__APP_ASSETS__*/', () => 'const ASSETS = ' + JSON.stringify(assets) + ';\nconst FIREBASE_DEFAULTS = ' + JSON.stringify(JSON.parse(read('src/firebase-config.json'))) + ';');
write('dist/worker.js', worker.replace('export async function presign', 'async function presign'));
// Static files for hosts that serve the site separately from the API (Netlify publishes this folder).
for (const [route, a] of Object.entries(assets))
  write('dist/public' + (route === '/' ? '/index.html' : route), a.b64 ? Buffer.from(a.body, 'base64') : a.body);
console.log('Built tatya.html, dist/worker.js and dist/public/');
