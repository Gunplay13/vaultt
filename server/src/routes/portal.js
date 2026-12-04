import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { db, log, cashBalanceGbpMinor, settle, recordPortfolioSnapshot } from '../db.js';
import { requireAuth, clientIp, publicUser } from '../auth.js';
import { METHODS, mode, createCheckout, paypalCapture, APP_URL } from '../providers.js';
import { notifyUser, sendEmail } from '../notifications.js';
import { generateSignedCertificatePdf } from '../pdf.js';
import { verifyTotp } from '../totp.js';
import { MalwareDetectedError, scanKycDocument } from '../services/clamav.js';
import {
  deleteKycDocument,
  getKycDownloadUrl,
  getPrivateObjectUrl,
  newKycStorageKey,
  storeKycDocument
} from '../services/kyc-storage.js';
import { addSupportMessage, prepareSupportAttachments, SupportUploadError } from '../services/support-messages.js';
import { KycProviderError, submitKycForScreening } from '../services/kyc-provider.js';

const r = Router();
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const LARGE_THRESHOLD_MINOR = () => Math.round(Number(process.env.LARGE_RELEASE_THRESHOLD_GBP || 50000) * 100);
const ALLOWED_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const ALLOWED_DOC_TYPES = new Set(['passport', 'driving_licence', 'proof_of_address', 'corporate_registry']);
const ALLOWED_METALS = new Set(['gold', 'silver', 'platinum', 'palladium', 'ndoxide']);

async function qualifyReferralIfFirstPayment(userId) {
  const ref = await db.findReferralByReferredUser(userId);
  if (ref && ref.status === 'signed_up') {
    await db.updateReferral(ref.id, { status: 'qualified', reward_gbp_minor: 2500 });
  }
}

async function onPaymentSettled(p, outcome) {
  const user = await db.findUserById(p.user_id);
  if (outcome === 'paid') {
    await recordPortfolioSnapshot(p.user_id);
    await qualifyReferralIfFirstPayment(p.user_id);
  }
  if (user) {
    await notifyUser(user, `PAYMENT_${outcome.toUpperCase()}`, {
      subject: `Payment ${outcome}: ${p.ref}`,
      emailBody: `Hello ${user.name}, your payment ${p.ref} (${(p.amount_minor / 100).toFixed(2)} ${p.currency}) is now ${outcome}.`,
      smsBody: `StoreFront Vault: Payment ${p.ref} is ${outcome}.`
    });
  }
}

// ----- Summary & Preferences -----
r.get('/me/summary', requireAuth, async (req, res) => {
  const u = req.user;
  const [holdings, payments, activity, cashGbpMinor, notifications] = await Promise.all([
    db.listHoldingsByUser(u.id),
    db.listPaymentsByUser(u.id, 50),
    db.listActivity(u.id, 50),
    cashBalanceGbpMinor(u.id),
    db.listNotificationsByUser(u.id, 30)
  ]);
  const holdingsGbpMinor = holdings.reduce((s, h) => s + Number(h.value_gbp_minor || 0), 0);
  res.json({
    holdings,
    payments,
    activity,
    cashGbpMinor,
    holdingsGbpMinor,
    notifications,
    largeReleaseThresholdGbpMinor: LARGE_THRESHOLD_MINOR()
  });
});

r.patch('/me/preferences', requireAuth, async (req, res) => {
  const phone = req.body.phone !== undefined ? clean(req.body.phone, 40) || null : req.user.phone;
  const alertEmailEnabled = req.body.alertEmailEnabled !== undefined ? Boolean(req.body.alertEmailEnabled) : req.user.alert_email_enabled;
  const alertSmsEnabled = req.body.alertSmsEnabled !== undefined ? Boolean(req.body.alertSmsEnabled) : req.user.alert_sms_enabled;
  if (alertSmsEnabled && !phone) {
    return res.status(400).json({ error: 'Add a mobile number before enabling SMS alerts.' });
  }
  const updated = await db.updateUser(req.user.id, {
    phone,
    alert_email_enabled: alertEmailEnabled,
    alert_sms_enabled: alertSmsEnabled
  });
  await log(req.user.id, req.user.email, 'PREFERENCES_UPDATED', `email=${alertEmailEnabled}, sms=${alertSmsEnabled}`, clientIp(req));
  res.json({ user: publicUser(updated) });
});

