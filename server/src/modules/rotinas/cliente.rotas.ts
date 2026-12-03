import { Router } from 'express';
import { validar, z, zCompetencia } from '../../lib/validacao';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import * as cliente from './cliente.service';
import { confirmarRecebimento } from '../entregas/entregas.service';

// Montado em /api/cliente. Toda rota passa por requireEmpresaAccess (isolamento por empresa).
export const rotasRotinasCliente = Router();

rotasRotinasCliente.get('/empresas/:empresaId/competencias', requireEmpresaAccess('empresa.visualizar'), async (req, res) => {
  res.json(await cliente.competenciasDaEmpresa(req.empresaAcesso!.empresaId));
});

rotasRotinasCliente.get('/empresas/:empresaId/dashboard', requireEmpresaAccess('rotina.visualizar'), async (req, res) => {
  const { competencia } = validar(z.object({ competencia: zCompetencia.optional() }), req.query);
  res.json(await cliente.dashboard(req.empresaAcesso!.empresaId, req.empresaAcesso!.capacidades, competencia));
});

rotasRotinasCliente.get('/empresas/:empresaId/rotinas/:rotinaId', requireEmpresaAccess('rotina.visualizar'), async (req, res) => {
  res.json(await cliente.detalheCliente(req.empresaAcesso!.empresaId, String(req.params.rotinaId), req.empresaAcesso!.capacidades, req.auth!.usuario.id));
});

/** Bloco 8.6 — Central de documentos → "Disponibilizados pelo escritório" (somente quem vê entregas). Listar não conta como visualização. */
rotasRotinasCliente.get('/empresas/:empresaId/documentos/disponibilizados', requireEmpresaAccess('entrega.visualizar'), async (req, res) => {
  const { competencia } = validar(z.object({ competencia: zCompetencia.optional() }), req.query);
  res.json(await cliente.documentosDisponibilizados(req.empresaAcesso!.empresaId, req.empresaAcesso!.capacidades, competencia));
});

rotasRotinasCliente.post('/empresas/:empresaId/rotinas/:rotinaId/confirmar', requireEmpresaAccess('entrega.confirmar'), async (req, res) => {
  res.json(await confirmarRecebimento(req, req.empresaAcesso!.empresaId, String(req.params.rotinaId)));
});
