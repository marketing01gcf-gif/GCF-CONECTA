import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { hoje } from '../../lib/datas';
import { chaveCompetencia, descreverPreferencia, rotuloCompetencia, textoAlertaPreferencia, type StatusRotina } from '../../../../shared/dominio';
import { exigirResponsavelValido, podeOperarRotina, restritoACarteira } from '../acesso/acesso.service';
import { filtroCarteiraRotina } from './painel.service';
import { auditar } from '../auditoria/auditoria.service';
import { arquivoPublico } from '../arquivos/arquivos.service';
import { motivoAtraso } from './atraso';
import { ehRetrocesso, transicionarAgora, transicoesManuais } from './rotinaStatus.service';
import { solicitacoesInternas } from '../documentos/documentos.service';
import { emitir } from '../../lib/eventos';
import { etapaReal } from '../../../../shared/etapa';
import { guiaVencida, paraEtapa, situacaoDoComprovante } from '../pagamentos/pagamentos.regras';
import { calendariosPara, recalcularDatasRecomendadas } from '../preventivo/preventivo.service';
import { movimentoDaCompetencia } from '../movimento/semMovimento.service';
import { leiturasClienteDaRotina } from '../notificacoes/notificacoes.service';
import { documentosDaRotina, termosGuardados } from './documentosPrevistos.service';

/**
 * Carrega a rotina para a equipe, aplicando a visibilidade de carteira.
 * Retorna também se o usuário pode OPERAR (alterar status, publicar). O Gestor vê todas e não opera nenhuma (D319).
 */
export async function carregarRotinaInterna(req: Request, id: string) {
  const usuario = req.auth!.usuario;
  const rc = await prisma.rotinaCompetencia.findUnique({ where: { id }, select: { id: true, empresaId: true, competenciaId: true, responsavelId: true, status: true } });
  if (!rc) throw erro.naoEncontrado('Rotina não encontrada.');
  // D252: rotina de outra carteira não existe para o Fiscal (404, como no isolamento entre empresas)
  const podeOperar = await podeOperarRotina(usuario, rc);
  if (!podeOperar && restritoACarteira(req)) throw erro.naoEncontrado('Rotina não encontrada.');
  return { ...rc, podeOperar };
}

export async function exigirOperacao(req: Request, id: string) {
  const rc = await carregarRotinaInterna(req, id);
  if (!rc.podeOperar) throw erro.proibido('Esta rotina não está na sua carteira. Você pode visualizá-la, mas não alterá-la.');
  return rc;
}

