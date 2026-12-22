// Gmail sender for the rare, high-priority "your streak is at risk" emails.
// Everyday reminders live in the user's own calendar instead (see the Profile → Reminders card).
//
// Setup (server/.env):
//   GMAIL_USER=yourapp@gmail.com
//   GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx   ← a Google "App password", NOT your normal password
//   (Google Account → Security → 2-Step Verification → App passwords)
// If these are missing, emails are simply skipped and the app keeps working.
// For local testing set MAIL_PREVIEW=true: emails are printed to the console instead of sent.
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { StreakRisk } from './dateHelpers.ts';

let transporter: Transporter | null = null;
let warned = false;

const previewMode = () => process.env.MAIL_PREVIEW === 'true';

export function isMailerConfigured(): boolean {
  return previewMode() || Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

function getTransporter(): Transporter | null {
  if (!isMailerConfigured()) {
    if (!warned) {
      console.warn('✉️  GMAIL_USER / GMAIL_APP_PASSWORD not set — streak alert emails are disabled.');
      warned = true;
    }
    return null;
  }
  if (!transporter && previewMode()) {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
    });
  }
  return transporter;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

function prettyDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function buildStreakEmail(name: string, risk: StreakRisk, appUrl: string) {
  const firstName = escapeHtml(name.split(' ')[0] || 'there');
  const subject = risk.type === 'ends-tonight'
    ? `🔥 Your ${risk.streak}-day streak ends at midnight`
    : '⏳ Last chance to save your streak — backfill closes tonight';
  const lead = risk.type === 'ends-tonight'
    ? `You have a <b>${risk.streak}-day streak</b>, and ${risk.pendingHabits} habit${risk.pendingHabits === 1 ? ' is' : 's are'} still open today. Check in before midnight to keep it going.`
    : `You missed a habit on <b>${prettyDay(risk.missedDay)}</b>. Today is the last day you can backfill it (or mark it as a rest day). After midnight, the miss becomes permanent and your current progress resets.`;
  const button = risk.type === 'ends-tonight' ? 'Check in now' : 'Backfill it now';
  const text = `${subject}\n\nHi ${name.split(' ')[0] || 'there'},\n${lead.replace(/<[^>]+>/g, '')}\n\nOpen Bluestreak: ${appUrl}\n\nYou can turn these emails off in Profile → Reminders.`;
  const html = `
  <div style="font-family:Segoe UI,Arial,sans-serif;background:#f2f6ff;padding:24px">
    <div style="max-width:480px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2eaf8">
      <div style="background:linear-gradient(125deg,#1e40af,#2563eb 60%,#60a5fa);color:#fff;padding:22px 24px">
        <div style="font-weight:800;font-size:18px">Blue<span style="color:#bfdbfe">streak</span></div>
        <div style="font-size:22px;font-weight:800;margin-top:10px">${escapeHtml(subject)}</div>
      </div>
      <div style="padding:22px 24px;color:#0f1d3a;font-size:15px;line-height:1.55">
        <p style="margin:0 0 12px">Hi ${firstName},</p>
        <p style="margin:0 0 20px">${lead}</p>
        <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">${button}</a>
        <p style="margin:22px 0 0;color:#5d6d8c;font-size:12.5px">We only email you when a streak is at risk. You can turn this off in Profile → Reminders.</p>
      </div>
    </div>
  </div>`;
  return { subject, text, html };
}

/** Sends the email. Returns false (without throwing) if Gmail is not configured. */
export async function sendMail(to: string, content: { subject: string; text: string; html: string }): Promise<boolean> {
  const t = getTransporter();
  if (!t) return false;
  await t.sendMail({ from: `Bluestreak <${process.env.GMAIL_USER || 'preview@localhost'}>`, to, ...content });
  if (previewMode()) console.log(`📨 [MAIL_PREVIEW] to=${to} subject="${content.subject}"`);
  return true;
}
