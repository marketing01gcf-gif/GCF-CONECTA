import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { requireEmpresaAccess } from '../../middleware/empresaAcesso';
import { acessosDaRequisicao } from '../acesso/acesso.service';
import { resumoEmpresas } from '../rotinas/cliente.service';

// Montado em /api/cliente — somente usuários EXTERNOS.
export const rotasEmpresasCliente = Router();

/** Empresas autorizadas do usuário (seletor / visão do grupo). */
rotasEmpresasCliente.get('/empresas', async (req, res) => {
  const acessos = await acessosDaRequisicao(req);
  const empresas = await prisma.empresa.findMany({
    where: { id: { in: [...acessos.keys()] } },
    select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true, regime: true, grupo: { select: { id: true, nome: true } } },
    orderBy: { razaoSocial: 'asc' },
  });
  const grupos = [...new Set(empresas.map((e) => e.grupo?.nome).filter(Boolean))];
  const { competencia, porEmpresa } = await resumoEmpresas(empresas.map((e) => e.id));
  res.json({
    grupo: grupos.length === 1 ? grupos[0] : null,
    competencia,
    empresas: empresas.map((e) => ({
      ...e,
      perfis: acessos.get(e.id)!.perfis,
      capacidades: [...acessos.get(e.id)!.capacidades],
      resumo: porEmpresa.get(e.id) ?? null,
    })),
  });
});

rotasEmpresasCliente.get('/empresas/:empresaId', requireEmpresaAccess('empresa.visualizar'), async (req, res) => {
  const e = await prisma.empresa.findUniqueOrThrow({
    where: { id: req.empresaAcesso!.empresaId },
    select: {
      id: true,
      razaoSocial: true,
      nomeFantasia: true,
      cnpj: true,
      regime: true,
      uf: true,
      municipio: true,
      grupo: { select: { nome: true } },
    },
  });
  res.json({ ...e, perfis: req.empresaAcesso!.perfis, capacidades: [...req.empresaAcesso!.capacidades] });
});