export async function detalheInterno(req: Request, id: string) {
  const { podeOperar } = await carregarRotinaInterna(req, id);
  const r = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id },
    include: {
      empresa: {
        select: {
          id: true,
          razaoSocial: true,
          nomeFantasia: true,
          cnpj: true,
          regime: true,
          uf: true,
          municipio: true,
          preferenciaEntregaTipo: true,
          preferenciaEntregaValor: true,
          preferenciaEntregaObservacao: true,
          responsavelFiscal: { select: { id: true, nome: true } },
        },
      },
      tipoRotina: true,
      rotinaEmpresa: { select: { id: true, descricao: true, modalidade: true } },
      competencia: true,
      responsavel: { select: { id: true, nome: true } },
      historico: { include: { usuario: { select: { nome: true } } }, orderBy: { criadoEm: 'asc' } },
      entregas: {
        include: {
          arquivos: { include: { enviadoPor: { select: { nome: true } } } },
          publicadoPor: { select: { nome: true } },
          disponibilizadaPor: { select: { nome: true } },
          visualizadaPor: { select: { nome: true } },
          baixadaPor: { select: { nome: true } },
          pagamentoInformadoPor: { select: { nome: true } },
          pagamentoConferidoPor: { select: { nome: true } },
          pagamentoConfirmadoPor: { select: { nome: true } },
          comprovantes: { where: { removidoEm: null }, include: { enviadoPor: { select: { nome: true } } }, orderBy: { criadoEm: 'asc' } },
          historicoPagamento: { include: { usuario: { select: { nome: true } } }, orderBy: { criadoEm: 'asc' } },
          pedidos: { orderBy: { criadoEm: 'desc' }, include: { solicitadoPor: { select: { nome: true } } } },
          confirmacoes: { include: { usuario: { select: { nome: true, email: true } } }, orderBy: { criadoEm: 'asc' } },
        },
        orderBy: { publicadoEm: 'desc' },
      },
    },
  });
  // 8.8 — quem conferiu a guia importada (antes de publicar)
  const idsConferencia = [...new Set(r.entregas.map((e) => e.conferidaPorId).filter((x): x is string => !!x))];
  const conferentes = new Map((idsConferencia.length ? await prisma.usuario.findMany({ where: { id: { in: idsConferencia } }, select: { id: true, nome: true } }) : []).map((u) => [u.id, u.nome]));
  return {
    ...r,
    competenciaRotulo: rotuloCompetencia(r.competencia),
    atraso: motivoAtraso(r, hoje()),
    podeOperar,
    transicoes: podeOperar ? transicoesManuais(r.status as StatusRotina).filter((t) => !t.retrocesso || req.auth!.capacidades.has('rotina.reabrir')) : [],
    etapa: etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) }),
    alertaVencimento: (await calendariosPara([r.vencimentoFiscal]))(r.empresa).alertaVencimento(r.vencimentoFiscal),
    preferenciaEntrega: descreverPreferencia(r.empresa.preferenciaEntregaTipo, r.empresa.preferenciaEntregaValor),
    // Data recomendada vinda da preferência da empresa e guia ainda não disponibilizada (texto do documento, 8.7)
    alertaPreferencia:
      r.dataRecomendadaOrigem === 'PREFERENCIA' && !r.disponibilizadoEm
        ? textoAlertaPreferencia(r.empresa, r.empresa.preferenciaEntregaTipo, r.empresa.preferenciaEntregaValor, rotuloCompetencia(r.competencia))
        : null,
    entregas: r.entregas.map((e) => ({
      ...e,
      prontaParaEnvio: !e.canceladaEm && !e.disponibilizadaEm && !e.aguardandoConferencia,
      aguardandoConferencia: !e.canceladaEm && !e.disponibilizadaEm && e.aguardandoConferencia,
      conferidaPor: e.conferidaPorId ? { nome: conferentes.get(e.conferidaPorId) ?? '—' } : null,
      vencida: guiaVencida(e),
      ...situacaoDoComprovante(e),
      arquivos: e.arquivos.map(arquivoPublico),
      comprovantes: e.comprovantes.map(arquivoPublico),
    })),
    // D408 — o que o cliente deve receber nesta rotina e o que ainda falta
    documentosDaApuracao: documentosDaRotina(r, await termosGuardados(r.empresaId, [r.rotinaEmpresaId])),
    solicitacoes: await solicitacoesInternas(id),
    // 8.11 — sem movimento nesta competência (só interno)
    movimento: await movimentoDaCompetencia(r.empresaId, chaveCompetencia(r.competencia)),
    // Confirmação de leitura dos avisos do cliente ligados a esta rotina ("Li e estou ciente")
    leiturasCliente: await leiturasClienteDaRotina(id),
  };
}

export async function alterarStatusManual(req: Request, id: string, para: StatusRotina, justificativa?: string | null) {
  const rc = await exigirOperacao(req, id);
  // D545 — voltar a rotina é do Supervisor e do Administrador
  if (ehRetrocesso(rc.status as StatusRotina, para) && !req.auth!.capacidades.has('rotina.reabrir')) throw erro.proibido('Só o Supervisor ou o Administrador volta a situação da rotina.');
  const r = await transicionarAgora({ rotinaId: id, para, ator: 'INTERNO', usuarioId: req.auth!.usuario.id, justificativa, req });
  emitir('rotina.statusAlterado', { rotinaId: id, empresaId: rc.empresaId, de: rc.status, para, ator: 'INTERNO', usuarioId: req.auth!.usuario.id });
  return r;
}

