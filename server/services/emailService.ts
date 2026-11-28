import nodemailer, { Transporter } from 'nodemailer';
import { env, isSmtpConfigured } from '../config/env.ts';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!isSmtpConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
    });
  }
  return transporter;
}

export interface EmailSendResult {
  sent: boolean;
  mode: 'smtp' | 'simulation_preview';
  error?: string;
}

export async function sendBankEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<EmailSendResult> {
  const tx = getTransporter();
  if (!tx) {
    console.info(`[ADOCREDIT-MAIL-SIM] To=${params.to} | Subject=${params.subject}`);
    return { sent: false, mode: 'simulation_preview' };
  }

  try {
    await tx.sendMail({
      from: env.smtp.from,
      to: params.to,
      replyTo: params.replyTo,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { sent: true, mode: 'smtp' };
  } catch (err: any) {
    console.error('[ADOCREDIT-MAIL-ERROR]', err?.message || err);
    return { sent: false, mode: 'smtp', error: 'Échec d’envoi SMTP' };
  }
}

export function buildInstitutionalEmailHtml(title: string, bodyParagraphs: string[], highlightCode?: string): string {
  const safeParagraphs = bodyParagraphs
    .map((p) => `<p style="margin:0 0 14px;color:#1E293B;font-size:15px;line-height:1.6;">${escapeHtml(p)}</p>`)
    .join('');

  const codeBlock = highlightCode
    ? `<div style="margin:22px 0;padding:18px;background:#F4F6F9;border:1px solid #CBD5E1;border-radius:8px;text-align:center;">
         <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#64748B;margin-bottom:6px;">Code de vérification à usage unique</div>
         <div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#0B1F3A;">${escapeHtml(highlightCode)}</div>
       </div>`
    : '';

  return `
  <div style="background:#F4F6F9;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
      <div style="background:#0B1F3A;padding:22px 28px;color:#FFFFFF;">
        <div style="font-size:18px;font-weight:700;letter-spacing:0.6px;">ADOCREDIT BANK</div>
        <div style="font-size:12px;color:#CBD5E1;margin-top:4px;">Plateforme bancaire de simulation · Siège fictif en France</div>
      </div>
      <div style="padding:28px;">
        <h2 style="margin:0 0 16px;color:#0B1F3A;font-size:20px;">${escapeHtml(title)}</h2>
        ${safeParagraphs}
        ${codeBlock}
        <hr style="border:none;border-top:1px solid #E2E8F0;margin:24px 0 16px;" />
        <p style="margin:0;color:#64748B;font-size:12px;line-height:1.5;">
          Environnement de test et de démonstration ADOCREDIT BANK. Aucune opération financière réelle n'est effectuée.
        </p>
      </div>
    </div>
  </div>`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
