import { Router } from 'express';
import { validar, z } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { CONFIG_PADRAO, definirConfig, listarConfig, obterConfig, type ChaveConfig } from './config.service';
import { auditar } from '../auditoria/auditoria.service';
import { definirPausa } from '../../jobs/situacao';

export const rotasConfig = Router();

rotasConfig.get('/configuracoes', requireCap('config.gerenciar'), async (_req, res) => {
  res.json(await listarConfig());
});

rotasConfig.put('/configuracoes/:chave', requireCap('config.gerenciar'), async (req, res) => {
  const chave = String(req.params.chave) as ChaveConfig;
  if (!(chave in CONFIG_PADRAO)) throw erro.naoEncontrado('Configuração inexistente.');
  const esperadoNumero = typeof CONFIG_PADRAO[chave] === 'number';
  const { valor } = validar(
    z.object({ valor: esperadoNumero ? z.number().int().min(0).max(3650) : z.boolean() }),
    req.body,
  );
  const antes = await obterConfig(chave);
  await definirConfig(chave, valor, req.auth!.usuario.id);
  await auditar({ req, acao: 'config.alterada', entidade: 'Configuracao', entidadeId: chave, antes: { valor: antes }, depois: { valor } });
  if (chave === 'entrega.diasAntesVencimento' && antes !== valor) {
    const { recalcularDatasRecomendadas } = await import('../preventivo/preventivo.service');
    await recalcularDatasRecomendadas({});
  }
  res.json(await listarConfig());
});

// Rotinas automáticas: consulta, situação (ativa ou pausada, D608) e execução manual
rotasConfig.get('/tarefas', requireCap('config.gerenciar'), async (_req, res) => {
  const { listarTarefas } = await import('../../jobs/agendador');
  res.json(await listarTarefas());
});

rotasConfig.put('/tarefas/:nome/situacao', requireCap('config.gerenciar'), async (req, res) => {
  const { tarefas, estaPausada, listarTarefas } = await import('../../jobs/agendador');
  const tarefa = tarefas.find((t) => t.nome === String(req.params.nome));
  if (!tarefa) throw erro.naoEncontrado('Tarefa inexistente.');
  const { pausada } = validar(z.object({ pausada: z.boolean() }), req.body);
  const antes = await estaPausada(tarefa);
  if (antes !== pausada) {
    await definirPausa(tarefa.nome, pausada, req.auth!.usuario.id);
    await auditar({ req, acao: pausada ? 'tarefa.pausada' : 'tarefa.ativada', entidade: 'Tarefa', entidadeId: tarefa.nome, antes: { pausada: antes }, depois: { pausada } });
  }
  res.json(await listarTarefas());
});

rotasConfig.post('/tarefas/:nome/executar', requireCap('config.gerenciar'), async (req, res) => {
  const { tarefas, executarTarefa } = await import('../../jobs/agendador');
  const nome = String(req.params.nome);
  if (!tarefas.some((t) => t.nome === nome)) throw erro.naoEncontrado('Tarefa inexistente.');
  const resultado = await executarTarefa(nome);
  await auditar({ req, acao: 'tarefa.executada_manualmente', entidade: 'Tarefa', entidadeId: nome, depois: { resultado } });
  res.json({ resultado });
});
