import { Router } from 'express';
import { TIPOS_ENTREGA, chaveCompetencia } from '../../../../shared/dominio';
import { TRIBUTACOES_ENTREGA } from '../../../../shared/tiposEntrega';
import { validar, z, zCompetencia } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import * as tipos from './tiposEntrega.service';

/** Cadastro "Tipos de entrega" (D506). Leitura: a equipe, para publicar. Edição: só o Administrador (D533). */
export const rotasTiposEntrega = Router();

/** D537 — "AAAA-MM"; null tira o limite */
const zLimite = zCompetencia.transform(chaveCompetencia).nullable().optional();

const zTipo = z.object({
  nome: z.string().trim().min(2, 'Informe o nome (mínimo de 2 letras).').max(60, 'Use até 60 letras no nome.'),
  natureza: z.enum(TIPOS_ENTREGA),
  tributacoes: z.array(z.enum(TRIBUTACOES_ENTREGA)).min(1, 'Escolha pelo menos uma tributação.'),
  ativo: z.boolean().optional(),
  competenciaDe: zLimite,
  competenciaAte: zLimite,
});

rotasTiposEntrega.get('/tipos-entrega', requireCap('painel.visualizar'), async (_req, res) => {
  res.json(await tipos.listarTiposEntrega());
});

rotasTiposEntrega.post('/tipos-entrega', requireCap('entrega.configurarTipos'), async (req, res) => {
  res.status(201).json(await tipos.salvarTipoEntrega(req, null, validar(zTipo, req.body)));
});

rotasTiposEntrega.patch('/tipos-entrega/:id', requireCap('entrega.configurarTipos'), async (req, res) => {
  res.json(await tipos.salvarTipoEntrega(req, String(req.params.id), validar(zTipo.partial(), req.body)));
});
