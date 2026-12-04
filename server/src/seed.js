import { db, log } from './db.js';
import { hashPassword, newVaultId } from './auth.js';

export async function ensureAdmin() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  try {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !ADMIN_NAME) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[seed] ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account created.');
      }
      return;
    }
    if (ADMIN_PASSWORD.length < 10) {
      throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
    }
    const email = ADMIN_EMAIL.trim().toLowerCase();
    if (await db.findUserByEmail(email)) return;
    const user = await db.createUser({
      vault_id: await newVaultId('ADM'),
      name: ADMIN_NAME.trim(),
      email,
      password_hash: hashPassword(ADMIN_PASSWORD),
      role: 'admin',
      account_type: 'Administrator',
      email_verified: true,
      kyc_status: 'verified'
    });
    await log(user.id, 'system', 'ADMIN_CREATED', email);
    console.log('[seed] Admin account created for', email);
  } finally {
    delete process.env.ADMIN_PASSWORD;
  }
}
