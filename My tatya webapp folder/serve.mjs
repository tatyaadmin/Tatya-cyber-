import { start } from './mock.mjs';
const M = 'http://localhost:9911';
Object.assign(process.env, { PORT: '8799', FIREBASE_API_KEY: 'test', FIREBASE_PROJECT_ID: 'demo', JWKS_URL: M + '/jwks', AUTH_BASE: M + '/auth', TOKEN_BASE: M + '/auth', FIRESTORE_BASE: M + '/fs',
  OPENROUTER_API_KEY: 'test-secret-or', GEMINI_API_KEY: 'test-secret-gemini', GEMINI_BASE_URL: M + '/gm', GROQ_API_KEY: 'test-secret-groq', GROQ_BASE_URL: M + '/gq', OPENROUTER_BASE_URL: M + '/or', B2_KEY_ID: 'kid', B2_APPLICATION_KEY: 'test-secret-b2', B2_BUCKET: 'bucket', B2_ENDPOINT: M, B2_REGION: 'ca-east-006', ADMIN_EMAILS: 'admin@t.co' });
start(9911);
await import('../server.mjs');
