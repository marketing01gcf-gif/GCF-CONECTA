import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';

const CAMPOS_SENSIVEIS = new Set(['senha', 'senhaHash', 'mfaSegredo', 'tokenHash', 'codigoHash', 'token', 'codigo', 'senhaAtual', 'novaSenha']);
const LIMITE = 4000;

/** Remove campos sensíveis e limita o tamanho do resumo gravado na auditoria. */
export function resumir(dados: unknown): string | null {
  if (dados === undefined || dados === null) return null;
  const json = JSON.stringify(dados, (k, v) => (CAMPOS_SENSIVEIS.has(k) ? '[omitido]' : v));
  return json.length > LIMITE ? json.slice(0, LIMITE) + '…' : json;
}

export interface EventoAuditoria {
  req?: Request;
  usuarioId?: string | null;
  usuarioEmail?: string | null;
  acao: string;
  entidade?: string;
  entidadeId?: string | null;
  empresaId?: string | null;
  antes?: unknown;
  depois?: unknown;
}

export function dadosDaRequisicao(req?: Request) {
  if (!req) return { ip: null, userAgent: null };
  return { ip: req.ip ?? null, userAgent: (req.get('user-agent') ?? '').slice(0, 300) || null };
}

/**
 * Registra um evento de auditoria. Falhas ao auditar são logadas mas não
 * derrubam a operação principal — exceto quando executado dentro de uma transação (tx).
 */
export async function auditar(e: EventoAuditoria, tx?: Tx): Promise<void> {
  const { ip, userAgent } = dadosDaRequisicao(e.req);
  const usuario = e.req?.auth?.usuario;
  const data = {
    usuarioId: e.usuarioId !== undefined ? e.usuarioId : (usuario?.id ?? null),
    usuarioEmail: e.usuarioEmail !== undefined ? e.usuarioEmail : (usuario?.email ?? null),
    acao: e.acao,
    entidade: e.entidade ?? null,
    entidadeId: e.entidadeId ?? null,
    empresaId: e.empresaId ?? null,
    antes: resumir(e.antes),
    depois: resumir(e.depois),
    ip,
    userAgent,
  };
  if (tx) {
    await tx.auditLog.create({ data });
    return;
  }
  try {
    await prisma.auditLog.create({ data });
  } catch (err) {
    console.error('[auditoria] falha ao registrar evento', e.acao, err);
  }
}
