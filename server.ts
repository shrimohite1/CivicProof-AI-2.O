import express from 'express';
import path from 'path';
import { createApiApp } from './src/server/createApiApp.ts';

async function attachFrontendRuntime(app: express.Express): Promise<void> {
  const rootDir = import.meta.dirname;
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(rootDir, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(rootDir, 'dist', 'index.html'));
    });
    return;
  }
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

/**
 * Bootstraps and starts the CivicProof AI Express + Vite server.
 */
async function startServer(): Promise<void> {
  const app = createApiApp();
  await attachFrontendRuntime(app);
  const port = parseInt(process.env.PORT ?? '3000', 10) || 3000;
  app.listen(port, '0.0.0.0');
}

startServer().catch((err) => {
  console.error('Failed to start CivicProof AI server:', err);
  process.exit(1);
});
