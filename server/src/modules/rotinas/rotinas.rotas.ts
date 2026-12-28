import { Router } from 'express';
import { validar, z, zBoolQuery, zCompetencia, zCompetenciaOuTodas, zDataDia, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { AJUSTES_DIA_UTIL, FILTROS_RECONCILIACAO, PERIODICIDADES, REGIMES, STATUS_ROTINA, TIPOS_ENTREGA } from '../../../../shared/dominio';
import { ETAPAS_APURACAO, FILTROS_ETAPA_APURACAO } from '../../../../shared/apuracao';
import { MODALIDADES_PARCELAMENTO } from '../../../../shared/documentosApuracao';
import { exigirEmpresaVisivel, restritoACarteira } from '../acesso/acesso.service';
import { prisma } from '../../lib/prisma';
import { receberArquivo, receberVariosArquivos, validarArquivo } from '../arquivos/upload';
import * as config from './configuracao.service';
import * as competencias from './competencias.service';
import { painel } from './painel.service';
import { FILTROS_FAIXA } from './atraso';
import * as execucao from './execucao.service';
import * as apuracao from './apuracao.service';
import * as entregas from '../entregas/entregas.service';
import { trazerRotinasDaTributacao, zOpcoesDaTributacao } from './tributacao.service';
import { dispensarDocumento } from './documentosPrevistos.service';

export const rotasRotinasInterno = Router();

const zDia = z.coerce.number().int().min(1).max(31);

// ─────────── Catálogo de tipos de rotina ───────────
const zTipoRotina = z.object({
  nome: z.string().trim().min(2).max(100),
  descricao: zTextoOpcional(500),
  periodicidade: z.enum(PERIODICIDADES).default('MENSAL'),
  mesesDefasagem: z.coerce.number().int().min(0).max(12).default(1),
  diaInicio: zDia,
  diaPrazoInterno: zDia,
  diaVencimento: zDia,
  ajusteDiaUtil: z.enum(AJUSTES_DIA_UTIL).default('NENHUM'),
  ativo: z.boolean().optional(),
  ordem: z.coerce.number().int().min(0).max(1000).optional(),
});

rotasRotinasInterno.get('/tipos-rotina', async (_req, res) => {
  res.json(await config.listarTiposRotina());
});
rotasRotinasInterno.post('/tipos-rotina', requireCap('rotina.configurar'), async (req, res) => {
  res.status(201).json(await config.criarTipoRotina(req, validar(zTipoRotina, req.body)));
});
rotasRotinasInterno.patch('/tipos-rotina/:id', requireCap('rotina.configurar'), async (req, res) => {
  res.json(await config.atualizarTipoRotina(req, String(req.params.id), validar(zTipoRotina.partial(), req.body)));
});

// ─────────── Rotinas por empresa ───────────
const zRotinaEmpresa = z.object({
  tipoRotinaId: zId,
  descricao: zTextoOpcional(80),
  modalidade: z.enum(MODALIDADES_PARCELAMENTO).nullable().optional(),
  responsavelId: zId.nullable().optional(),
  diaInicio: zDia.nullable().optional(),
  diaPrazoInterno: zDia.nullable().optional(),
  diaVencimento: zDia.nullable().optional(),
  ativa: z.boolean().optional(),
});

rotasRotinasInterno.get('/empresas/:empresaId/rotinas', requireCap('empresa.visualizar'), async (req, res) => {
  const empresaId = String(req.params.empresaId);
  // D252: o Fiscal vê a empresa da carteira e, nela, só as rotinas pelas quais responde (todas, se responde pela empresa)
  await exigirEmpresaVisivel(req, empresaId);
  const rotinas = await config.listarRotinasDaEmpresa(empresaId);
  if (!restritoACarteira(req)) return res.json(rotinas);
  const empresa = await prisma.empresa.findUnique({ where: { id: empresaId }, select: { responsavelFiscalId: true } });
  const eu = req.auth!.usuario.id;
  res.json(empresa?.responsavelFiscalId === eu ? rotinas : rotinas.filter((r) => r.responsavelId === eu));
});
rotasRotinasInterno.post('/empresas/:empresaId/rotinas', requireCap('empresa.configurarRotinas'), async (req, res) => {
  res.status(201).json(await config.adicionarRotina(req, String(req.params.empresaId), validar(zRotinaEmpresa, req.body)));
});
/** D409 — traz as rotinas que a tributação da empresa pede (e, se pedido, desativa as de outra tributação). */
rotasRotinasInterno.post('/empresas/:empresaId/rotinas/tributacao', requireCap('empresa.configurarRotinas'), async (req, res) => {
  const dados = validar(zOpcoesDaTributacao.extend({ desativarOutras: z.boolean().optional() }), req.body ?? {});
  res.json(await trazerRotinasDaTributacao(req, String(req.params.empresaId), dados));
});
rotasRotinasInterno.patch('/rotinas-empresa/:id', requireCap('empresa.configurarRotinas'), async (req, res) => {
  res.json(await config.atualizarRotinaEmpresa(req, String(req.params.id), validar(zRotinaEmpresa.partial(), req.body)));
});
rotasRotinasInterno.post('/rotinas-empresa/lote', requireCap('rotina.configurar'), async (req, res) => {
  const d = validar(
    z.object({
      tipoRotinaId: zId,
      regime: z.enum(REGIMES).nullable().optional(),
      empresaIds: z.array(zId).max(2000).nullable().optional(),
      responsavelId: zId.nullable().optional(),
      usarResponsavelDaEmpresa: z.boolean().optional(),
    }),
    req.body,
  );
  res.json(await config.atribuirEmLote(req, d));
});
rotasRotinasInterno.get('/empresas/:empresaId/historico', requireCap('empresa.visualizar'), async (req, res) => {
  const empresaId = String(req.params.empresaId);
  await exigirEmpresaVisivel(req, empresaId);
  res.json(await execucao.historicoEmpresa(empresaId, restritoACarteira(req) ? req.auth!.usuario.id : undefined));
});

// ─────────── Competências ───────────
rotasRotinasInterno.get('/competencias', async (req, res) => {
  // D252: para o Fiscal, as contagens por competência são só da carteira dele
  res.json(await competencias.listarCompetencias(restritoACarteira(req) ? req.auth!.usuario.id : undefined));
});
rotasRotinasInterno.post('/competencias/abrir', requireCap('competencia.abrir'), async (req, res) => {
  const d = validar(
    z.object({
      competencia: zCompetencia,
      regime: z.enum(REGIMES).nullable().optional(),
      empresaIds: z.array(zId).max(2000).nullable().optional(),
    }),
    req.body,
  );
  const { criadasIds: _ids, ...r } = await competencias.abrirCompetencia(req, { ...d.competencia, regime: d.regime, empresaIds: d.empresaIds }, req.auth!.usuario.id);
  res.json(r);
});

// ─────────── Painel de apuração ───────────
rotasRotinasInterno.get('/painel', requireCap('painel.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      /** D355 — "todas": a lista que os números de atalho abrem */
      competencia: zCompetenciaOuTodas.optional(),
      /** D515 — Minhas atividades: a competência e mais o que está atrasado ou vencendo nas outras */
      comUrgentes: zBoolQuery,
      faixa: z.enum(FILTROS_FAIXA).optional(),
      tipoRotinaId: zId.optional(),
      status: z.enum(STATUS_ROTINA).optional(),
      responsavelId: zId.optional(),
      regime: z.enum(REGIMES).optional(),
      minhaCarteira: zBoolQuery,
      novosArquivos: zBoolQuery,
      prazoDias: z.coerce.number().int().min(0).max(90).optional(),
      atrasadas: z.enum(['TODAS', 'CLIENTE', 'INTERNO']).optional(),
      aguardandoCliente: zBoolQuery,
      prontoParaEnvio: zBoolQuery,
      documentoNaoLocalizado: zBoolQuery,
      proximasDaRecomendada: zBoolQuery,
      reconciliacao: z.enum(FILTROS_RECONCILIACAO).optional(),
      semMovimento: zBoolQuery,
      naoLidasCliente: zBoolQuery,
      paraConferir: zBoolQuery,
      comprovanteAtrasado: zBoolQuery,
      /** D504 — a etapa da apuração em que a rotina está */
      etapaApuracao: z.enum(FILTROS_ETAPA_APURACAO).optional(),
      busca: z.string().trim().max(120).optional(),
      /** D328 — 'urgencia': atrasadas primeiro, depois o vencimento mais próximo (a ordem padrão das telas) */
      ordenar: z.enum(['urgencia', 'empresa', 'prazo', 'vencimento']).optional(),
      agrupar: zBoolQuery,
    }),
    req.query,
  );
  // D252: o Fiscal fica sempre na própria carteira; o filtro de responsável é só de Gestor e Administrador
  if (restritoACarteira(req)) f.responsavelId = undefined;
  res.json(await painel(req.auth!.usuario.id, !restritoACarteira(req), f));
});

