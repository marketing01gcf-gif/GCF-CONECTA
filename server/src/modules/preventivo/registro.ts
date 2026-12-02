import type { Request } from 'express';
import type { Tx } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { auditar } from '../auditoria/auditoria.service';
import { naoAtendeuRecomendada } from './regras';

/**
 * Bloco 6.2 — entrega disponibilizada DEPOIS da data recomendada: registra "preferência não atendida"
 * (indicador e histórico da empresa). Chamado pela máquina de estados ao chegar em "Disponível" (o histórico
 * desta transição já foi gravado). Vale só a PRIMEIRA disponibilização: republicar (guia atualizada, substituição,
 * correção depois de um retrocesso) não gera nova ocorrência.
 */
export async function registrarDisponibilizacaoPreventiva(
  tx: Tx,
  r: { id: string; empresaId: string; dataRecomendada: Date | null; dataRecomendadaOrigem: string | null; recomendadaNaoAtendidaEm: Date | null },
  agora: Date,
  req?: Request,
) {
  if (r.recomendadaNaoAtendidaEm || !naoAtendeuRecomendada(r.dataRecomendada, hoje(agora))) return;
  const disponibilizacoes = await tx.historicoStatus.count({ where: { rotinaCompetenciaId: r.id, para: 'DISPONIVEL' } });
  if (disponibilizacoes > 1) return;
  await tx.rotinaCompetencia.update({ where: { id: r.id }, data: { recomendadaNaoAtendidaEm: agora } });
  await auditar(
    { req, acao: 'rotina.data_recomendada_nao_atendida', entidade: 'RotinaCompetencia', entidadeId: r.id, empresaId: r.empresaId, depois: { dataRecomendada: r.dataRecomendada, origem: r.dataRecomendadaOrigem, disponibilizadaEm: agora } },
    tx,
  );
}
