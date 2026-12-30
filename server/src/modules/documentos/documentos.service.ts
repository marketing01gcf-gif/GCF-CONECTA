import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { hoje } from '../../lib/datas';
import { chaveCompetencia, REGIMES, ROTULO_REGIME, rotuloCompetencia, STATUS_CONCLUIDOS, type Regime } from '../../../../shared/dominio';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { auditar } from '../auditoria/auditoria.service';
import { arquivoPublico, gravarArquivo } from '../arquivos/arquivos.service';
import { storage } from '../arquivos/storage.service';
import type { ArquivoValidado } from '../arquivos/upload';
import { avisarEquipeDaRotina, notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';
import { avisarClienteEmDia } from '../notificacoes/clienteEmDia.service';
import { transicionar } from '../rotinas/rotinaStatus.service';
import { exigirOperacao } from '../rotinas/execucao.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { prazoDeEnvio, prazoDoPedido } from '../rotinas/prazoCliente';
import { competenciaMaisRecente } from '../rotinas/competencias.service';
import { filtroArquivoDaCarteira, filtroResponsavelRotina, restritoACarteira } from '../acesso/acesso.service';
import { filtroBuscaEmpresa } from '../empresas/empresas.service';
import { NOME_OUTRO_DOCUMENTO } from './catalogo';
import { linkPedidosDoCliente } from './linkDocumentos';
import { emitir } from '../../lib/eventos';
import { conferirCnpjDoEnvioCliente, resumoCnpjParaAuditoria } from '../isolamento/cnpjDocumento';
import { comTrava, JANELA_DUPLICIDADE_MS } from '../../lib/trava';

/** Bloco 9 — o mesmo arquivo enviado de novo em menos de 2 minutos (clique duplo) não grava outra vez. */
async function exigirEnvioNaoRepetido(onde: Prisma.ArquivoWhereInput, sha256: string) {
  const repetido = await prisma.arquivo.findFirst({ where: { ...onde, sha256, origem: 'CLIENTE', criadoEm: { gte: new Date(Date.now() - JANELA_DUPLICIDADE_MS) } }, select: { id: true } });
  if (repetido) throw erro.conflito('Este arquivo acabou de ser enviado. Confira a lista de documentos antes de enviar de novo.');
}

/**
 * Regras de documentos:
 * - Cliente envia arquivo → solicitação vira EM_ANALISE.
 * - Quando TODAS as solicitações OBRIGATÓRIAS estão EM_ANALISE ou ACEITO, a rotina
 *   que estava AGUARDANDO_CLIENTE vai automaticamente para DOCUMENTOS_EM_ANALISE.
 * - Fiscal aceita → ACEITO. Pede complemento (motivo obrigatório) → COMPLEMENTO_SOLICITADO;
 *   se o documento for obrigatório, a rotina volta para AGUARDANDO_CLIENTE.
 * - A rotina só "espera o cliente" por documentos OBRIGATÓRIOS.
 */

const STATUS_RECEBIDOS = ['EM_ANALISE', 'ACEITO'];
const STATUS_QUE_ACEITAM_ENVIO = ['PENDENTE', 'COMPLEMENTO_SOLICITADO', 'EM_ANALISE'];
const STATUS_ROTINA_REABRE_PARA_CLIENTE = ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'];

/**
 * Recalcula efeitos automáticos na rotina após mudanças nas solicitações.
 * - Avanço: AGUARDANDO_CLIENTE → DOCUMENTOS_EM_ANALISE quando todas as obrigatórias foram recebidas.
 * - Retorno para AGUARDANDO_CLIENTE: SOMENTE em eventos explícitos (complemento pedido ou nova
 *   solicitação obrigatória) — assim não se desfaz a decisão do fiscal que iniciou a apuração
 *   com documentos pendentes.
 */
export async function reavaliarRotina(tx: Tx, rotinaId: string, usuarioId: string | null, req?: Request, opcoes: { reabrirParaCliente?: boolean } = {}) {
  const rc = await tx.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: { solicitacoes: { select: { obrigatorio: true, status: true } } } });
  const obrigatorias = rc.solicitacoes.filter((s) => s.obrigatorio);
  if (obrigatorias.length === 0) return;
  const todasRecebidas = obrigatorias.every((s) => STATUS_RECEBIDOS.includes(s.status));
  const todasAceitas = obrigatorias.every((s) => s.status === 'ACEITO');
  const algumaPendente = obrigatorias.some((s) => !STATUS_RECEBIDOS.includes(s.status));

  if (rc.status === 'AGUARDANDO_CLIENTE' && todasRecebidas) {
    await transicionar(tx, { rotinaId, para: 'DOCUMENTOS_EM_ANALISE', ator: 'SISTEMA', usuarioId, req });
  } else if (opcoes.reabrirParaCliente && algumaPendente && STATUS_ROTINA_REABRE_PARA_CLIENTE.includes(rc.status)) {
    await transicionar(tx, { rotinaId, para: 'AGUARDANDO_CLIENTE', ator: 'SISTEMA', usuarioId, req, silenciosa: true });
  }
  if (todasAceitas && !rc.docsAceitosEm) await tx.rotinaCompetencia.update({ where: { id: rotinaId }, data: { docsAceitosEm: new Date() } });
  if (!todasAceitas && rc.docsAceitosEm) await tx.rotinaCompetencia.update({ where: { id: rotinaId }, data: { docsAceitosEm: null } });
}

/**
 * Cria as solicitações de uma rotina recém-aberta a partir dos documentos exigidos.
 * `foraDoPortal` (D263 — empresa com "Pedir documentos ao cliente pelo portal" desligado): os documentos já nascem
 * ACEITOS como "recebido fora do portal", marcados pelo sistema (sem analista) — o cliente não recebe pedido nenhum.
 */
export async function gerarSolicitacoes(
  tx: Tx,
  rc: { id: string; empresaId: string; competenciaId: string; rotinaEmpresaId: string },
  usuarioId: string | null,
  opcoes: { foraDoPortal?: boolean } = {},
) {
  const exigidos = await tx.documentoExigido.findMany({ where: { rotinaEmpresaId: rc.rotinaEmpresaId, ativo: true, tipoDocumento: { ativo: true } }, include: { tipoDocumento: true } });
  for (const d of exigidos) {
    await tx.solicitacaoDocumento.create({
      data: {
        rotinaCompetenciaId: rc.id,
        empresaId: rc.empresaId,
        competenciaId: rc.competenciaId,
        tipoDocumentoId: d.tipoDocumentoId,
        documentoExigidoId: d.id,
        titulo: d.tipoDocumento.nome,
        instrucoes: d.instrucoes ?? d.tipoDocumento.descricao,
        obrigatorio: d.obrigatorio,
        criadoPorId: usuarioId,
        ...(opcoes.foraDoPortal ? { status: 'ACEITO', recebidoForaPortal: true, analisadoEm: new Date() } : {}),
      },
    });
  }
  return exigidos;
}

