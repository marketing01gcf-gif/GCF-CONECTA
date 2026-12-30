import { prisma } from '../lib/prisma';
import { obterConfig } from '../modules/config/config.service';
import { auditar } from '../modules/auditoria/auditoria.service';

/** D609 — o que a rotina devolve e grava na auditoria quando alguém pede a exclusão automática. */
export const BLOQUEIO_DA_RETENCAO = 'Nada foi apagado: ainda não há outro lugar para guardar os arquivos.';

/**
 * Política de retenção (LGPD): arquivos mais antigos que "retencao.anosArquivos" (padrão: 6 anos, contados do envio).
 *
 * D609 — regra do T.I. de 30/12/2026: NADA é apagado sem estar guardado em outro lugar. O portal ainda não tem esse outro
 * lugar: o backup é rotativo (guarda só os BACKUP_MANTER mais recentes), então a cópia dele some em poucos dias. Por isso
 * a rotina só CONTA os arquivos que passaram do prazo e grava o número na auditoria. Ela não apaga nada, mesmo com
 * "retencao.exclusaoAutomatica" ligada: a opção está sem efeito.
 *
 * Para voltar a apagar é preciso, antes: o prazo definido pelo T.I. e um arquivo permanente, com a cópia de cada arquivo
 * conferida pelo hash antes da exclusão. Até lá a rotina também nasce pausada (D608).
 */
export async function executarRetencao(agora = new Date()) {
  const anos = await obterConfig('retencao.anosArquivos');
  const exclusaoPedida = await obterConfig('retencao.exclusaoAutomatica');
  const corte = new Date(agora);
  corte.setFullYear(corte.getFullYear() - anos);
  const vencidos = await prisma.arquivo.count({ where: { removidoEm: null, criadoEm: { lt: corte } } });
  const bloqueio = exclusaoPedida ? { bloqueio: BLOQUEIO_DA_RETENCAO } : {};
  await auditar({ usuarioId: null, usuarioEmail: 'sistema', acao: 'retencao.verificada', depois: { anos, vencidos, removidos: 0, exclusaoAutomatica: exclusaoPedida, ...bloqueio } });
  return { vencidos, removidos: 0, ...bloqueio };
}
