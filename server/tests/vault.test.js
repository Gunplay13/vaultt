import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_DRIVER = 'memory';
process.env.JWT_SECRET = 'test-jwt-secret-0123456789abcdef';
process.env.CERT_SIGNING_SECRET = 'test-cert-secret-0123456789abcdef';
process.env.ADMIN_NAME = 'Desk Admin';
process.env.ADMIN_EMAIL = 'admin@vault.test';
process.env.ADMIN_PASSWORD = 'AdminPassword123!';
process.env.LARGE_RELEASE_THRESHOLD_GBP = '50000';

const { db, settle, cashBalanceGbpMinor, recordPortfolioSnapshot } = await import('../src/db.js');
const {
  hashPassword, verifyPassword, signToken, verifyToken, hashToken, startSession,
  loginAttemptKey, makeCsrfToken, verifyCsrfToken
} = await import('../src/auth.js');
const { generateBase32Secret, generateTotp, verifyTotp, generateBackupCodes, consumeBackupCode, buildOtpAuthUri } = await import('../src/totp.js');
const { generateSignedCertificatePdf, verifyCertificateSignature, getCertificatePublicKey } = await import('../src/pdf.js');
const { notifyUser, sendEmail, validateNotificationConfig } = await import('../src/notifications.js');
const { prepareSupportAttachments, SupportUploadError } = await import('../src/services/support-messages.js');
const { verifyStripeSignature, verifyBtcpaySignature } = await import('../src/providers.js');
const { ensureAdmin } = await import('../src/seed.js');
import crypto from 'node:crypto';