/**
 * D264 — pedido DISPENSADO pela empresa: marcado "recebido fora do portal" pelo sistema (sem analista) e nunca
 * enviado pelo cliente. A equipe vê; o cliente não (ele não tem nada a fazer com esse pedido).
 */
export const PEDIDO_DISPENSADO_PELA_EMPRESA: Prisma.SolicitacaoDocumentoWhereInput = { recebidoForaPortal: true, analisadoPorId: null, primeiroEnvioEm: null };

/**
 * D265 — "Pedir documentos ao cliente pelo portal" mudou e a equipe escolheu aplicar também às rotinas ainda não
 * concluídas da empresa (sem isso, a mudança vale só para as próximas competências).
 * - Desligado: os pedidos AUTOMÁTICOS (documento exigido da rotina) ainda pendentes viram "recebido fora do portal"
 *   (marcados pelo sistema). Pedidos avulsos da equipe continuam como estão.
 * - Ligado: os pedidos automáticos marcados assim pelo sistema, sem envio do cliente, voltam a pendente; a rotina
 *   volta a esperar o cliente quando ainda não passou da apuração, e o cliente recebe o aviso.
 */
export async function aplicarPedirDocumentosNasRotinasAbertas(req: Request, empresaId: string, pedir: boolean) {
  const usuarioId = req.auth!.usuario.id;
  const rotinas = await prisma.rotinaCompetencia.findMany({ where: { empresaId, status: { notIn: [...STATUS_CONCLUIDOS] } }, select: { id: true } });
  let documentos = 0;
  const afetadas: string[] = [];
  for (const r of rotinas) {
    await prisma.$transaction(async (tx) => {
      const n = pedir
        ? await tx.solicitacaoDocumento.updateMany({
            where: { AND: [{ rotinaCompetenciaId: r.id, documentoExigidoId: { not: null }, status: 'ACEITO' }, PEDIDO_DISPENSADO_PELA_EMPRESA] },
            data: { status: 'PENDENTE', recebidoForaPortal: false, analisadoEm: null },
          })
        : await tx.solicitacaoDocumento.updateMany({
            where: { rotinaCompetenciaId: r.id, documentoExigidoId: { not: null }, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } },
            data: { status: 'ACEITO', recebidoForaPortal: true, analisadoPorId: null, analisadoEm: new Date(), motivoRecusa: null },
          });
      if (n.count === 0) return;
      documentos += n.count;
      afetadas.push(r.id);
      await reavaliarRotina(tx, r.id, usuarioId, req, { reabrirParaCliente: pedir });
    });
  }
  await auditar({ req, acao: 'empresa.pedir_documentos_aplicado', entidade: 'Empresa', entidadeId: empresaId, empresaId, depois: { pedirDocumentosPortal: pedir, rotinas: afetadas.length, documentos } });
  if (pedir && documentos > 0) {
    const pendentes = await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: { in: afetadas }, status: 'PENDENTE' }, select: { id: true, rotinaCompetenciaId: true, titulo: true, obrigatorio: true, rotinaCompetencia: { select: { competencia: { select: { ano: true, mes: true } } } } } });
    // Um aviso só para todas as competências abertas: ele leva à mais antiga, que vence primeiro (a tela avisa das outras)
    const [maisAntiga] = pendentes.map((s) => s.rotinaCompetencia.competencia).sort((a, b) => a.ano - b.ano || a.mes - b.mes);
    const titulos = [...new Set(pendentes.map((s) => `• ${s.titulo}${s.obrigatorio ? '' : ' (opcional)'}`))];
    if (maisAntiga) await notificar(await usuariosClienteComCapacidade(empresaId, 'documento.enviar'), {
      tipo: 'DOCUMENTO_SOLICITADO',
      titulo: 'Documentos pedidos pelo escritório',
      mensagem: `Envie pelo portal os documentos abaixo:\n${titulos.join('\n')}`,
      link: linkPedidosDoCliente(empresaId, maisAntiga),
      empresaId,
      capacidade: 'documento.enviar',
      rotinaIds: [...new Set(pendentes.map((s) => s.rotinaCompetenciaId))],
      itensIds: pendentes.map((s) => s.id),
    });
  }
  return { rotinas: afetadas.length, documentos };
}

function nomeRotina(r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) {
  return r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
}

// ─────────────────────────── Cliente ───────────────────────────

/** Cliente envia arquivo para uma solicitação (com versionamento opcional). */
export async function enviarParaSolicitacao(
  req: Request,
  empresaId: string,
  solicitacaoId: string,
  arquivo: ArquivoValidado,
  substituiArquivoId?: string | null,
  opcoes: { confirmarCnpjDivergente?: boolean } = {},
) {
  return comTrava(`doc-cliente:${empresaId}`, () => enviarParaSolicitacaoSemTrava(req, empresaId, solicitacaoId, arquivo, substituiArquivoId, opcoes));
}

