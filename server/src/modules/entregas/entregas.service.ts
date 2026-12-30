import type { Request } from 'express';
import type { Arquivo } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError, erro } from '../../lib/erros';
import { formatarData } from '../../lib/datas';
import { ROTULO_TIPO_ENTREGA, rotuloCompetencia, type TipoEntrega } from '../../../../shared/dominio';
import { nomeTipoEntrega } from '../../../../shared/tiposEntrega';
import { auditar, dadosDaRequisicao } from '../auditoria/auditoria.service';
import { gravarArquivo } from '../arquivos/arquivos.service';
import { storage } from '../arquivos/storage.service';
import type { ArquivoValidado } from '../arquivos/upload';
import { avisarEquipeDaRotina, notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';
import { avisarClienteEmDia } from '../notificacoes/clienteEmDia.service';
import { transicionar } from '../rotinas/rotinaStatus.service';
import { carregarRotinaInterna, exigirOperacao } from '../rotinas/execucao.service';
import { recalcularEvidencia } from '../evidencia/evidencia.service';
import { emitir } from '../../lib/eventos';
import { substituirGuia, validarGuiaSubstituivel } from '../pagamentos/pagamentos.service';
import { filtroNaoRecolhida, motivoGuiaJaVencida } from '../pagamentos/pagamentos.regras';
import { exigirCnpjDaEmpresa } from '../isolamento/cnpjDocumento';
import { MENSAGEM_GUIA_COM_PAGAMENTO, guiaComPagamento } from '../../../../shared/guias';
import { comTrava, JANELA_DUPLICIDADE_MS } from '../../lib/trava';
import { tipoOferecidoNaRotina, type TipoDaEntrega } from './tiposEntrega.service';

export interface DadosEntrega {
  /** D507 — tipo do cadastro "Tipos de entrega", da lista da tributação: define a natureza e o nome que o cliente vê */
  tipoEntregaId?: string | null;
  /** Só a natureza (formato antigo da API, sem o cadastro de tipos) */
  tipo?: TipoEntrega;
  titulo: string;
  valorCentavos?: number | null;
  vencimento?: Date | null;
  observacao?: string | null;
  /** Guia válida desta rotina que a nova guia substitui (aplicado quando a nova fica visível ao cliente) */
  substituiEntregaId?: string | null;
}


/** Filtro Prisma: entrega VISÍVEL ao cliente (disponibilizada e não cancelada). */
export const ENTREGA_VISIVEL_AO_CLIENTE = { canceladaEm: null, disponibilizadaEm: { not: null } } as const;

/** Bloco 8.6 — visível ao cliente e ainda não aberta (nem visualizada nem baixada); substituída não conta. Ver `documentoNovo`. */
export const ENTREGA_NOVA_AO_CLIENTE = { ...ENTREGA_VISIVEL_AO_CLIENTE, visualizadaEm: null, baixadaEm: null, substituidaEm: null } as const;

/**
 * D331 — publicada, válida e sem confirmação de recebimento de ninguém da empresa. Inclui a que o cliente nem abriu: só se
 * confirma o que já foi aberto (D244).
 */
export const ENTREGA_NAO_CONFIRMADA = { ...ENTREGA_VISIVEL_AO_CLIENTE, substituidaEm: null, confirmacoes: { none: {} } } as const;

/**
 * D527 e D528 — por que esta guia vencida não pode ser publicada por esta pessoa (null: pode). O Supervisor e o Administrador
 * publicam com justificativa, que fica na auditoria.
 */
function impedimentoGuiaVencida(req: Request | null, e: Parameters<typeof motivoGuiaJaVencida>[0], justificativa?: string | null): string | null {
  const motivo = motivoGuiaJaVencida(e);
  return motivo && justificativa && req?.auth?.capacidades.has('entrega.publicarVencida') ? null : motivo;
}

function nomeRotina(r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) {
  return r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
}

const incluirRotinaNotificacao = {
  tipoRotina: { select: { nome: true } },
  rotinaEmpresa: { select: { descricao: true } },
  competencia: true,
  empresa: { select: { razaoSocial: true, cnpj: true } },
} as const;

/**
 * Publica uma entrega (guia, cálculo, recibo, relatório) com 1 ou mais arquivos.
 * - Padrão (publicação manual): nasce DISPONIBILIZADA — a rotina vai para DISPONIVEL e o cliente é notificado.
 * - `prontaParaEnvio`: fica preparada, sem aparecer ao cliente (sai com a guia, D542, ou o fiscal disponibiliza depois).
 */
export interface OpcoesPublicacao {
  prontaParaEnvio?: boolean;
  /** D528 — por que publicar uma guia que já venceu */
  justificativa?: string | null;
}

/** Publica (ou prepara) uma entrega. Uma de cada vez por rotina: o duplo clique não cria duas (Bloco 9). */
export async function publicarEntrega(req: Request, rotinaId: string, dados: DadosEntrega, arquivos: ArquivoValidado[], opcoes: OpcoesPublicacao = {}) {
  return comTrava(`entrega:${rotinaId}`, () => publicarEntregaSemTrava(req, rotinaId, dados, arquivos, opcoes));
}

/**
 * Bloco 9 — clique duplo / reenvio imediato: o MESMO pedido repetido (mesmo arquivo, mesmo tipo e mesmo título, nesta
 * rotina, há menos de 2 minutos, sem substituir nenhuma guia) com a entrega anterior intocada (não cancelada, não
 * substituída, sem pagamento informado). Roda depois das regras de negócio — quem já seria recusado por elas recebe a
 * mensagem delas. Republicar o mesmo arquivo com outro título, para substituir uma guia ou depois de qualquer mudança
 * na entrega anterior continua permitido (D199).
 */
async function exigirPublicacaoNaoRepetida(rotinaId: string, dados: DadosEntrega & TipoDaEntrega, arquivos: ArquivoValidado[]) {
  if (dados.substituiEntregaId) return;
  const repetida = await prisma.arquivo.findFirst({
    where: {
      rotinaCompetenciaId: rotinaId,
      sha256: { in: arquivos.map((a) => a.sha256) },
      criadoEm: { gte: new Date(Date.now() - JANELA_DUPLICIDADE_MS) },
      entrega: { canceladaEm: null, substituidaEm: null, pagamentoInformadoEm: null, tipo: dados.tipo, tipoEntregaId: dados.tipoEntregaId, titulo: dados.titulo },
    },
    select: { id: true },
  });
  if (repetida) throw erro.conflito('Esta entrega já foi publicada agora há pouco com o mesmo arquivo. Confira a lista de entregas da rotina antes de publicar de novo.');
}

/**
 * D542 — publicar a guia leva junto o que estava guardado à espera dela (extrato, recibo, declaração): o cliente recebe tudo
 * com um aviso só. Outra guia guardada, o que espera conferência e o que tem dados por confirmar ficam onde estão. Guia que sai
 * vencida (D528) não leva nada: o cliente não a vê. Se o cliente já tinha outra guia válida, nada esperava por esta.
 */
async function soltarGuardadosComAGuia(tx: Tx, rotinaId: string, guiaIds: string[], usuarioId: string | null, agora: Date, req?: Request) {
  if (guiaIds.length === 0) return [];
  const jaTinhaGuia = await tx.entrega.count({
    where: {
      rotinaCompetenciaId: rotinaId,
      tipo: 'GUIA',
      id: { notIn: guiaIds },
      ...ENTREGA_VISIVEL_AO_CLIENTE,
      AND: [filtroNaoRecolhida(), { OR: [{ substituidaEm: null }, { substituidaPorId: { in: guiaIds } }] }],
    },
  });
  if (jaTinhaGuia > 0) return [];
  const candidatos = await tx.entrega.findMany({
    where: { rotinaCompetenciaId: rotinaId, tipo: { not: 'GUIA' }, disponibilizadaEm: null, canceladaEm: null, aguardandoConferencia: false, sugestaoPendente: false },
    orderBy: { publicadoEm: 'asc' },
  });
  const soltos: typeof candidatos = [];
  for (const e of candidatos) {
    // Cancelado no meio do caminho não sai
    const { count } = await tx.entrega.updateMany({ where: { id: e.id, disponibilizadaEm: null, canceladaEm: null }, data: { disponibilizadaEm: agora, disponibilizadaPorId: usuarioId } });
    if (count === 0) continue;
    soltos.push(e);
    await auditar({ req, usuarioId, acao: 'entrega.disponibilizada', entidade: 'Entrega', entidadeId: e.id, empresaId: e.empresaId, depois: { titulo: e.titulo, tipo: e.tipo, juntoComAGuia: true } }, tx);
  }
  return soltos;
}

const emitirDisponibilizada = (e: { id: string; empresaId: string; tipo: string }, rotinaId: string, automatico = false) =>
  emitir('entrega.disponibilizada', { entregaId: e.id, rotinaId, empresaId: e.empresaId, tipo: e.tipo, automatico });

/** A natureza e o nome que ficam na entrega: do tipo escolhido no cadastro ou, no formato antigo, só a natureza. */
async function resolverTipo(rotinaId: string, d: Pick<DadosEntrega, 'tipo' | 'tipoEntregaId'>): Promise<TipoDaEntrega> {
  if (d.tipoEntregaId) return tipoOferecidoNaRotina(d.tipoEntregaId, rotinaId);
  if (!d.tipo) throw erro.requisicao('Escolha o tipo da entrega.');
  return { tipo: d.tipo, tipoEntregaId: null, tipoNome: null };
}

async function publicarEntregaSemTrava(req: Request, rotinaId: string, pedido: DadosEntrega, arquivos: ArquivoValidado[], opcoes: OpcoesPublicacao = {}) {
  await exigirOperacao(req, rotinaId);
  if (arquivos.length === 0) throw erro.requisicao('Anexe pelo menos um arquivo à entrega.');
  const dados = { ...pedido, ...(await resolverTipo(rotinaId, pedido)) };
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: incluirRotinaNotificacao });
  const pronta = !!opcoes.prontaParaEnvio;
  // Isolamento: PDF com CNPJ de outra empresa não entra na empresa da rotina (bloqueia e audita)
  await exigirCnpjDaEmpresa(
    req,
    { id: rc.empresaId, razaoSocial: rc.empresa.razaoSocial, cnpj: rc.empresa.cnpj },
    arquivos.map((a) => ({ nome: a.nomeOriginal, conteudo: a.conteudo, extensao: a.extensao })),
    { acao: pronta ? 'entrega.preparada' : 'entrega.publicada', rotinaId: rc.id },
  );
  // D527 — guardar para depois pode; publicar, só com a guia que o cliente vai ver
  const guia = { tipo: dados.tipo, vencimento: dados.vencimento ?? null, controlePagamento: true };
  const impedimento = pronta ? null : impedimentoGuiaVencida(req, guia, opcoes.justificativa);
  if (impedimento) throw erro.regra(impedimento, 'NOVO_VENCIMENTO');
  const saiVencida = !pronta && !!motivoGuiaJaVencida(guia);
  await exigirPublicacaoNaoRepetida(rotinaId, dados, arquivos);
  const usuarioId = req.auth!.usuario.id;
  const agora = new Date();

  const chavesGravadas: string[] = [];
  if (dados.substituiEntregaId && dados.tipo !== 'GUIA') throw erro.requisicao('Só uma guia pode substituir outra guia.');
  const { entrega, juntos } = await prisma
    .$transaction(
      async (tx) => {
        if (dados.substituiEntregaId) await validarGuiaSubstituivel(tx, rc.id, dados.substituiEntregaId);
        const e = await tx.entrega.create({
          data: {
            ...dados,
            rotinaCompetenciaId: rc.id,
            empresaId: rc.empresaId,
            competenciaId: rc.competenciaId,
            publicadoPorId: usuarioId,
            origem: 'MANUAL',
            conferencia: 'MANUAL',
            ...(pronta ? {} : { disponibilizadaEm: agora, disponibilizadaPorId: usuarioId }),
          },
        });
        for (const a of arquivos) {
          const salvo = await gravarArquivo(
            a,
            { empresaId: rc.empresaId, competenciaId: rc.competenciaId, rotinaCompetenciaId: rc.id, entregaId: e.id, origem: 'ESCRITORIO', enviadoPorId: usuarioId },
            tx,
          );
          chavesGravadas.push(salvo.chaveArmazenamento);
        }
        if (!pronta) {
          await levarParaDisponivel(tx, rc.id, usuarioId, req, { iniciar: true });
          if (dados.substituiEntregaId) await substituirGuia(tx, dados.substituiEntregaId, e.id, usuarioId, req);
        }
        const juntos = await soltarGuardadosComAGuia(tx, rc.id, !pronta && dados.tipo === 'GUIA' && !saiVencida ? [e.id] : [], usuarioId, agora, req);
        await recalcularEvidencia(tx, rc.id);
        await auditar(
          {
            req,
            acao: pronta ? 'entrega.preparada' : 'entrega.publicada',
            entidade: 'Entrega',
            entidadeId: e.id,
            empresaId: rc.empresaId,
            depois: { ...dados, prontaParaEnvio: pronta, ...(saiVencida ? { guiaVencida: true, justificativa: opcoes.justificativa } : {}), arquivos: arquivos.map((a) => ({ nome: a.nomeOriginal, sha256: a.sha256 })) },
          },
          tx,
        );
        return { entrega: e, juntos };
      },
      { timeout: 30_000 },
    )
    .catch(async (e) => {
      // Desfaz arquivos gravados em disco se a transação falhar
      for (const c of chavesGravadas) await storage.remover(c).catch(() => undefined);
      throw e;
    });

  if (pronta) {
    emitir('entrega.preparada', { entregaId: entrega.id, rotinaId: rc.id, empresaId: rc.empresaId, tipo: dados.tipo, origem: 'MANUAL' });
    return entrega;
  }
  emitir('entrega.publicada', { entregaId: entrega.id, rotinaId: rc.id, empresaId: rc.empresaId, tipo: dados.tipo, valorCentavos: dados.valorCentavos ?? null });
  for (const e of juntos) emitirDisponibilizada(e, rc.id);
  // D528 — o cliente não vê guia vencida (D520): avisá-lo levaria a uma página sem ela
  await notificarDisponibilizacao(rc, [...(saiVencida ? [] : [entrega]), ...juntos]);
  return entrega;
}

