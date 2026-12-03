import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { auditar } from '../auditoria/auditoria.service';

/**
 * 8.4 — E-mails de contato da empresa ("e-mail utilizado nas comunicações/apurações como referência
 * de cadastro"). Servem SÓ para reconhecer o pedido de acesso de quem já fala com o escritório:
 * não recebem notificação nem e-mail do portal, e o e-mail de contato de uma empresa nunca é usado
 * para outra (a comparação é sempre com a lista da empresa do CNPJ pedido, e-mail inteiro, sem domínio).
 */

export const MAX_EMAILS_CONTATO = 20;
const FORMATO = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;

/** Normaliza (minúsculas, sem espaços, sem repetidos) e separa os inválidos. Aceita lista ou texto com ; , ou quebra de linha. */
export function normalizarEmailsContato(entrada: string[] | string | null | undefined): { emails: string[]; invalidos: string[] } {
  const brutos = Array.isArray(entrada) ? entrada : (entrada ?? '').split(/[;,\s]+/);
  const emails: string[] = [];
  const invalidos: string[] = [];
  for (const b of brutos) {
    const e = b.trim().toLowerCase();
    if (!e) continue;
    if (e.length > 254 || !FORMATO.test(e)) invalidos.push(b.trim());
    else if (!emails.includes(e)) emails.push(e);
  }
  return { emails, invalidos };
}

/** Valida a lista para gravar (erro 400 com os inválidos). */
export function exigirEmailsContatoValidos(entrada: string[] | string | null | undefined): string[] {
  const { emails, invalidos } = normalizarEmailsContato(entrada);
  if (invalidos.length) throw erro.requisicao(`E-mail(s) de contato inválido(s): ${invalidos.slice(0, 5).join(', ')}.`);
  if (emails.length > MAX_EMAILS_CONTATO) throw erro.requisicao(`Informe no máximo ${MAX_EMAILS_CONTATO} e-mails de contato por empresa.`);
  return emails;
}

export async function emailsContatoDaEmpresa(empresaId: string, db: Tx = prisma): Promise<string[]> {
  const lista = await db.emailContatoEmpresa.findMany({ where: { empresaId }, select: { email: true }, orderBy: { email: 'asc' } });
  return lista.map((e) => e.email);
}

/** Substitui a lista de e-mails de contato da empresa (auditado quando muda). */
export async function definirEmailsContato(req: Request | undefined, empresaId: string, entrada: string[] | string | null | undefined, db: Tx = prisma) {
  const novos = exigirEmailsContatoValidos(entrada);
  const atuais = await emailsContatoDaEmpresa(empresaId, db);
  const remover = atuais.filter((e) => !novos.includes(e));
  const incluir = novos.filter((e) => !atuais.includes(e));
  if (remover.length === 0 && incluir.length === 0) return atuais;
  if (remover.length) await db.emailContatoEmpresa.deleteMany({ where: { empresaId, email: { in: remover } } });
  for (const email of incluir) await db.emailContatoEmpresa.create({ data: { empresaId, email, criadoPorId: req?.auth?.usuario.id ?? null } });
  await auditar({ req, acao: 'empresa.emails_contato', entidade: 'Empresa', entidadeId: empresaId, empresaId, antes: { emails: atuais }, depois: { emails: [...novos].sort() } }, db);
  return [...novos].sort();
}

/** O e-mail (inteiro, sem diferenciar maiúsculas) está na lista de contatos DESTA empresa? */
export async function emailEhContatoDaEmpresa(empresaId: string, email: string, db: Tx = prisma): Promise<boolean> {
  const n = email.trim().toLowerCase();
  if (!n) return false;
  return (await db.emailContatoEmpresa.count({ where: { empresaId, email: n } })) > 0;
}

/** Para listas: quais pares (empresa, e-mail) conferem — uma consulta só. */
export async function paresQueConferem(pares: { empresaId: string | null; email: string }[]): Promise<Set<string>> {
  const validos = pares.filter((p): p is { empresaId: string; email: string } => !!p.empresaId);
  if (validos.length === 0) return new Set();
  const achados = await prisma.emailContatoEmpresa.findMany({
    where: { OR: validos.map((p) => ({ empresaId: p.empresaId, email: p.email.trim().toLowerCase() })) },
    select: { empresaId: true, email: true },
  });
  return new Set(achados.map((a) => `${a.empresaId}|${a.email}`));
}
