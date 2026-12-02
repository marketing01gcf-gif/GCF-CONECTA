import { Router } from 'express';
import { validar, z } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { erro } from '../../lib/erros';
import { CONFIG_PADRAO, definirConfig, listarConfig, obterConfig, type ChaveConfig } from './config.service';
import { auditar } from '../auditoria/auditoria.service';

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

// Rotinas automáticas: consulta e execução manual
rotasConfig.get('/tarefas', requireCap('config.gerenciar'), async (_req, res) => {
  const { tarefas } = await import('../../jobs/agendador');
  res.json(tarefas.map(({ nome, descricao, expressao }) => ({ nome, descricao, expressao })));
});

rotasConfig.post('/tarefas/:nome/executar', requireCap('config.gerenciar'), async (req, res) => {
  const { tarefas, executarTarefa } = await import('../../jobs/agendador');
  const nome = String(req.params.nome);
  if (!tarefas.some((t) => t.nome === nome)) throw erro.naoEncontrado('Tarefa inexistente.');
  const resultado = await executarTarefa(nome);
  await auditar({ req, acao: 'tarefa.executada_manualmente', entidade: 'Tarefa', entidadeId: nome, depois: { resultado } });
  res.json({ resultado });
});