/**
 * Leva a rotina até DISPONIVEL pela máquina de estados (sempre pelo ator SISTEMA):
 * Programado/Documentos em análise → Em andamento → Disponível. Em "Aguardando cliente" a
 * decisão de iniciar a apuração é do fiscal — por isso bloqueia, a não ser que ele esteja anexando o documento agora (D521):
 * anexar já é a decisão, e o motivo fica no histórico.
 */
async function levarParaDisponivel(tx: Tx, rotinaId: string, usuarioId: string | null, req?: Request, { iniciar = false } = {}) {
  const atual = await tx.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { status: true } });
  if (atual.status === 'AGUARDANDO_CLIENTE' && iniciar) {
    await transicionar(tx, { rotinaId, para: 'EM_ANDAMENTO', ator: 'INTERNO', usuarioId, req, justificativa: 'Documento publicado antes de o cliente enviar tudo.' });
  } else if (atual.status === 'AGUARDANDO_CLIENTE') {
    throw erro.regra('A rotina aguarda documentos do cliente. Inicie a apuração (com justificativa) antes de disponibilizar.', 'AGUARDANDO_CLIENTE');
  }
  if (atual.status === 'PROGRAMADO' || atual.status === 'DOCUMENTOS_EM_ANALISE') {
    await transicionar(tx, { rotinaId, para: 'EM_ANDAMENTO', ator: 'SISTEMA', usuarioId, req });
  }
  if (atual.status === 'DISPONIVEL') {
    await tx.rotinaCompetencia.update({ where: { id: rotinaId }, data: { disponibilizadoEm: new Date() } });
  } else {
    await transicionar(tx, { rotinaId, para: 'DISPONIVEL', ator: 'SISTEMA', usuarioId, req });
  }
}

