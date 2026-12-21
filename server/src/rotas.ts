import { Router } from 'express';
import { requireAuth, requireExterno, requireInterno } from './middleware/autenticacao';
import { rotasAuth } from './modules/auth/auth.rotas';
import { rotasNotificacoes, rotasNotificacoesCliente } from './modules/notificacoes/notificacoes.rotas';
import { rotasVinculosCliente, rotasVinculosInterno } from './modules/vinculos/vinculos.rotas';
import { rotasUsuarios } from './modules/usuarios/usuarios.rotas';
import { rotasAuditoria } from './modules/auditoria/auditoria.rotas';
import { rotasConfig } from './modules/config/config.rotas';
import { rotasEmpresasInterno } from './modules/empresas/empresas.rotas';
import { rotasEmpresasCliente } from './modules/empresas/cliente.rotas';
import { rotasRotinasCliente } from './modules/rotinas/cliente.rotas';
import { rotasRotinasInterno } from './modules/rotinas/rotinas.rotas';
import { rotasArquivosCliente, rotasArquivosInterno } from './modules/arquivos/arquivos.rotas';
import { rotasDocumentosCliente, rotasDocumentosInterno } from './modules/documentos/documentos.rotas';
import { rotasCalendarioCliente, rotasCalendarioInterno } from './modules/calendario/calendario.rotas';
import { rotasIndicadores } from './modules/indicadores/indicadores.rotas';
import { rotasGestorFiscal } from './modules/demandas/demandas.rotas';
import { rotasLotes } from './modules/lotes/lotes.rotas';
import { rotasMovimento } from './modules/movimento/movimento.rotas';
import { rotasPagamentosCliente, rotasPagamentosInterno } from './modules/pagamentos/pagamentos.rotas';
import { rotasPreventivo } from './modules/preventivo/preventivo.rotas';
import { rotasVisaoGeral } from './modules/visaoGeral/visaoGeral.rotas';
import { rotasErrosTela, rotasSistemaInterno } from './modules/sistema/sistema.rotas';
import { rotasTiposEntrega } from './modules/entregas/tiposEntrega.rotas';

/**
 * Mapa da API:
 *   /api/auth/*          autenticação (pública ou autenticada conforme a rota)
 *   /api/notificacoes/*  notificações do próprio usuário
 *   /api/cliente/*       área do cliente (EXTERNO) — isolamento por empresa
 *   /api/interno/*       área da equipe (INTERNO) — capabilities por perfil
 */
export function montarRotas() {
  const api = Router();

  api.get('/saude', (_req, res) => {
    res.json({ ok: true, servico: 'portal-acompanhamento-fiscal', horario: new Date().toISOString() });
  });

  api.use(rotasErrosTela);
  api.use('/auth', rotasAuth);
  api.use('/notificacoes', requireAuth(), rotasNotificacoes);

  const cliente = Router();
  cliente.use(requireAuth(), requireExterno);
  cliente.use(rotasVinculosCliente);
  cliente.use(rotasEmpresasCliente);
  cliente.use(rotasRotinasCliente);
  cliente.use(rotasArquivosCliente);
  cliente.use(rotasDocumentosCliente);
  cliente.use(rotasCalendarioCliente);
  cliente.use(rotasPagamentosCliente);
  cliente.use(rotasNotificacoesCliente);
  api.use('/cliente', cliente);

  const interno = Router();
  interno.use(requireAuth(), requireInterno);
  interno.use(rotasUsuarios);
  interno.use(rotasVinculosInterno);
  interno.use(rotasEmpresasInterno);
  interno.use(rotasRotinasInterno);
  interno.use(rotasTiposEntrega);
  interno.use(rotasArquivosInterno);
  interno.use(rotasDocumentosInterno);
  interno.use(rotasCalendarioInterno);
  interno.use(rotasIndicadores);
  interno.use(rotasGestorFiscal);
  interno.use(rotasLotes);
  interno.use(rotasMovimento);
  interno.use(rotasPagamentosInterno);
  interno.use(rotasPreventivo);
  interno.use(rotasVisaoGeral);
  interno.use(rotasAuditoria);
  interno.use(rotasConfig);
  interno.use(rotasSistemaInterno);
  api.use('/interno', interno);

  return api;
}
