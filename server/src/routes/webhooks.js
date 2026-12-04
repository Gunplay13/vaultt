import { Router, raw } from 'express';
import { db, settle, log, recordPortfolioSnapshot } from '../db.js';
import { verifyStripeSignature, verifyBtcpaySignature, btcpayInvoice } from '../providers.js';
import { notifyUser } from '../notifications.js';
import { captureError } from '../services/observability.js';

const r = Router();

async function onPaymentOutcome(ref, outcome) {
  const p = await db.findPaymentByRef(ref);
  if (!p) return;
  const user = await db.findUserById(p.user_id);
  if (outcome === 'paid') {
    await recordPortfolioSnapshot(p.user_id);
  }
  if (user) {
    await notifyUser(user, `PAYMENT_${outcome.toUpperCase()}`, {
      subject: `Payment ${outcome}: ${p.ref}`,
      emailBody: `Your payment ${p.ref} (${(p.amount_minor / 100).toFixed(2)} ${p.currency}) is now ${outcome}.`,
      smsBody: `StoreFront Vault: Payment ${p.ref} is ${outcome}.`
    });
  }
}

// Stripe: card + Cash App Pay
r.post('/stripe', raw({ type: '*/*' }), async (req, res) => {
  if (!verifyStripeSignature(req.body, req.get('Stripe-Signature'), process.env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).send('bad signature');
  }
  const event = JSON.parse(req.body.toString('utf8'));
  const s = event.data?.object || {};
  const ref = s.client_reference_id;
  if (ref) {
    const p = await db.findPaymentByRef(ref);
    if (p) {
      if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && s.payment_status === 'paid') {
        const matches = s.amount_total === p.amount_minor && String(s.currency).toUpperCase() === p.currency;
        if (!matches) await log(p.user_id, 'system', 'PAYMENT_AMOUNT_MISMATCH', ref);
        const outcome = matches ? 'paid' : 'review';
        const changed = await settle(ref, outcome, s.id);
        if (changed) await onPaymentOutcome(ref, outcome);
      } else if (['checkout.session.async_payment_failed', 'checkout.session.expired'].includes(event.type)) {
        const changed = await settle(ref, 'failed');
        if (changed) await onPaymentOutcome(ref, 'failed');
      }
    }
  }
  res.json({ received: true });
});

// Bitcoin: BTCPay Server. We re-fetch the invoice from BTCPay before crediting.
r.post('/btcpay', raw({ type: '*/*' }), async (req, res) => {
  if (!verifyBtcpaySignature(req.body, req.get('BTCPay-Sig'), process.env.BTCPAY_WEBHOOK_SECRET)) {
    return res.status(400).send('bad signature');
  }
  const event = JSON.parse(req.body.toString('utf8'));
  const p = event.invoiceId ? await db.findPaymentByProviderRef(event.invoiceId, 'bitcoin') : null;
  try {
    if (p && event.type === 'InvoiceSettled') {
      const inv = await btcpayInvoice(event.invoiceId);
      const ok = inv.status === 'Settled' && inv.currency === p.currency && Math.round(Number(inv.amount) * 100) === p.amount_minor;
      const outcome = ok ? 'paid' : 'review';
      const changed = await settle(p.ref, outcome);
      if (changed) await onPaymentOutcome(p.ref, outcome);
    } else if (p && ['InvoiceExpired', 'InvoiceInvalid'].includes(event.type)) {
      const changed = await settle(p.ref, 'failed');
      if (changed) await onPaymentOutcome(p.ref, 'failed');
    }
  } catch (e) {
    await captureError(e, { webhook: 'btcpay', eventType: event.type, invoiceId: event.invoiceId });
    return res.status(500).send('retry');
  }
  res.json({ received: true });
});

export default r;
