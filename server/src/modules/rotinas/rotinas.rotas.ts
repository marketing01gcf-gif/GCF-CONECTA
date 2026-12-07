import { Router } from 'express';
import { validar, z, zBoolQuery, zCompetencia, zDataDia, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { AJUSTES_DIA_UTIL, FILTROS_RECONCILIACAO, PERIODICIDADES, REGIMES, STATUS_ROTINA, TIPOS_ENTREGA } from '../../../../shared/dominio';
import { podeOperarEmpresa } from '../acesso/acesso.service';
import { receberVariosArquivos, validarArquivo } from '../arquivos/upload';
import * as config from './configuracao.service';
import * as competencias from './competencias.service';
import { painel } from './painel.service';
import * as execucao from './execucao.service';
import * as entregas from '../entregas/entregas.service';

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
  responsavelId: zId.nullable().optional(),
  diaInicio: zDia.nullable().optional(),
  diaPrazoInterno: zDia.nullable().optional(),
  diaVencimento: zDia.nullable().optional(),
  ativa: z.boolean().optional(),
});

rotasRotinasInterno.get('/empresas/:empresaId/rotinas', requireCap('empresa.visualizar'), async (req, res) => {
  res.json(await config.listarRotinasDaEmpresa(String(req.params.empresaId)));
});
rotasRotinasInterno.post('/empresas/:empresaId/rotinas', requireCap('rotina.configurar'), async (req, res) => {
  res.status(201).json(await config.adicionarRotina(req, String(req.params.empresaId), validar(zRotinaEmpresa, req.body)));
});
rotasRotinasInterno.patch('/rotinas-empresa/:id', requireCap('rotina.configurar'), async (req, res) => {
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
  if (!req.auth!.capacidades.has('carteira.visualizarTudo') && !(await podeOperarEmpresa(req.auth!.usuario, empresaId))) {
    throw erro.naoEncontrado('Empresa não encontrada.');
  }
  res.json(await execucao.historicoEmpresa(empresaId));
});

// ─────────── Competências ───────────
rotasRotinasInterno.get('/competencias', async (_req, res) => {
  res.json(await competencias.listarCompetencias());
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
      competencia: zCompetencia.optional(),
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
      comDivergencia: zBoolQuery,
      proximasDaRecomendada: zBoolQuery,
      reconciliacao: z.enum(FILTROS_RECONCILIACAO).optional(),
      semMovimento: zBoolQuery,
      busca: z.string().trim().max(120).optional(),
      ordenar: z.enum(['empresa', 'prazo', 'vencimento']).optional(),
      agrupar: zBoolQuery,
    }),
    req.query,
  );
  res.json(await painel(req.auth!.usuario.id, req.auth!.capacidades.has('carteira.visualizarTudo'), f));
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

// ─────────── Entregas ───────────
rotasRotinasInterno.post('/rotinas/:id/entregas', requireCap('entrega.publicar'), receberVariosArquivos, async (req, res) => {
  const d = validar(
    z.object({
      tipo: z.enum(TIPOS_ENTREGA),
      titulo: z.string().trim().min(2).max(150),
      valorCentavos: z.coerce.number().int().min(0).max(1e12).optional().nullable(),
      vencimento: zDataDia.optional().nullable(),
      observacao: zTextoOpcional(1000),
      prontaParaEnvio: zBoolQuery,
      substituiEntregaId: zId.optional().nullable().transform((v) => v || null),
    }),
    req.body,
  );
  const arquivos = ((req.files as Express.Multer.File[] | undefined) ?? []).map(validarArquivo);
  const { prontaParaEnvio, ...dados } = d;
  const e = await entregas.publicarEntrega(req, String(req.params.id), dados, arquivos, { prontaParaEnvio });
  res.status(201).json(e);
});

/** Ajusta uma entrega ainda pronta para envio (ex.: confirmar valor/vencimento sugeridos). */
rotasRotinasInterno.patch('/entregas/:id', requireCap('entrega.publicar'), async (req, res) => {
  const d = validar(
    z.object({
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
  const d = validar(z.object({ confirmarSugestao: z.boolean().optional() }), req.body ?? {});
  const r = await entregas.disponibilizarEntregas(req, { entregaIds: [String(req.params.id)] }, { confirmarSugestoes: d.confirmarSugestao });
  if (r.disponibilizadas === 0) throw erro.regra(r.ignoradas[0]?.motivo ?? 'Não foi possível disponibilizar a entrega.', 'NAO_DISPONIBILIZADA');
  res.json(r);
});

rotasRotinasInterno.post('/entregas/:id/cancelar', requireCap('entrega.cancelar'), async (req, res) => {
  const { motivo } = validar(z.object({ motivo: z.string().trim().min(5).max(500) }), req.body);
  await entregas.cancelarEntrega(req, String(req.params.id), motivo);
  res.json({ ok: true });
});
