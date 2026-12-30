import nodemailer, { type Transporter } from 'nodemailer';
import { AppError } from './errors.js';

/**
 * E-mail por SMTP (`SMTP_URL` e `EMAIL_REMETENTE`). No computador de quem
 * desenvolve, aponte para o Mailpit: as mensagens ficam em uma caixa local e
 * não saem para ninguém.
 */
export interface Mensagem {
  para: string;
  assunto: string;
  texto: string;
}

/** Com `SMTP_URL=teste`, as mensagens ficam aqui em vez de sair. Só nos testes. */
export const caixaDeTeste: Mensagem[] = [];

let transporte: { url: string; t: Transporter } | undefined;

export async function enviarEmail(m: Mensagem): Promise<void> {
  const url = process.env.SMTP_URL;
  const from = process.env.EMAIL_REMETENTE;
  if (!url || !from) throw new AppError(503, 'O envio de e-mail ainda não foi configurado.', 'EMAIL_NAO_CONFIGURADO');
  if (url === 'teste') {
    caixaDeTeste.push(m);
    return;
  }
  if (transporte?.url !== url) {
    transporte = { url, t: nodemailer.createTransport(url, { connectionTimeout: 10_000, socketTimeout: 15_000 } as never) as Transporter };
  }
  await transporte.t.sendMail({ from, to: m.para, subject: m.assunto, text: m.texto });
}

/** 'maria@exemplo.com' -> 'm***@exemplo.com' */
export const mascararEmail = (e: string) => e.replace(/^(.)[^@]*/, '$1***');
