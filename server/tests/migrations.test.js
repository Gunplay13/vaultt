import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/migrate.js';

function createMockPool(initialVersions = []) {
  const versions = new Set(initialVersions);
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT version FROM app_schema_migrations')) {
        return { rows: [...versions].map((version) => ({ version })) };
      }
      if (sql.startsWith('SELECT 1 FROM app_schema_migrations')) {
        return { rowCount: versions.has(params[0]) ? 1 : 0, rows: [] };
      }
      if (sql.startsWith('INSERT INTO app_schema_migrations')) {
        versions.add(params[0]);
      }
      return { rows: [] };
    },
    release() {
      released = true;
    }
  };
  return {
    pool: { async connect() { return client; } },
    calls,
    versions,
    wasReleased: () => released
  };
}


describe('database migrations', () => {
  it('applies each numbered migration once and releases the connection', async () => {
    const EXPECTED_MIGRATIONS = ['001', '002', '003', '004', '005', '006', '007'];
    const mock = createMockPool();
    await runMigrations(mock.pool);
    assert.deepEqual([...mock.versions], EXPECTED_MIGRATIONS);
    assert.equal(mock.calls.filter(({ sql }) => sql.includes('CREATE TABLE IF NOT EXISTS users')).length, 1);
    assert.equal(mock.calls.filter(({ sql }) => sql.startsWith('SELECT pg_advisory_xact_lock')).length, EXPECTED_MIGRATIONS.length + 1);
    assert.equal(mock.wasReleased(), true);

    mock.calls.length = 0;
    await runMigrations(mock.pool);
    assert.equal(mock.calls.filter(({ sql }) => sql.includes('CREATE TABLE IF NOT EXISTS users')).length, 0);
    assert.equal(mock.calls.filter(({ sql }) => sql.startsWith('SELECT pg_advisory_xact_lock')).length, EXPECTED_MIGRATIONS.length + 1);
    assert.deepEqual([...mock.versions], EXPECTED_MIGRATIONS);
  });
});