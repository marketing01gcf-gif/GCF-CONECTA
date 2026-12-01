import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env';
import { renderizarEmail } from './templates';

/**
 * Canal de notificação plugável. O canal "in-app" é sempre gravado no banco
 * (notificacoes.service). Outros canais (e-mail hoje; WhatsApp no futuro)
 * implementam esta interface e são registrados em `canais`.
 */
export interface MensagemCanal {
  tipo: string;
  titulo: string;
  mensagem: string;
  link?: string | null;
}

export interface Destinatario {
  id: string;
  nome: string;
  email: string;
  telefone?: string | null;
}

export interface CanalNotificacao {
  nome: string;
  ativo(): boolean;
  enviar(destinatario: Destinatario, msg: MensagemCanal): Promise<void>;
}

let transporte: Transporter | null = null;

function obterTransporte(): Transporter {
  if (!transporte) {
    transporte = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporte;
}

export const canalEmail: CanalNotificacao = {
  nome: 'email',
  ativo: () => env.EMAIL_ATIVO && !!env.SMTP_HOST,
  async enviar(dest, msg) {
    const { assunto, html, texto } = renderizarEmail(dest.nome, msg);
    await obterTransporte().sendMail({ from: env.SMTP_FROM, to: dest.email, subject: assunto, html, text: texto });
  },
};

/** Exemplo de ponto de extensão (não implementado nesta versão). */
export const canalWhatsApp: CanalNotificacao = {
  nome: 'whatsapp',
  ativo: () => false,
  async enviar() {
    throw new Error('Canal WhatsApp não implementado nesta versão.');
  },
};

export const canais: CanalNotificacao[] = [canalEmail, canalWhatsApp];

/** Envio direto de e-mail transacional (recuperação de senha, convites). */
export async function enviarEmailDireto(para: string, nome: string, msg: MensagemCanal): Promise<boolean> {
  if (!canalEmail.ativo()) {
    if (!env.producao && !env.teste) {
      console.info(`[email desativado] Para: ${para} | ${msg.titulo}\n${msg.mensagem}${msg.link ? `\nLink: ${msg.link}` : ''}`);
    }
    return false;
  }
  await canalEmail.enviar({ id: '', nome, email: para }, msg);
  return true;
}