/** D553 — o que chegou, do jeito que o aviso diz: "Guia DAS", "Guia DAS e Extrato", "Guia DAS e mais 3 documentos". A guia vem primeiro. */
function nomesDoAviso(entregas: { tipo: string; tipoNome: string | null }[]): string {
  const [primeiro, ...outros] = [...entregas]
    .sort((a, b) => Number(b.tipo === 'GUIA') - Number(a.tipo === 'GUIA'))
    .map((e) => (e.tipo === 'OUTRO' && (!e.tipoNome || e.tipoNome === 'Outro documento') ? 'Documento' : nomeTipoEntrega(e)));
  if (outros.length === 0) return primeiro;
  if (outros.length === 1 && outros[0] !== primeiro) return `${primeiro} e ${outros[0]}`;
  return `${primeiro} e mais ${outros.length} documento${outros.length === 1 ? '' : 's'}`;
}

/** Notifica o cliente (um aviso por rotina) e marca as entregas como notificadas. */
async function notificarDisponibilizacao(
  rc: { id: string; empresaId: string; tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; competencia: { ano: number; mes: number }; empresa: { razaoSocial: string } },
  entregas: { id: string; tipo: string; tipoNome: string | null; titulo: string; vencimento: Date | null }[],
) {
  const destinatarios = await usuariosClienteComCapacidade(rc.empresaId, 'entrega.visualizar');
  if (destinatarios.length === 0 || entregas.length === 0) return;
  const primeira = entregas[0];
  // D542 — a guia que sai com outros documentos continua dizendo quando vence; com mais de uma data, cada guia diz a sua na tela
  const comVencimento = entregas.filter((e) => e.vencimento);
  const venc = comVencimento.length === 1 ? ` Vencimento: ${formatarData(comVencimento[0].vencimento)}.` : '';
  const titulos = entregas.map((e) => e.titulo).join(', ');
  const deOnde = `${entregas.length === 1 ? 'disponível' : 'disponíveis'} — ${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}`;
  await notificar(destinatarios, {
    tipo: 'ENTREGA_DISPONIVEL',
    titulo: `${entregas.length === 1 ? ROTULO_TIPO_ENTREGA[primeira.tipo as TipoEntrega] : 'Documentos'} ${deOnde}`,
    tituloNoPortal: `${nomesDoAviso(entregas)} ${deOnde}`,
    mensagem: `${titulos} (${rc.empresa.razaoSocial}) ${entregas.length === 1 ? 'está disponível' : 'estão disponíveis'} para download.${venc} Após baixar, confirme o recebimento no portal.`,
    link: `/empresas/${rc.empresaId}/rotinas/${rc.id}`,
    empresaId: rc.empresaId,
    capacidade: 'entrega.visualizar',
    rotinaIds: [rc.id],
    itensIds: entregas.map((e) => e.id),
  });
  await prisma.entrega.updateMany({ where: { id: { in: entregas.map((e) => e.id) }, notificadaEm: null }, data: { notificadaEm: new Date() } });
}

