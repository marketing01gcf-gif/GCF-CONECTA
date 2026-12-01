import { Router } from 'express';
import { validar, z, zBoolQuery, zCnpj, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { REGIMES, UFS } from '../../../../shared/dominio';
import { podeOperarEmpresa } from '../acesso/acesso.service';
import { prisma } from '../../lib/prisma';
import * as empresas from './empresas.service';
import * as importacao from './importacao.service';
import { receberArquivo } from '../arquivos/upload';
import { sanitizarNome } from '../arquivos/upload';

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
});

export const rotasEmpresasInterno = Router();

rotasEmpresasInterno.get('/empresas', requireCap('empresa.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      busca: z.string().trim().max(120).optional(),
      regime: z.enum(REGIMES).optional(),
      ativa: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
      grupoId: zId.optional(),
      responsavelId: zId.optional(),
      minhaCarteira: zBoolQuery,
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
  res.json(await importacao.previa(conteudo, nome));
});

rotasEmpresasInterno.post('/empresas/importacao/confirmar', requireCap('empresa.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = arquivoPlanilha(req);
  res.json(await importacao.confirmar(req, conteudo, nome));
});

rotasEmpresasInterno.get('/empresas/:id', requireCap('empresa.visualizar'), async (req, res) => {
  const id = String(req.params.id);
  const visualizaTudo = req.auth!.capacidades.has('carteira.visualizarTudo');
  if (!visualizaTudo && !(await podeOperarEmpresa(req.auth!.usuario, id))) throw erro.naoEncontrado('Empresa não encontrada.');
  const empresa = await empresas.obterEmpresa(id);
  res.json({ ...empresa, podeOperar: await podeOperarEmpresa(req.auth!.usuario, id) });
});

rotasEmpresasInterno.post('/empresas', requireCap('empresa.gerenciar'), async (req, res) => {
  const dados = validar(zEmpresa, req.body);
  res.status(201).json(await empresas.criarEmpresa(req, dados));
});

rotasEmpresasInterno.patch('/empresas/:id', requireCap('empresa.gerenciar'), async (req, res) => {
  const dados = validar(zEmpresa.partial(), req.body);
  res.json(await empresas.atualizarEmpresa(req, String(req.params.id), dados));
});

rotasEmpresasInterno.get('/grupos', requireCap('empresa.visualizar'), async (_req, res) => {
  res.json(await empresas.listarGrupos());
});

rotasEmpresasInterno.get('/grupos/:id', requireCap('empresa.visualizar'), async (req, res) => {
  const g = await prisma.grupoEmpresarial.findUnique({
    where: { id: String(req.params.id) },
    include: { empresas: { select: { id: true, razaoSocial: true, cnpj: true, ativa: true }, orderBy: { razaoSocial: 'asc' } } },
  });
  if (!g) throw erro.naoEncontrado('Grupo não encontrado.');
  res.json(g);
});

const zGrupo = z.object({ nome: z.string().trim().min(2).max(120), empresaIds: z.array(zId).max(1000).optional() });

rotasEmpresasInterno.post('/grupos', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.status(201).json(await empresas.salvarGrupo(req, null, d.nome, d.empresaIds));
});

rotasEmpresasInterno.patch('/grupos/:id', requireCap('grupo.gerenciar'), async (req, res) => {
  const d = validar(zGrupo, req.body);
  res.json(await empresas.salvarGrupo(req, String(req.params.id), d.nome, d.empresaIds));
});

rotasEmpresasInterno.post('/carteira/redistribuir', requireCap('carteira.redistribuir'), async (req, res) => {
  const d = validar(z.object({ empresaIds: z.array(zId).min(1).max(1000), responsavelId: zId.nullable() }), req.body);
  res.json(await empresas.redistribuirCarteira(req, d.empresaIds, d.responsavelId));
});
