import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { formatarData } from '../../lib/datas';
import { ROTULO_TIPO_ENTREGA, rotuloCompetencia, type TipoEntrega } from '../../../../shared/dominio';
import { auditar, dadosDaRequisicao } from '../auditoria/auditoria.service';
import { gravarArquivo } from '../arquivos/arquivos.service';
import { storage } from '../arquivos/storage.service';
import type { ArquivoValidado } from '../arquivos/upload';
import { notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';
import { transicionar } from '../rotinas/rotinaStatus.service';
import { exigirOperacao } from '../rotinas/execucao.service';
import { emitir } from '../../lib/eventos';

export interface DadosEntrega {
  tipo: TipoEntrega;
  titulo: string;
  valorCentavos?: number | null;
  vencimento?: Date | null;
  observacao?: string | null;
}

const STATUS_QUE_PERMITEM_PUBLICAR = ['EM_ANDAMENTO', 'DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'];

function nomeRotina(r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) {
  return r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
}

/**
 * Publica uma entrega (guia, cálculo, recibo, relatório) com 1 ou mais arquivos.
 * A rotina passa para DISPONIVEL e os clientes com acesso a guias são notificados.
 */
export async function publicarEntrega(req: Request, rotinaId: string, dados: DadosEntrega, arquivos: ArquivoValidado[]) {
  await exigirOperacao(req, rotinaId);
  if (arquivos.length === 0) throw erro.requisicao('Anexe pelo menos um arquivo à entrega.');
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id: rotinaId },
    include: { tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, competencia: true, empresa: { select: { razaoSocial: true } } },
  });
  if (!STATUS_QUE_PERMITEM_PUBLICAR.includes(rc.status)) {
    throw erro.regra('Para publicar, a rotina precisa estar "Em andamento". Inicie a apuração primeiro.', 'STATUS_NAO_PERMITE_PUBLICAR');
  }
  const usuarioId = req.auth!.usuario.id;

  const chavesGravadas: string[] = [];
  const entrega = await prisma
    .$transaction(async (tx) => {
      const e = await tx.entrega.create({
        data: { ...dados, rotinaCompetenciaId: rc.id, empresaId: rc.empresaId, competenciaId: rc.competenciaId, publicadoPorId: usuarioId },
      });
      for (const a of arquivos) {
        const salvo = await gravarArquivo(
          a,
          { empresaId: rc.empresaId, competenciaId: rc.competenciaId, rotinaCompetenciaId: rc.id, entregaId: e.id, origem: 'ESCRITORIO', enviadoPorId: usuarioId },
          tx,
        );
        chavesGravadas.push(salvo.chaveArmazenamento);
      }
      if (rc.status !== 'DISPONIVEL') {
        await transicionar(tx, { rotinaId: rc.id, para: 'DISPONIVEL', ator: 'SISTEMA', usuarioId, req });
      } else {
        await tx.rotinaCompetencia.update({ where: { id: rc.id }, data: { disponibilizadoEm: new Date() } });
      }
      await auditar(
        { req, acao: 'entrega.publicada', entidade: 'Entrega', entidadeId: e.id, empresaId: rc.empresaId, depois: { ...dados, arquivos: arquivos.map((a) => ({ nome: a.nomeOriginal, sha256: a.sha256 })) } },
        tx,
      );
      return e;
    }, { timeout: 30_000 })
    .catch(async (e) => {
      // Desfaz arquivos gravados em disco se a transação falhar
      for (const c of chavesGravadas) await storage.remover(c).catch(() => undefined);
      throw e;
    });

  emitir('entrega.publicada', { entregaId: entrega.id, rotinaId: rc.id, empresaId: rc.empresaId, tipo: dados.tipo, valorCentavos: dados.valorCentavos ?? null });
  const destinatarios = await usuariosClienteComCapacidade(rc.empresaId, 'entrega.visualizar');
  const venc = dados.vencimento ? ` Vencimento: ${formatarData(dados.vencimento)}.` : '';
  await notificar(destinatarios, {
    tipo: 'ENTREGA_DISPONIVEL',
    titulo: `${ROTULO_TIPO_ENTREGA[dados.tipo]} disponível — ${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}`,
    mensagem: `${dados.titulo} (${rc.empresa.razaoSocial}) está disponível para download.${venc} Após baixar, confirme o recebimento no portal.`,
    link: `/empresas/${rc.empresaId}/rotinas/${rc.id}`,
    empresaId: rc.empresaId,
  });
  return entrega;
}

