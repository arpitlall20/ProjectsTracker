import fs from 'node:fs/promises';
import pg from 'pg';

// Dates stay as 'YYYY-MM-DD' strings so they never shift across time zones.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

export function createPool(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
  // Neon closes idle connections when it suspends. Without a listener that would crash the app.
  pool.on('error', (err) => console.warn('Idle database connection closed:', err.message));
  return pool;
}

export async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Applies every file in migrations/ that has not run yet, in name order. */
export async function migrate(pool) {
  const dir = new URL('../migrations/', import.meta.url);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  await tx(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(727274)');
    await db.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set((await db.query('SELECT name FROM migrations')).rows.map((r) => r.name));
    for (const file of files.filter((f) => !done.has(f))) {
      await db.query(await fs.readFile(new URL(file, dir), 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [file]);
      console.log('Applied migration', file);
    }
  });
}
