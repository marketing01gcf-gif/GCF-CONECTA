import { Router, type NextFunction, type Request, type Response } from 'express';
import { prisma } from '../../lib/prisma';
import { AppError, erro } from '../../lib/erros';
import { zBoolQuery, validar, z } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import { arquivoNaCarteira, restritoACarteira } from '../acesso/acesso.service';
import { auditar } from '../auditoria/auditoria.service';
import { enviarArquivo } from './arquivos.service';
import { registrarAcessoArquivoCliente } from '../entregas/entregas.service';
import { bloqueioDownloadCliente } from '../pagamentos/pagamentos.regras';

const zInline = z.object({ inline: zBoolQuery });

/**
 * Downloads SEMPRE por endpoint autenticado, com verificação de vínculo e auditoria.
 * Arquivos nunca são servidos como estáticos.
 */

// ─── Cliente: /api/cliente/empresas/:empresaId/arquivos/:arquivoId ───
export const rotasArquivosCliente = Router();

rotasArquivosCliente.get('/empresas/:empresaId/arquivos/:arquivoId', requireEmpresaAccess('empresa.visualizar'), async (req, res) => {
  const { empresaId, capacidades } = req.empresaAcesso!;
  const arquivo = await prisma.arquivo.findFirst({
    // empresaId da rota (já validado) + id do arquivo: trocar IDs não alcança outra empresa
    where: { id: String(req.params.arquivoId), empresaId },
    include: { entrega: { select: { canceladaEm: true, disponibilizadaEm: true, tipo: true, vencimento: true, pagamentoStatus: true, controlePagamento: true, substituidaEm: true } } },
  });
  if (!arquivo) throw erro.naoEncontrado('Arquivo não encontrado.');
  // Entrega "pronta para envio" (ainda não disponibilizada) não existe para o cliente.
  if (arquivo.entregaId && !arquivo.entrega?.disponibilizadaEm) {
    await auditar({ req, acao: 'acesso.negado', entidade: 'Arquivo', entidadeId: arquivo.id, empresaId, depois: { motivo: 'entrega_nao_disponibilizada' } });
    throw erro.naoEncontrado('Arquivo não encontrado.');
  }

  // Arquivo de entrega (guia/cálculo) → exige 'entrega.visualizar' (e entrega não cancelada, abaixo).
  // Arquivo enviado pelo cliente → exige 'documento.visualizar'.
  const ehEntrega = !!arquivo.entregaId;
  const permitido = ehEntrega
    ? capacidades.has('entrega.visualizar')
    : arquivo.comprovanteEntregaId
      ? capacidades.has('entrega.visualizar') // comprovante de pagamento: quem vê as guias
      : arquivo.origem === 'CLIENTE' && capacidades.has('documento.visualizar');
  if (!permitido) {
    await auditar({ req, acao: 'acesso.negado', entidade: 'Arquivo', entidadeId: arquivo.id, empresaId, depois: { motivo: 'perfil_sem_permissao' } });
    throw erro.proibido('Seu perfil nesta empresa não permite acessar este arquivo.');
  }
  const { inline } = validar(zInline, req.query);
  // D404 (GN12) — guia cancelada com a tela do cliente ainda aberta: diz o que houve, sem falar em permissão (nem no motivo interno)
  if (arquivo.entrega?.canceladaEm) {
    await auditar({ req, acao: 'arquivo.bloqueado', entidade: 'Arquivo', entidadeId: arquivo.id, empresaId, depois: { motivo: 'ENTREGA_CANCELADA' } });
    throw erro.regra('Este documento foi cancelado pelo escritório e não deve mais ser usado. Atualize a página para ver os documentos atuais.', 'ENTREGA_CANCELADA');
  }
  if (arquivo.removidoEm) throw erro.regra('Este arquivo foi removido pela política de retenção.');
  // Bloco 5.4: guia vencida sem pagamento (ou substituída) — bloqueio NO SERVIDOR, não só na tela
  const bloqueio = ehEntrega && arquivo.entrega ? bloqueioDownloadCliente(arquivo.entrega) : null;
  if (bloqueio) {
    await auditar({ req, acao: 'arquivo.bloqueado', entidade: 'Arquivo', entidadeId: arquivo.id, empresaId, depois: { motivo: bloqueio.codigo } });
    throw erro.regra(bloqueio.mensagem, bloqueio.codigo);
  }
  // Rastreio (Bloco 2.4): pré-visualização = visualizado; download = baixado (NÃO é confirmação).
  // Registrado antes do envio do conteúdo (permissão já verificada).
  if (ehEntrega) await registrarAcessoArquivoCliente(req.auth!.usuario.id, arquivo, inline).catch((e) => console.error('[rastreio] falha ao registrar acesso', e));
  await enviarArquivo(req, res, arquivo, inline);
});

/**
 * D404 (GN12) — "Ver" abre o arquivo numa aba nova: quando ele não pode ser aberto (guia cancelada, vencida, substituída),
 * a aba mostra a mensagem em texto simples, e não a resposta técnica da API. Só para a aba do navegador: quem pede JSON
 * (as telas e os testes) continua recebendo JSON, com o mesmo status.
 */
rotasArquivosCliente.use('/empresas/:empresaId/arquivos/:arquivoId', (err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent || !(err instanceof AppError) || req.accepts(['json', 'html']) !== 'html') return next(err);
  res.status(err.status).type('text/plain').send(`${err.message}\n\nFeche esta aba para voltar ao portal.`);
});

// ─── Equipe: /api/interno/arquivos/:id ───
export const rotasArquivosInterno = Router();

rotasArquivosInterno.get('/arquivos/:id', requireCap('arquivo.baixar'), async (req, res) => {
  const arquivo = await prisma.arquivo.findUnique({ where: { id: String(req.params.id) } });
  if (!arquivo) throw erro.naoEncontrado('Arquivo não encontrado.');
  // D252: arquivo de outra carteira (inclusive de rotina de outro Fiscal na mesma empresa) não existe para o Fiscal
  if (restritoACarteira(req) && !(await arquivoNaCarteira(req.auth!.usuario, arquivo.id))) throw erro.naoEncontrado('Arquivo não encontrado.');
  const { inline } = validar(zInline, req.query);
  await enviarArquivo(req, res, arquivo, inline);
});