export interface ResultadoDisponibilizacao {
  disponibilizadas: number;
  /** `codigo`: o código do erro de negócio que impediu (ex.: GUIA_COM_PAGAMENTO, D345) */
  ignoradas: { entregaId: string; titulo: string; empresa: string; motivo: string; codigo?: string }[];
}

/**
 * Disponibiliza entregas "prontas para envio" (individualmente ou em lote).
 * Cada rotina é tratada numa transação própria: uma rotina com problema não impede as demais.
 * Entregas com valor/vencimento SUGERIDOS pela leitura do documento exigem `confirmarSugestoes`.
 */
export async function disponibilizarEntregas(
  req: Request | null,
  alvo: { entregaIds?: string[]; rotinaIds?: string[] },
  opcoes: { confirmarSugestoes?: boolean; automatico?: boolean; justificativa?: string | null } = {},
): Promise<ResultadoDisponibilizacao> {
  const candidatas = await prisma.entrega.findMany({
    where: {
      canceladaEm: null,
      disponibilizadaEm: null,
      OR: [...(alvo.entregaIds?.length ? [{ id: { in: alvo.entregaIds } }] : []), ...(alvo.rotinaIds?.length ? [{ rotinaCompetenciaId: { in: alvo.rotinaIds } }] : [])],
    },
    include: { rotinaCompetencia: { include: incluirRotinaNotificacao } },
  });
  const resultado: ResultadoDisponibilizacao = { disponibilizadas: 0, ignoradas: [] };
  const ignorar = (e: (typeof candidatas)[number], motivo: string, codigo?: string) =>
    resultado.ignoradas.push({ entregaId: e.id, titulo: e.titulo, empresa: e.rotinaCompetencia.empresa.razaoSocial, motivo, ...(codigo ? { codigo } : {}) });

  // Entregas pedidas que não estão prontas (já disponibilizadas, canceladas ou inexistentes)
  for (const id of alvo.entregaIds ?? []) {
    if (!candidatas.some((c) => c.id === id)) resultado.ignoradas.push({ entregaId: id, titulo: '—', empresa: '—', motivo: 'Entrega não está pronta para envio (já disponibilizada, cancelada ou inexistente).' });
  }

  const porRotina = new Map<string, typeof candidatas>();
  for (const e of candidatas) porRotina.set(e.rotinaCompetenciaId, [...(porRotina.get(e.rotinaCompetenciaId) ?? []), e]);

  const usuarioId = req?.auth?.usuario.id ?? null;
  for (const [rotinaId, entregas] of porRotina) {
    if (req) {
      const acesso = await carregarRotinaInterna(req, rotinaId).catch(() => null);
      if (!acesso?.podeOperar) {
        // D252: rotina de outra carteira "não existe" — sem título nem empresa na resposta
        for (const e of entregas) resultado.ignoradas.push({ entregaId: e.id, titulo: '—', empresa: '—', motivo: 'Entrega não está pronta para envio (já disponibilizada, cancelada ou inexistente).' });
        continue;
      }
    }
    const liberadas = entregas.filter((e) => {
      // 8.8 — documento importado só sai para o cliente pelo "Conferir e publicar" (quem e quando)
      if (e.aguardandoConferencia) {
        ignorar(e, 'Documento importado aguardando conferência: use "Conferir e publicar" na tela Conferir guias.');
        return false;
      }
      if (e.sugestaoPendente && !opcoes.confirmarSugestoes) {
        ignorar(e, 'Confirme o valor e o vencimento sugeridos pela leitura do documento.');
        return false;
      }
      const impedimento = impedimentoGuiaVencida(req, e, opcoes.justificativa);
      if (impedimento) {
        ignorar(e, impedimento, 'NOVO_VENCIMENTO');
        return false;
      }
      return true;
    });
    if (liberadas.length === 0) continue;
    const rc = liberadas[0].rotinaCompetencia;
    // Bloco 9: uma de cada vez por rotina e cada entrega "reivindicada" individualmente — o duplo clique
    // (ou duas pessoas) não disponibiliza, audita nem avisa o cliente duas vezes.
    let efetivas: typeof liberadas = [];
    let juntos: Awaited<ReturnType<typeof soltarGuardadosComAGuia>> = [];
    try {
      ({ efetivas, juntos } = await comTrava(`entrega:${rotinaId}`, () => disponibilizarDaRotina(rotinaId, liberadas, usuarioId, req, opcoes)));
    } catch (err) {
      if (!(err instanceof AppError)) console.error('[entregas] falha ao disponibilizar', err);
      const motivo = err instanceof AppError ? err.message : 'Falha ao disponibilizar. Tente novamente.';
      for (const e of liberadas) ignorar(e, motivo, err instanceof AppError ? err.codigo : undefined);
      continue;
    }
    for (const e of liberadas) if (!efetivas.includes(e)) ignorar(e, 'Entrega já disponibilizada (por outra pessoa ou por um clique duplo).');
    if (efetivas.length === 0) continue;
    resultado.disponibilizadas += efetivas.length;
    for (const e of [...efetivas, ...juntos]) emitirDisponibilizada(e, rotinaId, !!opcoes.automatico);
    await notificarDisponibilizacao(rc, [...efetivas.filter((e) => !motivoGuiaJaVencida(e)), ...juntos]);
  }
  return resultado;
}

