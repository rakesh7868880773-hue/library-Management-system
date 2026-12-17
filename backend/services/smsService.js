'use strict';

/**
 * SMS Gateway Integration Service.
 *
 * Supported providers (configured via SMS_PROVIDER in backend/.env):
 *   - simulation : safe built-in mode when no live gateway keys are set
 *   - twilio     : Twilio REST API (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER)
 *   - fast2sms   : Fast2SMS Quick/Bulk API (FAST2SMS_API_KEY)
 *   - webhook    : Generic HTTPS JSON webhook (SMS_WEBHOOK_URL, optional SMS_WEBHOOK_TOKEN)
 */

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

async function sendViaTwilio(to, message) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return { status: 'simulated', provider: 'simulation', providerRef: 'twilio-unconfigured', error: null };
  }

  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const body = new URLSearchParams({ To: normalizePhone(to), From: from, Body: message });

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      status: 'failed',
      provider: 'twilio',
      providerRef: null,
      error: data.message || `Twilio error (${response.status})`
    };
  }
  return { status: 'sent', provider: 'twilio', providerRef: data.sid || null, error: null };
}

async function sendViaFast2Sms(to, message) {
  const apiKey = process.env.FAST2SMS_API_KEY;
  if (!apiKey) {
    return { status: 'simulated', provider: 'simulation', providerRef: 'fast2sms-unconfigured', error: null };
  }

  const cleanNumber = String(to || '').replace(/\D/g, '').slice(-10);
  const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
    method: 'POST',
    headers: {
      authorization: apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      route: 'q',
      message,
      language: 'english',
      flash: 0,
      numbers: cleanNumber
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.return === false) {
    return {
      status: 'failed',
      provider: 'fast2sms',
      providerRef: null,
      error: data.message || `Fast2SMS error (${response.status})`
    };
  }
  return {
    status: 'sent',
    provider: 'fast2sms',
    providerRef: data.request_id || null,
    error: null
  };
}

async function sendViaWebhook(to, message) {
  const url = process.env.SMS_WEBHOOK_URL;
  if (!url) {
    return { status: 'simulated', provider: 'simulation', providerRef: 'webhook-unconfigured', error: null };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (process.env.SMS_WEBHOOK_TOKEN) {
    headers.Authorization = `Bearer ${process.env.SMS_WEBHOOK_TOKEN}`;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ to: normalizePhone(to), message })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      status: 'failed',
      provider: 'webhook',
      providerRef: null,
      error: data.message || `Webhook error (${response.status})`
    };
  }
  return {
    status: 'sent',
    provider: 'webhook',
    providerRef: data.id || data.messageId || null,
    error: null
  };
}

async function sendSms(phone, message) {
  const provider = String(process.env.SMS_PROVIDER || 'simulation').toLowerCase().trim();
  const target = String(phone || '').trim();

  if (!target) {
    return {
      status: 'failed',
      provider,
      providerRef: null,
      error: 'Student phone number is missing.'
    };
  }

  try {
    if (provider === 'twilio') return await sendViaTwilio(target, message);
    if (provider === 'fast2sms') return await sendViaFast2Sms(target, message);
    if (provider === 'webhook') return await sendViaWebhook(target, message);

    return {
      status: 'simulated',
      provider: 'simulation',
      providerRef: `sim-${Date.now()}`,
      error: null
    };
  } catch (err) {
    return {
      status: 'failed',
      provider,
      providerRef: null,
      error: err.message || 'SMS gateway request failed.'
    };
  }
}

module.exports = { sendSms, normalizePhone };
