import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_DRIVER = 'memory';
process.env.JWT_SECRET = 'http-security-test-secret-0123456789abcdef';
process.env.APP_URL = 'http://client.test';
process.env.API_URL = 'http://api.test';

const { createApp } = await import('../src/index.js');

describe('HTTP security middleware', () => {
  it('sets CSP, allows only configured origins, and requires a CSRF token', async () => {
    const server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const blockedOrigin = await fetch(`${baseUrl}/api/status`, {
        headers: { Origin: 'https://untrusted.example' }
      });
      assert.equal(blockedOrigin.status, 403);

      const csrfResponse = await fetch(`${baseUrl}/api/csrf`, {
        headers: { Origin: process.env.APP_URL }
      });
      assert.equal(csrfResponse.status, 200);
      assert.match(csrfResponse.headers.get('content-security-policy'), /script-src 'self'/);
      assert.doesNotMatch(csrfResponse.headers.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
      const { token } = await csrfResponse.json();
      const csrfCookie = csrfResponse.headers.get('set-cookie').split(';', 1)[0];

      const rejected = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
      assert.equal(rejected.status, 403);

      const protectedPriceRead = await fetch(`${baseUrl}/api/prices`);
      assert.equal(protectedPriceRead.status, 403);

      const accepted = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Origin: process.env.APP_URL,
          Cookie: csrfCookie,
          'X-CSRF-Token': token
        }
      });
      assert.equal(accepted.status, 200);
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
