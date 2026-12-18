import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { auditar } from '../auditoria/auditoria.service';
import { emitir } from '../../lib/eventos';
import { exigirOperacao } from '../rotinas/execucao.service';

/** Resolução manual: conclusão obrigatória, registrada no histórico e na auditoria. */
export async function resolverDivergencia(req: Request, id: string, conclusao: string) {
  const d = await prisma.divergencia.findUnique({ where: { id } });
  if (!d) throw erro.naoEncontrado('Divergência não encontrada.');
  await exigirOperacao(req, d.rotinaCompetenciaId);
  if (d.status !== 'ABERTA') throw erro.regra('Esta divergência já foi resolvida.', 'JA_RESOLVIDA');
  const texto = conclusao.trim();
  if (texto.length < 10) throw erro.requisicao('Informe a conclusão da verificação (mínimo de 10 caracteres).');
  const r = await prisma.divergencia.updateMany({
    where: { id, status: 'ABERTA' },
    data: { status: 'RESOLVIDA', resolucao: 'MANUAL', conclusao: texto, resolvidaEm: new Date(), resolvidaPorId: req.auth!.usuario.id, chaveAberta: null },
  });
  if (r.count === 0) throw erro.conflito('A divergência foi alterada por outra pessoa. Atualize a página.');
  await auditar({ req, acao: 'divergencia.resolvida', entidade: 'Divergencia', entidadeId: id, empresaId: d.empresaId, antes: { tipo: d.tipo, gravidade: d.gravidade, mensagem: d.mensagem }, depois: { conclusao: texto } });
  emitir('divergencia.resolvida', { divergenciaId: id, rotinaId: d.rotinaCompetenciaId, empresaId: d.empresaId, tipo: d.tipo, resolucao: 'MANUAL' });
}
