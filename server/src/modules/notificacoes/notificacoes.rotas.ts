import { Router, type Request } from 'express';
import { validar, z, zBoolQuery, zId, zPaginacao } from '../../lib/validacao';
import { erro } from '../../lib/erros';
import { acessosDaRequisicao } from '../acesso/acesso.service';
import { auditar } from '../auditoria/auditoria.service';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import * as n from './notificacoes.service';

// Montado em /api/notificacoes (qualquer usuário autenticado; sempre filtrado pelo próprio usuário)
export const rotasNotificacoes = Router();

/**
 * Cliente: as notificações são vistas por EMPRESA ABERTA (?empresaId=), conferida contra os acessos
 * ATUAIS da pessoa. Empresa sem acesso (outra empresa ou vínculo removido) responde 404.
 */
async function escopoDa(req: Request): Promise<n.EscopoNotificacoes> {
  if (req.auth!.usuario.tipo !== 'EXTERNO') return { tipo: 'INTERNO' };
  const { empresaId } = validar(z.object({ empresaId: zId.optional() }), req.query);
  const acessos = await acessosDaRequisicao(req);
  if (empresaId && !acessos.has(empresaId)) {
    await auditar({ req, acao: 'acesso.negado', entidade: 'Notificacao', empresaId, depois: { motivo: 'sem_vinculo_com_a_empresa', rota: req.originalUrl } });
    throw erro.naoEncontrado('Empresa não encontrada.');
  }
  return { tipo: 'EXTERNO', empresaId: empresaId ?? null, acessiveis: [...acessos.keys()] };
}

rotasNotificacoes.get('/', async (req, res) => {
  const f = validar(zPaginacao.extend({ naoLidas: zBoolQuery, empresaId: zId.optional() }), req.query);
  res.json(await n.listarNotificacoes(req.auth!.usuario.id, await escopoDa(req), f.pagina, f.porPagina, f.naoLidas));
});

rotasNotificacoes.get('/contagem', async (req, res) => {
  res.json({ naoLidas: await n.contarNaoLidas(req.auth!.usuario.id, await escopoDa(req)) });
});

rotasNotificacoes.post('/:id/lida', async (req, res) => {
  validar(z.object({ id: z.string().min(1).max(64) }), req.params);
  if (!(await n.marcarLida(req.auth!.usuario.id, await escopoDa(req), String(req.params.id)))) throw erro.naoEncontrado('Notificação não encontrada.');
  res.json({ ok: true });
});

rotasNotificacoes.post('/ler-todas', async (req, res) => {
  await n.marcarTodasLidas(req.auth!.usuario.id, await escopoDa(req));
  res.json({ ok: true });
});

/**
 * Montado em /api/cliente. "Li e estou ciente": confirma a leitura de uma notificação da empresa aberta.
 * Empresa sem acesso, notificação de outra pessoa, de outra empresa ou inexistente → 404.
 */
export const rotasNotificacoesCliente = Router();
rotasNotificacoesCliente.post('/empresas/:empresaId/notificacoes/:id/confirmar-leitura', requireEmpresaAccess('empresa.visualizar'), async (req, res) => {
  const { id } = validar(z.object({ id: z.string().min(1).max(64) }), req.params);
  const r = await n.confirmarLeitura(req, req.auth!.usuario.id, req.empresaAcesso!.empresaId, id);
  if (!r) throw erro.naoEncontrado('Notificação não encontrada.');
  res.json(r);
});