async function enviarParaSolicitacaoSemTrava(
  req: Request,
  empresaId: string,
  solicitacaoId: string,
  arquivo: ArquivoValidado,
  substituiArquivoId?: string | null,
  opcoes: { confirmarCnpjDivergente?: boolean } = {},
) {
  // empresaId vem do middleware (vínculo validado); a solicitação PRECISA ser desta empresa
  const sol = await prisma.solicitacaoDocumento.findFirst({
    where: { id: solicitacaoId, empresaId },
    include: { rotinaCompetencia: { include: { tipoRotina: true, rotinaEmpresa: true, competencia: true, empresa: { select: { razaoSocial: true, cnpj: true, responsavelFiscalId: true } } } } },
  });
  if (!sol) throw erro.naoEncontrado('Solicitação não encontrada.');
  if (!STATUS_QUE_ACEITAM_ENVIO.includes(sol.status)) throw erro.regra('Este documento já foi recebido e aceito pela equipe. Para enviar algo novo, use "Enviar outro documento".');

  if (substituiArquivoId) {
    const anterior = await prisma.arquivo.findFirst({ where: { id: substituiArquivoId, solicitacaoId: sol.id, empresaId }, include: { substituidoPor: { select: { id: true } } } });
    // Arquivo de outra solicitação/empresa: 404 (não revela que existe)
    if (!anterior) throw erro.naoEncontrado('Arquivo a substituir não encontrado nesta solicitação.');
    if (anterior.substituidoPor) throw erro.regra('Este arquivo já foi substituído por uma versão mais nova.');
  }

  const rc = sol.rotinaCompetencia;
  // PDF com CNPJ de outra empresa: avisa e exige confirmação explícita (não bloqueia)
  const empresaDoc = { id: empresaId, razaoSocial: rc.empresa.razaoSocial, cnpj: rc.empresa.cnpj };
  const cnpjArquivo = await conferirCnpjDoEnvioCliente(req, empresaDoc, arquivo, !!opcoes.confirmarCnpjDivergente);
  // Substituição repetida já é recusada acima ("já foi substituído"); aqui, o mesmo envio novo repetido
  if (!substituiArquivoId) await exigirEnvioNaoRepetido({ solicitacaoId: sol.id, empresaId }, arquivo.sha256);
  const usuario = req.auth!.usuario;
  let chave: string | null = null;
  const salvo = await prisma
    .$transaction(async (tx) => {
      const a = await gravarArquivo(
        arquivo,
        {
          empresaId,
          competenciaId: sol.competenciaId,
          rotinaCompetenciaId: sol.rotinaCompetenciaId,
          solicitacaoId: sol.id,
          tipoDocumentoId: sol.tipoDocumentoId,
          origem: 'CLIENTE',
          enviadoPorId: usuario.id,
          substituiId: substituiArquivoId ?? null,
        },
        tx,
      );
      chave = a.chaveArmazenamento;
      const agora = new Date();
      await tx.solicitacaoDocumento.update({
        where: { id: sol.id },
        data: { status: 'EM_ANALISE', primeiroEnvioEm: sol.primeiroEnvioEm ?? agora, ultimoEnvioEm: agora, analisadoEm: null, analisadoPorId: null },
      });
      await reavaliarRotina(tx, sol.rotinaCompetenciaId, usuario.id, req);
      await auditar(
        {
          req,
          acao: substituiArquivoId ? 'documento.substituido' : 'documento.enviado',
          entidade: 'Arquivo',
          entidadeId: a.id,
          empresaId,
          depois: { solicitacao: sol.titulo, nome: a.nomeOriginal, tamanho: a.tamanho, sha256: a.sha256, substitui: substituiArquivoId ?? null, ...resumoCnpjParaAuditoria(empresaDoc, cnpjArquivo) },
        },
        tx,
      );
      return a;
    }, { timeout: 30_000 })
    .catch(async (e) => {
      if (chave) await storage.remover(chave).catch(() => undefined);
      throw e;
    });

  emitir('documento.enviado', { solicitacaoId: sol.id, arquivoId: salvo.id, empresaId, rotinaId: sol.rotinaCompetenciaId, avulso: false });
  await avisarEquipeDaRotina(rc, {
    tipo: 'ARQUIVO_RECEBIDO',
    titulo: `Novo documento — ${rc.empresa.razaoSocial}`,
    mensagem: `${usuario.nome} enviou "${salvo.nomeOriginal}" para ${sol.titulo} (${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}).`,
    link: `/interno/documentos`,
    empresaId,
  });
  // D615 — era o último documento pedido do mês? O cliente recebe o agradecimento (uma vez por empresa e por mês)
  await avisarClienteEmDia(sol.rotinaCompetenciaId, { documentoEnviado: true });
  return arquivoPublico(salvo);
}

/** Envio avulso ("outro documento") vinculado a competência e rotina. */
export async function enviarAvulso(
  req: Request,
  empresaId: string,
  rotinaCompetenciaId: string,
  descricao: string,
  arquivo: ArquivoValidado,
  opcoes: { confirmarCnpjDivergente?: boolean } = {},
) {
  return comTrava(`doc-cliente:${empresaId}`, () => enviarAvulsoSemTrava(req, empresaId, rotinaCompetenciaId, descricao, arquivo, opcoes));
}

async function enviarAvulsoSemTrava(
  req: Request,
  empresaId: string,
  rotinaCompetenciaId: string,
  descricao: string,
  arquivo: ArquivoValidado,
  opcoes: { confirmarCnpjDivergente?: boolean } = {},
) {
  const rc = await prisma.rotinaCompetencia.findFirst({
    where: { id: rotinaCompetenciaId, empresaId },
    include: { tipoRotina: true, rotinaEmpresa: true, competencia: true, empresa: { select: { razaoSocial: true, cnpj: true, responsavelFiscalId: true } } },
  });
  if (!rc) throw erro.naoEncontrado('Rotina não encontrada.');
  const empresaDoc = { id: empresaId, razaoSocial: rc.empresa.razaoSocial, cnpj: rc.empresa.cnpj };
  const cnpjArquivo = await conferirCnpjDoEnvioCliente(req, empresaDoc, arquivo, !!opcoes.confirmarCnpjDivergente);
  const outro = await prisma.tipoDocumento.findUnique({ where: { nome: NOME_OUTRO_DOCUMENTO } });
  if (!outro) throw erro.regra('Tipo "Outro documento" não configurado.');
  await exigirEnvioNaoRepetido({ rotinaCompetenciaId, empresaId, solicitacao: { avulsa: true } }, arquivo.sha256);
  const usuario = req.auth!.usuario;
  const agora = new Date();
  let chave: string | null = null;
  const salvo = await prisma
    .$transaction(async (tx) => {
      const sol = await tx.solicitacaoDocumento.create({
        data: {
          rotinaCompetenciaId: rc.id,
          empresaId,
          competenciaId: rc.competenciaId,
          tipoDocumentoId: outro.id,
          titulo: descricao,
          obrigatorio: false,
          avulsa: true,
          origem: 'CLIENTE',
          status: 'EM_ANALISE',
          primeiroEnvioEm: agora,
          ultimoEnvioEm: agora,
          criadoPorId: usuario.id,
        },
      });
      const a = await gravarArquivo(
        arquivo,
        { empresaId, competenciaId: rc.competenciaId, rotinaCompetenciaId: rc.id, solicitacaoId: sol.id, tipoDocumentoId: outro.id, origem: 'CLIENTE', enviadoPorId: usuario.id },
        tx,
      );
      chave = a.chaveArmazenamento;
      await auditar({ req, acao: 'documento.enviado_avulso', entidade: 'Arquivo', entidadeId: a.id, empresaId, depois: { descricao, nome: a.nomeOriginal, sha256: a.sha256, ...resumoCnpjParaAuditoria(empresaDoc, cnpjArquivo) } }, tx);
      return a;
    })
    .catch(async (e) => {
      if (chave) await storage.remover(chave).catch(() => undefined);
      throw e;
    });
  emitir('documento.enviado', { solicitacaoId: salvo.solicitacaoId!, arquivoId: salvo.id, empresaId, rotinaId: rc.id, avulso: true });
  await avisarEquipeDaRotina(rc, {
    tipo: 'ARQUIVO_RECEBIDO',
    titulo: `Documento avulso — ${rc.empresa.razaoSocial}`,
    mensagem: `${usuario.nome} enviou "${salvo.nomeOriginal}" (${descricao}) para ${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}.`,
    link: `/interno/documentos`,
    empresaId,
  });
  return arquivoPublico(salvo);
}

