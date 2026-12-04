import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { db, log, settle, cashBalanceGbpMinor, recordPortfolioSnapshot } from '../db.js';
import { requireAuth, requireAdmin, publicUser, clientIp } from '../auth.js';
import { mode } from '../providers.js';
import { notifyUser, sendEmail } from '../notifications.js';
import { getKycDownloadUrl, getPrivateObjectUrl } from '../services/kyc-storage.js';
import { addSupportMessage, prepareSupportAttachments, SupportUploadError } from '../services/support-messages.js';

const r = Router();
r.use(requireAuth, requireAdmin);
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

r.get('/summary', async (req, res) => {
  const summary = await db.adminSummary();
  res.json({ mode: mode(), ...summary });
});

r.get('/users', async (req, res) => {
  const rows = await db.listUsers();
  const users = await Promise.all(rows.map(async (u) => ({
    ...publicUser(u),
    cashGbpMinor: await cashBalanceGbpMinor(u.id)
  })));
  res.json({ users });
});

r.patch('/users/:id', async (req, res) => {
  const u = await db.findUserById(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  if (u.id === req.user.id && req.body.status && req.body.status !== 'active') {
    return res.status(400).json({ error: 'You cannot suspend your own account.' });
  }
  const status = ['active', 'suspended'].includes(req.body.status) ? req.body.status : u.status;
  const name = req.body.name !== undefined ? clean(req.body.name, 120) || u.name : u.name;
  const company = req.body.company !== undefined ? clean(req.body.company, 120) || null : u.company;
  await db.updateUser(u.id, { status, name, company });
  await log(u.id, req.user.email, 'ADMIN_UPDATE_USER', `status=${status}`, clientIp(req));
  res.json({ ok: true });
});

r.get('/payments', async (req, res) => {
  res.json({ payments: await db.listAllPayments(300) });
});

r.post('/payments/:ref/:action', async (req, res) => {
  const { ref, action } = req.params;
  const p = await db.findPaymentByRef(ref);
  if (!p) return res.status(404).json({ error: 'Payment not found.' });
  if (action === 'approve' && mode() !== 'mock') {
    return res.status(400).json({ error: 'In live mode payments are confirmed automatically by the payment provider.' });
  }
  if (!['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'Unknown action.' });
  if (!['pending', 'review'].includes(p.status)) return res.status(400).json({ error: 'Only open payments can be changed.' });
  if (p.status === 'review') await db.updatePayment(ref, { status: 'pending' });
  const outcome = action === 'approve' ? 'paid' : 'cancelled';
  await settle(ref, outcome);
  if (outcome === 'paid') await recordPortfolioSnapshot(p.user_id);
  const owner = await db.findUserById(p.user_id);
  if (owner) {
    await notifyUser(owner, `PAYMENT_${outcome.toUpperCase()}`, {
      subject: `Payment ${outcome}: ${ref}`,
      emailBody: `Your payment ${ref} has been marked ${outcome} by the custody desk.`,
      smsBody: `StoreFront Vault: Payment ${ref} is ${outcome}.`
    });
  }
  await log(p.user_id, req.user.email, 'ADMIN_' + action.toUpperCase() + '_PAYMENT', ref, clientIp(req));
  res.json({ ok: true });
});

r.get('/holdings', async (req, res) => {
  res.json({ holdings: await db.listAllHoldings() });
});

r.post('/holdings', async (req, res) => {
  const user = await db.findUserById(req.body.userId);
  const lot = clean(req.body.lot);
  const metal = clean(req.body.metal, 20).toLowerCase() || 'gold';
  const location = clean(req.body.location);
  const qty = clean(req.body.qty, 80);
  const valueMinor = Math.round(Number(req.body.valueGbp) * 100);
  if (!user || user.role !== 'user') return res.status(400).json({ error: 'Choose a client.' });
  if (!lot || !location || !(valueMinor > 0)) return res.status(400).json({ error: 'Lot, location and a positive value are required.' });
  let fromCash = 0;
  if (req.body.deductFromCash) {
    if (valueMinor > (await cashBalanceGbpMinor(user.id))) {
      return res.status(400).json({ error: "Value exceeds the client's available settlement cash." });
    }
    fromCash = valueMinor;
  }
  const h = await db.createHolding({
    user_id: user.id,
    lot,
    metal,
    location,
    qty,
    value_gbp_minor: valueMinor,
    funded_from_cash_minor: fromCash,
    status: 'Allocated & Insured'
  });
  await recordPortfolioSnapshot(user.id);
  await log(user.id, req.user.email, 'ADMIN_ALLOCATE', `${lot} (£${(valueMinor / 100).toFixed(2)})`, clientIp(req));
  await notifyUser(user, 'HOLDING_ALLOCATED', {
    subject: `New Metal Allocation: ${lot}`,
    emailBody: `Hello ${user.name}, ${lot} (${qty || 'allocated'}) at ${location} valued at £${(valueMinor / 100).toFixed(2)} has been allocated to your Vault ID ${user.vault_id}.`,
    smsBody: `StoreFront Vault: Allocated ${lot} (£${(valueMinor / 100).toFixed(2)}) at ${location}.`
  });
  res.status(201).json({ id: h.id, holding: h });
});

r.patch('/holdings/:id', async (req, res) => {
  const h = await db.findHoldingById(req.params.id);
  if (!h) return res.status(404).json({ error: 'Holding not found.' });
  const status = clean(req.body.status, 60) || h.status;
  const location = clean(req.body.location, 120) || h.location;
  await db.updateHolding(h.id, { status, location });
  await log(h.user_id, req.user.email, 'ADMIN_UPDATE_HOLDING', `${h.lot} -> ${status}`, clientIp(req));
  res.json({ ok: true });
});

r.delete('/holdings/:id', async (req, res) => {
  const h = await db.findHoldingById(req.params.id);
  if (!h) return res.status(404).json({ error: 'Holding not found.' });
  await db.deleteHolding(h.id);
  await recordPortfolioSnapshot(h.user_id);
  await log(h.user_id, req.user.email, 'ADMIN_REMOVE_HOLDING', h.lot, clientIp(req));
  res.json({ ok: true });
});

// ----- Releases / Dispatches -----
r.get('/releases', async (req, res) => {
  res.json({ releases: await db.listAllReleases() });
});

r.post('/releases/:id/:action', async (req, res) => {
  const { id, action } = req.params;
  const rel = await db.findReleaseById(id);
  if (!rel) return res.status(404).json({ error: 'Release not found.' });
  if (!['approve', 'dispatch', 'reject'].includes(action)) return res.status(400).json({ error: 'Unknown action.' });

  if (action === 'approve') {
    if (rel.requires_cosigner && rel.status === 'awaiting_cosigner') {
      return res.status(400).json({ error: 'This large release requires second signatory approval first.' });
    }
    if (!['pending', 'cosigned'].includes(rel.status)) return res.status(400).json({ error: 'Release cannot be approved in its current state.' });
    await db.updateRelease(rel.id, { status: 'approved', reviewed_by: req.user.email });
  } else if (action === 'dispatch') {
    if (!['pending', 'cosigned', 'approved'].includes(rel.status)) return res.status(400).json({ error: 'Release cannot be dispatched in its current state.' });
    if (rel.requires_cosigner && rel.status === 'awaiting_cosigner') {
      return res.status(400).json({ error: 'Second signatory approval is required before dispatch.' });
    }
    const trackingRef = clean(req.body.trackingRef, 80) || ('TRK-' + crypto.randomBytes(4).toString('hex').toUpperCase());
    await db.updateRelease(rel.id, { status: 'dispatched', tracking_ref: trackingRef, reviewed_by: req.user.email });
    await db.updateHolding(rel.holding_id, { status: 'Released' });
  } else if (action === 'reject') {
    await db.updateRelease(rel.id, { status: 'rejected', reviewed_by: req.user.email });
    await db.updateHolding(rel.holding_id, { status: 'Allocated & Insured' });
  }

  const owner = await db.findUserById(rel.user_id);
  if (owner) {
    await notifyUser(owner, `RELEASE_${action.toUpperCase()}`, {
      subject: `Release ${rel.ref} ${action}ed`,
      emailBody: `Your release request ${rel.ref} has been ${action}ed by the custody desk.`,
      smsBody: `StoreFront Vault: Release ${rel.ref} ${action}ed.`
    });
  }
  await log(rel.user_id, req.user.email, 'ADMIN_RELEASE_' + action.toUpperCase(), rel.ref, clientIp(req));
  res.json({ ok: true });
});

// ----- KYC Review -----
r.get('/kyc', async (req, res) => {
  res.json({ documents: await db.listAllKycDocuments() });
});

r.patch('/kyc/:id', async (req, res) => {
  const doc = await db.findKycDocumentById(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const status = ['approved', 'rejected'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Status must be approved or rejected.' });
  const reviewNotes = clean(req.body.reviewNotes, 300);
  await db.updateKycDocument(doc.id, { status, review_notes: reviewNotes, reviewed_by: req.user.email });
  await db.updateUser(doc.user_id, { kyc_status: status === 'approved' ? 'verified' : 'rejected' });
  const owner = await db.findUserById(doc.user_id);
  if (owner) {
    await notifyUser(owner, `KYC_${status.toUpperCase()}`, {
      subject: `Identity Verification ${status === 'approved' ? 'Approved' : 'Action Required'}`,
      emailBody: `Your KYC document (${doc.filename}) was ${status}.${reviewNotes ? ' Note: ' + reviewNotes : ''}`,
      smsBody: `StoreFront Vault: KYC document ${status}.`
    });
  }
  await log(doc.user_id, req.user.email, 'ADMIN_KYC_' + status.toUpperCase(), doc.filename, clientIp(req));
  res.json({ ok: true });
});

r.get('/kyc/:id/download', async (req, res) => {
  const doc = await db.findKycDocumentById(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const file = await getKycDownloadUrl(doc.storage_key, doc.filename, doc.mime_type);
  if (!file) return res.status(404).json({ error: 'Stored file not found.' });
  if (file.url) return res.redirect(302, file.url);
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
  res.send(await fs.readFile(file.localPath));
});

// ----- Vault Audits (Proof of Reserves) -----
r.get('/vaults', async (req, res) => {
  res.json({ vaults: await db.listVaultAudits() });
});

r.patch('/vaults/:slug', async (req, res) => {
  const existing = await db.findVaultAuditBySlug(req.params.slug);
  if (!existing) return res.status(404).json({ error: 'Vault not found.' });
  const patch = {
    audit_status: ['verified', 'scheduled', 'attention'].includes(req.body.auditStatus) ? req.body.auditStatus : existing.audit_status,
    auditor_name: req.body.auditorName !== undefined ? clean(req.body.auditorName, 160) : existing.auditor_name,
    last_audit_date: req.body.lastAuditDate !== undefined ? clean(req.body.lastAuditDate, 30) : existing.last_audit_date,
    next_audit_date: req.body.nextAuditDate !== undefined ? clean(req.body.nextAuditDate, 30) : existing.next_audit_date,
    report_ref: req.body.reportRef !== undefined ? clean(req.body.reportRef, 80) : existing.report_ref,
    notes: req.body.notes !== undefined ? clean(req.body.notes, 400) : existing.notes
  };
  const updated = await db.upsertVaultAudit(req.params.slug, patch);
  await log(req.user.id, req.user.email, 'ADMIN_VAULT_AUDIT_UPDATED', `${req.params.slug} -> ${patch.audit_status}`, clientIp(req));
  res.json({ vault: updated });
});

// ----- Support Tickets -----
r.get('/support/tickets', async (req, res) => {
  res.json({ tickets: await db.listAllSupportTickets() });
});

r.get('/support/tickets/:id/messages', async (req, res) => {
  const ticket = await db.findSupportTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  res.json({ ticket, messages: await db.listSupportMessages(ticket.id) });
});

r.get('/support/attachments/:id/download', async (req, res) => {
  const attachment = await db.findSupportAttachmentById(req.params.id);
  if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
  const file = await getPrivateObjectUrl(attachment.storage_key, attachment.filename, attachment.mime_type);
  if (!file) return res.status(404).json({ error: 'Stored attachment not found.' });
  if (file.url) return res.redirect(302, file.url);
  res.setHeader('Content-Type', attachment.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${attachment.filename.replace(/["\\\r\n]/g, '_')}"`);
  res.send(await fs.readFile(file.localPath));
});

r.post('/support/tickets/:id/messages', async (req, res) => {
  const ticket = await db.findSupportTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  const body = clean(req.body.body, 2000);
  let attachments;
  try {
    attachments = await prepareSupportAttachments(req.body.attachments);
  } catch (error) {
    if (error instanceof SupportUploadError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  if (!body && !attachments.length) return res.status(400).json({ error: 'Add a reply or attachment.' });
  const msg = await addSupportMessage({
    ticketId: ticket.id,
    senderUserId: req.user.id,
    senderRole: 'admin',
    body,
    attachments
  });
  const client = await db.findUserById(ticket.user_id);
  if (client?.email && client.alert_email_enabled !== false) {
    await sendEmail({
      userId: client.id,
      to: client.email,
      eventType: 'SUPPORT_REPLY',
      subject: `New reply to support ticket ${ticket.ref}`,
      body: `Hello ${client.name}, the custody desk has replied to support ticket ${ticket.ref}. Sign in to your secure portal to read the reply: ${process.env.APP_URL || 'http://localhost:5173'}/portal`
    });
  }
  res.status(201).json({ message: msg });
});

r.patch('/support/tickets/:id', async (req, res) => {
  const status = ['open', 'awaiting_client', 'resolved'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Invalid status.' });
  const ticket = await db.updateSupportTicket(req.params.id, { status });
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  res.json({ ticket });
});

// ----- Public Status Incidents -----
r.get('/incidents', async (req, res) => {
  res.json({ incidents: await db.listIncidents() });
});

r.post('/incidents', async (req, res) => {
  const component = clean(req.body.component, 80);
  const title = clean(req.body.title, 160);
  const severity = ['degraded', 'outage', 'maintenance', 'operational'].includes(req.body.severity) ? req.body.severity : 'degraded';
  const message = clean(req.body.message, 500);
  if (!component || !title || !message) return res.status(400).json({ error: 'Component, title and message are required.' });
  const incident = await db.createIncident({ component, title, severity, message });
  res.status(201).json({ incident });
});

r.patch('/incidents/:id', async (req, res) => {
  const status = ['investigating', 'identified', 'monitoring', 'resolved'].includes(req.body.status) ? req.body.status : undefined;
  const patch = {};
  if (status) patch.status = status;
  if (req.body.message !== undefined) patch.message = clean(req.body.message, 500);
  const incident = await db.updateIncident(req.params.id, patch);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  res.json({ incident });
});

r.get('/notifications', async (req, res) => {
  res.json({ notifications: await db.listAllNotifications(200) });
});

r.get('/activity', async (req, res) => {
  const uid = Number(req.query.userId) || null;
  res.json({ activity: await db.listActivity(uid, 300) });
});

r.get('/inquiries', async (req, res) => {
  res.json({ inquiries: await db.listInquiries(200) });
});

export default r;
