import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import { compararUrgencia, dataDaRotina, rotinaEmAberto, urgenciaDaEmpresa, type Urgencia } from '../../../../shared/urgencia';
import { filtroCarteiraRotina } from '../acesso/acesso.service';
import { motivoAtraso } from './atraso';

/**
 * D328 — ordem "primeiro o que é mais urgente" das listas de empresas da equipe. A regra fica em shared/urgencia.ts;
 * aqui está só o que depende do banco (as rotinas e a regra de atraso).
 */

interface DatasDaRotina {
  status: string;
  prazoInterno: Date | null;
  vencimentoFiscal: Date | null;
}

/** Urgência de cada empresa, a partir de uma consulta leve das rotinas. */
export function urgenciaPorEmpresa(rotinas: (DatasDaRotina & { empresaId: string })[], dataHoje: Date = hoje()): Map<string, Urgencia> {
  const porEmpresa = new Map<string, DatasDaRotina[]>();
  for (const r of rotinas) {
    const lista = porEmpresa.get(r.empresaId);
    if (lista) lista.push(r);
    else porEmpresa.set(r.empresaId, [r]);
  }
  return new Map([...porEmpresa].map(([id, lista]) => [id, urgenciaDaEmpresa(lista.map((r) => ({ ...r, atrasada: motivoAtraso(r, dataHoje) !== null })))]));
}

/** Dentro da empresa: as rotinas em aberto pela data e, depois, as concluídas (na ordem em que vieram). */
export function compararRotinas(a: DatasDaRotina, b: DatasDaRotina): number {
  const [abertaA, abertaB] = [rotinaEmAberto(a), rotinaEmAberto(b)];
  if (abertaA !== abertaB) return abertaA ? -1 : 1;
  if (!abertaA) return 0;
  const [x, y] = [dataDaRotina(a) ?? '9999', dataDaRotina(b) ?? '9999'];
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Rotina a rotina (lista sem agrupar): atrasadas, em aberto pela data e, no fim, as concluídas. */
export function compararLinhas(dataHoje: Date) {
  const urgencia = (r: DatasDaRotina) => urgenciaDaEmpresa([{ ...r, atrasada: motivoAtraso(r, dataHoje) !== null }]);
  return (a: DatasDaRotina, b: DatasDaRotina) => compararUrgencia(urgencia(a), urgencia(b));
}

const SEM_ROTINA_ABERTA: Urgencia = { faixa: 2, data: null };

/**
 * Comparador das empresas de um filtro, pelas rotinas em aberto de todas as competências. `somenteDe` é o Fiscal: só
 * contam as rotinas da carteira dele (D252), para a ordem não dizer nada sobre o que ele não vê.
 */
export async function comparadorPorUrgencia(empresa: Prisma.EmpresaWhereInput, somenteDe: string | null) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { AND: [{ empresa }, { status: { notIn: [...STATUS_CONCLUIDOS] } }, somenteDe ? filtroCarteiraRotina(somenteDe) : {}] },
    select: { empresaId: true, status: true, prazoInterno: true, vencimentoFiscal: true },
  });
  const urgencia = urgenciaPorEmpresa(rotinas);
  return (a: { id: string }, b: { id: string }) => compararUrgencia(urgencia.get(a.id) ?? SEM_ROTINA_ABERTA, urgencia.get(b.id) ?? SEM_ROTINA_ABERTA);
}
