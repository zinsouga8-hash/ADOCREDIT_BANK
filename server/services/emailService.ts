import nodemailer, { Transporter } from 'nodemailer';
import {
  DEFAULT_NOREPLY_EMAIL,
  DEFAULT_NOREPLY_FROM,
  OFFICIAL_DOMAIN,
  env,
  isGmailOAuthConfigured,
  isResendConfigured,
  isSmtpConfigured,
  isStandardSmtpConfigured,
} from '../config/env.ts';

let transporter: Transporter | null = null;

export function getEmailProviderMode(): 'resend' | 'smtp' | 'gmail_oauth2' | 'unconfigured' {
  if (isResendConfigured) return 'resend';
  if (isStandardSmtpConfigured) return 'smtp';
  if (isGmailOAuthConfigured) return 'gmail_oauth2';
  return 'unconfigured';
}

function getTransporter(): Transporter | null {
  if (!isStandardSmtpConfigured && !isGmailOAuthConfigured) return null;
  if (!transporter) {
    if (isStandardSmtpConfigured) {
      transporter = nodemailer.createTransport({
        host: env.smtp.host,
        port: env.smtp.port,
        secure: env.smtp.secure,
        auth: {
          user: env.smtp.user,
          pass: env.smtp.pass,
        },
      });
    } else if (isGmailOAuthConfigured) {
      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: env.gmailOAuth.user,
          clientId: env.gmailOAuth.clientId,
          clientSecret: env.gmailOAuth.clientSecret,
          refreshToken: env.gmailOAuth.refreshToken,
        },
      });
    }
  }
  return transporter;
}

export interface EmailSendResult {
  sent: boolean;
  mode: 'resend' | 'smtp' | 'gmail_oauth2' | 'unconfigured';
  error?: string;
}

