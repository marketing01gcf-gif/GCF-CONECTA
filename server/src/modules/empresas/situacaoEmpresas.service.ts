import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import { filtroCarteiraRotina } from '../acesso/acesso.service';
import { calendariosPara } from '../preventivo/preventivo.service';
import { empresasComAlerta } from '../movimento/semMovimento.service';
import { incluirLinhaPainel, linhaPainel } from '../rotinas/painel.service';
import { compararRotinas } from '../rotinas/urgencia';

/**
 * D328 — situação das empresas de uma página da lista de Empresas: as rotinas em aberto (todas as competências, no mesmo
 * formato do Painel), para a tela mostrar as etiquetas, o próximo vencimento e as rotinas ao abrir a linha.
 * `total` conta todas as rotinas, abertas ou não: com nenhuma em aberto, a tela sabe se está "tudo concluído" ou se a
 * empresa ainda não tem rotina. `somenteDe` é o Fiscal: só entra o que é da carteira dele (D252).
 */
export async function comSituacao<T extends { id: string }>(empresas: T[], somenteDe: string | null) {
  const visiveis: Prisma.RotinaCompetenciaWhereInput = {
    AND: [{ empresaId: { in: empresas.map((e) => e.id) } }, somenteDe ? filtroCarteiraRotina(somenteDe) : {}],
  };
  const [abertas, totais, semMovimento] = await Promise.all([
    prisma.rotinaCompetencia.findMany({
      where: { AND: [visiveis, { status: { notIn: [...STATUS_CONCLUIDOS] } }] },
      include: incluirLinhaPainel,
      orderBy: { tipoRotina: { ordem: 'asc' } },
    }),
    prisma.rotinaCompetencia.groupBy({ by: ['empresaId'], where: visiveis, _count: { _all: true } }),
    empresasComAlerta(),
  ]);
  abertas.sort(compararRotinas);
  const dataHoje = hoje();
  const calendario = await calendariosPara(abertas.map((r) => r.vencimentoFiscal));
  const total = new Map(totais.map((t) => [t.empresaId, t._count._all]));
  return empresas.map((e) => {
    const s = semMovimento.get(e.id);
    const alerta = s ? { meses: s.meses, desde: s.desde, ate: s.ate } : null;
    return {
      ...e,
      situacao: {
        total: total.get(e.id) ?? 0,
        semMovimento: alerta,
        rotinas: abertas.filter((r) => r.empresaId === e.id).map((r) => ({ ...linhaPainel(r, dataHoje, calendario), semMovimento: alerta })),
      },
    };
  });
}
