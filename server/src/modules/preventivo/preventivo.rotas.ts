import { Router } from 'express';
import { validar, z, zDataDia, zId } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { hoje } from '../../lib/datas';
import { ABRANGENCIAS_FERIADO, UFS } from '../../../../shared/dominio';
import { criarFeriado, listarFeriados, removerFeriado } from './preventivo.service';

/** Feriados (Configurações → Feriados). Somente quem gerencia as configurações. */
export const rotasPreventivo = Router();

rotasPreventivo.get('/feriados', requireCap('config.gerenciar'), async (req, res) => {
  const { ano } = validar(z.object({ ano: z.coerce.number().int().min(2000).max(2100).optional() }), req.query);
  res.json(await listarFeriados(ano ?? hoje().getUTCFullYear()));
});

rotasPreventivo.post('/feriados', requireCap('config.gerenciar'), async (req, res) => {
  const dados = validar(
    z.object({
      data: zDataDia,
      nome: z.string().trim().min(2).max(120),
      abrangencia: z.enum(ABRANGENCIAS_FERIADO),
      uf: z.string().trim().toUpperCase().pipe(z.enum(UFS)).optional().nullable(),
      municipio: z.string().trim().max(120).optional().nullable(),
    }),
    req.body,
  );
  res.status(201).json(await criarFeriado(req, dados));
});

rotasPreventivo.delete('/feriados/:id', requireCap('config.gerenciar'), async (req, res) => {
  await removerFeriado(req, validar(zId, req.params.id));
  res.status(204).end();
});
