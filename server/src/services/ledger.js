import { db } from '../db.js';

const VALID_TYPES = new Set([
  'deposit', 'withdrawal', 'fee', 'adjustment',
  'holding_purchase', 'holding_sale', 'refund', 'chargeback'
]);

/**
 * Append a ledger entry. Append-only: never UPDATE or DELETE.
 * Idempotent on (provider_ref, entry_type) for deposit/refund/chargeback.
 */
export async function writeEntry({ userId, type, amountMinor, currency, ref = null, providerRef = null, metadata = {}, actor }) {
  if (!VALID_TYPES.has(type)) throw new Error(`Invalid ledger entry type: ${type}`);
  if (!Number.isInteger(amountMinor)) throw new Error('amountMinor must be an integer (minor units)');
  if (!['GBP', 'USD'].includes(currency)) throw new Error(`Unsupported currency: ${currency}`);
  if (!actor) throw new Error('actor is required for every ledger entry');

  return db.appendLedgerEntry({
    user_id: userId,
    entry_type: type,
    amount_minor: amountMinor,
    currency,
    ref,
    provider_ref: providerRef,
    metadata,
    actor
  });
}

/** Current balance for a user in a currency, derived from entries. */
export async function balance(userId, currency) {
  const entries = await db.listLedgerEntries({ userId, currency });
  return entries.reduce((sum, e) => sum + Number(e.amount_minor), 0);
}

/** Paginated list with optional filters. */
export async function entries({ userId = null, type = null, currency = null, from = null, to = null, limit = 200 } = {}) {
  return db.listLedgerEntries({ userId, type, currency, from, to, limit });
}

/** Daily reconciliation: compare provider settlement to ledger for a given date (UTC). */
export async function reconcile(date, provider = 'stripe') {
  const start = new Date(date + 'T00:00:00Z');
  const end = new Date(date + 'T23:59:59.999Z');
  const ledgerTotal = await db.sumLedgerDeposits({ from: start, to: end, currency: 'GBP', provider });
  const paymentsTotal = await db.sumPaidPayments({ from: start, to: end, currency: 'GBP', provider });
  return {
    date,
    provider,
    currency: 'GBP',
    ledgerMinor: ledgerTotal,
    paymentsMinor: paymentsTotal,
    balanced: ledgerTotal === paymentsTotal,
    deltaMinor: ledgerTotal - paymentsTotal
  };
}
