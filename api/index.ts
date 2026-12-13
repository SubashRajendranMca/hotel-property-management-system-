import { createServerApp } from '../server/src/app.ts';

// Vercel Serverless Function entrypoint for /api/* routes
const app = createServerApp();

export default app;
