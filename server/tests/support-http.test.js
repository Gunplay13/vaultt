import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DB_DRIVER = 'memory';
process.env.JWT_SECRET = 'support-http-test-secret-0123456789abcdef';
process.env.KYC_STORAGE = 'local';
process.env.CLAMAV_HOST = '';
process.env.ALERTS_MODE = 'mock';

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-support-'));
process.env.UPLOAD_DIR = tempDir;
const [{ createApp }, { db }, { startSession, hashPassword }] = await Promise.all([
  import('../src/index.js'),
  import('../src/db.js'),
  import('../src/auth.js')
]);

after(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

async function sessionCookie(user) {
  let token;
  await startSession({ cookie(_name, value) { token = value; } }, user);
  return `sfv_token=${token}`;
}

describe('support HTTP features', () => {
  it('streams new messages and serves scanned private attachments only to ticket participants', async () => {
    await db.reset();
    const user = await db.createUser({
      vault_id: 'SFV-UK-70001',
      name: 'Support Client',
      email: 'support@example.com',
      password_hash: hashPassword('Password123')
    });
    const admin = await db.createUser({
      vault_id: 'SFV-UK-70002',
      name: 'Support Admin',
      email: 'admin-support@example.com',
      password_hash: hashPassword('Password123'),
      role: 'admin'
    });
    const ticket = await db.createSupportTicket({
      ref: 'SUP-7001',
      user_id: user.id,
      subject: 'Document review'
    });
    const cookie = await sessionCookie(user);
    const server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let reader;

    try {
      const appPage = await fetch(`${baseUrl}/`, {
        headers: { Origin: baseUrl }
      });
      assert.equal(appPage.status, 200);
      assert.match(appPage.headers.get('content-type'), /text\/html/);

      const health = await fetch(`${baseUrl}/healthz`);
      assert.equal(health.status, 200);
      assert.equal((await health.json()).status, 'ok');
      const ready = await fetch(`${baseUrl}/readyz`);
      assert.equal(ready.status, 200);

      const csrfResponse = await fetch(`${baseUrl}/api/csrf`);
      const { token } = await csrfResponse.json();
      const csrfCookie = csrfResponse.headers.get('set-cookie').split(';', 1)[0];
      const pdf = Buffer.from('%PDF-1.4\nSupport attachment');
      const uploadResponse = await fetch(`${baseUrl}/api/support/tickets/${ticket.id}/messages`, {
        method: 'POST',
        headers: {
          Cookie: `${cookie}; ${csrfCookie}`,
          'X-CSRF-Token': token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          body: 'Please review this document.',
          attachments: [{
            filename: 'proof.pdf',
            mimeType: 'application/pdf',
            contentBase64: pdf.toString('base64')
          }]
        })
      });
      assert.equal(uploadResponse.status, 201);
      const { message } = await uploadResponse.json();
      const attachment = message.attachments[0];
      assert.equal(attachment.filename, 'proof.pdf');

      const download = await fetch(`${baseUrl}/api/support/attachments/${attachment.id}/download`, {
        headers: { Cookie: cookie }
      });
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);

      const otherUser = await db.createUser({
        vault_id: 'SFV-UK-70003',
        name: 'Other Client',
        email: 'other@example.com',
        password_hash: hashPassword('Password123')
      });
      const denied = await fetch(`${baseUrl}/api/support/attachments/${attachment.id}/download`, {
        headers: { Cookie: await sessionCookie(otherUser) }
      });
      assert.equal(denied.status, 403);

      const stream = await fetch(`${baseUrl}/api/support/tickets/${ticket.id}/events?after=${message.id}`, {
        headers: { Cookie: cookie }
      });
      assert.equal(stream.status, 200);
      reader = stream.body.getReader();
      const connected = await reader.read();
      assert.match(new TextDecoder().decode(connected.value), /connected/);

      await db.addSupportMessage({
        ticket_id: ticket.id,
        sender_user_id: admin.id,
        sender_role: 'admin',
        body: 'The custody desk replied.'
      });
      let timeout;
      const incoming = await Promise.race([
        reader.read(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Timed out waiting for the support event.')), 5000); })
      ]).finally(() => clearTimeout(timeout));
      assert.match(new TextDecoder().decode(incoming.value), /The custody desk replied/);
    } finally {
      await reader?.cancel();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
