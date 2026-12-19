/**
 * Payment gateway service supporting Razorpay Orders + HMAC-SHA256 verification
 * and webhook signature validation, plus explicit demo mode for local dev.
 *
 * In NODE_ENV=production, simulated instant payments are rejected unless
 * ALLOW_DEMO_PAYMENTS=true is explicitly set; bills must settle either via
 * Razorpay cryptographic verification or an admin-recorded manual UTR/cash/cheque reference.
 */

import crypto from 'node:crypto';

export function isRazorpayConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function isDemoPaymentAllowed() {
  if (process.env.ALLOW_DEMO_PAYMENTS === 'true') return true;
  if (process.env.ALLOW_DEMO_PAYMENTS === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

export function getPaymentConfig() {
  const razorpay = isRazorpayConfigured();
  return {
    provider: razorpay ? 'razorpay' : isDemoPaymentAllowed() ? 'demo' : 'manual_only',
    razorpayEnabled: razorpay,
    razorpayKeyId: razorpay ? process.env.RAZORPAY_KEY_ID : null,
    allowDemoPayments: isDemoPaymentAllowed(),
  };
}

export async function createPaymentOrder({ amountInRupees, currency = 'INR', receipt, notes = {} }) {
  const amount = Number(amountInRupees);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error('Invalid payment amount'), { status: 400 });
  }
  const amountPaise = Math.round(amount * 100);

  if (isRazorpayConfigured()) {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
    ).toString('base64');

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency,
        receipt: String(receipt).slice(0, 40),
        notes,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw Object.assign(
        new Error(`Razorpay order creation failed (${response.status}): ${errText.slice(0, 200)}`),
        { status: 502 }
      );
    }

    const data = await response.json();
    return {
      provider: 'razorpay',
      orderId: data.id,
      amountPaise: data.amount,
      amountInRupees: data.amount / 100,
      currency: data.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    };
  }

  if (!isDemoPaymentAllowed()) {
    throw Object.assign(
      new Error('Online payment gateway is not configured in production. Use manual UTR settlement or configure RAZORPAY_KEY_ID/SECRET.'),
      { status: 503 }
    );
  }

  return {
    provider: 'demo',
    orderId: `demo_ord_${crypto.randomBytes(8).toString('hex')}`,
    amountPaise,
    amountInRupees: amountPaise / 100,
    currency,
    keyId: null,
  };
}

export function verifyRazorpayPaymentSignature({ orderId, paymentId, signature }) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return timingSafeHexEqual(expected, signature);
}

export function verifyRazorpayWebhookSignature(rawBody, headerSignature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !rawBody || !headerSignature) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody));
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  return timingSafeHexEqual(expected, headerSignature);
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
