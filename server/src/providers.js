import crypto from 'node:crypto';

export const mode = () => (process.env.PAYMENTS_MODE === 'live' ? 'live' : 'mock');
export const APP_URL = () => process.env.APP_URL || 'http://localhost:5173';
export const API_URL = () => process.env.API_URL || 'http://localhost:4000';

export const METHODS = [
  { id: 'card', label: 'Debit / Credit Card', currencies: ['GBP', 'USD'] },
  { id: 'cashapp', label: 'Cash App Pay', currencies: ['USD'] },
  { id: 'paypal', label: 'PayPal', currencies: ['GBP', 'USD'] },
  { id: 'bitcoin', label: 'Bitcoin', currencies: ['GBP', 'USD'] }
];

const major = (minor) => (minor / 100).toFixed(2);
const need = (...names) => {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    const err = new Error('This payment method is not configured yet.');
    err.public = true;
    err.detail = 'Missing env: ' + missing.join(', ');
    throw err;
  }
};

async function jsonFetch(url, opts, what) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error(`${what} request failed`);
    err.detail = `${what} ${res.status}: ${text.slice(0, 300)}`;
    throw err;
  }
  return data;
}

// ---------- Stripe (card + Cash App Pay) ----------
async function stripeCheckout(p, user) {
  need('STRIPE_SECRET_KEY');
  const body = new URLSearchParams();
  body.set('mode', 'payment');
  body.set('success_url', `${APP_URL()}/payment/return?ref=${p.ref}`);
  body.set('cancel_url', `${APP_URL()}/payment/return?ref=${p.ref}&status=cancelled`);
  body.set('client_reference_id', p.ref);
  body.set('customer_email', user.email);
  body.set('metadata[ref]', p.ref);
  body.set('payment_method_types[0]', p.method === 'cashapp' ? 'cashapp' : 'card');
  body.set('line_items[0][quantity]', '1');
  body.set('line_items[0][price_data][currency]', p.currency.toLowerCase());
  body.set('line_items[0][price_data][unit_amount]', String(p.amount_minor));
  body.set('line_items[0][price_data][product_data][name]', `StoreFront Vault account funding (${p.ref})`);
  const data = await jsonFetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  }, 'Stripe');
  return { url: data.url, providerRef: data.id };
}

export function verifyStripeSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = {};
  for (const kv of header.split(',')) { const i = kv.indexOf('='); parts[kv.slice(0, i)] = kv.slice(i + 1); }
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(Buffer.concat([Buffer.from(parts.t + '.'), rawBody])).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- PayPal ----------
const paypalBase = () => (process.env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
async function paypalToken() {
  need('PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET');
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  const d = await jsonFetch(`${paypalBase()}/v1/oauth2/token`, {
    method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials'
  }, 'PayPal auth');
  return d.access_token;
}
async function paypalCheckout(p) {
  const token = await paypalToken();
  const d = await jsonFetch(`${paypalBase()}/v2/checkout/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{ reference_id: p.ref, custom_id: p.ref, amount: { currency_code: p.currency, value: major(p.amount_minor) } }],
      payment_source: { paypal: { experience_context: {
        return_url: `${API_URL()}/api/payments/paypal/return?ref=${p.ref}`,
        cancel_url: `${APP_URL()}/payment/return?ref=${p.ref}&status=cancelled`,
        user_action: 'PAY_NOW'
      } } }
    })
  }, 'PayPal');
  const link = (d.links || []).find((l) => ['payer-action', 'approve'].includes(l.rel));
  if (!link) throw new Error('PayPal did not return an approval link');
  return { url: link.href, providerRef: d.id };
}
export async function paypalCapture(orderId) {
  const token = await paypalToken();
  const d = await jsonFetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  }, 'PayPal capture');
  const cap = d.purchase_units?.[0]?.payments?.captures?.[0];
  return { completed: d.status === 'COMPLETED' && cap?.status === 'COMPLETED', currency: cap?.amount?.currency_code, valueMinor: cap ? Math.round(Number(cap.amount.value) * 100) : null };
}

// ---------- Bitcoin via BTCPay Server ----------
const btcHeaders = () => ({ Authorization: `token ${process.env.BTCPAY_API_KEY}`, 'Content-Type': 'application/json' });
async function bitcoinCheckout(p) {
  need('BTCPAY_URL', 'BTCPAY_STORE_ID', 'BTCPAY_API_KEY');
  const d = await jsonFetch(`${process.env.BTCPAY_URL}/api/v1/stores/${process.env.BTCPAY_STORE_ID}/invoices`, {
    method: 'POST', headers: btcHeaders(),
    body: JSON.stringify({
      amount: major(p.amount_minor), currency: p.currency,
      metadata: { orderId: p.ref },
      checkout: { redirectURL: `${APP_URL()}/payment/return?ref=${p.ref}`, defaultPaymentMethod: 'BTC' }
    })
  }, 'BTCPay');
  return { url: d.checkoutLink, providerRef: d.id };
}
export async function btcpayInvoice(id) {
  return jsonFetch(`${process.env.BTCPAY_URL}/api/v1/stores/${process.env.BTCPAY_STORE_ID}/invoices/${encodeURIComponent(id)}`, { headers: btcHeaders() }, 'BTCPay invoice');
}
export function verifyBtcpaySignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Entry point ----------
export async function createCheckout(payment, user) {
  if (mode() === 'mock') return { url: `${APP_URL()}/mock-checkout?ref=${payment.ref}`, providerRef: 'mock_' + payment.ref };
  if (payment.method === 'card' || payment.method === 'cashapp') return stripeCheckout(payment, user);
  if (payment.method === 'paypal') return paypalCheckout(payment);
  if (payment.method === 'bitcoin') return bitcoinCheckout(payment);
  throw new Error('Unknown payment method');
}