/**
 * Central de Documentos do cliente numa competência: pedidos do escritório (o que falta enviar), meus envios
 * (o que o cliente mandou, com a situação) e — numa consulta à parte — guias e documentos do escritório.
 * `pendentesEmOutrasCompetencias` avisa de pedidos pendentes fora da competência aberta.
 * `pedirDocumentosPortal` (D263): desligado, a tela não mostra o botão "Enviar documento" (D295).
 */
export async function centralDocumentos(empresaId: string, competencia?: { ano: number; mes: number }) {
  const { pedirDocumentosPortal } = await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId }, select: { pedirDocumentosPortal: true } });
  const competencias = await prisma.competencia.findMany({
    where: { rotinas: { some: { empresaId } } },
    orderBy: [{ ano: 'desc' }, { mes: 'desc' }],
    take: 24,
  });
  const comp = competencia ? competencias.find((c) => c.ano === competencia.ano && c.mes === competencia.mes) : competencias[0];
  if (!comp) return { competencia: null, competencias: [], solicitacoes: [], rotinas: [], historico: [], pendentesEmOutrasCompetencias: [], pedirDocumentosPortal };

  const [solicitacoes, rotinas, historico, pendentesPorCompetencia] = await Promise.all([
    prisma.solicitacaoDocumento.findMany({
      // D264 — pedido dispensado pela empresa (recebido fora do portal pelo sistema) não aparece para o cliente
      where: { empresaId, competenciaId: comp.id, NOT: PEDIDO_DISPENSADO_PELA_EMPRESA },
      include: {
        rotinaCompetencia: { select: { id: true, status: true, inicioPrevisto: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } } },
        arquivos: { where: { removidoEm: null }, include: { enviadoPor: { select: { nome: true } }, substituidoPor: { select: { id: true } } }, orderBy: { criadoEm: 'desc' } },
      },
      orderBy: [{ obrigatorio: 'desc' }, { criadoEm: 'asc' }],
    }),
    prisma.rotinaCompetencia.findMany({
      where: { empresaId, competenciaId: comp.id },
      select: { id: true, status: true, inicioPrevisto: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, solicitacoes: { select: { status: true, obrigatorio: true, prazo: true } } },
      orderBy: { tipoRotina: { ordem: 'asc' } },
    }),
    prisma.arquivo.findMany({
      // D406 (DN3) — comprovante de pagamento é da guia (aba Guias, para quem vê guias), não um documento enviado
      where: { empresaId, competenciaId: comp.id, origem: 'CLIENTE', comprovanteEntregaId: null },
      include: { enviadoPor: { select: { nome: true } }, solicitacao: { select: { titulo: true, status: true } } },
      orderBy: { criadoEm: 'desc' },
      take: 200,
    }),
    prisma.solicitacaoDocumento.groupBy({
      by: ['competenciaId'],
      where: { empresaId, competenciaId: { not: comp.id }, origem: 'ESCRITORIO', status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } },
      _count: { _all: true },
    }),
  ]);
  const porId = new Map(competencias.map((c) => [c.id, c]));

  return {
    competencia: { chave: chaveCompetencia(comp), rotulo: rotuloCompetencia(comp) },
    competencias: competencias.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c) })),
    solicitacoes: solicitacoes.map((s) => ({
      id: s.id,
      titulo: s.titulo,
      instrucoes: s.instrucoes,
      obrigatorio: s.obrigatorio,
      avulsa: s.avulsa,
      /** ESCRITORIO (pedido da equipe ou da configuração) | CLIENTE (envio avulso do cliente) */
      origem: s.origem,
      /** D351 — até quando enviar: o prazo do pedido ou, sem ele, a data da rotina; null se não falta enviar */
      prazoEnvio: prazoDoPedido(s, s.rotinaCompetencia),
      status: s.status,
      motivoRecusa: s.status === 'COMPLEMENTO_SOLICITADO' ? s.motivoRecusa : null,
      /** D344 — data do aceite, para "Meus envios › Aceitos" (só leitura: o campo já existia no banco) */
      aceitoEm: s.status === 'ACEITO' ? s.analisadoEm : null,
      rotina: { id: s.rotinaCompetencia.id, nome: nomeRotina(s.rotinaCompetencia) },
      podeEnviar: STATUS_QUE_ACEITAM_ENVIO.includes(s.status),
      arquivos: s.arquivos.map((a) => ({ ...arquivoPublico(a), substituido: !!a.substituidoPor })),
    })),
    rotinas: rotinas.map((r) => ({ id: r.id, nome: nomeRotina(r), status: r.status, prazoEnvio: prazoDeEnvio(r) })),
    historico: historico.map((a) => ({ ...arquivoPublico(a), solicitacao: a.solicitacao?.titulo ?? null, status: a.solicitacao?.status ?? null })),
    pendentesEmOutrasCompetencias: pendentesPorCompetencia
      .map((p) => ({ c: porId.get(p.competenciaId), pendentes: p._count._all }))
      .filter((p): p is { c: NonNullable<typeof p.c>; pendentes: number } => !!p.c)
      .sort((a, b) => b.c.ano - a.c.ano || b.c.mes - a.c.mes)
      .map((p) => ({ chave: chaveCompetencia(p.c), rotulo: rotuloCompetencia(p.c), pendentes: p.pendentes })),
    pedirDocumentosPortal,
  };
}

