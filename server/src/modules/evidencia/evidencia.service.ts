import { prisma, type Tx } from '../../lib/prisma';
import type { Evidencia } from '../../../../shared/dominio';

/**
 * Evidência da rotina (Bloco 2.2) — ÚNICO ponto que grava RotinaCompetencia.evidencia.
 *
 * O sistema não confia no "concluído" de outro sistema: a evidência é o documento.
 * Prioridade (a primeira que se aplica):
 *  1. IDENTIFICADA    — existe entrega ativa (pronta para envio ou disponibilizada): documento compatível
 *                       conferido (CNPJ, competência e tipo) ou publicado manualmente pelo fiscal;
 *  2. DIVERGENTE      — há divergência aberta de documento incompatível para a rotina (Bloco 3/4);
 *  3. EM_CONFERENCIA  — há item pendente na área de conferência apontando para a rotina (Bloco 4);
 *  4. NAO_LOCALIZADA  — nenhum documento.
 */
export async function calcularEvidencia(tx: Tx, rotinaId: string): Promise<Evidencia> {
  const ativas = await tx.entrega.count({ where: { rotinaCompetenciaId: rotinaId, canceladaEm: null } });
  if (ativas > 0) return 'IDENTIFICADA';
  for (const verificar of verificadoresAdicionais) {
    const r = await verificar(tx, rotinaId);
    if (r) return r;
  }
  return 'NAO_LOCALIZADA';
}

/** Verificações registradas pelos módulos de divergências e conferência (evita dependência circular). */
type Verificador = (tx: Tx, rotinaId: string) => Promise<Evidencia | null>;
const verificadoresAdicionais: Verificador[] = [];
export function registrarVerificadorEvidencia(v: Verificador) {
  verificadoresAdicionais.push(v);
}

/** Recalcula e grava a evidência (só atualiza quando muda). */
export async function recalcularEvidencia(tx: Tx, rotinaId: string): Promise<Evidencia> {
  const nova = await calcularEvidencia(tx, rotinaId);
  await tx.rotinaCompetencia.updateMany({ where: { id: rotinaId, evidencia: { not: nova } }, data: { evidencia: nova, evidenciaAtualizadaEm: new Date() } });
  return nova;
}

export function recalcularEvidenciaAgora(rotinaId: string) {
  return prisma.$transaction((tx) => recalcularEvidencia(tx, rotinaId));
}
