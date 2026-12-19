/**
 * Production transactional email service backed by Nodemailer SMTP.
 * Falls back cleanly to structured console logging in local development when
 * SMTP_HOST is not configured. Never prints plaintext OTPs when NODE_ENV=production.
 */

import nodemailer from 'nodemailer';

let transporter = null;
let loggedMissingWarning = false;

export function isMailerConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

function getTransporter() {
  if (!isMailerConfigured()) return null;
  if (transporter) return transporter;

  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === 'true'
    : port === 465;

  const config = {
    host: process.env.SMTP_HOST,
    port,
    secure,
  };
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    config.auth = {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    };
  }
  transporter = nodemailer.createTransport(config);
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  const client = getTransporter();
  const from = process.env.SMTP_FROM || 'SmartSociety <no-reply@smartsociety.local>';

  if (!client) {
    if (process.env.NODE_ENV === 'production' && !loggedMissingWarning) {
      loggedMissingWarning = true;
      console.warn('[mailer] SMTP_HOST / SMTP_FROM not set in production; transactional emails skipped.');
    } else if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'production') {
      console.log(`[mailer:dev] To=${to} Subject="${subject}"\n${text}`);
    }
    return { delivered: false, transport: 'log' };
  }

  const info = await client.sendMail({ from, to, subject, text, html });
  return { delivered: true, transport: 'smtp', messageId: info.messageId };
}

export async function sendOtpEmail({ to, name, otp, purpose = 'login verification' }) {
  const safeName = name || 'Resident';
  const subject = `SmartSociety Verification Code (${purpose})`;
  const text = `Hello ${safeName},\n\nYour SmartSociety one-time verification code is: ${otp}\nThis code expires in 10 minutes. Do not share it with anyone.\n`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;">
      <h2 style="margin:0 0 12px;color:#0f172a;">SmartSociety Verification</h2>
      <p style="color:#334155;">Hello ${escapeHtml(safeName)},</p>
      <p style="color:#334155;">Use this one-time code to complete your ${escapeHtml(purpose)}:</p>
      <div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 20px;background:#f1f5f9;border-radius:8px;text-align:center;color:#0f172a;">${escapeHtml(otp)}</div>
      <p style="color:#64748b;font-size:13px;margin-top:16px;">Valid for 10 minutes. If you did not request this code, please ignore this email.</p>
    </div>
  `;
  return sendMail({ to, subject, text, html });
}

export async function sendPasswordResetEmail({ to, name, otp }) {
  return sendOtpEmail({ to, name, otp, purpose: 'password reset' });
}

export async function sendWelcomeEmail({ to, name, societyName, role }) {
  const subject = `Welcome to ${societyName || 'SmartSociety'}`;
  const text = `Hello ${name},\n\nYour ${role} account for ${societyName} is active.\nSign in using the portal URL provided by your society admin.\n`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;">
      <h2 style="margin:0 0 12px;color:#0f172a;">Welcome to ${escapeHtml(societyName || 'SmartSociety')}</h2>
      <p style="color:#334155;">Hello ${escapeHtml(name)},</p>
      <p style="color:#334155;">Your account with role <strong>${escapeHtml(role)}</strong> has been provisioned.</p>
    </div>
  `;
  return sendMail({ to, subject, text, html });
}

export async function sendBillReminderEmail({ to, name, month, amount, flatLabel, dueDate }) {
  const subject = `Maintenance Bill Due (${month}) - ${flatLabel}`;
  const text = `Hello ${name},\n\nMaintenance bill for ${flatLabel} (${month}) of Rs ${amount} is due on ${dueDate || 'the due date'}.\n`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;">
      <h2 style="margin:0 0 12px;color:#0f172a;">Maintenance Bill Due</h2>
      <p style="color:#334155;">Hello ${escapeHtml(name)},</p>
      <p style="color:#334155;">Flat: <strong>${escapeHtml(flatLabel)}</strong><br/>Period: <strong>${escapeHtml(month)}</strong><br/>Amount: <strong>Rs ${escapeHtml(String(amount))}</strong><br/>Due Date: <strong>${escapeHtml(dueDate || 'As scheduled')}</strong></p>
    </div>
  `;
  return sendMail({ to, subject, text, html });
}

export async function mailerHealth() {
  if (!isMailerConfigured()) {
    return { configured: false, transport: 'log' };
  }
  return { configured: true, transport: 'smtp' };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