/** Solicitações de uma rotina para o cliente (detalhe da rotina). */
export async function solicitacoesParaCliente(empresaId: string, rotinaId: string, caps: Set<CapacidadeExterna>) {
  if (!caps.has('documento.visualizar')) return undefined;
  const sols = await prisma.solicitacaoDocumento.findMany({
    // D264 — pedido dispensado pela empresa não aparece para o cliente
    where: { empresaId, rotinaCompetenciaId: rotinaId, NOT: PEDIDO_DISPENSADO_PELA_EMPRESA },
    include: { rotinaCompetencia: { select: { status: true, inicioPrevisto: true } }, arquivos: { where: { removidoEm: null }, orderBy: { criadoEm: 'desc' } } },
    orderBy: [{ obrigatorio: 'desc' }, { criadoEm: 'asc' }],
  });
  return sols.map((s) => ({
    id: s.id,
    titulo: s.titulo,
    instrucoes: s.instrucoes,
    obrigatorio: s.obrigatorio,
    /** D351 — até quando enviar: o prazo do pedido ou, sem ele, a data da rotina; null se não falta enviar */
    prazoEnvio: prazoDoPedido(s, s.rotinaCompetencia),
    status: s.status,
    motivoRecusa: s.status === 'COMPLEMENTO_SOLICITADO' ? s.motivoRecusa : null,
    arquivos: s.arquivos.map(arquivoPublico),
  }));
}

// ─────────────────────────── Equipe ───────────────────────────

async function carregarSolicitacaoOperavel(req: Request, id: string) {
  const sol = await prisma.solicitacaoDocumento.findUnique({
    where: { id },
    include: { rotinaCompetencia: { include: { tipoRotina: true, rotinaEmpresa: true, competencia: true, empresa: { select: { razaoSocial: true } } } } },
  });
  if (!sol) throw erro.naoEncontrado('Solicitação não encontrada.');
  await exigirOperacao(req, sol.rotinaCompetenciaId);
  return sol;
}

/**
 * D352 — só a primeira análise vale. Chamada quando o documento já não está mais como quem clicou via: a mesma pessoa
 * repetindo a mesma ação (clique duplo) termina aqui sem erro e sem gravar de novo; qualquer outro caso recebe 409.
 */
async function conferirAnaliseRepetida(id: string, usuarioId: string, acao: { status: 'ACEITO' } | { status: 'COMPLEMENTO_SOLICITADO'; motivo: string }) {
  const atual = await prisma.solicitacaoDocumento.findUnique({
    where: { id },
    select: { status: true, motivoRecusa: true, analisadoPorId: true, analisadoPor: { select: { nome: true } } },
  });
  if (!atual) throw erro.naoEncontrado('Solicitação não encontrada.');
  const mesmaAcao = atual.status === acao.status && (acao.status === 'ACEITO' || atual.motivoRecusa === acao.motivo);
  if (mesmaAcao && atual.analisadoPorId === usuarioId) return;
  throw erro.conflito(
    atual.analisadoPor ? `Este documento já foi analisado por ${atual.analisadoPor.nome}.` : 'Este documento mudou desde que você abriu a tela. Confira a situação atual.',
    'DOCUMENTO_JA_ANALISADO',
  );
}

export async function aceitarSolicitacao(req: Request, id: string, recebidoForaPortal: boolean) {
  const sol = await carregarSolicitacaoOperavel(req, id);
  // "Recebido fora do portal" é uma ação explícita e vale também com um complemento pedido
  if (sol.status === 'ACEITO' || (sol.status === 'COMPLEMENTO_SOLICITADO' && !recebidoForaPortal)) {
    return conferirAnaliseRepetida(id, req.auth!.usuario.id, { status: 'ACEITO' });
  }
  if (sol.status !== 'EM_ANALISE' && !recebidoForaPortal) {
    throw erro.regra('Não há arquivo enviado para analisar. Se o documento chegou por outro canal, marque "recebido fora do portal".');
  }
  const usuarioId = req.auth!.usuario.id;
  const valeu = await prisma.$transaction(async (tx) => {
    // D352 — só grava se ninguém analisou (nem o cliente enviou) depois da leitura acima
    const { count } = await tx.solicitacaoDocumento.updateMany({
      where: { id, status: sol.status },
      data: { status: 'ACEITO', motivoRecusa: null, analisadoPorId: usuarioId, analisadoEm: new Date(), recebidoForaPortal: sol.status !== 'EM_ANALISE' && recebidoForaPortal },
    });
    if (count === 0) return false;
    await reavaliarRotina(tx, sol.rotinaCompetenciaId, usuarioId, req);
    await auditar({ req, acao: 'documento.aceito', entidade: 'SolicitacaoDocumento', entidadeId: id, empresaId: sol.empresaId, antes: { status: sol.status }, depois: { status: 'ACEITO', recebidoForaPortal } }, tx);
    return true;
  });
  if (!valeu) return conferirAnaliseRepetida(id, usuarioId, { status: 'ACEITO' });
  emitir('documento.analisado', { solicitacaoId: id, empresaId: sol.empresaId, rotinaId: sol.rotinaCompetenciaId, resultado: 'ACEITO' });
  // D615 — o aceite pode ter tirado a última pendência do mês (documento recebido fora do portal)
  await avisarClienteEmDia(sol.rotinaCompetenciaId);
}

/** `documentoAceito` (D352): quem pede viu o documento já aceito e quer o complemento mesmo assim; sem isso, aceito é 409. */
export async function solicitarComplemento(req: Request, id: string, motivo: string, documentoAceito = false) {
  const sol = await carregarSolicitacaoOperavel(req, id);
  const usuarioId = req.auth!.usuario.id;
  if (sol.status === 'COMPLEMENTO_SOLICITADO' || (sol.status === 'ACEITO' && !documentoAceito)) {
    return conferirAnaliseRepetida(id, usuarioId, { status: 'COMPLEMENTO_SOLICITADO', motivo });
  }
  if (!['EM_ANALISE', 'ACEITO'].includes(sol.status)) throw erro.regra('Só é possível pedir complemento de documentos já enviados.');
  const valeu = await prisma.$transaction(async (tx) => {
    // D352 — só grava se ninguém analisou depois da leitura acima
    const { count } = await tx.solicitacaoDocumento.updateMany({
      where: { id, status: sol.status },
      data: { status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: motivo, analisadoPorId: usuarioId, analisadoEm: new Date() },
    });
    if (count === 0) return false;
    await reavaliarRotina(tx, sol.rotinaCompetenciaId, usuarioId, req, { reabrirParaCliente: sol.obrigatorio });
    await auditar({ req, acao: 'documento.complemento_solicitado', entidade: 'SolicitacaoDocumento', entidadeId: id, empresaId: sol.empresaId, antes: { status: sol.status }, depois: { status: 'COMPLEMENTO_SOLICITADO', motivo } }, tx);
    return true;
  });
  if (!valeu) return conferirAnaliseRepetida(id, usuarioId, { status: 'COMPLEMENTO_SOLICITADO', motivo });
  emitir('documento.analisado', { solicitacaoId: id, empresaId: sol.empresaId, rotinaId: sol.rotinaCompetenciaId, resultado: 'COMPLEMENTO_SOLICITADO' });
  const rc = sol.rotinaCompetencia;
  await notificar(await usuariosClienteComCapacidade(sol.empresaId, 'documento.enviar'), {
    tipo: 'COMPLEMENTO_SOLICITADO',
    titulo: `Complemento solicitado — ${sol.titulo}`,
    mensagem: `A equipe fiscal precisa de um complemento ou substituição em "${sol.titulo}" (${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}).\nMotivo: ${motivo}`,
    link: linkPedidosDoCliente(sol.empresaId, rc.competencia),
    empresaId: sol.empresaId,
    capacidade: 'documento.enviar',
    rotinaIds: [sol.rotinaCompetenciaId],
    itensIds: [sol.id],
  });
}

