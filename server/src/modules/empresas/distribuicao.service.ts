import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import type { RespostaDistribuicao } from '../../../../shared/distribuicao';
import { compararEmpresas, compararGrupos } from '../../../../shared/ordem';
import { exigirResponsavelValido } from '../acesso/acesso.service';
import { redistribuirCarteira } from './empresas.service';
import { definirResponsavelGrupo, type PedidoDivisao } from './responsabilidade.service';

/** D533 — tudo o que a tela "Distribuição" mostra: a busca e os filtros são feitos na própria tela. */
export async function listarDistribuicao(): Promise<RespostaDistribuicao> {
  const pessoa = { select: { id: true, nome: true } } as const;
  const [empresas, grupos, fiscais] = await Promise.all([
    prisma.empresa.findMany({
      where: { ativa: true },
      select: { id: true, numero: true, razaoSocial: true, cnpj: true, grupoId: true, responsavelFiscal: pessoa },
    }),
    prisma.grupoEmpresarial.findMany({
      where: { empresas: { some: { ativa: true } } },
      select: { id: true, numero: true, nome: true, responsavelFiscal: pessoa },
    }),
    prisma.usuario.findMany({ where: { tipo: 'INTERNO', status: 'ATIVO', perfilInterno: 'FISCAL' }, ...pessoa, orderBy: { nome: 'asc' } }),
  ]);
  return {
    fiscais: fiscais.map((f) => ({ ...f, empresas: empresas.filter((e) => e.responsavelFiscal?.id === f.id).length })),
    // D550 — a tela só separa os grupos das empresas sem grupo; a ordem é esta
    grupos: grupos.sort(compararGrupos).map(({ responsavelFiscal, ...g }) => ({ ...g, responsavel: responsavelFiscal })),
    empresas: empresas.sort(compararEmpresas).map(({ responsavelFiscal, ...e }) => ({ ...e, responsavel: responsavelFiscal })),
  };
}

/**
 * D533 — entrega ao fiscal grupos inteiros e empresas avulsas. O grupo inteiro muda junto com o responsável dele, sem
 * conflito; a empresa avulsa segue a regra de sempre (se é de grupo de outro fiscal, 409 com as saídas, D8.5). As avulsas
 * vão primeiro: o conflito aparece antes de qualquer gravação.
 */
export async function distribuir(req: Request, d: { responsavelId: string; grupoIds: string[]; empresaIds: string[] }, divisao: PedidoDivisao) {
  await exigirResponsavelValido(d.responsavelId);
  const grupoIds = [...new Set(d.grupoIds)];
  const grupos = await prisma.grupoEmpresarial.findMany({ where: { id: { in: grupoIds } }, select: { id: true, empresas: { select: { id: true, ativa: true } } } });
  if (grupos.length !== grupoIds.length) throw erro.naoEncontrado('Grupo não encontrado.');
  const nosGrupos = new Set(grupos.flatMap((g) => g.empresas.map((e) => e.id)));
  const avulsas = [...new Set(d.empresaIds)].filter((id) => !nosGrupos.has(id));
  if ((await prisma.empresa.count({ where: { id: { in: avulsas } } })) !== avulsas.length) throw erro.naoEncontrado('Empresa não encontrada.');
  const r = avulsas.length > 0 ? await redistribuirCarteira(req, avulsas, d.responsavelId, divisao) : null;
  for (const g of grupos) await definirResponsavelGrupo(req, g.id, d.responsavelId, { aplicarEmpresas: true });
  return {
    empresas: (r?.atualizadas ?? 0) + grupos.reduce((n, g) => n + g.empresas.filter((e) => e.ativa).length, 0),
    grupos: grupos.length + (r?.gruposReorganizados ?? 0),
    mantidas: r?.mantidas ?? 0,
  };
}
