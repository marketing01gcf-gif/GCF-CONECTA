import { Router } from 'express';
import { validar, z, zBoolQuery, zCompetencia, zId } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { visaoGeral } from './visaoGeral.service';
import { reconciliacao } from './reconciliacao.service';
import { minhaCarteira } from './minhaCarteira.service';

/** Bloco 7 — visão geral da equipe (operação na carteira + gestão para Administrador/Gestor). */
export const rotasVisaoGeral = Router();

rotasVisaoGeral.get('/visao-geral', requireCap('painel.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), minhaCarteira: zBoolQuery }), req.query);
  const caps = req.auth!.capacidades;
  res.json(await visaoGeral(req.auth!.usuario.id, { visualizaTudo: caps.has('carteira.visualizarTudo'), gestao: caps.has('indicadores.visualizar') }, f));
});

/** "Minha carteira — o que fazer hoje": sempre só a carteira de quem pede (tela inicial do Fiscal). */
rotasVisaoGeral.get('/minha-carteira', requireCap('painel.visualizar'), async (req, res) => {
  res.json(await minhaCarteira(req.auth!.usuario.id));
});

/** Bloco 8.3 — reconciliação da competência (Gestão do escritório: sempre o escritório todo). */
rotasVisaoGeral.get('/visao-geral/reconciliacao', requireCap('indicadores.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), tipoRotinaId: zId.optional() }), req.query);
  res.json(await reconciliacao(f));
});
