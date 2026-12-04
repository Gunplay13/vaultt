import { db } from './db.js';

const alertsMode = () => process.env.ALERTS_MODE || 'mock';

function emailConfiguration() {
  const provider = process.env.EMAIL_PROVIDER || 'webhook';
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error('EMAIL_FROM must be configured for live email delivery.');
  if (provider === 'webhook') {
    if (!process.env.EMAIL_WEBHOOK_URL) throw new Error('EMAIL_WEBHOOK_URL is required for the webhook email provider.');
    const url = new URL(process.env.EMAIL_WEBHOOK_URL);
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
      throw new Error('EMAIL_WEBHOOK_URL must use HTTPS in production.');
    }
  } else if (provider === 'resend' || provider === 'postmark') {
    if (!process.env.EMAIL_API_KEY) throw new Error('EMAIL_API_KEY is required for the selected email provider.');
  } else {
    throw new Error('EMAIL_PROVIDER must be webhook, resend, or postmark.');
  }
  return { provider, from };
}

export function validateNotificationConfig() {
  const mode = alertsMode();
  if (!['mock', 'live'].includes(mode)) throw new Error('ALERTS_MODE must be mock or live.');
  if (mode === 'mock') return;
  emailConfiguration();

  const twilio = [process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN, process.env.TWILIO_FROM];
  if (twilio.some(Boolean) && !twilio.every(Boolean)) {
    throw new Error('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM must all be configured together.');
  }
  if (twilio.every(Boolean) && !/^AC[a-f\d]{32}$/i.test(process.env.TWILIO_ACCOUNT_SID)) {
    throw new Error('TWILIO_ACCOUNT_SID must be a valid Twilio account SID.');
  }
}

async function deliverEmail({ to, subject, body }) {
  const { provider, from } = emailConfiguration();
  let url;
  let headers;
  let payload;
  if (provider === 'webhook') {
    url = process.env.EMAIL_WEBHOOK_URL;
    headers = {
      'Content-Type': 'application/json',
      ...(process.env.EMAIL_WEBHOOK_KEY ? { Authorization: `Bearer ${process.env.EMAIL_WEBHOOK_KEY}` } : {})
    };
    payload = { from, to, subject, text: body };
  } else if (provider === 'resend') {
    url = 'https://api.resend.com/emails';
    headers = { Authorization: `Bearer ${process.env.EMAIL_API_KEY}`, 'Content-Type': 'application/json' };
    payload = { from, to: [to], subject, text: body };
  } else {
    url = 'https://api.postmarkapp.com/email';
    headers = { 'X-Postmark-Server-Token': process.env.EMAIL_API_KEY, 'Content-Type': 'application/json' };
    payload = { From: from, To: to, Subject: subject, TextBody: body };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) console.error(`[notifications/email] Provider returned HTTP ${response.status}.`);
  return response.ok;
}

export async function sendEmail({ userId = null, to, eventType, subject, body }) {
  if (!to) return null;
  let status;
  if (alertsMode() === 'mock') {
    status = 'mock_logged';
  } else {
    try {
      status = await deliverEmail({ to, subject, body }) ? 'sent' : 'failed';
    } catch {
      status = 'failed';
      console.error('[notifications/email] Provider request failed.');
    }
  }

  return db.createNotification({
    user_id: userId,
    channel: 'email',
    recipient: to,
    event_type: eventType,
    subject,
    body,
    status
  });
}

export async function sendSms({ userId = null, to, eventType, body }) {
  if (!to) return null;
  let status;
  if (alertsMode() === 'mock') {
    status = 'mock_logged';
  } else if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM) {
    try {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const form = new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(10_000)
      });
      status = res.ok ? 'sent' : 'failed';
      if (!res.ok) console.error(`[notifications/sms] Twilio returned HTTP ${res.status}.`);
    } catch {
      status = 'failed';
      console.error('[notifications/sms] Twilio request failed.');
    }
  } else {
    status = 'failed';
    console.error('[notifications/sms] Twilio is not configured for live delivery.');
  }

  return db.createNotification({
    user_id: userId,
    channel: 'sms',
    recipient: to,
    event_type: eventType,
    subject: '',
    body,
    status
  });
}

export async function notifyUser(user, eventType, { subject, emailBody, smsBody }) {
  if (!user) return [];
  const sent = [];
  if (user.alert_email_enabled !== false && user.email) {
    sent.push(await sendEmail({ userId: user.id, to: user.email, eventType, subject, body: emailBody }));
  }
  if (user.alert_sms_enabled && user.phone) {
    sent.push(await sendSms({ userId: user.id, to: user.phone, eventType, body: smsBody || emailBody }));
  }
  return sent;
}
