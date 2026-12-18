// Runs the same backend on Netlify. dist/worker.js is created by "npm run build" before functions are bundled.
import worker from '../../dist/worker.js';

// Netlify ends synchronous functions at 60s; stop waiting for the AI early enough to return a clear message.
export default req => worker.fetch(req, { AI_DEADLINE_MS: '48000', ...process.env });

export const config = { path: '/api/*' };