type EntregaCandidata = Awaited<ReturnType<typeof prisma.entrega.findMany<{ include: { rotinaCompetencia: { include: typeof incluirRotinaNotificacao } } }>>>[number];

async function disponibilizarDaRotina(rotinaId: string, liberadas: EntregaCandidata[], usuarioId: string | null, req: Request | null, { automatico, justificativa }: { automatico?: boolean; justificativa?: string | null }) {
  const agora = new Date();
  return prisma.$transaction(
    async (tx) => {
      const efetivas: EntregaCandidata[] = [];
      for (const e of liberadas) {
        const r = await tx.entrega.updateMany({
          where: { id: e.id, disponibilizadaEm: null, canceladaEm: null, aguardandoConferencia: false },
          data: { disponibilizadaEm: agora, disponibilizadaPorId: usuarioId, sugestaoPendente: false },
        });
        if (r.count === 1) efetivas.push(e);
      }
      if (efetivas.length === 0) return { efetivas, juntos: [] };
      await levarParaDisponivel(tx, rotinaId, usuarioId, req ?? undefined);
      for (const e of efetivas) if (e.substituiEntregaId) await substituirGuia(tx, e.substituiEntregaId, e.id, usuarioId, req ?? undefined);
      const guias = efetivas.filter((e) => e.tipo === 'GUIA' && !motivoGuiaJaVencida(e)).map((e) => e.id);
      const juntos = await soltarGuardadosComAGuia(tx, rotinaId, guias, usuarioId, agora, req ?? undefined);
      await recalcularEvidencia(tx, rotinaId);
      for (const e of efetivas) {
        await auditar(
          {
            req: req ?? undefined,
            usuarioId,
            acao: automatico ? 'entrega.disponibilizada_automaticamente' : 'entrega.disponibilizada',
            entidade: 'Entrega',
            entidadeId: e.id,
            empresaId: e.empresaId,
            depois: { titulo: e.titulo, tipo: e.tipo, valorCentavos: e.valorCentavos, vencimento: e.vencimento, sugestaoConfirmada: e.sugestaoPendente, ...(motivoGuiaJaVencida(e) ? { guiaVencida: true, justificativa } : {}) },
          },
          tx,
        );
      }
      return { efetivas, juntos };
    },
    { timeout: 30_000 },
  );
}

