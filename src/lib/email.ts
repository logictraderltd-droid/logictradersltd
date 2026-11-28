import { Resend } from "resend";
import { createHmac } from "crypto";

let resendClient: Resend | null = null;

export function getResendClient() {
  if (!resendClient) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) throw new Error("RESEND_API_KEY is not configured.");
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export function getResendSender() {
  const sender = process.env.RESEND_FROM_EMAIL?.trim();
  if (!sender) throw new Error("RESEND_FROM_EMAIL is not configured.");
  return sender;
}

export function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= 254;
}

export function sanitizeEmailHtml(html: string) {
  let clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(iframe|object|embed|form|input|button|textarea|select)\b[^>]*>/gi, "")
    .replace(/<\/(iframe|object|embed|form|input|button|textarea|select)>/gi, "")
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(["']).*?\1/gi, "")
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*[^ >]+/gi, "")
    .replace(/(?:href|src)\s*=\s*(["'])\s*javascript:[\s\S]*?\1/gi, "");
  clean = clean.replace(/<!--[\s\S]*?-->/g, "");
  return clean.slice(0, 250000);
}

export function createUnsubscribeToken(email: string) {
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim();
  if (!secret) throw new Error("EMAIL_UNSUBSCRIBE_SECRET is not configured.");
  const encoded = Buffer.from(JSON.stringify({
    email: email.toLowerCase(),
    exp: Date.now() + 1000 * 60 * 60 * 24 * 365,
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}
