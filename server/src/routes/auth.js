import { Router } from 'express';
import crypto from 'node:crypto';
import { db, log } from '../db.js';
import {
  startSession, requireAuth, publicUser, COOKIE, clientIp,
  hashPassword, verifyPassword, hashToken, signChallengeToken, verifyToken, loginAttemptKey
} from '../auth.js';
import { sendEmail } from '../notifications.js';
import { generateBase32Secret, buildOtpAuthUri, verifyTotp, generateBackupCodes, consumeBackupCode } from '../totp.js';

const r = Router();

export async function newVaultId(prefix = 'SFV-UK') {
  for (;;) {
    const id = `${prefix}-${crypto.randomInt(10000, 99999)}`;
    if (!(await db.findUserByVaultId(id))) return id;
  }
}

const clean = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const APP_URL = () => process.env.APP_URL || 'http://localhost:5173';
const LOGIN_LOCKOUT_THRESHOLD = 5;

async function loginLockoutResponse(attemptKey, res) {
  const attempt = await db.getLoginAttempt(attemptKey);
  const remaining = attempt?.locked_until ? Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 1000) : 0;
  if (remaining <= 0) return false;
  res.setHeader('Retry-After', String(remaining));
  res.status(429).json({ error: `Too many failed attempts. Try again in ${remaining} seconds.` });
  return true;
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE, {
    httpOnly: true,
    sameSite: process.env.SESSION_COOKIE_SAMESITE === 'none' && process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: process.env.NODE_ENV === 'production'
  });
}

