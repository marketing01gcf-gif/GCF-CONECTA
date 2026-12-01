import { Router } from 'express';
import { validar, z, zCnpj, zEmail, zId, zPaginacao } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { limiteSolicitacaoAcesso } from '../../middleware/limites';
import { PERFIS_EXTERNOS, STATUS_VINCULO } from '../../../../shared/dominio';
import * as vinculos from './vinculos.service';
import * as convites from './convites.service';

const zPerfil = z.enum(PERFIS_EXTERNOS);
const zMotivo = z.string().trim().min(3, 'Informe o motivo').max(500);

// ─────────── Cliente (/api/cliente) ───────────
export const rotasVinculosCliente = Router();

rotasVinculosCliente.post('/vinculos/solicitar', limiteSolicitacaoAcesso, async (req, res) => {
  const dados = validar(
    z.object({
      cnpj: zCnpj,
      codigo: z.string().trim().max(40).optional().nullable(),
      perfilSolicitado: z.enum(['RESPONSAVEL', 'FINANCEIRO', 'ADMINISTRATIVO', 'ADMIN_GRUPO']).optional().nullable(),
    }),
    req.body,
  );
  res.json(await vinculos.solicitarAcesso(req, dados));
});

rotasVinculosCliente.get('/vinculos', async (req, res) => {
  res.json(await vinculos.listarMeusVinculos(req.auth!.usuario.id));
});

// ─────────── Equipe (/api/interno) ───────────
export const rotasVinculosInterno = Router();

rotasVinculosInterno.get('/vinculos', requireCap('vinculo.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      status: z.enum(STATUS_VINCULO).optional(),
      empresaId: zId.optional(),
      busca: z.string().trim().max(100).optional(),
    }),
    req.query,
  );
  res.json(await vinculos.listarVinculos(f));
});

rotasVinculosInterno.post('/vinculos/:id/aprovar', requireCap('vinculo.aprovar'), async (req, res) => {
  const { perfil } = validar(z.object({ perfil: zPerfil }), req.body);
  res.json(await vinculos.aprovarVinculo(req, String(req.params.id), perfil));
});

rotasVinculosInterno.post('/vinculos/:id/recusar', requireCap('vinculo.aprovar'), async (req, res) => {
  const { motivo } = validar(z.object({ motivo: zMotivo }), req.body);
  await vinculos.recusarVinculo(req, String(req.params.id), motivo);
  res.json({ ok: true });
});

rotasVinculosInterno.post('/vinculos/:id/revogar', requireCap('vinculo.revogar'), async (req, res) => {
  const { motivo } = validar(z.object({ motivo: zMotivo }), req.body);
  await vinculos.revogarVinculo(req, String(req.params.id), motivo);
  res.json({ ok: true });
});

rotasVinculosInterno.get('/empresas/:empresaId/convites', requireCap('convite.gerar'), async (req, res) => {
  res.json(await convites.listarConvites(String(req.params.empresaId)));
});

rotasVinculosInterno.post('/convites', requireCap('convite.gerar'), async (req, res) => {
  const dados = validar(
    z.object({
      empresaId: zId,
      perfil: zPerfil,
      email: zEmail.optional().nullable().or(z.literal('').transform(() => null)),
      validadeDias: z.coerce.number().int().min(1).max(60).default(7),
    }),
    req.body,
  );
  res.status(201).json(await convites.gerarConvite(req, dados));
});

rotasVinculosInterno.post('/convites/:id/revogar', requireCap('convite.gerar'), async (req, res) => {
  await convites.revogarConvite(req, String(req.params.id));
  res.json({ ok: true });
});
