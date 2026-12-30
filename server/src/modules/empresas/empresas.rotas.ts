import { Router, type Request } from 'express';
import { validar, z, zBoolQuery, zCnpj, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { MENSAGEM_NUMERO_EMPRESA, PREFERENCIAS_ENTREGA, REGEX_NUMERO_EMPRESA, REGIMES, UFS, normalizarNumeroEmpresa } from '../../../../shared/dominio';
import { MENSAGEM_TELEFONE, normalizarTelefone, telefoneValido } from '../../../../shared/telefone';
import { MENSAGEM_NUMERO_GRUPO, NUMERO_GRUPO_MAXIMO } from '../../../../shared/grupo';
import { compararEmpresas } from '../../../../shared/ordem';
import { exigirEmpresaVisivel, podeOperarEmpresa, restritoACarteira } from '../acesso/acesso.service';
import { prisma } from '../../lib/prisma';
import * as empresas from './empresas.service';
import { distribuir, listarDistribuicao } from './distribuicao.service';
import { comSituacao } from './situacaoEmpresas.service';
import * as importacao from './importacao.service';
import * as responsabilidade from './responsabilidade.service';
import { receberArquivo } from '../arquivos/upload';
import { sanitizarNome } from '../arquivos/upload';
import { preferenciasNaoAtendidas } from '../preventivo/preventivo.service';
import { situacaoEmpresa as situacaoEmpresaMovimento } from '../movimento/semMovimento.service';
import { aplicarPedirDocumentosNasRotinasAbertas } from '../documentos/documentos.service';
import { zOpcoesDaTributacao } from '../rotinas/tributacao.service';

const zNomeGrupo = z.string().trim().min(2).max(120);
// D314 — número do grupo ("G54"): opcional e único; null = sem número; ausente = não altera
const zNumeroGrupo = z.number({ error: MENSAGEM_NUMERO_GRUPO }).int(MENSAGEM_NUMERO_GRUPO).min(1, MENSAGEM_NUMERO_GRUPO).max(NUMERO_GRUPO_MAXIMO, MENSAGEM_NUMERO_GRUPO).nullable().optional();

export const zEmpresa = z.object({
  // D260 — número interno (opcional; vazio = sem número; ausente = não altera)
  numero: z
    .string()
    .max(40)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizarNumeroEmpresa(v)))
    .refine((v) => v == null || REGEX_NUMERO_EMPRESA.test(v), MENSAGEM_NUMERO_EMPRESA),
  razaoSocial: z.string().trim().min(2).max(200),
  nomeFantasia: zTextoOpcional(200),
  cnpj: zCnpj,
  regime: z.enum(REGIMES),
  uf: z.string().trim().toUpperCase().pipe(z.enum(UFS)),
  municipio: z.string().trim().min(2).max(120),
  inscricaoEstadual: zTextoOpcional(30),
  inscricaoMunicipal: zTextoOpcional(30),
  // D316 — telefone (opcional; vazio = sem telefone; ausente = não altera). Guarda-se só os dígitos, com DDD
  telefone: z
    .string()
    .max(40)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizarTelefone(v)))
    .refine((v) => v == null || telefoneValido(v), MENSAGEM_TELEFONE),
  ativa: z.boolean().optional(),
  responsavelFiscalId: zId.nullable().optional(),
  grupoId: zId.nullable().optional(),
  // D354 — "Novo grupo" na ficha: cria o grupo e põe a empresa nele (no lugar de grupoId)
  novoGrupo: z.object({ nome: zNomeGrupo, numero: zNumeroGrupo }).optional(),
  // Bloco 6 — preferência de entrega
  preferenciaEntregaTipo: z.enum(PREFERENCIAS_ENTREGA).nullable().optional(),
  preferenciaEntregaValor: z.coerce.number().int().min(1).max(60).nullable().optional(),
  preferenciaEntregaObservacao: zTextoOpcional(500),
  // 8.4 — e-mails de contato (lista; validados e normalizados no serviço)
  emailsContato: z.array(z.string().trim().max(254)).max(50).optional(),
  // D263 — pedir documentos ao cliente pelo portal (padrão: ligado)
  pedirDocumentosPortal: z.boolean().optional(),
});

/**
 * Saída do alerta de conflito de responsabilidade (Bloco 1 + 8.5):
 * `resolucaoConflito` MANTER | REORGANIZAR (+ motivoResolucao) | EXCECAO (+ motivo, só Administrador).
 * `confirmarDivisao` + `motivoDivisao` continua valendo como EXCECAO.
 */
