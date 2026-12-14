import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createServerApp } from './server/src/app.ts';
import { ensureDatabaseReady } from './server/src/lib/repository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createServerApp();
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Client build not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Chola Grand Residency PMS running on http://0.0.0.0:${port}`);
    ensureDatabaseReady()
      .then((res) => {
        console.log(`Database ready (${res.database}).`);
      })
      .catch((err) => {
        console.error('Database bootstrap failed:', err);
      });
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chola Grand Residency PMS server:', err);
  process.exit(1);
});
