import { Router } from 'express';
import { db } from '../db.js';
import { notifyUser } from '../notifications.js';
import { getCertificatePublicKey, verifyCertificateSignature } from '../pdf.js';
import { mode } from '../providers.js';

const r = Router();

export const INDICATIVE = {
  updated: null,
  live: false,
  prices: {
    gold: { label: 'Gold', gbp: 2142.8, unit: 'oz' },
    silver: { label: 'Silver', gbp: 24.6, unit: 'oz' },
    platinum: { label: 'Platinum', gbp: 760, unit: 'oz' },
    palladium: { label: 'Palladium', gbp: 790, unit: 'oz' },
    ndoxide: { label: 'Nd oxide', gbp: 62, unit: 'kg' }
  }
};

export async function evaluatePriceAlerts(prices) {
  const active = await db.listActivePriceAlerts();
  for (const alert of active) {
    const spot = prices?.[alert.metal]?.gbp;
    if (typeof spot !== 'number') continue;
    const hit =
      (alert.direction === 'above' && spot >= alert.target_gbp) ||
      (alert.direction === 'below' && spot <= alert.target_gbp);
    if (!hit) continue;
    await db.updatePriceAlert(alert.id, { active: false, triggered_at: new Date().toISOString() });
    const user = await db.findUserById(alert.user_id);
    if (user) {
      await notifyUser(user, 'PRICE_ALERT', {
        subject: `Price Alert: ${alert.metal.toUpperCase()} ${alert.direction} £${alert.target_gbp}`,
        emailBody: `Hello ${user.name}, ${alert.metal.toUpperCase()} is now £${spot.toFixed(2)} (your ${alert.direction} £${alert.target_gbp} alert triggered).`,
        smsBody: `StoreFront Vault: ${alert.metal.toUpperCase()} hit £${spot.toFixed(2)} (${alert.direction} £${alert.target_gbp}).`
      });
    }
  }
}

// PRICE_FEED_URL must return {"updated":"ISO","prices":{"gold":{"gbp":N},...}}
r.get('/prices', async (req, res) => {
  const url = process.env.PRICE_FEED_URL;
  if (!url) {
    await evaluatePriceAlerts(INDICATIVE.prices);
    return res.json(INDICATIVE);
  }
  try {
    const feed = await (await fetch(url, { signal: AbortSignal.timeout(5000) })).json();
    const prices = {};
    for (const [k, v] of Object.entries(INDICATIVE.prices)) {
      const g = feed.prices?.[k]?.gbp;
      prices[k] = { ...v, gbp: typeof g === 'number' ? g : v.gbp };
    }
    await evaluatePriceAlerts(prices);
    res.json({ updated: feed.updated || new Date().toISOString(), live: true, prices });
  } catch {
    res.json(INDICATIVE);
  }
});

r.post('/contact', async (req, res) => {
  const c = (v, m) => String(v ?? '').trim().slice(0, m);
  const name = c(req.body.name, 120);
  const email = c(req.body.email, 200);
  const phone = c(req.body.phone, 40);
  const message = c(req.body.message, 2000);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !message) {
    return res.status(400).json({ error: 'Name, a valid email and a message are required.' });
  }
  await db.createInquiry({ name, email, phone, message });
  res.status(201).json({ ok: true });
});

// Proof of Reserves: live bar-list and audit status per vault
r.get('/reserves', async (req, res) => {
  const [audits, holdings] = await Promise.all([db.listVaultAudits(), db.listAllHoldings()]);
  const activeHoldings = holdings.filter((h) => h.status !== 'Released');
  const vaults = audits.map((a) => {
    const bars = activeHoldings.filter((h) => h.location === a.vault_name);
    const totalGbpMinor = bars.reduce((s, b) => s + Number(b.value_gbp_minor || 0), 0);
    return {
      slug: a.slug,
      vaultName: a.vault_name,
      auditorName: a.auditor_name,
      auditStatus: a.audit_status,
      lastAuditDate: a.last_audit_date,
      nextAuditDate: a.next_audit_date,
      reportRef: a.report_ref,
      notes: a.notes,
      barCount: bars.length,
      totalGbpMinor
    };
  });

  const barList = activeHoldings.map((h) => ({
    id: h.id,
    certificateId: h.certificate_id,
    lot: h.lot,
    metal: h.metal || 'gold',
    vault: h.location,
    qty: h.qty,
    valueGbpMinor: h.value_gbp_minor,
    status: h.status,
    holderVaultId: h.vault_id,
    allocatedAt: h.created_at
  }));

  res.json({
    generatedAt: new Date().toISOString(),
    totalBars: barList.length,
    totalGbpMinor: barList.reduce((s, b) => s + Number(b.valueGbpMinor || 0), 0),
    vaults,
    barList
  });
});

// Public Status Page
r.get('/status', async (req, res) => {
  let dbHealth = { ok: false, driver: db.driver };
  try {
    dbHealth = await db.ping();
  } catch {
    dbHealth = { ok: false, driver: db.driver };
  }
  const incidents = await db.listIncidents();
  const activeIncidents = incidents.filter((i) => i.status !== 'resolved');

  const componentStatus = (name, defaultStatus = 'operational', detail = '') => {
    const inc = activeIncidents.find((i) => i.component === name);
    return {
      name,
      status: inc ? inc.severity : defaultStatus,
      detail: inc ? inc.title : detail
    };
  };

  const components = [
    componentStatus('API & Client Portal', 'operational', 'Express API responding normally'),
    componentStatus('Database', dbHealth.ok ? 'operational' : 'outage', `Driver: ${dbHealth.driver}`),
    componentStatus('Payment Gateway', 'operational', `Mode: ${mode()}`),
    componentStatus('Price Feed', process.env.PRICE_FEED_URL ? 'operational' : 'operational', process.env.PRICE_FEED_URL ? 'Live feed configured' : 'Indicative baseline active'),
    componentStatus('Notifications (Email & SMS)', 'operational', `Mode: ${process.env.ALERTS_MODE === 'live' ? 'live' : 'mock'}`),
    componentStatus('Vault Custody & Dispatch Desk', 'operational', 'London Mayfair, City of London & Birmingham')
  ];

  const overall = components.some((c) => c.status === 'outage')
    ? 'outage'
    : components.some((c) => c.status === 'degraded' || c.status === 'maintenance')
      ? 'degraded'
      : 'operational';

  res.json({
    overall,
    checkedAt: new Date().toISOString(),
    database: dbHealth.driver,
    components,
    incidents
  });
});

r.get('/certificates/verify', (req, res) => {
  const hash = String(req.query.hash || '').trim();
  const sig = String(req.query.sig || '').trim();
  const valid = verifyCertificateSignature(hash, sig);
  res.json({ valid });
});

r.get('/certificates/public-key', (req, res) => {
  res.json({ algorithm: 'Ed25519', publicKey: getCertificatePublicKey() });
});

export default r;