describe('StoreFront Vault Core & Features', () => {
  beforeEach(async () => {
    await db.init();
    await db.reset();
  });

  it('uses a non-SQLite database driver (memory in test, postgresql in prod)', async () => {
    const ping = await db.ping();
    assert.equal(ping.ok, true);
    assert.notEqual(ping.driver, 'sqlite');
    await ensureAdmin();
    const admin = await db.findUserByEmail('admin@vault.test');
    assert.equal(admin.role, 'admin');
    assert.equal(admin.email_verified, true);
  });

  it('hashes passwords with scrypt and signs/verifies JWTs', () => {
    const h = hashPassword('MySecretPass99');
    assert.ok(h.startsWith('scrypt$'));
    assert.equal(verifyPassword('MySecretPass99', h), true);
    assert.equal(verifyPassword('WrongPass', h), false);

    const tok = signToken({ id: 42, purpose: 'session' }, 60);
    const payload = verifyToken(tok);
    assert.equal(payload.id, 42);
    assert.equal(payload.purpose, 'session');
  });

  it('creates signed CSRF tokens and rejects mismatched values', () => {
    const token = makeCsrfToken();
    assert.equal(verifyCsrfToken(token, token), true);
    assert.equal(verifyCsrfToken(token, `${token}x`), false);
    assert.equal(verifyCsrfToken(token, ''), false);
  });

  it('records sessions, exponential login backoff, and password-reset revocation', async () => {
    const user = await db.createUser({
      vault_id: 'SFV-UK-10003',
      name: 'Session User',
      email: 'session@example.com',
      password_hash: hashPassword('Password123')
    });
    let sessionToken;
    const response = { cookie(name, value) { sessionToken = value; } };
    await startSession(response, user);
    const sessionPayload = verifyToken(sessionToken);
    const sessionId = sessionPayload.jti;
    assert.equal((await db.findSession(sessionId)).user_id, user.id);
    const attemptKey = loginAttemptKey('password', user.email, '127.0.0.1');
    let attempt;
    for (let i = 0; i < 5; i += 1) attempt = await db.recordLoginFailure(attemptKey);
    assert.equal(attempt.failures, 5);
    assert.ok(new Date(attempt.locked_until).getTime() > Date.now());
    await db.clearLoginAttempt(attemptKey);
    assert.equal(await db.getLoginAttempt(attemptKey), null);

    const resetTokenHash = hashToken('one-time-reset-token');
    await db.updateUser(user.id, {
      password_reset_token_hash: resetTokenHash,
      password_reset_expires_at: new Date(Date.now() + 60_000).toISOString()
    });
    assert.equal(await db.resetPasswordAndRevokeSessions(user.id, resetTokenHash, hashPassword('NewPassword123')), true);
    assert.ok((await db.findSession(sessionId)).revoked_at);
    assert.equal(await db.resetPasswordAndRevokeSessions(user.id, resetTokenHash, hashPassword('AnotherPass123')), false);
  });

  it('supports email verification and password reset token flows', async () => {
    const rawVerify = 'verify-token-123';
    const u = await db.createUser({
      vault_id: 'SFV-UK-10001',
      name: 'Alice Client',
      email: 'alice@example.com',
      password_hash: hashPassword('Password123'),
      email_verified: false,
      email_verify_token_hash: hashToken(rawVerify)
    });
    assert.equal(u.email_verified, false);
    const found = await db.findUserByEmailVerifyTokenHash(hashToken(rawVerify));
    assert.equal(found.id, u.id);
    const verified = await db.updateUser(u.id, { email_verified: true, email_verify_token_hash: null });
    assert.equal(verified.email_verified, true);

    const rawReset = 'reset-token-456';
    await db.updateUser(u.id, { password_reset_token_hash: hashToken(rawReset) });
    const resetUser = await db.findUserByResetTokenHash(hashToken(rawReset));
    assert.equal(resetUser.id, u.id);
    await db.updateUser(u.id, { password_hash: hashPassword('NewPassword456'), password_reset_token_hash: null });
    const updated = await db.findUserById(u.id);
    assert.equal(verifyPassword('NewPassword456', updated.password_hash), true);
  });

  it('delivers live email through the selected provider and fails closed on incomplete configuration', async () => {
    const previous = {
      ALERTS_MODE: process.env.ALERTS_MODE,
      EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
      EMAIL_API_KEY: process.env.EMAIL_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM
    };
    const originalFetch = globalThis.fetch;
    let request;
    try {
      process.env.ALERTS_MODE = 'live';
      process.env.EMAIL_PROVIDER = 'resend';
      process.env.EMAIL_API_KEY = 'test-provider-key';
      process.env.EMAIL_FROM = 'verified@example.com';
      validateNotificationConfig();
      globalThis.fetch = async (url, options) => {
        request = { url, options };
        return { ok: true, status: 200 };
      };
      const notice = await sendEmail({
        userId: 7,
        to: 'client@example.com',
        eventType: 'SUPPORT_REPLY',
        subject: 'Support reply',
        body: 'Sign in to read the reply.'
      });
      assert.equal(notice.status, 'sent');
      assert.equal(request.url, 'https://api.resend.com/emails');
      assert.equal(JSON.parse(request.options.body).from, 'verified@example.com');

      delete process.env.EMAIL_API_KEY;
      assert.throws(validateNotificationConfig, /EMAIL_API_KEY/);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it('validates TOTP 2FA codes and single-use backup codes', () => {
    const secret = generateBase32Secret();
    const uri = buildOtpAuthUri({ secret, email: 'alice@example.com' });
    assert.ok(uri.startsWith('otpauth://totp/'));

    const now = Date.now();
    const code = generateTotp(secret, now);
    assert.equal(code.length, 6);
    assert.equal(verifyTotp(secret, code, 1, now), true);
    assert.equal(verifyTotp(secret, '000000', 0, now) && code !== '000000' ? false : true, true);

    const { plain, hashes } = generateBackupCodes(4);
    const json = JSON.stringify(hashes);
    const first = consumeBackupCode(json, plain[0]);
    assert.equal(first.ok, true);
    const replay = consumeBackupCode(first.remainingJson, plain[0]);
    assert.equal(replay.ok, false);
  });

  it('tracks payments, cash balance, portfolio snapshots, and referrals', async () => {
    const referrer = await db.createUser({
      vault_id: 'SFV-UK-20001',
      name: 'Ref User',
      email: 'ref@example.com',
      password_hash: hashPassword('Password123')
    });
    const client = await db.createUser({
      vault_id: 'SFV-UK-20002',
      name: 'Bob Client',
      email: 'bob@example.com',
      phone: '+447700900111',
      password_hash: hashPassword('Password123'),
      referred_by_user_id: referrer.id,
      alert_sms_enabled: true
    });
    await db.createReferral({
      referrer_user_id: referrer.id,
      referred_user_id: client.id,
      code: referrer.referral_code,
      status: 'signed_up'
    });

    await db.createPayment({
      ref: 'PAY-TEST01',
      user_id: client.id,
      method: 'card',
      currency: 'GBP',
      amount_minor: 100000,
      gbp_minor: 100000
    });
    const settled = await settle('PAY-TEST01', 'paid', 'ch_123');
    assert.ok(settled);
    const doubleSettle = await settle('PAY-TEST01', 'failed');
    assert.equal(doubleSettle, null);

    assert.equal(await cashBalanceGbpMinor(client.id), 100000);
    await recordPortfolioSnapshot(client.id);
    const snaps = await db.listSnapshotsByUser(client.id);
    assert.equal(snaps.length, 1);
    assert.equal(snaps[0].total_gbp_minor, 100000);

    const sent = await notifyUser(client, 'PAYMENT_PAID', {
      subject: 'Payment paid',
      emailBody: 'Your payment settled.',
      smsBody: 'Payment settled.'
    });
    assert.equal(sent.length, 2); // email + sms
  });

  it('generates and verifies signed PDF holding certificates and Proof of Reserves', async () => {
    const user = await db.createUser({
      vault_id: 'SFV-UK-30001',
      name: 'Clara Holder',
      email: 'clara@example.com',
      password_hash: hashPassword('Password123')
    });
    const holding = await db.createHolding({
      user_id: user.id,
      lot: '1kg LBMA Gold Bar #8821',
      metal: 'gold',
      location: 'London Mayfair Vault',
      qty: '1.00 kg',
      value_gbp_minor: 6800000
    });
    const audits = await db.listVaultAudits();
    assert.equal(audits.length, 3);

    const pdf = generateSignedCertificatePdf({ holding, user, audit: audits[0] });
    assert.ok(pdf.buffer.toString('utf8').startsWith('%PDF-1.4'));
    assert.equal(verifyCertificateSignature(pdf.payloadHash, pdf.signature), true);
    assert.equal(verifyCertificateSignature(pdf.payloadHash, 'tampered'), false);
    assert.match(getCertificatePublicKey(), /BEGIN PUBLIC KEY/);
    const legacySignature = crypto.createHmac('sha256', process.env.CERT_SIGNING_SECRET).update(pdf.payloadHash).digest('hex');
    assert.equal(verifyCertificateSignature(pdf.payloadHash, legacySignature), true);
  });

  it('enforces second signatory for large release/dispatch requests', async () => {
    const owner = await db.createUser({
      vault_id: 'SFV-UK-40001',
      name: 'Owner',
      email: 'owner@example.com',
      password_hash: hashPassword('Password123')
    });
    const cosigner = await db.createUser({
      vault_id: 'SFV-UK-40002',
      name: 'CoSigner',
      email: 'cosigner@example.com',
      password_hash: hashPassword('Password123')
    });
    const holding = await db.createHolding({
      user_id: owner.id,
      lot: '1kg Gold Bar #9910',
      metal: 'gold',
      location: 'City of London Vault',
      qty: '1.00 kg',
      value_gbp_minor: 6500000 // £65,000 >= £50,000 threshold
    });

    const rel = await db.createRelease({
      ref: 'REL-LARGE1',
      holding_id: holding.id,
      user_id: owner.id,
      route: 'uk_insured',
      destination: 'London W1',
      value_gbp_minor: holding.value_gbp_minor,
      requires_cosigner: true,
      cosigner_email: cosigner.email,
      cosigner_user_id: cosigner.id,
      status: 'awaiting_cosigner'
    });
    assert.equal(rel.requires_cosigner, true);
    assert.equal(rel.status, 'awaiting_cosigner');

    const cosigned = await db.updateRelease(rel.id, { status: 'cosigned', cosigned_at: new Date().toISOString() });
    assert.equal(cosigned.status, 'cosigned');
  });

  it('supports KYC documents, price alerts, support chat, and status incidents', async () => {
    const user = await db.createUser({
      vault_id: 'SFV-UK-50001',
      name: 'Dan Client',
      email: 'dan@example.com',
      password_hash: hashPassword('Password123')
    });
    const kyc = await db.createKycDocument({
      user_id: user.id,
      doc_type: 'passport',
      filename: 'passport.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024,
      storage_key: 'test-passport.pdf',
      sha256: 'abc123'
    });
    assert.equal(kyc.status, 'pending');

    const alert = await db.createPriceAlert({
      user_id: user.id,
      metal: 'gold',
      direction: 'above',
      target_gbp: 2000,
      channel: 'email'
    });
    assert.equal(alert.active, true);

    const ticket = await db.createSupportTicket({
      ref: 'SUP-1001',
      user_id: user.id,
      subject: 'Vault visit',
      category: 'general'
    });
    await db.addSupportMessage({
      ticket_id: ticket.id,
      sender_user_id: user.id,
      sender_role: 'user',
      body: 'Can I book an inspection?',
      attachments: [{
        storage_key: 'support/private-file',
        filename: 'inspection.pdf',
        mime_type: 'application/pdf',
        size_bytes: 32
      }]
    });
    const msgs = await db.listSupportMessages(ticket.id);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].attachments[0].filename, 'inspection.pdf');
    assert.equal('storage_key' in msgs[0].attachments[0], false);
    assert.equal((await db.listSupportMessagesSince(ticket.id, 0)).length, 1);
    assert.equal((await db.findSupportAttachmentById(msgs[0].attachments[0].id)).ticket_user_id, user.id);

    const previousClamavHost = process.env.CLAMAV_HOST;
    delete process.env.CLAMAV_HOST;
    try {
      const prepared = await prepareSupportAttachments([{
        filename: '../inspection.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4\n').toString('base64')
      }]);
      assert.equal(prepared[0].filename.includes('/'), false);
      await assert.rejects(
        prepareSupportAttachments([{ filename: 'bad.pdf', mimeType: 'application/pdf', contentBase64: 'not-base64!' }]),
        SupportUploadError
      );
    } finally {
      if (previousClamavHost === undefined) delete process.env.CLAMAV_HOST;
      else process.env.CLAMAV_HOST = previousClamavHost;
    }

    const inc = await db.createIncident({
      component: 'Price Feed',
      title: 'Scheduled feed maintenance',
      severity: 'maintenance',
      message: 'Upgrading upstream feed.'
    });
    assert.equal(inc.status, 'investigating');
  });

  it('verifies Stripe and BTCPay webhook signatures', () => {
    const raw = Buffer.from('{"type":"checkout.session.completed"}');
    const ts = Math.floor(Date.now() / 1000);
    const stripeSecret = 'whsec_test';
    const stripeSig = crypto.createHmac('sha256', stripeSecret).update(Buffer.concat([Buffer.from(`${ts}.`), raw])).digest('hex');
    assert.equal(verifyStripeSignature(raw, `t=${ts},v1=${stripeSig}`, stripeSecret), true);
    assert.equal(verifyStripeSignature(raw, `t=${ts},v1=bad`, stripeSecret), false);

    const btcSecret = 'btc_secret';
    const btcSig = 'sha256=' + crypto.createHmac('sha256', btcSecret).update(raw).digest('hex');
    assert.equal(verifyBtcpaySignature(raw, btcSig, btcSecret), true);
  });
});
