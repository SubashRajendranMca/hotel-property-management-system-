import cors from 'cors';
import express from 'express';
import { authRouter } from './routes/auth.ts';
import { pmsRouter } from './routes/pms.ts';

export function createServerApp() {
  const app = express();

  const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin / non-browser requests or explicitly allowlisted origins
        if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not permitted by CORS policy'));
      },
      credentials: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'chola-grand-residency-pms-api' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', pmsRouter);

  return app;
}