r.get('/me/portfolio-history', requireAuth, async (req, res) => {
  const snapshots = await db.listSnapshotsByUser(req.user.id);
  const cash = await cashBalanceGbpMinor(req.user.id);
  const holdings = await db.listHoldingsByUser(req.user.id);
  const holdVal = holdings.reduce((s, h) => s + Number(h.value_gbp_minor || 0), 0);
  const points = snapshots.map((s) => ({
    recordedAt: s.recorded_at,
    cashGbpMinor: Number(s.cash_gbp_minor),
    holdingsGbpMinor: Number(s.holdings_gbp_minor),
    totalGbpMinor: Number(s.total_gbp_minor)
  }));
  points.push({
    recordedAt: new Date().toISOString(),
    cashGbpMinor: cash,
    holdingsGbpMinor: holdVal,
    totalGbpMinor: cash + holdVal
  });
  res.json({ points });
});

r.get('/me/notifications', requireAuth, async (req, res) => {
  const notifications = await db.listNotificationsByUser(req.user.id, 50);
  res.json({ notifications });
});

r.get('/me/referrals', requireAuth, async (req, res) => {
  const referrals = await db.listReferralsByReferrer(req.user.id);
  const code = req.user.referral_code || '';
  res.json({
    referralCode: code,
    referralLink: `${APP_URL()}/signup?ref=${encodeURIComponent(code)}`,
    referrals
  });
});

