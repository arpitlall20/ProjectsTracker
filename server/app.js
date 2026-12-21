import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { loadUser } from './auth.js';
import { apiRoutes } from './routes.js';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

const CONFLICTS = {
  users_email_key: 'Someone with that email already has an account.',
  projects_name: 'A project with that name already exists.',
  departments_name: 'That department already exists.',
};

export function createApp(pool) {
  const app = express();
  app.set('trust proxy', 1); // Render terminates TLS in front of the app.
  app.use(helmet({ referrerPolicy: { policy: 'same-origin' } }));

  // Deliberately does not touch the database, so health checks let Neon sleep.
  app.get('/healthz', (_req, res) => res.send('ok'));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Block other sites from posting on a signed-in person's behalf.
    const { origin } = req.headers;
    if (origin && req.method !== 'GET' && URL.parse(origin)?.host !== req.headers.host) {
      return res.status(403).json({ error: 'Request came from another site.' });
    }
    next();
  });
  api.use(express.json({ limit: '1mb' }), loadUser(pool), apiRoutes(pool));
  api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use('/api', api);

  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(dist, { index: false }));
  app.get('/{*path}', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));

  app.use((err, _req, res, _next) => {
    if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
    if (err.code === '23505') return res.status(409).json({ error: CONFLICTS[err.constraint] ?? 'That already exists.' });
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Something this depends on is still in use or no longer exists.' });
    }
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status < 500 ? err.message : 'Something went wrong on our side. Try again.' });
  });
  return app;
}