/** D564 — o pedido ainda está aberto: com o cliente (falta enviar ou completar) ou com a equipe (falta analisar) */
const SITUACAO_DO_PEDIDO_ABERTO: Record<string, string> = {
  PENDENTE: 'o cliente ainda não enviou',
  COMPLEMENTO_SOLICITADO: 'espera o complemento do cliente',
  EM_ANALISE: 'já chegou e espera a análise',
};

/** Mesmo título, sem contar maiúsculas, acentos e espaços a mais. */
const tituloComparavel = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * D564 — pedido único: o mesmo documento (mesmo tipo e mesmo título) não é pedido duas vezes ao cliente no mesmo mês, nem em
 * outra rotina da empresa (o DAS e o DIFAL pedindo o mesmo relatório). Vale para o pedido feito pela equipe em "Pedir ao cliente".
 * O Fiscal só é barrado por pedido de rotina da carteira dele: o de outro Fiscal ele não vê (D252) e não teria como usar.
 */
async function recusarPedidoRepetido(req: Request, rc: { empresaId: string; competenciaId: string }, tipoDocumentoId: string, titulo: string) {
  const abertos = await prisma.solicitacaoDocumento.findMany({
    where: {
      empresaId: rc.empresaId,
      competenciaId: rc.competenciaId,
      tipoDocumentoId,
      status: { in: Object.keys(SITUACAO_DO_PEDIDO_ABERTO) },
      rotinaCompetencia: restritoACarteira(req) ? filtroCarteiraRotina(req.auth!.usuario.id) : {},
    },
    include: { rotinaCompetencia: { include: { tipoRotina: true, rotinaEmpresa: true } } },
    orderBy: { criadoEm: 'asc' },
  });
  const repetido = abertos.find((s) => tituloComparavel(s.titulo) === tituloComparavel(titulo));
  if (!repetido) return;
  throw erro.conflito(
    `"${repetido.titulo}" já foi pedido ao cliente neste mês, na rotina ${nomeRotina(repetido.rotinaCompetencia)} (${SITUACAO_DO_PEDIDO_ABERTO[repetido.status]}). ` +
      'Não é preciso pedir de novo: o cliente envia uma vez só. Se for outro documento do mesmo tipo, mude o título.',
  );
}

export async function criarSolicitacaoAvulsa(
  req: Request,
  rotinaId: string,
  dados: { tipoDocumentoId: string; titulo?: string | null; instrucoes?: string | null; obrigatorio: boolean; prazo?: Date | null },
) {
  const { empresaId } = await exigirOperacao(req, rotinaId);
  // Uma por vez na empresa: dois cliques seguidos não passam os dois pela conferência do pedido repetido
  return comTrava(`pedido-equipe:${empresaId}`, () => criarSolicitacaoAvulsaSemTrava(req, rotinaId, dados));
}

async function criarSolicitacaoAvulsaSemTrava(
  req: Request,
  rotinaId: string,
  dados: { tipoDocumentoId: string; titulo?: string | null; instrucoes?: string | null; obrigatorio: boolean; prazo?: Date | null },
) {
  if (dados.prazo && dados.prazo < hoje()) throw erro.requisicao('O prazo para o cliente não pode ser no passado.');
  const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: { tipoRotina: true, rotinaEmpresa: true, competencia: true } });
  const tipo = await prisma.tipoDocumento.findUnique({ where: { id: dados.tipoDocumentoId } });
  if (!tipo || !tipo.ativo) throw erro.requisicao('Tipo de documento inválido ou inativo.');
  await recusarPedidoRepetido(req, rc, tipo.id, dados.titulo || tipo.nome);
  const usuarioId = req.auth!.usuario.id;
  const sol = await prisma.$transaction(async (tx) => {
    const s = await tx.solicitacaoDocumento.create({
      data: {
        rotinaCompetenciaId: rc.id,
        empresaId: rc.empresaId,
        competenciaId: rc.competenciaId,
        tipoDocumentoId: tipo.id,
        titulo: dados.titulo || tipo.nome,
        instrucoes: dados.instrucoes ?? tipo.descricao,
        obrigatorio: dados.obrigatorio,
        avulsa: true,
        origem: 'ESCRITORIO',
        prazo: dados.prazo ?? null,
        criadoPorId: usuarioId,
      },
    });
    await reavaliarRotina(tx, rc.id, usuarioId, req, { reabrirParaCliente: dados.obrigatorio });
    await auditar({ req, acao: 'documento.solicitacao_avulsa', entidade: 'SolicitacaoDocumento', entidadeId: s.id, empresaId: rc.empresaId, depois: dados }, tx);
    return s;
  });
  await notificar(await usuariosClienteComCapacidade(rc.empresaId, 'documento.enviar'), {
    tipo: 'DOCUMENTO_SOLICITADO',
    titulo: `Novo documento solicitado — ${sol.titulo}`,
    mensagem: `A equipe fiscal solicitou "${sol.titulo}" para ${nomeRotina(rc)} ${rotuloCompetencia(rc.competencia)}.${sol.instrucoes ? `\n${sol.instrucoes}` : ''}`,
    link: linkPedidosDoCliente(rc.empresaId, rc.competencia),
    empresaId: rc.empresaId,
    capacidade: 'documento.enviar',
    rotinaIds: [rc.id],
    itensIds: [sol.id],
  });
  return sol;
}

