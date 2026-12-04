import crypto from 'node:crypto';
import { db } from './db.js';

const prod = process.env.NODE_ENV === 'production';
let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  if (prod) throw new Error('JWT_SECRET must be set in production');
  SECRET = crypto.randomBytes(32).toString('hex');
  if (process.env.NODE_ENV !== 'test') {
    console.warn('[auth] JWT_SECRET not set: using a temporary one, sessions reset on restart.');
  }
}
const jwtSecretBytes = /^[a-f0-9]+$/i.test(SECRET) && SECRET.length % 2 === 0
  ? Buffer.from(SECRET, 'hex').length
  : Buffer.byteLength(SECRET);
if (prod && jwtSecretBytes < 48) {
  throw new Error('JWT_SECRET must contain at least 48 bytes of random data in production.');
}
export const COOKIE = 'sfv_token';
export const CSRF_COOKIE = 'sfv_csrf';
const SESSION_TTL_SECONDS = 7 * 24 * 3600;
const COOKIE_SAME_SITE = process.env.SESSION_COOKIE_SAMESITE === 'none' && prod ? 'none' : 'lax';

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64url = (str) => {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
};

export function signToken(payload, expiresInSec = 7 * 24 * 3600) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const body = b64url(JSON.stringify({ ...payload, exp }));
  const sig = b64url(crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const [header, body, sig] = parts;
  const parsedHeader = JSON.parse(unb64url(header).toString('utf8'));
  if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') throw new Error('Unsupported token algorithm');
  const expected = b64url(crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('Bad signature');
  const payload = JSON.parse(unb64url(body).toString('utf8'));
  if (!Number.isFinite(payload.exp) || Date.now() / 1000 > payload.exp) throw new Error('Expired token');
  return payload;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hash] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

export function makeCsrfToken() {
  const nonce = crypto.randomBytes(32).toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET).update(`csrf:${nonce}`).digest('base64url');
  return `${nonce}.${signature}`;
}

export function verifyCsrfToken(cookieToken, headerToken) {
  if (!cookieToken || !headerToken || cookieToken !== headerToken) return false;
  const [nonce, signature, extra] = String(cookieToken).split('.');
  if (!nonce || !signature || extra !== undefined) return false;
  const expected = crypto.createHmac('sha256', SECRET).update(`csrf:${nonce}`).digest();
  let actual;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function startSession(res, user) {
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await db.createSession({ sessionId, userId: user.id, expiresAt });
  const token = signToken({ id: user.id, purpose: 'session', jti: sessionId }, SESSION_TTL_SECONDS);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: COOKIE_SAME_SITE, secure: prod, maxAge: SESSION_TTL_SECONDS * 1000 });
}

export function signChallengeToken(user) {
  return signToken({ id: user.id, purpose: '2fa' }, 5 * 60);
}

export function publicUser(u) {
  return {
    id: u.id,
    vaultId: u.vault_id,
    name: u.name,
    email: u.email,
    phone: u.phone || '',
    role: u.role,
    status: u.status,
    accountType: u.account_type,
    company: u.company,
    emailVerified: Boolean(u.email_verified),
    totpEnabled: Boolean(u.totp_enabled),
    kycStatus: u.kyc_status || 'unverified',
    referralCode: u.referral_code || '',
    alertEmailEnabled: u.alert_email_enabled !== false,
    alertSmsEnabled: Boolean(u.alert_sms_enabled),
    createdAt: u.created_at
  };
}

export async function requireAuth(req, res, next) {
  let payload;
  try {
    payload = verifyToken(req.cookies?.[COOKIE] || '');
  } catch {
    return res.status(401).json({ error: 'Please log in.' });
  }
  if (payload.purpose !== 'session' || !payload.jti) return res.status(401).json({ error: 'Please log in.' });
  const session = await db.findSession(payload.jti);
  if (
    !session ||
    session.user_id !== payload.id ||
    session.revoked_at ||
    new Date(session.expires_at).getTime() <= Date.now()
  ) return res.status(401).json({ error: 'Please log in.' });
  const user = await db.findUserById(payload.id);
  if (!user) return res.status(401).json({ error: 'Please log in.' });
  if (user.status !== 'active') return res.status(403).json({ error: 'This account is suspended. Contact the custody desk.' });
  req.user = user;
  req.authSession = session;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
  const allowlist = String(process.env.ADMIN_IP_ALLOWLIST || '')
    .split(',')
    .map((ip) => ip.trim().replace(/^::ffff:/, ''))
    .filter(Boolean);
  const ip = clientIp(req).replace(/^::ffff:/, '');
  if (allowlist.length && !allowlist.includes(ip)) {
    return res.status(403).json({ error: 'Administrator access is not available from this network.' });
  }
  if (!req.user.totp_enabled || !req.user.totp_secret) {
    return res.status(403).json({ error: 'Enable two-factor authentication before using administrator features.' });
  }
  next();
}

export const clientIp = (req) => req.ip || '';

export function loginAttemptKey(scope, identifier, ip) {
  return crypto.createHmac('sha256', SECRET)
    .update(`login-attempt:${scope}:${String(identifier).trim().toLowerCase()}:${ip}`)
    .digest('hex');
}

export async function newVaultId(prefix = 'SFV-UK') {
  for (;;) {
    const id = `${prefix}-${crypto.randomInt(10000, 99999)}`;
    if (!(await db.findUserByVaultId(id))) return id;
  }
}
