import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));
const LOCK_ID = 78123009421;

export async function runMigrations(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    try {
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
      await client.query(`
        CREATE TABLE IF NOT EXISTS app_schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }

    const files = (await fs.readdir(MIGRATIONS_DIR))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
      .sort();

    for (const filename of files) {
      const version = filename.slice(0, filename.indexOf('_'));
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
        const applied = await client.query('SELECT 1 FROM app_schema_migrations WHERE version = $1', [version]);
        if (applied.rowCount) {
          await client.query('COMMIT');
          continue;
        }

        const sql = await fs.readFile(path.join(MIGRATIONS_DIR, filename), 'utf8');
        await client.query(sql);
        await client.query('INSERT INTO app_schema_migrations (version) VALUES ($1)', [version]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Database migration ${filename} failed`, { cause: error });
      }
    }
  } finally {
    client.release();
  }
}