// ─────────── Execução da rotina ───────────
rotasRotinasInterno.get('/rotinas/:id', requireCap('painel.visualizar'), async (req, res) => {
  res.json(await execucao.detalheInterno(req, String(req.params.id)));
});

rotasRotinasInterno.post('/rotinas/:id/status', requireCap('rotina.alterarStatus'), async (req, res) => {
  const d = validar(z.object({ para: z.enum(STATUS_ROTINA), justificativa: zTextoOpcional(1000) }), req.body);
  await execucao.alterarStatusManual(req, String(req.params.id), d.para, d.justificativa);
  res.json(await execucao.detalheInterno(req, String(req.params.id)));
});

rotasRotinasInterno.patch('/rotinas/:id', requireCap('rotina.observar'), async (req, res) => {
  const d = validar(
    z.object({
      observacoesInternas: zTextoOpcional(5000),
      observacoesCliente: zTextoOpcional(2000),
      inicioPrevisto: zDataDia.nullable().optional(),
      prazoInterno: zDataDia.nullable().optional(),
      vencimentoFiscal: zDataDia.nullable().optional(),
    }).partial(),
    req.body,
  );
  await execucao.atualizarRotina(req, String(req.params.id), d);
  res.json(await execucao.detalheInterno(req, String(req.params.id)));
});