// ----- Signed PDF Certificate -----
r.get('/holdings/:id/certificate', requireAuth, async (req, res) => {
  const h = await db.findHoldingById(req.params.id);
  if (!h) return res.status(404).json({ error: 'Holding not found.' });
  if (h.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const owner = h.user_id === req.user.id ? req.user : await db.findUserById(h.user_id);
  const audits = await db.listVaultAudits();
  const audit = audits.find((a) => a.vault_name === h.location) || audits[0];
  const { buffer, certId, payloadHash, signature } = generateSignedCertificatePdf({ holding: h, user: owner, audit });
  await log(owner.id, req.user.email, 'CERTIFICATE_DOWNLOADED', `${certId}`, clientIp(req));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="certificate-${certId}.pdf"`);
  res.setHeader('X-Certificate-Hash', payloadHash);
  res.setHeader('X-Certificate-Signature', signature);
  res.send(buffer);
});

// ----- Releases & Second Signatory -----
r.get('/releases', requireAuth, async (req, res) => {
  const releases = await db.listReleasesForUser(req.user.id);
  res.json({ releases, largeReleaseThresholdGbpMinor: LARGE_THRESHOLD_MINOR() });
});

r.post('/releases', requireAuth, async (req, res) => {
  const holdingId = Number(req.body.holdingId);
  const route = clean(req.body.route, 40);
  const destination = clean(req.body.destination, 300);
  const notes = clean(req.body.notes, 500);
  const cosignerEmail = clean(req.body.cosignerEmail, 200).toLowerCase();

  if (!['collect', 'uk_insured', 'international', 'liquidate'].includes(route)) {
    return res.status(400).json({ error: 'Choose a valid release route.' });
  }
  const h = await db.findHoldingById(holdingId);
  if (!h || h.user_id !== req.user.id) return res.status(404).json({ error: 'Holding not found.' });
  if (['Release Requested', 'Released'].includes(h.status)) {
    return res.status(400).json({ error: 'A release is already active or completed for this holding.' });
  }

  const requiresCosigner = Number(h.value_gbp_minor) >= LARGE_THRESHOLD_MINOR();
  let cosignerUser = null;
  if (requiresCosigner) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cosignerEmail)) {
      return res.status(400).json({ error: 'Large releases require a valid second signatory email address.' });
    }
    if (cosignerEmail === req.user.email.toLowerCase()) {
      return res.status(400).json({ error: 'Second signatory must be a different person from the requester.' });
    }
    cosignerUser = await db.findUserByEmail(cosignerEmail);
  }

  const ref = 'REL-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const status = requiresCosigner ? 'awaiting_cosigner' : 'pending';
  const rel = await db.createRelease({
    ref,
    holding_id: h.id,
    user_id: req.user.id,
    route,
    destination,
    notes,
    value_gbp_minor: h.value_gbp_minor,
    requires_cosigner: requiresCosigner,
    cosigner_email: requiresCosigner ? cosignerEmail : null,
    cosigner_user_id: cosignerUser ? cosignerUser.id : null,
    status
  });
  await db.updateHolding(h.id, { status: 'Release Requested' });
  await log(req.user.id, req.user.email, 'RELEASE_REQUESTED', `${ref} (${h.lot})`, clientIp(req));

  await notifyUser(req.user, 'RELEASE_REQUESTED', {
    subject: `Release Request Submitted: ${ref}`,
    emailBody: `Your release request ${ref} for ${h.lot} is now ${status}.`,
    smsBody: `StoreFront Vault: Release ${ref} submitted (${status}).`
  });

  if (requiresCosigner && cosignerEmail) {
    await sendEmail({
      userId: cosignerUser?.id || null,
      to: cosignerEmail,
      eventType: 'RELEASE_COSIGN_REQUESTED',
      subject: `Second Signatory Required: Release ${ref}`,
      body: `${req.user.name} (${req.user.vault_id}) requested release ${ref} for ${h.lot}. Please log in to co-sign.`
    });
  }

  res.status(201).json({ release: rel });
});

r.post('/releases/:id/cosign', requireAuth, async (req, res) => {
  const rel = await db.findReleaseById(req.params.id);
  if (!rel) return res.status(404).json({ error: 'Release request not found.' });
  if (!rel.requires_cosigner || rel.status !== 'awaiting_cosigner') {
    return res.status(400).json({ error: 'This release is not awaiting a second signatory.' });
  }
  const isAssigned =
    rel.cosigner_user_id === req.user.id ||
    (rel.cosigner_email && rel.cosigner_email.toLowerCase() === req.user.email.toLowerCase());
  if (!isAssigned || rel.user_id === req.user.id) {
    return res.status(403).json({ error: 'Only the designated second signatory can co-sign this release.' });
  }
  if (req.user.totp_enabled && req.user.totp_secret) {
    if (!verifyTotp(req.user.totp_secret, req.body?.code)) {
      return res.status(400).json({ error: 'Valid 2FA code required to co-sign a large release.' });
    }
  }

  const updated = await db.updateRelease(rel.id, {
    status: 'cosigned',
    cosigner_user_id: req.user.id,
    cosigned_at: new Date().toISOString()
  });
  await log(rel.user_id, req.user.email, 'RELEASE_COSIGNED', rel.ref, clientIp(req));
  const owner = await db.findUserById(rel.user_id);
  if (owner) {
    await notifyUser(owner, 'RELEASE_COSIGNED', {
      subject: `Release ${rel.ref} Co-Signed`,
      emailBody: `${req.user.name} has co-signed your release request ${rel.ref}. It is now queued for custody desk approval.`,
      smsBody: `StoreFront Vault: Release ${rel.ref} co-signed.`
    });
  }
  res.json({ release: updated });
});

// ----- KYC Document Uploads -----
r.get('/kyc/documents', requireAuth, async (req, res) => {
  const documents = await db.listKycDocumentsByUser(req.user.id);
  res.json({ documents, kycStatus: req.user.kyc_status || 'unverified' });
});

r.post('/kyc/documents', requireAuth, async (req, res) => {
  const docType = clean(req.body.docType, 40);
  const filename = clean(req.body.filename, 160).replace(/[^a-zA-Z0-9._-]/g, '_');
  const mimeType = clean(req.body.mimeType, 80);
  const contentBase64 = String(req.body.contentBase64 || '');

  if (!ALLOWED_DOC_TYPES.has(docType)) return res.status(400).json({ error: 'Invalid document type.' });
  if (!ALLOWED_MIME.has(mimeType)) return res.status(400).json({ error: 'Only PDF, PNG, or JPEG files are allowed.' });
  if (!filename || !contentBase64) return res.status(400).json({ error: 'File name and content are required.' });

  const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');
  if (!buf.length || buf.length > 4 * 1024 * 1024) {
    return res.status(400).json({ error: 'Document must be between 1 byte and 4 MB.' });
  }
  const validSignature =
    (mimeType === 'application/pdf' && buf.subarray(0, 5).toString('ascii') === '%PDF-') ||
    (mimeType === 'image/png' && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mimeType === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff);
  if (!validSignature) return res.status(400).json({ error: 'File content does not match the selected document type.' });

  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  try {
    await scanKycDocument(buf);
  } catch (error) {
    if (error instanceof MalwareDetectedError) {
      return res.status(422).json({ error: 'The uploaded document failed malware scanning.' });
    }
    throw error;
  }
  const storageKey = newKycStorageKey();
  await storeKycDocument(storageKey, buf, mimeType);

  let doc;
  try {
    doc = await db.createKycDocument({
      user_id: req.user.id,
      doc_type: docType,
      filename,
      mime_type: mimeType,
      size_bytes: buf.length,
      storage_key: storageKey,
      sha256
    });
  } catch (error) {
    try {
      await deleteKycDocument(storageKey);
    } catch (cleanupError) {
      console.error('[kyc storage cleanup]', cleanupError);
    }
    throw error;
  }

  try {
    const screening = await submitKycForScreening({ user: req.user, document: doc, sha256 });
    doc = await db.updateKycDocument(doc.id, {
      provider_status: screening.providerStatus,
      provider_ref: screening.providerRef,
      provider_result: screening.providerResult
    });
    if (screening.providerStatus === 'approved') {
      await db.updateKycDocument(doc.id, { status: 'approved', reviewed_by: 'Automated KYC provider' });
      await db.updateUser(req.user.id, { kyc_status: 'verified' });
    } else if (screening.providerStatus === 'rejected') {
      await db.updateKycDocument(doc.id, { status: 'rejected', review_notes: 'Rejected by automated sanctions or identity screening.', reviewed_by: 'Automated KYC provider' });
      await db.updateUser(req.user.id, { kyc_status: 'rejected' });
    } else {
      await db.updateUser(req.user.id, { kyc_status: 'pending' });
    }
  } catch (error) {
    if (error instanceof KycProviderError) {
      await db.updateKycDocument(doc.id, {
        provider_status: 'pending',
        provider_result: error.message
      });
      await db.updateUser(req.user.id, { kyc_status: 'pending' });
    } else {
      throw error;
    }
  }

  if (req.user.kyc_status !== 'verified') {
    await db.updateUser(req.user.id, { kyc_status: 'pending' });
  }
  await log(req.user.id, req.user.email, 'KYC_DOCUMENT_UPLOADED', `${docType}: ${filename}`, clientIp(req));
  res.status(201).json({ document: doc });
});

r.get('/kyc/documents/:id/download', requireAuth, async (req, res) => {
  const doc = await db.findKycDocumentById(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (doc.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const file = await getKycDownloadUrl(doc.storage_key, doc.filename, doc.mime_type);
  if (!file) return res.status(404).json({ error: 'Stored file not found.' });
  if (file.url) return res.redirect(302, file.url);
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
  res.send(await fs.readFile(file.localPath));
});

// ----- Price Alerts -----
r.get('/price-alerts', requireAuth, async (req, res) => {
  const alerts = await db.listPriceAlertsByUser(req.user.id);
  res.json({ alerts });
});

r.post('/price-alerts', requireAuth, async (req, res) => {
  const metal = clean(req.body.metal, 20).toLowerCase();
  const direction = req.body.direction === 'below' ? 'below' : 'above';
  const targetGbp = Number(req.body.targetGbp);
  const channel = ['email', 'sms', 'both'].includes(req.body.channel) ? req.body.channel : 'email';
  if (!ALLOWED_METALS.has(metal)) return res.status(400).json({ error: 'Choose a supported metal.' });
  if (!Number.isFinite(targetGbp) || targetGbp <= 0) return res.status(400).json({ error: 'Enter a positive target price.' });
  const alert = await db.createPriceAlert({
    user_id: req.user.id,
    metal,
    direction,
    target_gbp: targetGbp,
    channel
  });
  await log(req.user.id, req.user.email, 'PRICE_ALERT_CREATED', `${metal} ${direction} £${targetGbp}`, clientIp(req));
  res.status(201).json({ alert });
});

r.delete('/price-alerts/:id', requireAuth, async (req, res) => {
  const ok = await db.deletePriceAlert(req.params.id, req.user.id);
  if (!ok) return res.status(404).json({ error: 'Alert not found.' });
  res.json({ ok: true });
});

// ----- Support Chat -----
r.get('/support/tickets', requireAuth, async (req, res) => {
  const tickets = await db.listSupportTicketsByUser(req.user.id);
  res.json({ tickets });
});

r.post('/support/tickets', requireAuth, async (req, res) => {
  const subject = clean(req.body.subject, 160);
  const category = clean(req.body.category, 40) || 'general';
  const message = clean(req.body.message, 2000);
  if (subject.length < 3 || !message) return res.status(400).json({ error: 'Subject and initial message are required.' });
  let attachments;
  try {
    attachments = await prepareSupportAttachments(req.body.attachments);
  } catch (error) {
    if (error instanceof SupportUploadError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  const ref = 'SUP-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const ticket = await db.createSupportTicket({ ref, user_id: req.user.id, subject, category });
  await addSupportMessage({
    ticketId: ticket.id,
    senderUserId: req.user.id,
    senderRole: 'user',
    body: message,
    attachments
  });
  await log(req.user.id, req.user.email, 'SUPPORT_TICKET_OPENED', ref, clientIp(req));
  res.status(201).json({ ticket });
});

r.get('/support/tickets/:id/events', requireAuth, async (req, res) => {
  const ticket = await db.findSupportTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (ticket.user_id !== req.user.id) return res.status(403).json({ error: 'Access denied.' });

  const requestedId = Number(req.get('Last-Event-ID') || req.query.after || 0);
  let lastMessageId = Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : 0;
  let lastSessionCheck = 0;
  let polling = false;
  let closed = false;
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  res.write('retry: 3000\n: connected\n\n');

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
  };
  const poll = async () => {
    if (closed || polling) return;
    polling = true;
    try {
      if (Date.now() - lastSessionCheck >= 30_000) {
        lastSessionCheck = Date.now();
        const session = await db.findSession(req.authSession.session_id);
        if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
          res.write('event: auth-expired\ndata: {}\n\n');
          res.end();
          cleanup();
          return;
        }
      }
      const messages = await db.listSupportMessagesSince(ticket.id, lastMessageId);
      for (const message of messages) {
        lastMessageId = message.id;
        res.write(`id: ${message.id}\ndata: ${JSON.stringify({ message })}\n\n`);
      }
    } catch (error) {
      console.error('[support stream]', error);
      if (!closed) {
        res.write('event: stream-error\ndata: {"error":"Support stream unavailable."}\n\n');
        res.end();
        cleanup();
      }
    } finally {
      polling = false;
    }
  };
  const pollTimer = setInterval(poll, 2000);
  const heartbeatTimer = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 15_000);
  res.on('close', cleanup);
});

r.get('/support/tickets/:id/messages', requireAuth, async (req, res) => {
  const ticket = await db.findSupportTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (ticket.user_id !== req.user.id) return res.status(403).json({ error: 'Access denied.' });
  const messages = await db.listSupportMessages(ticket.id);
  res.json({ ticket, messages });
});

r.get('/support/attachments/:id/download', requireAuth, async (req, res) => {
  const attachment = await db.findSupportAttachmentById(req.params.id);
  if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
  if (attachment.ticket_user_id !== req.user.id) return res.status(403).json({ error: 'Access denied.' });
  const file = await getPrivateObjectUrl(attachment.storage_key, attachment.filename, attachment.mime_type);
  if (!file) return res.status(404).json({ error: 'Stored attachment not found.' });
  if (file.url) return res.redirect(302, file.url);
  res.setHeader('Content-Type', attachment.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${attachment.filename.replace(/["\\\r\n]/g, '_')}"`);
  res.send(await fs.readFile(file.localPath));
});

