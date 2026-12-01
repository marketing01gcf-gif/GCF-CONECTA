import { Router } from 'express';
import { validar, z, zBoolQuery, zDataDia, zId } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import { calendarioCliente, calendarioInterno } from './calendario.service';

const zPeriodo = z.object({ de: zDataDia, ate: zDataDia });

export const rotasCalendarioCliente = Router();
rotasCalendarioCliente.get('/empresas/:empresaId/calendario', requireEmpresaAccess('calendario.visualizar'), async (req, res) => {
  const { de, ate } = validar(zPeriodo, req.query);
  res.json(await calendarioCliente(req.empresaAcesso!.empresaId, req.empresaAcesso!.capacidades, de, ate));
});

export const rotasCalendarioInterno = Router();
rotasCalendarioInterno.get('/calendario', requireCap('calendario.visualizar'), async (req, res) => {
  const f = validar(zPeriodo.extend({ responsavelId: zId.optional(), minhaCarteira: zBoolQuery, somentePendentes: zBoolQuery }), req.query);
  res.json(await calendarioInterno(req.auth!.usuario.id, req.auth!.capacidades.has('carteira.visualizarTudo'), f));
});