/** Cancela uma entrega publicada por engano. Sem entregas ativas, a rotina volta para EM_ANDAMENTO. */
export async function cancelarEntrega(req: Request, entregaId: string, motivo: string) {
  const entrega = await prisma.entrega.findUnique({ where: { id: entregaId } });
  if (!entrega) throw erro.naoEncontrado('Entrega não encontrada.');
  await exigirOperacao(req, entrega.rotinaCompetenciaId);
  if (entrega.canceladaEm) return;
  await prisma.$transaction(async (tx) => {
    await tx.entrega.update({ where: { id: entregaId }, data: { canceladaEm: new Date(), canceladaPorId: req.auth!.usuario.id, motivoCancelamento: motivo } });
    const ativas = await tx.entrega.count({ where: { rotinaCompetenciaId: entrega.rotinaCompetenciaId, canceladaEm: null } });
    if (ativas === 0) {
      await transicionar(tx, {
        rotinaId: entrega.rotinaCompetenciaId,
        para: 'EM_ANDAMENTO',
        ator: 'SISTEMA',
        usuarioId: req.auth!.usuario.id,
        justificativa: `Entrega cancelada: ${motivo}`,
        req,
        silenciosa: true,
      });
    }
    await auditar({ req, acao: 'entrega.cancelada', entidade: 'Entrega', entidadeId: entregaId, empresaId: entrega.empresaId, depois: { motivo } }, tx);
  });
  emitir('entrega.cancelada', { entregaId, rotinaId: entrega.rotinaCompetenciaId, empresaId: entrega.empresaId, motivo });
}

/**
 * Confirmação de recebimento pelo cliente (ciência — não é conclusão técnica).
 * Registra uma ConfirmacaoRecebimento por entrega ativa, com data/hora e IP.
 * O empresaId vem do middleware de acesso; a rotina precisa pertencer a ele.
 */
export async function confirmarRecebimento(req: Request, empresaId: string, rotinaId: string) {
  const rc = await prisma.rotinaCompetencia.findFirst({
    where: { id: rotinaId, empresaId },
    include: {
      entregas: { where: { canceladaEm: null }, select: { id: true } },
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
      competencia: true,
      empresa: { select: { razaoSocial: true, responsavelFiscalId: true } },
    },
  });
  if (!rc) throw erro.naoEncontrado('Rotina não encontrada.');
  if (rc.status === 'RECEBIMENTO_CONFIRMADO') return { jaConfirmada: true };
  if (rc.status !== 'DISPONIVEL' || rc.entregas.length === 0) throw erro.regra('Não há entrega disponível para confirmar nesta rotina.');

  const usuario = req.auth!.usuario;
  const { ip, userAgent } = dadosDaRequisicao(req);
  await prisma.$transaction(async (tx) => {
    for (const e of rc.entregas) {
      await tx.confirmacaoRecebimento.upsert({
        where: { entregaId_usuarioId: { entregaId: e.id, usuarioId: usuario.id } },
        create: { entregaId: e.id, usuarioId: usuario.id, ip, userAgent },
        update: {},
      });
    }
    await transicionar(tx, { rotinaId: rc.id, para: 'RECEBIMENTO_CONFIRMADO', ator: 'CLIENTE', usuarioId: usuario.id, req });
    await auditar({ req, acao: 'entrega.recebimento_confirmado', entidade: 'RotinaCompetencia', entidadeId: rc.id, empresaId, depois: { entregas: rc.entregas.map((e) => e.id) } }, tx);
  });

  emitir('entrega.recebimentoConfirmado', { rotinaId: rc.id, empresaId, usuarioId: usuario.id });
  const equipe = [rc.responsavelId, rc.empresa.responsavelFiscalId].filter((x): x is string => !!x);
  await notificar(equipe, {
    tipo: 'RECEBIMENTO_CONFIRMADO',
    titulo: `Recebimento confirmado — ${rc.empresa.razaoSocial}`,
    mensagem: `${usuario.nome} confirmou o recebimento de ${nomeRotina(rc)} (${rotuloCompetencia(rc.competencia)}).`,
    link: `/interno/rotinas/${rc.id}`,
    empresaId,
  });
  return { jaConfirmada: false };
}