r.post('/register', async (req, res) => {
  const name = clean(req.body.name);
  const email = clean(req.body.email, 200).toLowerCase();
  const password = String(req.body.password ?? '');
  const accountType = req.body.accountType === 'Corporate / SME' ? 'Corporate / SME' : 'Individual Private Client';
  const company = clean(req.body.company);
  const phone = clean(req.body.phone, 40);
  const refInput = clean(req.body.referralCode, 40).toUpperCase();

  if (name.length < 2) return res.status(400).json({ error: 'Please enter your full name.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (await db.findUserByEmail(email)) return res.status(409).json({ error: 'An account with this email already exists.' });

  const referrer = refInput ? await db.findUserByReferralCode(refInput) : null;
  const verifyTokenRaw = crypto.randomBytes(24).toString('hex');
  const verifyExpires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

  const user = await db.createUser({
    vault_id: await newVaultId(),
    name,
    email,
    phone: phone || null,
    password_hash: hashPassword(password),
    role: 'user',
    account_type: accountType,
    company: company || null,
    email_verified: false,
    email_verify_token_hash: hashToken(verifyTokenRaw),
    email_verify_expires_at: verifyExpires,
    referred_by_user_id: referrer ? referrer.id : null
  });

  if (referrer) {
    await db.createReferral({
      referrer_user_id: referrer.id,
      referred_user_id: user.id,
      code: referrer.referral_code,
      status: 'signed_up',
      reward_gbp_minor: 0
    });
  }

  const verifyLink = `${APP_URL()}/verify-email?token=${verifyTokenRaw}`;
  await sendEmail({
    userId: user.id,
    to: user.email,
    eventType: 'EMAIL_VERIFICATION',
    subject: 'Verify your StoreFront Vault email',
    body: `Hello ${user.name}, please verify your email address: ${verifyLink}`
  });

  await log(user.id, user.email, 'REGISTER', accountType, clientIp(req));
  await startSession(res, user);
  const includeDevToken = process.env.NODE_ENV !== 'production';
  res.status(201).json({
    user: publicUser(user),
    welcome: true,
    ...(includeDevToken ? { devVerificationToken: verifyTokenRaw } : {})
  });
});

r.post('/verify-email', async (req, res) => {
  const token = clean(req.body.token || req.query.token, 200);
  if (!token) return res.status(400).json({ error: 'Verification token is required.' });
  const user = await db.findUserByEmailVerifyTokenHash(hashToken(token));
  if (!user) return res.status(400).json({ error: 'Invalid or expired verification token.' });
  if (user.email_verify_expires_at && new Date(user.email_verify_expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Verification token has expired. Request a new one.' });
  }
  const updated = await db.updateUser(user.id, {
    email_verified: true,
    email_verify_token_hash: null,
    email_verify_expires_at: null
  });
  await log(user.id, user.email, 'EMAIL_VERIFIED', '', clientIp(req));
  res.json({ ok: true, user: publicUser(updated) });
});

r.post('/resend-verification', requireAuth, async (req, res) => {
  if (req.user.email_verified) return res.json({ ok: true, alreadyVerified: true });
  const raw = crypto.randomBytes(24).toString('hex');
  await db.updateUser(req.user.id, {
    email_verify_token_hash: hashToken(raw),
    email_verify_expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString()
  });
  const verifyLink = `${APP_URL()}/verify-email?token=${raw}`;
  await sendEmail({
    userId: req.user.id,
    to: req.user.email,
    eventType: 'EMAIL_VERIFICATION',
    subject: 'Verify your StoreFront Vault email',
    body: `Hello ${req.user.name}, please verify your email address: ${verifyLink}`
  });
  const includeDevToken = process.env.NODE_ENV !== 'production';
  res.json({ ok: true, ...(includeDevToken ? { devVerificationToken: raw } : {}) });
});

r.post('/forgot-password', async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  const user = email ? await db.findUserByEmail(email) : null;
  let devResetToken;
  if (user) {
    const raw = crypto.randomBytes(24).toString('hex');
    await db.updateUser(user.id, {
      password_reset_token_hash: hashToken(raw),
      password_reset_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString()
    });
    const resetLink = `${APP_URL()}/reset-password?token=${raw}`;
    await sendEmail({
      userId: user.id,
      to: user.email,
      eventType: 'PASSWORD_RESET',
      subject: 'Reset your StoreFront Vault password',
      body: `Use this link within 60 minutes to reset your password: ${resetLink}`
    });
    await log(user.id, user.email, 'PASSWORD_RESET_REQUESTED', '', clientIp(req));
    if (process.env.NODE_ENV !== 'production') devResetToken = raw;
  }
  res.json({
    ok: true,
    message: 'If an account matches that email, a password reset link has been sent.',
    ...(devResetToken ? { devResetToken } : {})
  });
});

r.post('/reset-password', async (req, res) => {
  const token = clean(req.body.token, 200);
  const password = String(req.body.password ?? '');
  if (!token) return res.status(400).json({ error: 'Reset token is required.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const user = await db.findUserByResetTokenHash(hashToken(token));
  if (!user) return res.status(400).json({ error: 'Invalid or expired reset token.' });
  if (user.password_reset_expires_at && new Date(user.password_reset_expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Reset token has expired.' });
  }
  const resetHash = hashToken(token);
  const changed = await db.resetPasswordAndRevokeSessions(user.id, resetHash, hashPassword(password));
  if (!changed) return res.status(400).json({ error: 'Invalid or expired reset token.' });
  await log(user.id, user.email, 'PASSWORD_RESET_COMPLETED', '', clientIp(req));
  clearSessionCookie(res);
  res.json({ ok: true });
});

r.post('/login', async (req, res) => {
  const id = clean(req.body.identifier, 200).toLowerCase();
  const attemptKey = loginAttemptKey('password', id, clientIp(req));
  if (await loginLockoutResponse(attemptKey, res)) return;
  const user = await db.findUserByIdentifier(id);
  const ok = user && verifyPassword(String(req.body.password ?? ''), user.password_hash);
  if (!ok) {
    const attempt = await db.recordLoginFailure(attemptKey);
    await log(user?.id, id || 'unknown', 'LOGIN_FAILED', '', clientIp(req));
    if (attempt.failures >= LOGIN_LOCKOUT_THRESHOLD) {
      const remaining = Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, remaining)));
      return res.status(429).json({ error: `Too many failed attempts. Try again in ${Math.max(1, remaining)} seconds.` });
    }
    return res.status(401).json({ error: 'Incorrect email/Vault ID or password.' });
  }
  await db.clearLoginAttempt(attemptKey);
  if (user.status !== 'active') return res.status(403).json({ error: 'This account is suspended. Contact the custody desk.' });

  if (user.totp_enabled && user.totp_secret) {
    const challengeToken = signChallengeToken(user);
    await log(user.id, user.email, 'LOGIN_2FA_CHALLENGE', '', clientIp(req));
    return res.json({ requires2fa: true, challengeToken });
  }

  await log(user.id, user.email, 'LOGIN', user.role, clientIp(req));
  await startSession(res, user);
  res.json({ user: publicUser(user), welcome: true });
});

r.post('/login/2fa', async (req, res) => {
  const { challengeToken, code } = req.body || {};
  let payload;
  try {
    payload = verifyToken(challengeToken);
  } catch {
    return res.status(401).json({ error: '2FA session expired. Please log in again.' });
  }
  if (payload.purpose !== '2fa') return res.status(401).json({ error: 'Invalid 2FA challenge.' });
  const user = await db.findUserById(payload.id);
  if (!user || !user.totp_enabled || !user.totp_secret) return res.status(401).json({ error: 'Invalid 2FA challenge.' });

  const attemptKey = loginAttemptKey('totp', user.id, clientIp(req));
  if (await loginLockoutResponse(attemptKey, res)) return;
  let valid = verifyTotp(user.totp_secret, code);
  if (!valid) {
    const backup = consumeBackupCode(user.totp_backup_codes, code);
    if (backup.ok) {
      valid = true;
      await db.updateUser(user.id, { totp_backup_codes: backup.remainingJson });
    }
  }
  if (!valid) {
    const attempt = await db.recordLoginFailure(attemptKey);
    await log(user.id, user.email, 'LOGIN_2FA_FAILED', '', clientIp(req));
    if (attempt.failures >= LOGIN_LOCKOUT_THRESHOLD) {
      const remaining = Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, remaining)));
      return res.status(429).json({ error: `Too many failed attempts. Try again in ${Math.max(1, remaining)} seconds.` });
    }
    return res.status(401).json({ error: 'Invalid authentication code.' });
  }
  await db.clearLoginAttempt(attemptKey);
  await log(user.id, user.email, 'LOGIN_2FA_OK', user.role, clientIp(req));
  await startSession(res, user);
  res.json({ user: publicUser(user), welcome: true });
});

