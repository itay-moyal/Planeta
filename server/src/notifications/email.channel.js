import { config } from '../config.js';
import { AppError } from '../errors.js';
import { User } from '../models/user.model.js';

// Brevo transactional email API: POST /v3/smtp/email with the key in the `api-key` header.
// Source: https://developers.brevo.com/reference/sendtransacemail
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10_000;

export const emailConfigured = () => Boolean(config.brevoApiKey && config.emailFrom);

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Plain text and HTML versions of a reminder. Plant names are user-written, so they are escaped in the HTML.
// An email has no reply buttons: it links to the same /due screen the push notification opens.
export function buildEmail(message) {
  const dueLink = `${config.appUrl}${message.url}`;
  const settingsLink = `${config.appUrl}/settings`;
  const text = `${message.body}\n\nלמסך ההשקיה: ${dueLink}\n\nלשינוי או להפסקת התזכורות: ${settingsLink}`;
  const htmlContent = `<div dir="rtl" style="font-family:sans-serif;font-size:16px">
<p>${escapeHtml(message.body)}</p>
<p><a href="${escapeHtml(dueLink)}">למסך ההשקיה</a></p>
<p style="color:#666;font-size:13px"><a href="${escapeHtml(settingsLink)}">לשינוי או להפסקת התזכורות</a></p>
</div>`;
  return { subject: 'תזכורת השקיה מ-Planeta', textContent: text, htmlContent };
}

// Sends one email. Rejects (EMAIL_UNAVAILABLE) when it was not accepted, so the scheduler records the reminder as failed.
export async function sendEmail(to, content, fetchFn = fetch) {
  if (!emailConfigured()) throw new AppError('EMAIL_UNAVAILABLE');
  let res;
  try {
    res = await fetchFn(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': config.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: config.emailFromName, email: config.emailFrom }, to: [{ email: to }], ...content }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    console.error('Email send failed: no response'); // never log the address, the text or the key
    throw new AppError('EMAIL_UNAVAILABLE');
  }
  if (!res.ok) {
    console.error('Email send failed with status', res.status);
    throw new AppError('EMAIL_UNAVAILABLE');
  }
}

async function addressOf(userId) {
  const user = await User.findById(userId, 'email');
  return user?.email ?? null;
}

// The address always comes from the user's own record, never from the message or the client.
export function makeEmailChannel({ fetchFn = fetch, lookupAddress = addressOf } = {}) {
  return {
    name: 'email',
    async send(recipient, message) {
      const to = await lookupAddress(recipient.userId);
      if (!to) throw new AppError('EMAIL_UNAVAILABLE');
      await sendEmail(to, buildEmail(message), fetchFn);
    },
  };
}

export const emailChannel = makeEmailChannel();
