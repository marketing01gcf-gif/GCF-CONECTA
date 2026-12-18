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

export type ModoEnvioEmails = 'desligado' | 'teste' | 'ligado';

/**
 * Chave ENVIO_EMAILS (Bloco 9). Para onde vai um e-mail endereçado a `original`:
 * desligado → não sai (null); teste → SEMPRE para EMAIL_TESTE; ligado → para o destinatário.
 * Sem SMTP configurado nada sai. O texto dos templates não muda em nenhum modo.
 */
export function destinoDoEmail(original: string): string | null {
  if (!env.SMTP_HOST) return null;
  if (env.modoEnvioEmails === 'ligado') return original;
  if (env.modoEnvioEmails === 'teste') return env.EMAIL_TESTE || null;
  return null;
}

/** Estado da chave para o aviso do Administrador e a página /saude. */
export function estadoEnvioEmails() {
  const modo = env.modoEnvioEmails as ModoEnvioEmails;
  const smtpConfigurado = !!env.SMTP_HOST;
  const emailTeste = env.EMAIL_TESTE || null;
  const origem = env.ENVIO_EMAILS ? 'ENVIO_EMAILS' : env.EMAIL_ATIVO ? 'EMAIL_ATIVO (legado)' : 'padrão';
  let descricao: string;
  let saem = false;
  if (modo === 'desligado') descricao = 'Nenhum e-mail sai do portal. As notificações dentro do portal continuam normalmente.';
  else if (!smtpConfigurado) descricao = `Modo "${modo}", mas o SMTP não está configurado (SMTP_HOST): nenhum e-mail sai.`;
  else if (modo === 'teste' && !emailTeste) descricao = 'Modo "teste" sem EMAIL_TESTE: nenhum e-mail sai até configurar o endereço de teste.';
  else if (modo === 'teste') {
    descricao = `TODOS os e-mails vão para ${emailTeste} (nenhum cliente recebe).`;
    saem = true;
  } else {
    descricao = 'Os e-mails saem para os destinatários reais.';
    saem = true;
  }
  return { modo, saem, smtpConfigurado, emailTeste, origem, descricao };
}

export const canalEmail: CanalNotificacao = {
  nome: 'email',
  ativo: () => destinoDoEmail('destinatario') !== null,
  async enviar(dest, msg) {
    const para = destinoDoEmail(dest.email);
    if (!para) return;
    const { assunto, html, texto } = renderizarEmail(dest.nome, msg);
    const teste = env.modoEnvioEmails === 'teste';
    await obterTransporte().sendMail({
      from: env.SMTP_FROM,
      to: para,
      subject: assunto,
      html,
      text: texto,
      // Modo teste: o destinatário original vai só no cabeçalho (o texto do e-mail não muda)
      headers: teste ? { 'X-GCF-Modo': 'teste', 'X-GCF-Destinatario-Original': dest.email } : undefined,
    });
    if (teste) console.info(`[email:teste] "${assunto}" redirecionado para EMAIL_TESTE`);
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

/**
 * Envio direto de e-mail transacional (recuperação de senha, convites).
 * Devolve true só quando o e-mail chegou ao DESTINATÁRIO REAL (modo "ligado"): no modo "teste"
 * ele vai para EMAIL_TESTE e a tela continua mostrando o link para a equipe repassar.
 */
export async function enviarEmailDireto(para: string, nome: string, msg: MensagemCanal): Promise<boolean> {
  if (!canalEmail.ativo()) {
    if (!env.producao && !env.teste) {
      console.info(`[email desativado] Para: ${para} | ${msg.titulo}\n${msg.mensagem}${msg.link ? `\nLink: ${msg.link}` : ''}`);
    }
    return false;
  }
  await canalEmail.enviar({ id: '', nome, email: para }, msg);
  return env.modoEnvioEmails === 'ligado';
}