export async function atualizarRotina(
  req: Request,
  id: string,
  dados: { observacoesInternas?: string | null; observacoesCliente?: string | null; inicioPrevisto?: Date | null; prazoInterno?: Date | null; vencimentoFiscal?: Date | null },
) {
  await exigirOperacao(req, id);
  const mudaData = dados.inicioPrevisto !== undefined || dados.prazoInterno !== undefined || dados.vencimentoFiscal !== undefined;
  if (mudaData && !req.auth!.capacidades.has('rotina.editarDatas')) throw erro.proibido('Só o Supervisor ou o Administrador muda as datas da rotina.');
  const atual = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } });
  // A tela envia as três datas juntas: só conta como alterada a data que mudou de fato
  const mudou = (k: 'prazoInterno' | 'vencimentoFiscal' | 'inicioPrevisto') => dados[k] !== undefined && (dados[k]?.getTime() ?? null) !== (atual[k]?.getTime() ?? null);
  // Prazo interno editado à mão: o recálculo da data recomendada não o altera mais (D112)
  await prisma.rotinaCompetencia.update({ where: { id }, data: { ...dados, ...(mudou('prazoInterno') ? { prazoInternoManual: true } : {}) } });
  const antes: Record<string, unknown> = {};
  for (const k of Object.keys(dados)) antes[k] = (atual as Record<string, unknown>)[k];
  await auditar({ req, acao: 'rotina.atualizada', entidade: 'RotinaCompetencia', entidadeId: id, empresaId: atual.empresaId, antes, depois: dados });
  if (mudou('vencimentoFiscal') || mudou('inicioPrevisto')) await recalcularDatasRecomendadas({ rotinaIds: [id] });
  return prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } });
}

export async function alterarResponsavel(req: Request, id: string, responsavelId: string | null) {
  const atual = await prisma.rotinaCompetencia.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Rotina não encontrada.');
  // D324 — quem já responde pode continuar; um novo responsável precisa ser de quem trabalha nas rotinas
  if (responsavelId && responsavelId !== atual.responsavelId) await exigirResponsavelValido(responsavelId);
  await prisma.rotinaCompetencia.update({ where: { id }, data: { responsavelId } });
  await auditar({ req, acao: 'rotina.responsavel_alterado', entidade: 'RotinaCompetencia', entidadeId: id, empresaId: atual.empresaId, antes: { responsavelId: atual.responsavelId }, depois: { responsavelId } });
}

/** Histórico por competência de uma empresa (ficha da empresa). */
/** `somenteCarteiraDe`: D252 — para o Fiscal, só as rotinas da carteira dele (a empresa pode ter rotinas de outro Fiscal). */
export async function historicoEmpresa(empresaId: string, somenteCarteiraDe?: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { AND: [{ empresaId }, somenteCarteiraDe ? filtroCarteiraRotina(somenteCarteiraDe) : {}] },
    include: {
      competencia: true,
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
      responsavel: { select: { nome: true } },
      _count: { select: { entregas: { where: { canceladaEm: null } } } },
    },
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }, { tipoRotina: { ordem: 'asc' } }],
    take: 500,
  });
  const dataHoje = hoje();
  return rotinas.map((r) => ({
    id: r.id,
    competencia: rotuloCompetencia(r.competencia),
    rotina: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome,
    status: r.status,
    responsavel: r.responsavel?.nome ?? null,
    prazoInterno: r.prazoInterno,
    vencimentoFiscal: r.vencimentoFiscal,
    disponibilizadoEm: r.disponibilizadoEm,
    confirmadoEm: r.confirmadoEm,
    entregas: r._count.entregas,
    atraso: motivoAtraso(r, dataHoje),
  }));
}
