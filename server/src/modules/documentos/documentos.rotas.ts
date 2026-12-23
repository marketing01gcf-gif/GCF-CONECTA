import { Router } from 'express';
import { validar, z, zBoolQuery, zCompetencia, zId, zPaginacao, zTextoOpcional, zDataDia } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import { erro } from '../../lib/erros';
import { REGIMES } from '../../../../shared/dominio';
import { exigirEmpresaVisivel, podeOperarRotina, restritoACarteira } from '../acesso/acesso.service';
import { prisma } from '../../lib/prisma';
import { receberArquivo, validarArquivo } from '../arquivos/upload';
import * as docs from './documentos.service';
import * as config from './configuracao.service';

// ─────────── Cliente (/api/cliente) ───────────
export const rotasDocumentosCliente = Router();

rotasDocumentosCliente.get('/empresas/:empresaId/documentos', requireEmpresaAccess('documento.visualizar'), async (req, res) => {
  const { competencia } = validar(z.object({ competencia: zCompetencia.optional() }), req.query);
  res.json(await docs.centralDocumentos(req.empresaAcesso!.empresaId, competencia));
});

rotasDocumentosCliente.post(
  '/empresas/:empresaId/solicitacoes/:solicitacaoId/arquivos',
  requireEmpresaAccess('documento.enviar'),
  receberArquivo,
  async (req, res) => {
    const { substituiArquivoId, confirmarCnpjDivergente } = validar(z.object({ substituiArquivoId: zId.optional().nullable(), confirmarCnpjDivergente: zBoolQuery }), req.body ?? {});
    const arquivo = validarArquivo(req.file);
    res.status(201).json(await docs.enviarParaSolicitacao(req, req.empresaAcesso!.empresaId, String(req.params.solicitacaoId), arquivo, substituiArquivoId, { confirmarCnpjDivergente }));
  },
);

rotasDocumentosCliente.post('/empresas/:empresaId/documentos/avulso', requireEmpresaAccess('documento.enviar'), receberArquivo, async (req, res) => {
  const d = validar(z.object({ rotinaCompetenciaId: zId, descricao: z.string().trim().min(3, 'Descreva o documento').max(150), confirmarCnpjDivergente: zBoolQuery }), req.body ?? {});
  const arquivo = validarArquivo(req.file);
  res.status(201).json(await docs.enviarAvulso(req, req.empresaAcesso!.empresaId, d.rotinaCompetenciaId, d.descricao, arquivo, { confirmarCnpjDivergente: d.confirmarCnpjDivergente }));
});

// ─────────── Equipe (/api/interno) ───────────
export const rotasDocumentosInterno = Router();

rotasDocumentosInterno.get('/documentos/fila', requireCap('documento.analisar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      competencia: zCompetencia.optional(),
      busca: z.string().trim().max(120).optional(),
      minhaCarteira: zBoolQuery,
      responsavelId: zId.optional(),
      // Item 4 (tributação): na tela o nome é "Tributação"; o parâmetro continua `regime` (como no Painel e em Empresas)
      regime: z.enum(REGIMES).optional(),
      porEmpresa: zBoolQuery,
    }),
    req.query,
  );
  // D252: o Fiscal fica sempre na própria carteira; o filtro de responsável é só do Administrador (o Gestor não abre a fila, D319)
  if (restritoACarteira(req)) f.responsavelId = undefined;
  res.json(await docs.filaAnalise(req.auth!.usuario, !restritoACarteira(req), f));
});

// Item 4 (tributação) — "Documentos por tributação": a mesma capacidade e o mesmo recorte de carteira da fila (o Fiscal
// só a carteira dele; o Administrador, tudo). D358 — a tela saiu da Análise de documentos e fica na Gestão, que usa o
// mesmo cálculo em /visao-geral/documentos-por-tributacao
rotasDocumentosInterno.get('/documentos/por-tributacao', requireCap('documento.analisar'), async (req, res) => {
  const { competencia } = validar(z.object({ competencia: zCompetencia.optional() }), req.query);
  res.json(await docs.documentosPorTributacao(req.auth!.usuario, !restritoACarteira(req), competencia));
});

rotasDocumentosInterno.post('/solicitacoes/:id/aceitar', requireCap('documento.analisar'), async (req, res) => {
  const { recebidoForaPortal } = validar(z.object({ recebidoForaPortal: z.boolean().optional().default(false) }), req.body ?? {});
  await docs.aceitarSolicitacao(req, String(req.params.id), recebidoForaPortal);
  res.json({ ok: true });
});

