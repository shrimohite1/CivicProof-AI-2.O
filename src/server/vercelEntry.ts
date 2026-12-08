import { createApiApp } from './createApiApp.ts';

/**
 * Express application entrypoint bundled into `api/index.mjs` for Vercel Serverless Functions.
 */
const app = createApiApp();

export default app;
