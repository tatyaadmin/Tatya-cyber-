// Runs the same Worker on a computer or a Node host (Render, VPS). Node 20+. No npm install needed.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import worker from './dist/worker.js';
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const port = process.env.PORT || 8787;
http.createServer(async (req, res) => {
  try {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 11e6) { res.writeHead(413); return res.end('Too large'); } chunks.push(c); }
    const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const out = await worker.fetch(request, process.env);
    res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(Buffer.from(await out.arrayBuffer()));
  } catch { res.writeHead(500); res.end('Server error'); }
}).listen(port, '0.0.0.0', () => console.log(`tatya running at http://localhost:${port}`));