r.post('/support/tickets/:id/messages', requireAuth, async (req, res) => {
  const ticket = await db.findSupportTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (ticket.user_id !== req.user.id) return res.status(403).json({ error: 'Access denied.' });
  const body = clean(req.body.body, 2000);
  let attachments;
  try {
    attachments = await prepareSupportAttachments(req.body.attachments);
  } catch (error) {
    if (error instanceof SupportUploadError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  if (!body && !attachments.length) return res.status(400).json({ error: 'Add a message or attachment.' });
  const msg = await addSupportMessage({
    ticketId: ticket.id,
    senderUserId: req.user.id,
    senderRole: req.user.role === 'admin' ? 'admin' : 'user',
    body,
    attachments
  });
  res.status(201).json({ message: msg });
});

// ----- Payments -----
r.get('/payments/methods', (req, res) => {
  res.json({
    mode: mode(),
    methods: METHODS,
    min: Number(process.env.MIN_PAYMENT || 10),
    max: Number(process.env.MAX_PAYMENT || 100000)
  });
});

r.post('/payments', requireAuth, async (req, res) => {
  const currency = String(req.body.currency || '').toUpperCase();
  const method = METHODS.find((m) => m.id === req.body.method);
  const amount = Number(req.body.amount);
  const min = Number(process.env.MIN_PAYMENT || 10);
  const max = Number(process.env.MAX_PAYMENT || 100000);
  if (!method) return res.status(400).json({ error: 'Choose a payment method.' });
  if (!['GBP', 'USD'].includes(currency) || !method.currencies.includes(currency)) {
    return res.status(400).json({ error: `${method.label} is not available in ${currency || 'that currency'}.` });
  }
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    return res.status(400).json({ error: `Amount must be between ${min} and ${max}.` });
  }
  const amountMinor = Math.round(amount * 100);
  const rate = Number(process.env.USD_PER_GBP || 1.27);
  const gbpMinor = currency === 'GBP' ? amountMinor : Math.round(amountMinor / rate);
  const ref = 'PAY-' + crypto.randomBytes(5).toString('hex').toUpperCase();
  const payment = await db.createPayment({
    ref,
    user_id: req.user.id,
    method: method.id,
    currency,
    amount_minor: amountMinor,
    gbp_minor: gbpMinor
  });
  await log(req.user.id, req.user.email, 'PAYMENT_STARTED', `${ref} ${method.id} ${currency} ${amount.toFixed(2)}`, clientIp(req));
  try {
    const { url, providerRef } = await createCheckout(payment, req.user);
    await db.updatePayment(ref, { provider_ref: providerRef });
    res.json({ ref, url });
  } catch (e) {
    console.error('[payments]', e.detail || e.message);
    await settle(ref, 'failed');
    res.status(e.public ? 503 : 502).json({ error: e.public ? e.message : 'The payment provider could not start this payment. Please try again or choose another method.' });
  }
});

r.get('/payments/:ref', requireAuth, async (req, res) => {
  const p = await db.findPaymentByRef(req.params.ref);
  if (!p || p.user_id !== req.user.id) return res.status(404).json({ error: 'Payment not found.' });
  res.json({ payment: p, mode: mode() });
});

r.post('/payments/:ref/mock-complete', requireAuth, async (req, res) => {
  if (mode() !== 'mock') return res.status(404).json({ error: 'Not available.' });
  const p = await db.findPaymentByRef(req.params.ref);
  if (!p || p.user_id !== req.user.id) return res.status(404).json({ error: 'Payment not found.' });
  const outcome = req.body.outcome === 'failed' ? 'failed' : 'paid';
  const changed = await settle(p.ref, outcome);
  if (changed) await onPaymentSettled(p, outcome);
  res.json({ ok: true });
});

r.get('/payments/paypal/return', async (req, res) => {
  const ref = String(req.query.ref || '');
  const p = await db.findPaymentByRef(ref);
  const back = (extra = '') => res.redirect(`${APP_URL()}/payment/return?ref=${encodeURIComponent(ref)}${extra}`);
  if (!p || p.method !== 'paypal') return back('&status=unknown');
  try {
    const c = await paypalCapture(p.provider_ref);
    const outcome = c.completed && c.currency === p.currency && c.valueMinor === p.amount_minor
      ? 'paid'
      : c.completed ? 'review' : 'failed';
    const changed = await settle(ref, outcome);
    if (changed) await onPaymentSettled(p, outcome);
  } catch (e) {
    console.error('[paypal capture]', e.detail || e.message);
  }
  back();
});

export default r;