rotasDocumentosInterno.post('/solicitacoes/:id/complemento', requireCap('documento.analisar'), async (req, res) => {
  const { motivo, documentoAceito } = validar(
    z.object({ motivo: z.string().trim().min(5, 'Explique ao cliente o que precisa ser enviado').max(1000), documentoAceito: z.boolean().optional().default(false) }),
    req.body,
  );
  await docs.solicitarComplemento(req, String(req.params.id), motivo, documentoAceito);
  res.json({ ok: true });
});

rotasDocumentosInterno.post('/rotinas/:id/solicitacoes', requireCap('documento.solicitar'), async (req, res) => {
  const d = validar(
    z.object({ tipoDocumentoId: zId, titulo: zTextoOpcional(150), instrucoes: zTextoOpcional(1000), obrigatorio: z.boolean().default(true), prazo: zDataDia.nullish() }),
    req.body,
  );
  res.status(201).json(await docs.criarSolicitacaoAvulsa(req, String(req.params.id), d));
});

rotasDocumentosInterno.get('/empresas/:empresaId/arquivos', requireCap('empresa.visualizar'), async (req, res) => {
  const empresaId = String(req.params.empresaId);
  await exigirEmpresaVisivel(req, empresaId);
  const { competencia } = validar(z.object({ competencia: zCompetencia.optional() }), req.query);
  // D252: arquivos de rotina de outro Fiscal (na mesma empresa) ficam de fora
  res.json(await docs.arquivosDaEmpresa(empresaId, competencia, restritoACarteira(req) ? req.auth!.usuario.id : undefined));
});

// Catálogo de tipos de documento e configuração
rotasDocumentosInterno.get('/tipos-documento', async (_req, res) => {
  res.json(await config.listarTiposDocumento());
});
const zTipoDoc = z.object({ nome: z.string().trim().min(2).max(120), descricao: zTextoOpcional(500), ativo: z.boolean().optional() });
rotasDocumentosInterno.post('/tipos-documento', requireCap('rotina.configurar'), async (req, res) => {
  res.status(201).json(await config.salvarTipoDocumento(req, null, validar(zTipoDoc, req.body)));
});
rotasDocumentosInterno.patch('/tipos-documento/:id', requireCap('rotina.configurar'), async (req, res) => {
  res.json(await config.salvarTipoDocumento(req, String(req.params.id), validar(zTipoDoc, req.body)));
});

rotasDocumentosInterno.get('/tipos-rotina/:id/documentos', async (req, res) => {
  res.json(await config.listarPadroes(String(req.params.id)));
});
rotasDocumentosInterno.put('/tipos-rotina/:id/documentos', requireCap('rotina.configurar'), async (req, res) => {
  const { itens } = validar(
    z.object({ itens: z.array(z.object({ tipoDocumentoId: zId, obrigatorio: z.boolean(), instrucoes: zTextoOpcional(1000) })).max(30) }),
    req.body,
  );
  res.json(await config.definirPadroes(req, String(req.params.id), itens));
});

rotasDocumentosInterno.get('/rotinas-empresa/:id/documentos', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  if (restritoACarteira(req)) {
    // D252: rotina configurada de outra carteira não existe para o Fiscal
    const re = await prisma.rotinaEmpresa.findUnique({ where: { id }, select: { empresaId: true, responsavelId: true } });
    if (!re || !(await podeOperarRotina(req.auth!.usuario, re))) throw erro.naoEncontrado('Rotina não encontrada.');
  }
  res.json(await config.listarExigidos(id));
});
rotasDocumentosInterno.post('/rotinas-empresa/:id/documentos', requireCap('empresa.configurarRotinas'), async (req, res) => {
  const d = validar(z.object({ tipoDocumentoId: zId, obrigatorio: z.boolean().default(true), instrucoes: zTextoOpcional(1000) }), req.body);
  res.status(201).json(await config.adicionarExigido(req, String(req.params.id), d));
});
rotasDocumentosInterno.patch('/documentos-exigidos/:id', requireCap('empresa.configurarRotinas'), async (req, res) => {
  const d = validar(z.object({ obrigatorio: z.boolean().optional(), instrucoes: zTextoOpcional(1000), ativo: z.boolean().optional() }), req.body);
  res.json(await config.atualizarExigido(req, String(req.params.id), d));
});