/** Solicitações de uma rotina para a equipe (tela de execução). */
export async function solicitacoesInternas(rotinaId: string) {
  const sols = await prisma.solicitacaoDocumento.findMany({
    where: { rotinaCompetenciaId: rotinaId },
    include: {
      analisadoPor: { select: { nome: true } },
      arquivos: { include: { enviadoPor: { select: { nome: true } }, substituidoPor: { select: { id: true } } }, orderBy: { criadoEm: 'desc' } },
    },
    orderBy: [{ obrigatorio: 'desc' }, { criadoEm: 'asc' }],
  });
  return sols.map(({ arquivos, ...s }) => ({ ...s, arquivos: arquivos.map((a) => ({ ...arquivoPublico(a), substituido: !!a.substituidoPor })) }));
}

/** Fila de análise: solicitações com arquivo novo aguardando validação. */
export async function filaAnalise(
  usuario: { id: string },
  visualizaTudo: boolean,
  f: { competencia?: { ano: number; mes: number }; busca?: string; minhaCarteira?: boolean; responsavelId?: string; regime?: string; porEmpresa?: boolean; pagina: number; porPagina: number },
) {
  const where: Prisma.SolicitacaoDocumentoWhereInput = {
    status: 'EM_ANALISE',
    rotinaCompetencia: {
      AND: [
        !visualizaTudo || f.minhaCarteira ? filtroCarteiraRotina(usuario.id) : {},
        f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {},
        f.busca ? { empresa: filtroBuscaEmpresa(f.busca) } : {},
        // Item 4 (tributação) — filtro "Tributação" (parâmetro `regime`, como no Painel): pela tributação da empresa da rotina
        f.regime ? { empresa: { regime: f.regime } } : {},
        f.competencia ? { competencia: { ano: f.competencia.ano, mes: f.competencia.mes } } : {},
      ],
    },
  };
  // D530 — por empresa: a página conta empresas, e cada uma vem com todos os documentos dela. Primeiro a que espera há mais tempo
  const empresas = f.porEmpresa ? await prisma.solicitacaoDocumento.groupBy({ by: ['empresaId'], where, _min: { ultimoEnvioEm: true }, orderBy: [{ _min: { ultimoEnvioEm: 'asc' } }, { empresaId: 'asc' }] }) : [];
  const daPagina = empresas.slice((f.pagina - 1) * f.porPagina, f.pagina * f.porPagina).map((e) => e.empresaId);
  const [achados, total] = await Promise.all([
    prisma.solicitacaoDocumento.findMany({
      where: f.porEmpresa ? { AND: [where, { empresaId: { in: daPagina } }] } : where,
      include: {
        tipoDocumento: { select: { nome: true } },
        rotinaCompetencia: {
          select: {
            id: true,
            status: true,
            prazoInterno: true,
            responsavel: { select: { nome: true } },
            competencia: true,
            tipoRotina: { select: { nome: true } },
            rotinaEmpresa: { select: { descricao: true } },
            // D340 — o número da empresa vai na linha 2 do cartão da fila ("474 · Empresa Alfa")
            empresa: { select: { id: true, numero: true, razaoSocial: true, cnpj: true, regime: true, grupo: { select: { id: true, nome: true, numero: true } } } },
          },
        },
        arquivos: { where: { removidoEm: null }, include: { enviadoPor: { select: { nome: true } }, substituidoPor: { select: { id: true } } }, orderBy: { criadoEm: 'desc' } },
      },
      // Quem espera há mais tempo vem primeiro (D340 deixa isso à vista na tela)
      orderBy: { ultimoEnvioEm: 'asc' },
      ...(f.porEmpresa ? {} : { skip: (f.pagina - 1) * f.porPagina, take: f.porPagina }),
    }),
    prisma.solicitacaoDocumento.count({ where }),
  ]);
  const itens = f.porEmpresa ? achados.sort((a, b) => daPagina.indexOf(a.empresaId) - daPagina.indexOf(b.empresaId)) : achados;
  return {
    itens: itens.map((s) => ({
      id: s.id,
      titulo: s.titulo,
      tipoDocumento: s.tipoDocumento?.nome ?? null,
      instrucoes: s.instrucoes,
      obrigatorio: s.obrigatorio,
      avulsa: s.avulsa,
      origem: s.origem,
      ultimoEnvioEm: s.ultimoEnvioEm,
      // D340 — etiqueta "complemento": o cliente reenviou depois de um pedido de complemento (o motivo fica gravado até o
      // aceite, que o limpa). Só leitura: nada muda na regra da análise
      motivoComplemento: s.motivoRecusa ?? null,
      empresa: s.rotinaCompetencia.empresa,
      rotina: { id: s.rotinaCompetencia.id, nome: nomeRotina(s.rotinaCompetencia), status: s.rotinaCompetencia.status, prazoInterno: s.rotinaCompetencia.prazoInterno },
      competencia: rotuloCompetencia(s.rotinaCompetencia.competencia),
      responsavel: s.rotinaCompetencia.responsavel?.nome ?? null,
      arquivos: s.arquivos.map((a) => ({ ...arquivoPublico(a), substituido: !!a.substituidoPor })),
    })),
    total,
    ...(f.porEmpresa ? { totalEmpresas: empresas.length } : {}),
    pagina: f.pagina,
    porPagina: f.porPagina,
  };
}

/**
 * Item 4 (tributação) — "Documentos por tributação" (equipe), numa competência. D358 — a tela é um bloco recolhido da
 * Gestão do escritório (GET /visao-geral/documentos-por-tributacao), com os mesmos números que ficavam na Análise.
 * O catálogo NÃO liga tipo de rotina nem tipo de documento à tributação (nenhum campo de regime): a visão mostra o que
 * está CONFIGURADO nas empresas de cada tributação, sem inventar regra. Para cada tributação com empresas no recorte
 * (na ordem de REGIMES):
 * - empresas: as que têm rotina na competência (o mesmo número do cartão "Empresas" do Painel com ?regime=);
 * - rotinas: cada tipo de rotina e em quantas empresas;
 * - documentos pedidos na competência, por tipo de documento: pendentes (PENDENTE + COMPLEMENTO_SOLICITADO),
 *   em análise (EM_ANALISE — a mesma fila de "Aguardando análise", com os envios avulsos do cliente) e recebidos
 *   (ACEITO, inclusive os recebidos fora do portal).
 * Recorte: o Fiscal só a carteira dele (filtroCarteiraRotina, a regra do Painel e da fila); o Administrador,
 * tudo. `responsavelId` (D317, só para quem vê tudo): só as rotinas desse responsável.
 * Competência padrão: a mais recente com rotinas (a mesma do Painel).
 */