/** Ajusta os dados de uma entrega ainda PRONTA PARA ENVIO (ex.: confirmar valor e vencimento sugeridos). */
export async function atualizarEntregaPronta(
  req: Request,
  entregaId: string,
  dados: Partial<DadosEntrega> & { confirmarSugestao?: boolean },
) {
  const e = await prisma.entrega.findUnique({ where: { id: entregaId } });
  if (!e) throw erro.naoEncontrado('Entrega não encontrada.');
  await exigirOperacao(req, e.rotinaCompetenciaId);
  if (e.canceladaEm) throw erro.regra('A entrega foi cancelada.');
  if (e.disponibilizadaEm) throw erro.regra('A entrega já está disponível ao cliente e não pode ser alterada. Cancele e publique uma nova.');
  const { confirmarSugestao, tipo, tipoEntregaId, ...campos } = dados;
  // D508 — o nome do tipo acompanha a natureza; sem mudança de tipo, a entrega guarda o que já tinha
  const novoTipo = tipoEntregaId || (tipo && tipo !== e.tipo) ? await resolverTipo(e.rotinaCompetenciaId, { tipo, tipoEntregaId }) : {};
  if (campos.substituiEntregaId) await validarGuiaSubstituivel(prisma, e.rotinaCompetenciaId, campos.substituiEntregaId);
  const atualizada = await prisma.entrega.update({
    where: { id: entregaId },
    data: { ...campos, ...novoTipo, ...(confirmarSugestao || campos.valorCentavos !== undefined || campos.vencimento !== undefined ? { sugestaoPendente: false } : {}) },
  });
  await auditar({ req, acao: 'entrega.ajustada', entidade: 'Entrega', entidadeId: entregaId, empresaId: e.empresaId, antes: { tipo: e.tipo, tipoNome: e.tipoNome, titulo: e.titulo, valorCentavos: e.valorCentavos, vencimento: e.vencimento }, depois: { ...dados, ...novoTipo } });
  return atualizada;
}

/** D346 — guia com pagamento informado não se cancela: ela fica guardada. Para cobrar a mais, publica-se uma guia complementar. */
export const erroGuiaPagaNaoCancela = (titulo: string) =>
  erro.conflito(`${MENSAGEM_GUIA_COM_PAGAMENTO} ("${titulo}"): ela fica guardada e não pode ser cancelada. Para cobrar um valor a mais, publique uma guia complementar ao lado dela.`, 'GUIA_COM_PAGAMENTO');

/**
 * Cancela uma entrega (pronta ou disponibilizada). Sem entrega válida visível ao cliente, a rotina volta para EM_ANDAMENTO.
 * D346 — guia com pagamento informado não se cancela (409), nem se o pagamento chegar no meio do cancelamento: a gravação
 * só acontece se a guia continuar sem pagamento. D347 — cancelar a guia nova NÃO reativa a antiga que ela substituiu.
 */
