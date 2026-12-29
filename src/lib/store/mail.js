// Store emails. Off until SMTP_HOST, SMTP_USER and SMTP_PASS are set; accounts then need no verification.
import nodemailer from "nodemailer";
import { getStoreConfig, publicUrl } from "./config.js";

const MAILS_PER_HOUR = 100; // the mailbox is shared with other apps; do not let sign-ups burn its reputation
let sent = [];
let transport;

export const mailOn = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && publicUrl());

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Sends one message with one link. Never throws: the caller's answer must not depend on it. */
export async function sendLink(to, { subject, intro, button, url, outro }) {
  const now = Date.now();
  sent = sent.filter((t) => now - t < 3600_000);
  if (sent.length >= MAILS_PER_HOUR) return console.error("[store] mail limit reached, message not sent");
  sent.push(now);
  try {
    const { storeName } = await getStoreConfig();
    const port = Number(process.env.SMTP_PORT) || 465;
    transport ||= nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 5000, greetingTimeout: 10_000, socketTimeout: 20_000,
    });
    await transport.sendMail({
      from: { name: storeName, address: process.env.SMTP_FROM || process.env.SMTP_USER }, to: { name: "", address: to }, subject: `${subject} ${storeName}`,
      text: `${intro}\n\n${url}\n\n${outro}`,
      html: `<div style="font-family:sans-serif;max-width:440px;line-height:1.5"><h2>${escapeHtml(storeName)}</h2><p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#ffcc0a;color:#17181c;text-decoration:none;font-weight:600">${escapeHtml(button)}</a></p><p style="color:#555;font-size:14px">${escapeHtml(outro)}</p></div>`,
    });
  } catch (e) {
    console.error("[store] mail failed:", e.code || e.message);
  }
}
