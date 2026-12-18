import { Router } from 'express';
import { validar, z, zBoolQuery, zDataDia, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import { erro } from '../../lib/erros';
import { receberArquivo, validarArquivo, type ArquivoValidado } from '../arquivos/upload';
import * as pagamentos from './pagamentos.service';

/** Comprovante de pagamento: PDF ou imagem (o comprovante do banco). */
const EXTENSOES_COMPROVANTE = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif']);
function validarComprovante(f: Express.Multer.File | undefined): ArquivoValidado {
  const a = validarArquivo(f);
  if (!EXTENSOES_COMPROVANTE.has(a.extensao)) throw erro.requisicao('O comprovante deve ser um PDF ou uma imagem (PNG/JPG).');
  return a;
}

// ─────────── Cliente (/api/cliente) — isolamento por empresa em todas as rotas ───────────
export const rotasPagamentosCliente = Router();

rotasPagamentosCliente.post('/empresas/:empresaId/entregas/:entregaId/pagamento', requireEmpresaAccess('pagamento.informar'), receberArquivo, async (req, res) => {
  const { dataPagamento } = validar(z.object({ dataPagamento: zDataDia }), req.body ?? {});
  const comprovante = req.file ? validarComprovante(req.file) : null;
  res.json(await pagamentos.informarPagamento(req, req.empresaAcesso!.empresaId, String(req.params.entregaId), dataPagamento, comprovante));
});

rotasPagamentosCliente.post('/empresas/:empresaId/entregas/:entregaId/comprovante', requireEmpresaAccess('pagamento.informar'), receberArquivo, async (req, res) => {
  res.json(await pagamentos.anexarComprovante(req, req.empresaAcesso!.empresaId, String(req.params.entregaId), validarComprovante(req.file)));
});

rotasPagamentosCliente.post('/empresas/:empresaId/entregas/:entregaId/nova-guia', requireEmpresaAccess('entrega.visualizar'), async (req, res) => {
  const { mensagem } = validar(z.object({ mensagem: zTextoOpcional(1000) }), req.body ?? {});
  const r = await pagamentos.solicitarNovaGuia(req, req.empresaAcesso!.empresaId, String(req.params.entregaId), mensagem);
  res.status(r.jaExistia ? 200 : 201).json(r);
});

// ─────────── Equipe (/api/interno) ───────────
export const rotasPagamentosInterno = Router();

const zMotivo = z.object({ motivo: zTextoOpcional(1000) });
for (const [caminho, acao] of [
  ['conferir', 'CONFERIR'],
  ['confirmar', 'CONFIRMAR'],
  ['recusar', 'RECUSAR'],
] as const) {
  rotasPagamentosInterno.post(`/entregas/:id/pagamento/${caminho}`, requireCap('pagamento.conferir'), async (req, res) => {
    const { motivo } = validar(zMotivo, req.body ?? {});
    res.json(await pagamentos.acaoEquipe(req, String(req.params.id), acao, motivo));
  });
}

rotasPagamentosInterno.get('/pedidos-cliente', requireCap('pagamento.conferir'), async (req, res) => {
  const f = validar(z.object({ status: z.enum(['ABERTO', 'TODOS']).default('ABERTO'), minhaCarteira: zBoolQuery }), req.query);
  res.json(await pagamentos.listarPedidos(req, f));
});

rotasPagamentosInterno.post('/pedidos-cliente/:id/encerrar', requireCap('pagamento.conferir'), async (req, res) => {
  const { resposta } = validar(z.object({ resposta: z.string().trim().min(5, 'Explique ao cliente (mínimo de 5 caracteres).').max(1000) }), req.body ?? {});
  await pagamentos.encerrarPedido(req, String(req.params.id), resposta);
  res.status(204).end();
});