export async function cancelarEntrega(req: Request, entregaId: string, motivo: string) {
  const entrega = await prisma.entrega.findUnique({ where: { id: entregaId } });
  if (!entrega) throw erro.naoEncontrado('Entrega não encontrada.');
  await exigirOperacao(req, entrega.rotinaCompetenciaId);
  if (entrega.canceladaEm) return;
  if (guiaComPagamento(entrega)) throw erroGuiaPagaNaoCancela(entrega.titulo);
  const cancelou = await prisma.$transaction(async (tx) => {
    const { count } = await tx.entrega.updateMany({
      where: { id: entregaId, canceladaEm: null, OR: [{ tipo: { not: 'GUIA' } }, { pagamentoStatus: 'NAO_INFORMADO' }] },
      data: { canceladaEm: new Date(), canceladaPorId: req.auth!.usuario.id, motivoCancelamento: motivo },
    });
    if (count === 0) {
      const agora = await tx.entrega.findUniqueOrThrow({ where: { id: entregaId } });
      if (guiaComPagamento(agora)) throw erroGuiaPagaNaoCancela(agora.titulo);
      return false; // outro pedido cancelou ao mesmo tempo: nada a fazer
    }
    // D347 (GN3): a guia que esta substituíra continua substituída. Nunca volta a valer sozinha: o cliente não pode
    // ser levado a pagar uma guia velha. Se faltar guia, o fiscal publica outra.
    const visiveis = await tx.entrega.count({ where: { rotinaCompetenciaId: entrega.rotinaCompetenciaId, ...ENTREGA_VISIVEL_AO_CLIENTE, substituidaEm: null } });
    if (visiveis === 0) {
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
    await recalcularEvidencia(tx, entrega.rotinaCompetenciaId);
    await auditar({ req, acao: 'entrega.cancelada', entidade: 'Entrega', entidadeId: entregaId, empresaId: entrega.empresaId, depois: { motivo, estavaDisponivel: !!entrega.disponibilizadaEm } }, tx);
    return true;
  });
  if (!cancelou) return;
  emitir('entrega.cancelada', { entregaId, rotinaId: entrega.rotinaCompetenciaId, empresaId: entrega.empresaId, motivo });
}

/**
 * Confirmação de recebimento pelo cliente (ciência — não é conclusão técnica).
 * Registra uma ConfirmacaoRecebimento por entrega VISÍVEL, com data/hora e IP.
 * O empresaId vem do middleware de acesso; a rotina precisa pertencer a ele.
 */
export async function confirmarRecebimento(req: Request, empresaId: string, rotinaId: string) {
  const rc = await prisma.rotinaCompetencia.findFirst({
    where: { id: rotinaId, empresaId },
    include: { entregas: { where: { ...ENTREGA_VISIVEL_AO_CLIENTE, substituidaEm: null, ...filtroNaoRecolhida() }, select: { id: true, abertaEm: true, baixadaEm: true } } },
  });
  if (!rc) throw erro.naoEncontrado('Rotina não encontrada.');
  if (rc.status === 'RECEBIMENTO_CONFIRMADO') return { jaConfirmada: true };
  if (rc.status !== 'DISPONIVEL' || rc.entregas.length === 0) throw erro.regra('Não há entrega disponível para confirmar nesta rotina.');
  // Abrir/baixar não confirma; mas só se confirma o que já foi aberto (ajustes do supervisor, item 4)
  if (!rc.entregas.every(guiaAberta)) throw erro.regra('Abra ou baixe os documentos antes de confirmar o recebimento.');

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

  await avisarEquipeRecebimento(rc.id, empresaId, usuario);
  return { jaConfirmada: false };
}

/** Rotina com recebimento confirmado: evento e aviso à equipe. */
async function avisarEquipeRecebimento(rotinaId: string, empresaId: string, usuario: { id: string; nome: string }) {
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id: rotinaId },
    include: { tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, competencia: true, empresa: { select: { razaoSocial: true, responsavelFiscalId: true } } },
  });
  emitir('entrega.recebimentoConfirmado', { rotinaId: rc.id, empresaId, usuarioId: usuario.id });
  await avisarEquipeDaRotina(rc, {
    tipo: 'RECEBIMENTO_CONFIRMADO',
    titulo: `Recebimento confirmado — ${rc.empresa.razaoSocial}`,
    mensagem: `${usuario.nome} confirmou o recebimento de ${nomeRotina(rc)} (${rotuloCompetencia(rc.competencia)}).`,
    link: `/interno/rotinas/${rc.id}?aba=documentos`,
    empresaId,
  });
  // D615 — a confirmação pode ter fechado o mês da empresa sem pendência: o cliente recebe a mensagem (uma vez por empresa e por mês)
  await avisarClienteEmDia(rc.id);
}

// ─────────── Rastreio do cliente (visualizado / baixado) ───────────

/** Primeira visualização pelo cliente (abrir o detalhe da rotina ou pré-visualizar o arquivo). */
export async function registrarVisualizacao(usuarioId: string, entregaIds: string[]) {
  if (entregaIds.length === 0) return;
  await prisma.entrega.updateMany({
    where: { id: { in: entregaIds }, visualizadaEm: null, ...ENTREGA_VISIVEL_AO_CLIENTE },
    data: { visualizadaEm: new Date(), visualizadaPorId: usuarioId },
  });
}

