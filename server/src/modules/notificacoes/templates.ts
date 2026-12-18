import { env } from '../../config/env';
import type { MensagemCanal } from './canais';

/** Tipos de evento e texto introdutório do e-mail correspondente. */
export const TIPOS_NOTIFICACAO = {
  // Cliente
  DOCUMENTO_SOLICITADO: 'Há uma nova solicitação de documento para sua empresa.',
  COMPLEMENTO_SOLICITADO: 'A equipe fiscal precisa de um complemento ou substituição de documento.',
  ENTREGA_DISPONIVEL: 'Uma nova guia/entrega está disponível no portal.',
  VENCIMENTO_PROXIMO: 'Um vencimento está se aproximando.',
  PRAZO_DOCUMENTOS_PROXIMO: 'O prazo para envio de documentos está se aproximando.',
  VINCULO_APROVADO: 'Seu acesso a uma empresa foi aprovado.',
  VINCULO_RECUSADO: 'Sua solicitação de acesso foi analisada.',
  GUIA_VENCIDA: 'Uma guia venceu sem pagamento informado.',
  PAGAMENTO_RECUSADO: 'O escritório não pôde confirmar a informação de pagamento.',
  // Equipe
  ARQUIVO_RECEBIDO: 'Um cliente enviou um novo arquivo.',
  VINCULO_SOLICITADO: 'Há uma nova solicitação de acesso ao portal.',
  PRAZO_INTERNO_PROXIMO: 'Um prazo interno está se aproximando.',
  ROTINA_ATRASADA: 'Uma rotina está atrasada.',
  RECEBIMENTO_CONFIRMADO: 'Um cliente confirmou o recebimento de uma entrega.',
  COMPROVANTE_ANEXADO: 'Um cliente anexou o comprovante de pagamento de uma guia.',
  PEDIDO_NOVA_GUIA: 'Um cliente pediu uma nova guia (a anterior venceu sem pagamento).',
  DIVERGENCIA_CRITICA: 'Há divergência crítica entre o que o gestor atual informa e as evidências do portal.',
  DATA_RECOMENDADA: 'Há entregas perto da data recomendada sem documento identificado ou disponibilizado.',
  // Conta
  SENHA_RECUPERACAO: 'Recebemos um pedido para redefinir sua senha.',
  SENHA_DEFINICAO: 'Uma conta foi criada para você no Portal Fiscal GCF.',
  CONVITE: 'Você foi convidado(a) para acessar o Portal Fiscal GCF.',
  SISTEMA: '',
} as const;

export type TipoNotificacao = keyof typeof TIPOS_NOTIFICACAO;

function escapar(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function linkAbsoluto(link?: string | null): string | null {
  if (!link) return null;
  return link.startsWith('http') ? link : `${env.APP_URL}${link.startsWith('/') ? '' : '/'}${link}`;
}

export function renderizarEmail(nome: string, msg: MensagemCanal) {
  const intro = TIPOS_NOTIFICACAO[msg.tipo as TipoNotificacao] ?? '';
  const url = linkAbsoluto(msg.link);
  const assunto = `[Portal Fiscal GCF] ${msg.titulo}`;
  const texto = [
    `Olá, ${nome}.`,
    '',
    intro,
    msg.mensagem,
    '',
    url ? `Acesse: ${url}` : '',
    '',
    'Esta é uma mensagem automática do Portal de Acompanhamento Fiscal — Grupo Conceito Fiscal.',
    'Não responda este e-mail.',
  ]
    .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
    .join('\n');

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;max-width:560px">
<tr><td style="background:#0f4c81;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:bold">Portal Fiscal GCF</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px">Olá, ${escapar(nome)}.</p>
${intro ? `<p style="margin:0 0 12px">${escapar(intro)}</p>` : ''}
<p style="margin:0 0 12px;font-weight:bold">${escapar(msg.titulo)}</p>
<p style="margin:0 0 20px;white-space:pre-line">${escapar(msg.mensagem)}</p>
${url ? `<p style="margin:0 0 20px"><a href="${escapar(url)}" style="background:#0f4c81;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">Acessar o portal</a></p>` : ''}
<p style="margin:0;font-size:12px;color:#6b7280">Mensagem automática do Portal de Acompanhamento Fiscal — Grupo Conceito Fiscal. Não responda este e-mail.</p>
</td></tr></table></td></tr></table></body></html>`;

  return { assunto, html, texto };
}
