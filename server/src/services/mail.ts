import nodemailer, { type Transporter } from 'nodemailer';
import type { Config } from '../config/env.js';
import { logger } from '../lib/logger.js';

export interface Mail { to: string; subject: string; text: string; html?: string }

export interface Mailer {
  send(mail: Mail): Promise<void>;
  /** Test-only: every message handed to send(), in order. */
  readonly outbox: Mail[];
}

export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Wraps plain paragraphs in a minimal, escaped HTML body. Email copy is operational, not storefront content. */
export const htmlFromText = (text: string): string =>
  `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#222">${text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;

export function createMailer(config: Config): Mailer {
  const outbox: Mail[] = [];
  let transport: Transporter | undefined;
  if (config.smtp) {
    transport = nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined });
  }
  const from = config.smtp?.from ?? 'Gathered Ladle <no-reply@localhost>';
  return {
    outbox,
    async send(raw) {
      // Subjects can contain customer-supplied text; a newline there would let an attacker inject extra mail headers.
      const mail = { ...raw, subject: raw.subject.replace(/[\r\n\u2028\u2029]+/g, ' ').trim() };
      if (config.isTest) outbox.push(mail);
      if (!transport) {
        if (!config.isTest) logger.info('mail (no SMTP configured, not sent)', { to: mail.to, subject: mail.subject });
        return;
      }
      await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html ?? htmlFromText(mail.text) });
    },
  };
}

/** Fire-and-forget with logging: a mail failure must never fail the request that triggered it. */
export function sendQuietly(mailer: Mailer, mail: Mail): void {
  mailer.send(mail).catch((err: unknown) => logger.error('mail send failed', { to: mail.to, subject: mail.subject, error: String(err) }));
}