const zDivisao = z.object({
  confirmarDivisao: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).optional(),
  motivoDivisao: zTextoOpcional(500),
  resolucaoConflito: z.enum(responsabilidade.RESOLUCOES_CONFLITO).optional(),
  motivoResolucao: zTextoOpcional(500),
});

/** D354 — além da saída do conflito, a confirmação de quem passará a ver a empresa (409 GRUPO_COM_ACESSO sem ela). */
const zMudancaDeGrupo = zDivisao.extend({
  confirmarAcessoGrupo: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).optional(),
});

export const rotasEmpresasInterno = Router();

/** D252: o Fiscal só enxerga empresas da própria carteira (404 nas demais). */
async function exigirVisibilidadeEmpresa(req: Request, empresaId: string) {
  await exigirEmpresaVisivel(req, empresaId);
}

rotasEmpresasInterno.get('/empresas', requireCap('empresa.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      busca: z.string().trim().max(120).optional(),
      regime: z.enum(REGIMES).optional(),
      ativa: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
      grupoId: zId.optional(),
      /** D261 — só as empresas sem grupo empresarial */
      semGrupo: zBoolQuery,
      /** D317 — um responsável ou "sem" (empresas sem responsável fiscal) */
      responsavelId: z.union([z.literal('sem'), zId]).optional(),
      minhaCarteira: zBoolQuery,
      /** D562 — "Tem parcelamento": só as empresas com (sim) ou sem (nao) rotina de parcelamento ativa */
      temParcelamento: z.enum(['sim', 'nao']).optional(),
      /** Agrupa por grupo empresarial (grupos em ordem alfabética, "Sem grupo" por último) */
      agrupar: zBoolQuery,
      /** D328 — 'urgencia': atrasadas primeiro, depois o vencimento mais próximo (a ordem padrão da tela) */
      ordenar: z.enum(['numero', 'empresa', 'urgencia']).optional(),
      /** D328 — traz em `situacao` as rotinas em aberto de cada empresa da página */
      comSituacao: zBoolQuery,
    }),
    req.query,
  );
  // D252: o Fiscal fica sempre na própria carteira; o filtro de responsável é só de Gestor e Administrador
  const restrito = restritoACarteira(req);
  if (restrito) f.responsavelId = undefined;
  const pagina = await empresas.listarEmpresas(f, req.auth!.usuario, !restrito);
  res.json(f.comSituacao ? { ...pagina, itens: await comSituacao(pagina.itens, restrito ? req.auth!.usuario.id : null) } : pagina);
});

/** D313 — sugestões da busca: empresas (nome, CNPJ ou número) e grupos ("G54" ou nome), só do que a pessoa já pode ver. */
rotasEmpresasInterno.get('/empresas/sugestoes', requireCap('empresa.visualizar'), async (req, res) => {
  const { busca } = validar(z.object({ busca: z.string().trim().max(120).default('') }), req.query);
  res.json(await empresas.sugerirEmpresas(busca, req.auth!.usuario.id, !restritoACarteira(req)));
});

