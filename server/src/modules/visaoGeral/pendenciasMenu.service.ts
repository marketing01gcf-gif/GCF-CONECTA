import type { Request } from 'express';
import type { PendenciasDoMenu } from '../../../../shared/dominio';
import { prisma } from '../../lib/prisma';
import { filtroCarteiraRotina, restritoACarteira } from '../acesso/acesso.service';
import { contarItensPendentes } from '../conferencia/conferencia.service';
import { contarGuiasAguardando } from '../lotes/guiasImportadas.service';
import { filtroGuiaParaReenviar } from '../pagamentos/pagamentos.regras';
import { filtroComprovanteParaBaixa } from '../pagamentos/comprovantes.service';
import { filtroAtrasadas } from '../rotinas/atraso';

/**
 * D517 — o que pede atenção em cada tela do menu da equipe, com o mesmo recorte e o mesmo número da tela.
 * Só entra o que a pessoa pode resolver: por isso o Gestor, que só consulta, não tem aviso nenhum.
 */
export async function pendenciasDoMenu(req: Request): Promise<PendenciasDoMenu> {
  const { usuario, capacidades: caps } = req.auth!;
  const restrito = restritoACarteira(req);
  const daCarteira = restrito ? filtroCarteiraRotina(usuario.id) : {};
  const seOpera = (cap: string, contar: () => Promise<number>) => (caps.has(cap as never) ? contar() : 0);

  const [atrasadas, guiasVencidas, comprovantes, guias, naoIdentificados, documentos, acessos] = await Promise.all([
    seOpera('rotina.alterarStatus', () => prisma.rotinaCompetencia.count({ where: { AND: [daCarteira, filtroAtrasadas()] } })),
    seOpera('entrega.publicar', () => prisma.entrega.count({ where: { ...filtroGuiaParaReenviar(), rotinaCompetencia: daCarteira } })),
    seOpera('pagamento.conferir', () => prisma.entrega.count({ where: { ...filtroComprovanteParaBaixa, rotinaCompetencia: daCarteira } })),
    seOpera('conferencia.operar', () => contarGuiasAguardando(req)),
    seOpera('conferencia.operar', () => contarItensPendentes(usuario.id, !restrito)),
    seOpera('documento.analisar', () => prisma.solicitacaoDocumento.count({ where: { status: 'EM_ANALISE', rotinaCompetencia: daCarteira } })),
    seOpera('vinculo.aprovar', () => prisma.vinculoUsuarioEmpresa.count({ where: { status: 'SOLICITADO' } })),
  ]);
  return { atrasadas, guiasVencidas, comprovantes, conferencia: guias + naoIdentificados, documentos, acessos };
}