rotasRotinasInterno.patch('/rotinas/:id/responsavel', requireCap('carteira.redistribuir'), async (req, res) => {
  const d = validar(z.object({ responsavelId: zId.nullable() }), req.body);
  await execucao.alterarResponsavel(req, String(req.params.id), d.responsavelId);
  res.json({ ok: true });
});

// ─────────── Linha do tempo da apuração (D500) ───────────
rotasRotinasInterno.post('/rotinas/:id/apuracao/:etapa/feito', requireCap('apuracao.marcar'), async (req, res) => {
  const { etapa } = validar(z.object({ etapa: z.enum(ETAPAS_APURACAO) }), { etapa: req.params.etapa });
  // D540 e D541 — só quando falta documento do cliente ou o sistema não leu os arquivos
  const { justificativa } = validar(z.object({ justificativa: z.string().trim().min(5, 'Informe a justificativa (mínimo de 5 caracteres).').max(500).optional() }), req.body ?? {});
  await apuracao.marcarEtapa(req, String(req.params.id), etapa, justificativa);
  res.json(await execucao.detalheInterno(req, String(req.params.id)));
});

rotasRotinasInterno.post('/rotinas/:id/apuracao/desfazer', requireCap('apuracao.desfazer'), async (req, res) => {
  const d = validar(z.object({ etapa: z.enum(ETAPAS_APURACAO), motivo: z.string().trim().min(5, 'Informe o motivo (mínimo de 5 caracteres).').max(500) }), req.body);
  await apuracao.desfazerEtapa(req, String(req.params.id), d.etapa, d.motivo);
  res.json(await execucao.detalheInterno(req, String(req.params.id)));
});

/** D412 — "Não há neste mês" num documento da lista da apuração (e o desfazer). */
rotasRotinasInterno.patch('/rotinas/:id/documentos-previstos', requireCap('entrega.publicar'), async (req, res) => {
  const id = String(req.params.id);
  const d = validar(z.object({ tipo: z.enum(TIPOS_ENTREGA), dispensado: z.boolean() }), req.body);
  await execucao.exigirOperacao(req, id);
  await dispensarDocumento(req, id, d.tipo, d.dispensado);
  res.json(await execucao.detalheInterno(req, id));
});

// ─────────── Entregas ───────────
/** D528 — por que publicar uma guia que já venceu (só o Supervisor e o Administrador) */
const zJustificativaVencida = z.string().trim().min(5).max(500).optional();

rotasRotinasInterno.post('/rotinas/:id/entregas', requireCap('entrega.publicar'), receberVariosArquivos, async (req, res) => {
  const d = validar(
    z.object({
      tipoEntregaId: zId.optional(),
      tipo: z.enum(TIPOS_ENTREGA).optional(),
      titulo: z.string().trim().min(2).max(150),
      valorCentavos: z.coerce.number().int().min(0).max(1e12).optional().nullable(),
      vencimento: zDataDia.optional().nullable(),
      observacao: zTextoOpcional(1000),
      prontaParaEnvio: zBoolQuery,
      substituiEntregaId: zId.optional().nullable().transform((v) => v || null),
      justificativa: zJustificativaVencida,
    }),
    req.body,
  );
  const arquivos = ((req.files as Express.Multer.File[] | undefined) ?? []).map(validarArquivo);
  const { prontaParaEnvio, justificativa, ...dados } = d;
  const e = await entregas.publicarEntrega(req, String(req.params.id), dados, arquivos, { prontaParaEnvio, justificativa });
  res.status(201).json(e);
});