/** D317 — quantas empresas cada responsável acompanha (quem vê o escritório todo; o Fiscal só tem a própria carteira). */
rotasEmpresasInterno.get('/empresas/responsaveis', requireCap('carteira.visualizarTudo'), async (req, res) => {
  const { ativa } = validar(z.object({ ativa: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')) }), req.query);
  res.json(await empresas.empresasPorResponsavel(ativa));
});

// ─── Importação em massa (CSV/XLSX) ───
rotasEmpresasInterno.get('/empresas/importacao/modelo', requireCap('empresa.importar'), async (req, res) => {
  const formato = req.query.formato === 'csv' ? 'csv' : 'xlsx';
  const conteudo = await importacao.gerarModelo(formato);
  res.setHeader('Content-Type', formato === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="modelo-importacao-empresas.${formato}"`);
  res.send(conteudo);
});

function arquivoPlanilha(req: Express.Request) {
  const f = req.file;
  if (!f) throw erro.requisicao('Selecione a planilha.');
  const nome = sanitizarNome(f.originalname);
  if (!/\.(xlsx|csv|txt)$/i.test(nome)) throw erro.requisicao('Envie um arquivo .xlsx ou .csv.');
  return { conteudo: f.buffer, nome };
}

rotasEmpresasInterno.post('/empresas/importacao/previa', requireCap('empresa.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = arquivoPlanilha(req);
  res.json(await importacao.previa(req, conteudo, nome));
});

rotasEmpresasInterno.post('/empresas/importacao/confirmar', requireCap('empresa.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = arquivoPlanilha(req);
  res.json(await importacao.confirmar(req, conteudo, nome, validar(zMudancaDeGrupo, req.body ?? {})));
});

rotasEmpresasInterno.get('/empresas/:id', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  await exigirVisibilidadeEmpresa(req, id);
  const empresa = await empresas.obterEmpresa(id);
  const autorizadaPor = empresa.responsavelExcecaoPorId
    ? await prisma.usuario.findUnique({ where: { id: empresa.responsavelExcecaoPorId }, select: { id: true, nome: true } })
    : null;
  res.json({
    ...empresa,
    responsavelExcecaoPor: autorizadaPor,
    podeOperar: await podeOperarEmpresa(req.auth!.usuario, id),
    // Bloco 6.2 — histórico de "preferência não atendida"
    preferenciasNaoAtendidas: await preferenciasNaoAtendidas(id),
  });
});

// 8.11 — sem movimento: alerta, sequência e marcações (só interno)
rotasEmpresasInterno.get('/empresas/:id/movimento', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  await exigirVisibilidadeEmpresa(req, id);
  res.json(await situacaoEmpresaMovimento(id));
});

rotasEmpresasInterno.get('/empresas/:id/historico-responsabilidade', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  await exigirVisibilidadeEmpresa(req, id);
  res.json(await responsabilidade.historicoEmpresa(id));
});

rotasEmpresasInterno.post('/empresas', requireCap('empresa.gerenciar'), async (req, res) => {
  const dados = validar(zEmpresa, req.body);
  // D409 — as rotinas da tributação, com o que só quem cadastra sabe (ICMS, ISS, parcelamentos). Sem o campo, nada é criado
  const { rotinasDaTributacao } = validar(z.object({ rotinasDaTributacao: zOpcoesDaTributacao.optional() }), req.body ?? {});
  res.status(201).json(await empresas.criarEmpresa(req, dados, validar(zMudancaDeGrupo, req.body), rotinasDaTributacao));
});

rotasEmpresasInterno.patch('/empresas/:id', requireCap('empresa.gerenciar'), async (req, res) => {
  const dados = validar(zEmpresa.partial(), req.body);
  // D265 — mudou "Pedir documentos ao cliente pelo portal": vale para as próximas competências; com
  // `aplicarRotinasAbertas`, também para as rotinas da empresa ainda não concluídas
  const { aplicarRotinasAbertas } = validar(z.object({ aplicarRotinasAbertas: z.boolean().optional() }), req.body ?? {});
  // D353 (DN2) — aplicar nas rotinas abertas muda a etapa delas e aceita documentos: é da permissão das rotinas, não do
  // cadastro. Hoje quem edita o cadastro (o Administrador, D601) tem as duas; recusado ANTES de gravar qualquer coisa.
  if (aplicarRotinasAbertas && !req.auth!.capacidades.has('empresa.configurarRotinas')) {
    throw erro.proibido('Só o Administrador aplica a mudança nas rotinas em aberto. Salve sem aplicar: ela vale para as próximas competências.');
  }
  const id = String(req.params.id);
  const antes = await prisma.empresa.findUnique({ where: { id }, select: { pedirDocumentosPortal: true } });
  const empresa = await empresas.atualizarEmpresa(req, id, dados, validar(zMudancaDeGrupo, req.body));
  const mudouPedido = !!antes && dados.pedirDocumentosPortal !== undefined && dados.pedirDocumentosPortal !== antes.pedirDocumentosPortal;
  const rotinasAjustadas = mudouPedido && aplicarRotinasAbertas ? await aplicarPedirDocumentosNasRotinasAbertas(req, id, dados.pedirDocumentosPortal!) : null;
  res.json({ ...empresa, rotinasAjustadas });
});

// ─── Grupos empresariais ───
rotasEmpresasInterno.get('/grupos', requireCap('empresa.visualizar'), async (req, res) => {
  const { divididos } = validar(z.object({ divididos: zBoolQuery }), req.query);
  // D252: o Fiscal vê só os grupos com empresa da carteira dele (e só essas empresas na contagem)
  res.json(await empresas.listarGrupos({ divididos, somenteCarteiraDe: restritoACarteira(req) ? req.auth!.usuario.id : undefined }));
});

rotasEmpresasInterno.get('/grupos/:id', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  const g = await prisma.grupoEmpresarial.findUnique({
    where: { id },
    include: {
      responsavelFiscal: { select: { id: true, nome: true } },
      empresas: {
        select: {
          id: true,
          numero: true,
          razaoSocial: true,
          cnpj: true,
          ativa: true,
          responsavelExcecao: true,
          responsavelExcecaoMotivo: true,
          responsavelExcecaoEm: true,
          responsavelFiscal: { select: { id: true, nome: true } },
        },
      },
    },
  });
  if (!g) throw erro.naoEncontrado('Grupo não encontrado.');
  g.empresas.sort(compararEmpresas);
  if (restritoACarteira(req)) {
    // D252: o Fiscal só vê o grupo se tiver empresa dele no grupo — e, no grupo, só as empresas e o histórico da carteira dele
    const eu = req.auth!.usuario.id;
    const visiveis: typeof g.empresas = [];
    for (const e of g.empresas) if (await podeOperarEmpresa(req.auth!.usuario, e.id)) visiveis.push(e);
    if (visiveis.length === 0) throw erro.naoEncontrado('Grupo não encontrado.');
    const ids = new Set(visiveis.map((e) => e.id));
    const resumo = (await responsabilidade.resumoGrupos({ somenteCarteiraDe: eu })).find((x) => x.id === id);
    const historico = (await responsabilidade.historicoGrupo(id)).filter((h) => (h.empresaId ? ids.has(h.empresaId) : h.anteriorId === eu || h.novoId === eu));
    return res.json({ ...g, empresas: visiveis, responsaveis: resumo?.responsaveis ?? [], dividido: false, historico });
  }
  const resumo = (await responsabilidade.resumoGrupos()).find((x) => x.id === id);
  res.json({ ...g, responsaveis: resumo?.responsaveis ?? [], dividido: resumo?.dividido ?? false, historico: await responsabilidade.historicoGrupo(id) });
});

const zGrupo = z.object({
  nome: zNomeGrupo,
  numero: zNumeroGrupo,
  empresaIds: z.array(zId).max(1000).optional(),
});

rotasEmpresasInterno.post('/grupos', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.status(201).json(await empresas.salvarGrupo(req, null, d, validar(zMudancaDeGrupo, req.body)));
});

rotasEmpresasInterno.patch('/grupos/:id', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.json(await empresas.salvarGrupo(req, String(req.params.id), d, validar(zMudancaDeGrupo, req.body)));
});

/** Define o responsável do grupo; `aplicarEmpresas` aplica a todas as empresas do grupo. */
rotasEmpresasInterno.put('/grupos/:id/responsavel', requireCap('carteira.redistribuir'), async (req, res) => {
  const d = validar(z.object({ responsavelFiscalId: zId.nullable(), aplicarEmpresas: z.boolean().optional() }).merge(zDivisao), req.body);
  res.json(await responsabilidade.definirResponsavelGrupo(req, String(req.params.id), d.responsavelFiscalId, d));
});

// ─────────── Distribuição (D533) ───────────
rotasEmpresasInterno.get('/carteira/distribuicao', requireCap('carteira.redistribuir'), async (_req, res) => {
  res.json(await listarDistribuicao());
});

rotasEmpresasInterno.post('/carteira/distribuir', requireCap('carteira.redistribuir'), async (req, res) => {
  const ids = z.array(zId).max(1000).default([]);
  const d = validar(
    z.object({ responsavelId: zId, grupoIds: ids, empresaIds: ids }).merge(zDivisao).refine((x) => x.grupoIds.length + x.empresaIds.length > 0, 'Escolha ao menos uma empresa ou um grupo.'),
    req.body,
  );
  res.json(await distribuir(req, d, d));
});

rotasEmpresasInterno.post('/carteira/redistribuir', requireCap('carteira.redistribuir'), async (req, res) => {
  const d = validar(z.object({ empresaIds: z.array(zId).min(1).max(1000), responsavelId: zId.nullable() }).merge(zDivisao), req.body);
  res.json(await empresas.redistribuirCarteira(req, d.empresaIds, d.responsavelId, d));
});