export async function sendBankEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<EmailSendResult> {
  const mode = getEmailProviderMode();

  if (mode === 'resend') {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resend.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.resend.from || DEFAULT_NOREPLY_FROM,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
          ...(params.replyTo ? { reply_to: params.replyTo } : {}),
        }),
      });
      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        console.error('[ADOCREDIT-RESEND-ERROR]', response.status, errBody);
        let resendMsg = '';
        try {
          const parsed = JSON.parse(errBody);
          resendMsg = String(parsed?.message || '');
        } catch {
          resendMsg = errBody;
        }
        const lower = resendMsg.toLowerCase();
        let friendlyError =
          'Échec de l’envoi via Resend. Vérifiez RESEND_API_KEY et votre domaine expéditeur dans Resend.';
        if (response.status === 401 || lower.includes('api key is invalid')) {
          friendlyError = 'Clé API Resend invalide ou révoquée. Vérifiez RESEND_API_KEY dans les variables serveur.';
        } else if (lower.includes('domain is not verified')) {
          friendlyError =
            `Le domaine d’expédition (${OFFICIAL_DOMAIN}) n’est pas encore vérifié dans Resend. Ajoutez et vérifiez vos enregistrements DNS sur Resend, ou utilisez temporairement RESEND_FROM=onboarding@resend.dev.`;
        } else if (lower.includes('only send testing emails to your own email address')) {
          friendlyError =
            `Mode test Resend actif (onboarding@resend.dev) : vérifiez le domaine ${OFFICIAL_DOMAIN} dans Resend pour envoyer des codes OTP à d’autres adresses e-mail.`;
        }
        return {
          sent: false,
          mode: 'resend',
          error: friendlyError,
        };
      }
      return { sent: true, mode: 'resend' };
    } catch (err: any) {
      console.error('[ADOCREDIT-RESEND-ERROR]', err?.message || err);
      return {
        sent: false,
        mode: 'resend',
        error: 'Échec réseau lors de la connexion à l’API Resend.',
      };
    }
  }

  const tx = getTransporter();
  if (!tx) {
    return {
      sent: false,
      mode: 'unconfigured',
      error:
        'Service e-mail non configuré sur le serveur. Ajoutez RESEND_API_KEY (recommandé) ou SMTP/Gmail OAuth2 dans Render.',
    };
  }

  const fromHeader = isStandardSmtpConfigured
    ? env.smtp.from || DEFAULT_NOREPLY_FROM
    : env.gmailOAuth.from || DEFAULT_NOREPLY_FROM;

  try {
    await tx.sendMail({
      from: fromHeader,
      to: params.to,
      replyTo: params.replyTo,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { sent: true, mode };
  } catch (err: any) {
    console.error('[ADOCREDIT-MAIL-ERROR]', err?.message || err);
    return {
      sent: false,
      mode,
      error: 'Échec technique lors de l’envoi de l’e-mail via le serveur configuré.',
    };
  }
}

export function buildInstitutionalEmailHtml(
  title: string,
  bodyParagraphs: string[],
  highlightCode?: string,
  summaryRows?: Array<{ label: string; value: string }>
): string {
  const safeParagraphs = bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;color:#0B1F3A;font-size:15px;line-height:1.6;">${escapeHtml(p)}</p>`
    )
    .join('');

  const codeBlock = highlightCode
    ? `<div style="margin:22px 0;padding:18px;background:#F4F6F9;border:1px solid #0B1F3A;border-radius:8px;text-align:center;">
         <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#142D4E;margin-bottom:6px;font-weight:600;">Code de vérification à usage unique</div>
         <div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#0B1F3A;">${escapeHtml(highlightCode)}</div>
       </div>`
    : '';

  const rowsBlock =
    summaryRows && summaryRows.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin:18px 0;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;">
          <tbody>
            ${summaryRows
              .map(
                (r) => `
              <tr>
                <td style="padding:10px 14px;background:#F4F6F9;color:#142D4E;font-size:13px;font-weight:600;border-bottom:1px solid #E2E8F0;width:42%;">${escapeHtml(r.label)}</td>
                <td style="padding:10px 14px;background:#FFFFFF;color:#0B1F3A;font-size:13px;border-bottom:1px solid #E2E8F0;">${escapeHtml(r.value)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  return `
  <div style="background:#F4F6F9;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;overflow:hidden;">
      <div style="background:#0B1F3A;padding:24px 28px;color:#FFFFFF;">
        <div style="font-size:19px;font-weight:700;letter-spacing:0.6px;">ADOCREDIT BANK</div>
        <div style="font-size:12px;color:#CBD5E1;margin-top:4px;">Banque numérique · ${escapeHtml(OFFICIAL_DOMAIN)}</div>
      </div>
      <div style="padding:28px;background:#FFFFFF;">
        <h2 style="margin:0 0 16px;color:#0B1F3A;font-size:20px;font-weight:700;">${escapeHtml(title)}</h2>
        ${safeParagraphs}
        ${codeBlock}
        ${rowsBlock}
        <hr style="border:none;border-top:1px solid #E2E8F0;margin:24px 0 16px;" />
        <p style="margin:0 0 8px;color:#0B1F3A;font-size:12px;line-height:1.5;">
          Service client : <a href="mailto:support@adocreditbank.online" style="color:#0B1F3A;font-weight:600;">support@adocreditbank.online</a> · WhatsApp : <a href="https://wa.me/33748270782" style="color:#0B1F3A;font-weight:600;">+33 7 48 27 07 82</a>
        </p>
        <p style="margin:0 0 6px;color:#64748B;font-size:12px;line-height:1.5;">
          ADOCREDIT BANK — 24 Avenue de l’Opéra, 75001 Paris, France.
        </p>
        <p style="margin:0;color:#64748B;font-size:12px;line-height:1.5;">
          Banque numérique. Ce message automatique est envoyé depuis ${escapeHtml(DEFAULT_NOREPLY_EMAIL)}. Ne communiquez jamais votre mot de passe, votre code PIN ou vos codes OTP à un tiers.
        </p>
      </div>
    </div>
  </div>`;
}

export async function sendInstitutionalNotification(params: {
  to: string;
  subject: string;
  title: string;
  paragraphs: string[];
  summaryRows?: Array<{ label: string; value: string }>;
  replyTo?: string;
}): Promise<EmailSendResult> {
  if (!isSmtpConfigured) {
    return {
      sent: false,
      mode: 'unconfigured',
      error: 'Service e-mail non configuré sur le serveur.',
    };
  }
  const textParts = [
    params.title,
    '',
    ...params.paragraphs,
    ...(params.summaryRows || []).map((r) => `${r.label} : ${r.value}`),
    '',
    'ADOCREDIT BANK — Banque numérique',
    'Support : support@adocreditbank.online | WhatsApp : +33 7 48 27 07 82',
    `Message automatique envoyé depuis ${DEFAULT_NOREPLY_EMAIL}`,
  ];
  return sendBankEmail({
    to: params.to,
    subject: params.subject,
    text: textParts.join('\n'),
    html: buildInstitutionalEmailHtml(params.title, params.paragraphs, undefined, params.summaryRows),
    replyTo: params.replyTo,
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
