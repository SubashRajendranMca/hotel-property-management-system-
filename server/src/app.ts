import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ensureDatabaseReady } from './lib/repository.ts';
import { authRouter } from './routes/auth.ts';
import { pmsRouter } from './routes/pms.ts';

function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function createServerApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Safe baseline headers (never send X-Frame-Options: DENY on HTML so iframe previews render)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api')) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    next();
  });

  const configuredOrigins = [
    ...(process.env.CORS_ORIGIN || '').split(','),
    process.env.APP_URL || '',
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  // Scope CORS strictly to /api routes and always permit same-origin requests
  app.use('/api', (req, res, next) => {
    const requestHost = req.get('x-forwarded-host') || req.get('host') || '';
    const requestProto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const selfOrigin = requestHost ? normalizeOrigin(`${requestProto}://${requestHost}`) : '';

    cors({
      origin(origin, callback) {
        const normalized = origin ? normalizeOrigin(origin) : '';
        if (
          !normalized ||
          (selfOrigin && normalized === selfOrigin) ||
          configuredOrigins.length === 0 ||
          configuredOrigins.includes(normalized)
        ) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not permitted by CORS policy'));
      },
      credentials: false,
    })(req, res, next);
  });

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const dbStatus = await ensureDatabaseReady();
      res.json({
        status: 'ok',
        service: 'chola-grand-residency-pms-api',
        database: dbStatus.database,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Database health check error:', err);
      const raw = err instanceof Error ? err.message : 'Database connection error';
      const sanitized = raw
        .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-3)
        .join(' | ');
      res.status(503).json({
        status: 'error',
        service: 'chola-grand-residency-pms-api',
        database: 'supabase-postgresql',
        error: sanitized,
      });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api', pmsRouter);

  // Production-safe JSON error handler (never leaks stack traces to clients)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof Error && err.message.includes('CORS')) {
      res.status(403).json({ error: 'Origin not permitted by CORS policy.' });
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
