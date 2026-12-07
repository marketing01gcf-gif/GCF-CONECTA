import { Router, type Request } from 'express';
import { validar, z, zBoolQuery, zCnpj, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { PREFERENCIAS_ENTREGA, REGIMES, UFS } from '../../../../shared/dominio';
import { podeOperarEmpresa } from '../acesso/acesso.service';
import { prisma } from '../../lib/prisma';
import * as empresas from './empresas.service';
import * as importacao from './importacao.service';
import * as responsabilidade from './responsabilidade.service';
import { receberArquivo } from '../arquivos/upload';
import { sanitizarNome } from '../arquivos/upload';
import { preferenciasNaoAtendidas } from '../preventivo/preventivo.service';
import { situacaoEmpresa as situacaoEmpresaMovimento } from '../movimento/semMovimento.service';

export const zEmpresa = z.object({
  razaoSocial: z.string().trim().min(2).max(200),
  nomeFantasia: zTextoOpcional(200),
  cnpj: zCnpj,
  regime: z.enum(REGIMES),
  uf: z.string().trim().toUpperCase().pipe(z.enum(UFS)),
  municipio: z.string().trim().min(2).max(120),
  inscricaoEstadual: zTextoOpcional(30),
  inscricaoMunicipal: zTextoOpcional(30),
  ativa: z.boolean().optional(),
  responsavelFiscalId: zId.nullable().optional(),
  grupoId: zId.nullable().optional(),
  // Bloco 6 — preferência de entrega
  preferenciaEntregaTipo: z.enum(PREFERENCIAS_ENTREGA).nullable().optional(),
  preferenciaEntregaValor: z.coerce.number().int().min(1).max(60).nullable().optional(),
  preferenciaEntregaObservacao: zTextoOpcional(500),
  // 8.4 — e-mails de contato (lista; validados e normalizados no serviço)
  emailsContato: z.array(z.string().trim().max(254)).max(50).optional(),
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

export const rotasEmpresasInterno = Router();

/** Fiscal sem "visualizar tudo" só enxerga empresas da própria carteira (404 nas demais). */
async function exigirVisibilidadeEmpresa(req: Request, empresaId: string) {
  const visualizaTudo = req.auth!.capacidades.has('carteira.visualizarTudo');
  if (!visualizaTudo && !(await podeOperarEmpresa(req.auth!.usuario, empresaId))) throw erro.naoEncontrado('Empresa não encontrada.');
}

rotasEmpresasInterno.get('/empresas', requireCap('empresa.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      busca: z.string().trim().max(120).optional(),
      regime: z.enum(REGIMES).optional(),
      ativa: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
      grupoId: zId.optional(),
      responsavelId: zId.optional(),
      minhaCarteira: zBoolQuery,
      /** Agrupa por grupo empresarial (grupos em ordem alfabética, "Sem grupo" por último) */
      agrupar: zBoolQuery,
    }),
    req.query,
  );
  res.json(await empresas.listarEmpresas(f, req.auth!.usuario, req.auth!.capacidades.has('carteira.visualizarTudo')));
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
  res.json(await importacao.confirmar(req, conteudo, nome, validar(zDivisao, req.body ?? {})));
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
  res.status(201).json(await empresas.criarEmpresa(req, dados, validar(zDivisao, req.body)));
});

rotasEmpresasInterno.patch('/empresas/:id', requireCap('empresa.gerenciar'), async (req, res) => {
  const dados = validar(zEmpresa.partial(), req.body);
  res.json(await empresas.atualizarEmpresa(req, String(req.params.id), dados, validar(zDivisao, req.body)));
});

// ─── Grupos empresariais ───
rotasEmpresasInterno.get('/grupos', requireCap('empresa.visualizar'), async (req, res) => {
  const { divididos } = validar(z.object({ divididos: zBoolQuery }), req.query);
  res.json(await empresas.listarGrupos({ divididos }));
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
          razaoSocial: true,
          cnpj: true,
          ativa: true,
          responsavelExcecao: true,
          responsavelExcecaoMotivo: true,
          responsavelExcecaoEm: true,
          responsavelFiscal: { select: { id: true, nome: true } },
        },
        orderBy: { razaoSocial: 'asc' },
      },
    },
  });
  if (!g) throw erro.naoEncontrado('Grupo não encontrado.');
  // Fiscal sem "visualizar tudo": só vê grupos em que responde pelo grupo ou por alguma empresa
  if (!req.auth!.capacidades.has('carteira.visualizarTudo')) {
    const usuarioId = req.auth!.usuario.id;
    let visivel = g.responsavelFiscalId === usuarioId;
    for (const e of g.empresas) if (!visivel && (await podeOperarEmpresa(req.auth!.usuario, e.id))) visivel = true;
    if (!visivel) throw erro.naoEncontrado('Grupo não encontrado.');
  }
  const resumo = (await responsabilidade.resumoGrupos()).find((x) => x.id === id);
  res.json({ ...g, responsaveis: resumo?.responsaveis ?? [], dividido: resumo?.dividido ?? false, historico: await responsabilidade.historicoGrupo(id) });
});

const zGrupo = z.object({ nome: z.string().trim().min(2).max(120), empresaIds: z.array(zId).max(1000).optional() });

rotasEmpresasInterno.post('/grupos', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.status(201).json(await empresas.salvarGrupo(req, null, d.nome, d.empresaIds));
});

rotasEmpresasInterno.patch('/grupos/:id', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.json(await empresas.salvarGrupo(req, String(req.params.id), d.nome, d.empresaIds, validar(zDivisao, req.body)));
});

/** Define o responsável do grupo; `aplicarEmpresas` aplica a todas as empresas do grupo. */
rotasEmpresasInterno.put('/grupos/:id/responsavel', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(z.object({ responsavelFiscalId: zId.nullable(), aplicarEmpresas: z.boolean().optional() }).merge(zDivisao), req.body);
  res.json(await responsabilidade.definirResponsavelGrupo(req, String(req.params.id), d.responsavelFiscalId, d));
});

rotasEmpresasInterno.post('/carteira/redistribuir', requireCap('carteira.redistribuir'), async (req, res) => {
  const d = validar(z.object({ empresaIds: z.array(zId).min(1).max(1000), responsavelId: zId.nullable() }).merge(zDivisao), req.body);
  res.json(await empresas.redistribuirCarteira(req, d.empresaIds, d.responsavelId, d));
});