export async function documentosPorTributacao(usuario: { id: string }, visualizaTudo: boolean, competencia?: { ano: number; mes: number }, responsavelId?: string) {
  const comp = competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: { ano: competencia.ano, mes: competencia.mes } } })
    : await competenciaMaisRecente();
  if (!comp) return { competencia: null, tributacoes: [] };

  const recorte: Prisma.RotinaCompetenciaWhereInput = {
    AND: [{ competenciaId: comp.id }, visualizaTudo ? {} : filtroCarteiraRotina(usuario.id), visualizaTudo && responsavelId ? filtroResponsavelRotina(responsavelId) : {}],
  };
  const [rotinas, pedidos] = await Promise.all([
    prisma.rotinaCompetencia.findMany({
      where: recorte,
      select: { empresaId: true, tipoRotinaId: true, empresa: { select: { regime: true } }, tipoRotina: { select: { nome: true, ordem: true } } },
    }),
    prisma.solicitacaoDocumento.findMany({
      // SolicitacaoDocumento.empresaId não tem relação: a tributação vem da empresa da rotina (o mesmo recorte acima)
      where: { competenciaId: comp.id, rotinaCompetencia: recorte },
      select: { status: true, recebidoForaPortal: true, tipoDocumentoId: true, tipoDocumento: { select: { nome: true } }, rotinaCompetencia: { select: { empresaId: true, empresa: { select: { regime: true } } } } },
    }),
  ]);

  interface Documento {
    tipoDocumentoId: string;
    nome: string;
    empresas: Set<string>;
    pendentes: number;
    emAnalise: number;
    recebidos: number;
    recebidosForaPortal: number;
  }
  interface Grupo {
    empresas: Set<string>;
    rotinas: Map<string, { tipoRotinaId: string; nome: string; ordem: number; empresas: Set<string> }>;
    documentos: Map<string, Documento>;
  }
  const grupos = new Map<string, Grupo>();
  const grupoDe = (regime: string) => {
    let g = grupos.get(regime);
    if (!g) {
      g = { empresas: new Set(), rotinas: new Map(), documentos: new Map() };
      grupos.set(regime, g);
    }
    return g;
  };
  for (const r of rotinas) {
    const g = grupoDe(r.empresa.regime);
    g.empresas.add(r.empresaId);
    const rotina = g.rotinas.get(r.tipoRotinaId) ?? { tipoRotinaId: r.tipoRotinaId, nome: r.tipoRotina.nome, ordem: r.tipoRotina.ordem, empresas: new Set<string>() };
    rotina.empresas.add(r.empresaId);
    g.rotinas.set(r.tipoRotinaId, rotina);
  }
  for (const s of pedidos) {
    const g = grupoDe(s.rotinaCompetencia.empresa.regime);
    const d = g.documentos.get(s.tipoDocumentoId) ?? { tipoDocumentoId: s.tipoDocumentoId, nome: s.tipoDocumento.nome, empresas: new Set<string>(), pendentes: 0, emAnalise: 0, recebidos: 0, recebidosForaPortal: 0 };
    d.empresas.add(s.rotinaCompetencia.empresaId);
    if (s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO') d.pendentes++;
    else if (s.status === 'EM_ANALISE') d.emAnalise++;
    else if (s.status === 'ACEITO') {
      d.recebidos++;
      if (s.recebidoForaPortal) d.recebidosForaPortal++;
    }
    g.documentos.set(s.tipoDocumentoId, d);
  }

  const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
  // Na ordem de REGIMES; uma tributação fora da lista (dado antigo) vai para o fim em vez de sumir
  const conhecidas: readonly string[] = REGIMES;
  const ordem = [...REGIMES, ...[...grupos.keys()].filter((r) => !conhecidas.includes(r)).sort(comparar)];
  const tributacoes = ordem
    .filter((regime) => (grupos.get(regime)?.empresas.size ?? 0) > 0)
    .map((regime) => {
      const g = grupos.get(regime)!;
      const documentos = [...g.documentos.values()]
        .map(({ empresas, ...d }) => ({ ...d, empresas: empresas.size }))
        .sort((a, b) => b.empresas - a.empresas || comparar(a.nome, b.nome));
      return {
        regime,
        rotulo: ROTULO_REGIME[regime as Regime] ?? regime,
        empresas: g.empresas.size,
        rotinas: [...g.rotinas.values()]
          .sort((a, b) => a.ordem - b.ordem || comparar(a.nome, b.nome))
          .map((r) => ({ tipoRotinaId: r.tipoRotinaId, nome: r.nome, empresas: r.empresas.size })),
        documentos,
        totais: {
          pendentes: documentos.reduce((t, d) => t + d.pendentes, 0),
          emAnalise: documentos.reduce((t, d) => t + d.emAnalise, 0),
          recebidos: documentos.reduce((t, d) => t + d.recebidos, 0),
        },
      };
    });
  return { competencia: { chave: chaveCompetencia(comp), rotulo: rotuloCompetencia(comp) }, tributacoes };
}

/** Arquivos de uma empresa (ficha da empresa). */
/** `somenteCarteiraDe`: D252 — para o Fiscal, só os arquivos das rotinas da carteira dele (e os sem rotina). */
export async function arquivosDaEmpresa(empresaId: string, competencia?: { ano: number; mes: number }, somenteCarteiraDe?: string) {
  const arquivos = await prisma.arquivo.findMany({
    where: {
      AND: [
        { empresaId, ...(competencia ? { rotinaCompetencia: { competencia: { ano: competencia.ano, mes: competencia.mes } } } : {}) },
        somenteCarteiraDe ? filtroArquivoDaCarteira(somenteCarteiraDe) : {},
      ],
    },
    include: {
      enviadoPor: { select: { nome: true } },
      solicitacao: { select: { titulo: true, status: true } },
      entrega: { select: { titulo: true, canceladaEm: true, disponibilizadaEm: true } },
      rotinaCompetencia: { select: { id: true, competencia: true, tipoRotina: { select: { nome: true } } } },
    },
    orderBy: { criadoEm: 'desc' },
    take: 500,
  });
  return arquivos.map((a) => ({
    ...arquivoPublico(a),
    sha256: a.sha256,
    referencia: a.entrega ? `Entrega: ${a.entrega.titulo}${a.entrega.canceladaEm ? ' (cancelada)' : !a.entrega.disponibilizadaEm ? ' (pronta para envio)' : ''}` : (a.solicitacao?.titulo ?? '—'),
    statusSolicitacao: a.solicitacao?.status ?? null,
    rotina: a.rotinaCompetencia ? { id: a.rotinaCompetencia.id, nome: a.rotinaCompetencia.tipoRotina.nome, competencia: rotuloCompetencia(a.rotinaCompetencia.competencia) } : null,
  }));
}