/**
 * Download/pré-visualização de arquivo de entrega pelo cliente. Abrir ou baixar NÃO é confirmação de recebimento:
 * só marca a guia como "aberta" (abertaEm), o que libera o botão "Confirmar recebimento".
 */
export async function registrarAcessoArquivoCliente(usuarioId: string, arquivo: Pick<Arquivo, 'entregaId'>, inline: boolean) {
  if (!arquivo.entregaId) return;
  await prisma.entrega.updateMany({ where: { id: arquivo.entregaId, abertaEm: null }, data: { abertaEm: new Date() } });
  if (inline) return registrarVisualizacao(usuarioId, [arquivo.entregaId]);
  await prisma.entrega.updateMany({ where: { id: arquivo.entregaId, baixadaEm: null }, data: { baixadaEm: new Date(), baixadaPorId: usuarioId } });
  await prisma.entrega.update({ where: { id: arquivo.entregaId }, data: { downloads: { increment: 1 } } });
}

/** A guia já foi aberta pelo cliente (pré-visualizada ou baixada)? Dados anteriores à coluna abertaEm: vale o download. */
export function guiaAberta(e: { abertaEm?: Date | null; baixadaEm: Date | null }) {
  return !!(e.abertaEm ?? e.baixadaEm);
}

/**
 * Confirmação de recebimento de UMA guia/documento (ajustes do supervisor, item 4).
 * - só da empresa do acesso (empresaId do middleware): guia de outra empresa → 404, sem revelar que existe;
 * - só depois de a guia ter sido aberta ao menos uma vez (abrir/baixar não confirma sozinho);
 * - registra quem confirmou, data/hora e IP (ConfirmacaoRecebimento) e fica na auditoria;
 * - clique duplo (D405, B-5): grava uma vez e as duas respostas dizem que está confirmada;
 * - quando todas as entregas válidas da rotina estão confirmadas, a rotina passa a "Recebimento confirmado".
 */
export async function confirmarRecebimentoEntrega(req: Request, empresaId: string, entregaId: string) {
  const e = await prisma.entrega.findFirst({
    where: { id: entregaId, empresaId, ...ENTREGA_VISIVEL_AO_CLIENTE, substituidaEm: null, ...filtroNaoRecolhida() },
    select: { id: true, titulo: true, abertaEm: true, baixadaEm: true, rotinaCompetenciaId: true },
  });
  if (!e) throw erro.naoEncontrado('Documento não encontrado.');
  if (!guiaAberta(e)) throw erro.regra('Abra ou baixe o documento antes de confirmar o recebimento.');

  const usuario = req.auth!.usuario;
  const { ip, userAgent } = dadosDaRequisicao(req);
  const jaConfirmada = async () => {
    const existente = await prisma.confirmacaoRecebimento.findUnique({ where: { entregaId_usuarioId: { entregaId: e.id, usuarioId: usuario.id } } });
    return existente && { jaConfirmada: true, confirmadaEm: existente.criadoEm, confirmadaPor: usuario.nome, rotinaConcluida: false };
  };
  const antes = await jaConfirmada();
  if (antes) return antes;

  const rotinaConcluida = await prisma.$transaction(async (tx) => {
    const c = await tx.confirmacaoRecebimento.create({ data: { entregaId: e.id, usuarioId: usuario.id, ip, userAgent } });
    await auditar({ req, acao: 'entrega.recebimento_confirmado', entidade: 'Entrega', entidadeId: e.id, empresaId, depois: { entrega: e.titulo, confirmadaEm: c.criadoEm.toISOString() } }, tx);
    // Todas as entregas válidas da rotina confirmadas (por alguém da empresa) → a rotina fica "Recebimento confirmado"
    const rc = await tx.rotinaCompetencia.findUniqueOrThrow({
      where: { id: e.rotinaCompetenciaId },
      select: { id: true, status: true, entregas: { where: { ...ENTREGA_VISIVEL_AO_CLIENTE, substituidaEm: null, ...filtroNaoRecolhida() }, select: { _count: { select: { confirmacoes: true } } } } },
    });
    if (rc.status !== 'DISPONIVEL' || rc.entregas.some((x) => x._count.confirmacoes === 0)) return false;
    await transicionar(tx, { rotinaId: rc.id, para: 'RECEBIMENTO_CONFIRMADO', ator: 'CLIENTE', usuarioId: usuario.id, req });
    return true;
  }).catch((err: unknown) => {
    if ((err as { code?: string }).code === 'P2002') return null; // outro clique gravou primeiro (chave única)
    throw err;
  });
  if (rotinaConcluida === null) {
    const gravada = await jaConfirmada();
    if (gravada) return gravada;
    throw erro.conflito('Não foi possível confirmar o recebimento agora. Atualize a página e tente novamente.');
  }
  if (rotinaConcluida) await avisarEquipeRecebimento(e.rotinaCompetenciaId, empresaId, usuario);
  return { jaConfirmada: false, confirmadaEm: new Date(), confirmadaPor: usuario.nome, rotinaConcluida };
}
