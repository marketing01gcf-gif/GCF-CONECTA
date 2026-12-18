import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { validar, z, zDataDia, zId, zPaginacao } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { formatarDataHora, inicioDiaLocal, somarDias } from '../../lib/datas';
import { auditar } from './auditoria.service';

// Somente leitura: não existe rota de edição ou exclusão de auditoria.
export const rotasAuditoria = Router();

const zFiltro = z.object({
  usuario: z.string().trim().max(120).optional(),
  empresaId: zId.optional(),
  acao: z.string().trim().max(80).optional(),
  de: zDataDia.optional(),
  ate: zDataDia.optional(),
});

function montarWhere(f: z.infer<typeof zFiltro>) {
  return {
    ...(f.usuario ? { usuarioEmail: { contains: f.usuario.toLowerCase() } } : {}),
    ...(f.empresaId ? { empresaId: f.empresaId } : {}),
    ...(f.acao ? { acao: { startsWith: f.acao } } : {}),
    ...(f.de || f.ate
      ? {
          criadoEm: {
            ...(f.de ? { gte: inicioDiaLocal(f.de) } : {}),
            // "até" é inclusivo: até a meia-noite local do dia seguinte
            ...(f.ate ? { lt: inicioDiaLocal(somarDias(f.ate, 1)) } : {}),
          },
        }
      : {}),
  };
}

rotasAuditoria.get('/auditoria', requireCap('auditoria.visualizar'), async (req, res) => {
  const f = validar(zPaginacao.extend(zFiltro.shape), req.query);
  const where = montarWhere(f);
  const [itens, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { criadoEm: 'desc' }, skip: (f.pagina - 1) * f.porPagina, take: f.porPagina }),
    prisma.auditLog.count({ where }),
  ]);
  const empresaIds = [...new Set(itens.map((i) => i.empresaId).filter((x): x is string => !!x))];
  const empresas = await prisma.empresa.findMany({ where: { id: { in: empresaIds } }, select: { id: true, razaoSocial: true, cnpj: true } });
  const mapa = new Map(empresas.map((e) => [e.id, e]));
  res.json({ itens: itens.map((i) => ({ ...i, empresa: i.empresaId ? (mapa.get(i.empresaId) ?? null) : null })), total, pagina: f.pagina, porPagina: f.porPagina });
});

function csv(valor: unknown): string {
  const s = valor === null || valor === undefined ? '' : String(valor);
  // Neutraliza injeção de fórmulas em planilhas
  const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${seguro.replace(/"/g, '""')}"`;
}

rotasAuditoria.get('/auditoria/exportar.csv', requireCap('auditoria.visualizar'), async (req, res) => {
  const f = validar(zFiltro, req.query);
  const itens = await prisma.auditLog.findMany({ where: montarWhere(f), orderBy: { criadoEm: 'desc' }, take: 50000 });
  await auditar({ req, acao: 'auditoria.exportada', depois: { filtros: f, linhas: itens.length } });
  const cab = ['Data/hora', 'Usuário', 'Ação', 'Entidade', 'ID', 'Empresa', 'Antes', 'Depois', 'IP', 'Navegador'];
  const linhas = itens.map((i) =>
    [formatarDataHora(i.criadoEm), i.usuarioEmail, i.acao, i.entidade, i.entidadeId, i.empresaId, i.antes, i.depois, i.ip, i.userAgent]
      .map(csv)
      .join(';'),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="auditoria-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + [cab.map(csv).join(';'), ...linhas].join('\r\n'));
});
