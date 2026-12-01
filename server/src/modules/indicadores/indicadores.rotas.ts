import { Router } from 'express';
import { validar, z, zCompetencia, zId } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { indicadores } from './indicadores.service';

export const rotasIndicadores = Router();

rotasIndicadores.get('/indicadores', requireCap('indicadores.visualizar'), async (req, res) => {
  const f = validar(z.object({ competencia: zCompetencia.optional(), tipoRotinaId: zId.optional(), responsavelId: zId.optional() }), req.query);
  res.json(await indicadores(f));
});
