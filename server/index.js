import { createApp } from './app.js';
import { ensureFirstAdmin } from './auth.js';
import { createPool, migrate } from './db.js';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. See .env.example.');
  process.exit(1);
}

const pool = createPool(process.env.DATABASE_URL);
await migrate(pool);
await ensureFirstAdmin(pool, process.env);

const port = Number(process.env.PORT) || 3000;
const server = createApp(pool).listen(port, () => console.log(`Listening on port ${port}`));

process.on('SIGTERM', () => server.close(() => pool.end()));