/** D521 — lê o documento escolhido (tipo, valor e vencimento) para preencher a janela de anexar. Não grava nada. */
rotasRotinasInterno.post('/rotinas/:id/ler-documento', requireCap('entrega.publicar'), receberArquivo, async (req, res) => {
  if (!req.file) throw erro.requisicao('Escolha o arquivo.');
  res.json(await apuracao.lerParaAnexar(req, String(req.params.id), validarArquivo(req.file)));
});

/** Ajusta uma entrega ainda pronta para envio (ex.: confirmar valor/vencimento sugeridos). */
rotasRotinasInterno.patch('/entregas/:id', requireCap('entrega.publicar'), async (req, res) => {
  const d = validar(
    z.object({
      tipoEntregaId: zId.optional(),
      tipo: z.enum(TIPOS_ENTREGA).optional(),
      titulo: z.string().trim().min(2).max(150).optional(),
      valorCentavos: z.coerce.number().int().min(0).max(1e12).nullable().optional(),
      vencimento: zDataDia.nullable().optional(),
      observacao: zTextoOpcional(1000),
      confirmarSugestao: z.boolean().optional(),
      substituiEntregaId: zId.nullable().optional(),
    }),
    req.body,
  );
  res.json(await entregas.atualizarEntregaPronta(req, String(req.params.id), d));
});

/** Disponibiliza ao cliente entregas prontas para envio (por entrega ou por rotina — ação em lote do painel). */
rotasRotinasInterno.post('/entregas/disponibilizar', requireCap('entrega.publicar'), async (req, res) => {
  const d = validar(
    z
      .object({ entregaIds: z.array(zId).max(1000).optional(), rotinaIds: z.array(zId).max(1000).optional(), confirmarSugestoes: z.boolean().optional() })
      .refine((v) => (v.entregaIds?.length ?? 0) + (v.rotinaIds?.length ?? 0) > 0, 'Selecione ao menos uma entrega ou rotina.'),
    req.body,
  );
  res.json(await entregas.disponibilizarEntregas(req, { entregaIds: d.entregaIds, rotinaIds: d.rotinaIds }, { confirmarSugestoes: d.confirmarSugestoes }));
});

rotasRotinasInterno.post('/entregas/:id/disponibilizar', requireCap('entrega.publicar'), async (req, res) => {
  const d = validar(z.object({ confirmarSugestao: z.boolean().optional(), justificativa: zJustificativaVencida }), req.body ?? {});
  // D252: entrega inexistente ou de outra carteira → 404 (antes de qualquer regra da entrega)
  const alvo = await prisma.entrega.findUnique({ where: { id: String(req.params.id) }, select: { rotinaCompetenciaId: true } });
  if (!alvo) throw erro.naoEncontrado('Entrega não encontrada.');
  await execucao.carregarRotinaInterna(req, alvo.rotinaCompetenciaId);
  const r = await entregas.disponibilizarEntregas(req, { entregaIds: [String(req.params.id)] }, { confirmarSugestoes: d.confirmarSugestao, justificativa: d.justificativa });
  // D345 — substituir uma guia paga: 409, com o motivo
  if (r.disponibilizadas === 0 && r.ignoradas[0]?.codigo === 'GUIA_COM_PAGAMENTO') throw erro.conflito(r.ignoradas[0].motivo, 'GUIA_COM_PAGAMENTO');
  if (r.disponibilizadas === 0 && r.ignoradas[0]?.codigo === 'NOVO_VENCIMENTO') throw erro.regra(r.ignoradas[0].motivo, 'NOVO_VENCIMENTO');
  if (r.disponibilizadas === 0) throw erro.regra(r.ignoradas[0]?.motivo ?? 'Não foi possível disponibilizar a entrega.', 'NAO_DISPONIBILIZADA');
  res.json(r);
});

rotasRotinasInterno.post('/entregas/:id/cancelar', requireCap('entrega.cancelar'), async (req, res) => {
  const { motivo } = validar(z.object({ motivo: z.string().trim().min(5).max(500) }), req.body);
  await entregas.cancelarEntrega(req, String(req.params.id), motivo);
  res.json({ ok: true });
});