r.post('/2fa/setup', requireAuth, async (req, res) => {
  const secret = generateBase32Secret();
  await db.updateUser(req.user.id, { totp_secret: secret, totp_enabled: false });
  const otpauthUri = buildOtpAuthUri({ secret, email: req.user.email });
  res.json({ secret, otpauthUri });
});

r.post('/2fa/enable', requireAuth, async (req, res) => {
  const user = await db.findUserById(req.user.id);
  if (!user?.totp_secret) return res.status(400).json({ error: 'Start 2FA setup first.' });
  if (!verifyTotp(user.totp_secret, req.body?.code)) {
    return res.status(400).json({ error: 'Invalid 6-digit verification code.' });
  }
  const { plain, hashes } = generateBackupCodes(8);
  await db.updateUser(user.id, { totp_enabled: true, totp_backup_codes: JSON.stringify(hashes) });
  await log(user.id, user.email, '2FA_ENABLED', '', clientIp(req));
  res.json({ ok: true, backupCodes: plain });
});

r.post('/2fa/disable', requireAuth, async (req, res) => {
  const user = await db.findUserById(req.user.id);
  const password = String(req.body?.password ?? '');
  if (!verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  await db.updateUser(user.id, { totp_enabled: false, totp_secret: null, totp_backup_codes: '[]' });
  await log(user.id, user.email, '2FA_DISABLED', '', clientIp(req));
  res.json({ ok: true });
});

r.post('/logout', async (req, res) => {
  let payload;
  try {
    payload = verifyToken(req.cookies?.[COOKIE] || '');
  } catch {
    payload = null;
  }
  if (payload?.jti) await db.revokeSession(payload.jti);
  clearSessionCookie(res);
  res.json({ ok: true });
});
r.post('/logout-everywhere', requireAuth, async (req, res) => {
  await db.revokeUserSessions(req.user.id);
  clearSessionCookie(res);
  res.json({ ok: true });
});
r.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

export default r;
