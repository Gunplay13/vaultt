import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const databaseUrl = process.env.DATABASE_URL;
const isPostgres = process.env.DB_DRIVER === 'pg' && Boolean(databaseUrl);

describe('PostgreSQL integration', { skip: !isPostgres }, () => {
  it('runs migrations and serves readiness through the live database', async () => {
    const { Pool } = await import('pg');
    const { runMigrations } = await import('../src/migrate.js');
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: process.env.PGSSL === 'true'
    });
    try {
      await runMigrations(pool);
      const result = await pool.query('SELECT 1 AS ready');
      assert.equal(result.rows[0].ready, 1);
    } finally {
      await pool.end();
    }
  });

  it('settles a payment only once, making webhook replay safe', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DB_DRIVER = 'pg';
    const { db, settle } = await import('../src/db.js');
    await db.init();
    await db.reset();
    const user = await db.createUser({
      vault_id: 'SFV-PG-1',
      name: 'Postgres Client',
      email: 'postgres@example.com',
      password_hash: 'test',
      role: 'user'
    });
    const payment = await db.createPayment({
      user_id: user.id,
      ref: 'PG-WEBHOOK-1',
      method: 'card',
      amount_minor: 10000,
      gbp_minor: 10000,
      currency: 'GBP',
      status: 'pending'
    });
    assert.equal(payment.ref, 'PG-WEBHOOK-1');
    const first = await settle(payment.ref, 'paid', 'evt_test');
    const replay = await settle(payment.ref, 'paid', 'evt_test');
    assert.ok(first);
    assert.equal(replay, null);
  });
});
