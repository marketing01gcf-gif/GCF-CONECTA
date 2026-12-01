import { prisma } from '../lib/prisma';
import { obterConfig } from '../modules/config/config.service';
import { storage } from '../modules/arquivos/storage.service';
import { auditar } from '../modules/auditoria/auditoria.service';

/**
 * Política de retenção (LGPD): arquivos mais antigos que "retencao.anosArquivos".
 * - "retencao.exclusaoAutomatica" = falso (padrão): apenas relata quantos venceram.
 * - verdadeiro: remove o conteúdo do armazenamento e marca removidoEm (o registro e o hash
 *   permanecem para fins de auditoria).
 */
export async function executarRetencao(agora = new Date()) {
  const anos = await obterConfig('retencao.anosArquivos');
  const excluir = await obterConfig('retencao.exclusaoAutomatica');
  const corte = new Date(agora);
  corte.setFullYear(corte.getFullYear() - anos);
  const vencidos = await prisma.arquivo.findMany({ where: { removidoEm: null, criadoEm: { lt: corte } }, select: { id: true, chaveArmazenamento: true, empresaId: true }, take: 5000 });
  if (!excluir || vencidos.length === 0) {
    await auditar({ usuarioId: null, usuarioEmail: 'sistema', acao: 'retencao.verificada', depois: { anos, vencidos: vencidos.length, exclusaoAutomatica: excluir } });
    return { vencidos: vencidos.length, removidos: 0 };
  }
  let removidos = 0;
  for (const a of vencidos) {
    await storage.remover(a.chaveArmazenamento).catch(() => undefined);
    await prisma.arquivo.update({ where: { id: a.id }, data: { removidoEm: new Date() } });
    removidos++;
  }
  await auditar({ usuarioId: null, usuarioEmail: 'sistema', acao: 'retencao.executada', depois: { anos, removidos } });
  return { vencidos: vencidos.length, removidos };
}
