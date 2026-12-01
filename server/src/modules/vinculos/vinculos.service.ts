import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarCodigo, sha256 } from '../../lib/cripto';
import { formatarCnpj } from '../../../../shared/cnpj';
import { ROTULO_PERFIL_EXTERNO, type PerfilExterno } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { notificar, usuariosInternosComCapacidade } from '../notificacoes/notificacoes.service';
import { encerrarSessoesDoUsuario } from '../auth/sessao.service';

export const MENSAGEM_SOLICITACAO_NEUTRA =
  'Solicitação registrada. Se o CNPJ estiver cadastrado em nossa base, o escritório analisará o pedido e você será avisado por aqui.';

interface DadosSolicitacao {
  cnpj: string;
  codigo?: string | null;
  perfilSolicitado?: PerfilExterno | null;
}

/**
 * Cliente solicita acesso a um CNPJ.
 * - Código de convite válido (do mesmo CNPJ e, se restrito, do mesmo e-mail) → APROVADO.
 * - Caso contrário → SOLICITADO, com resposta NEUTRA (não confirma se o CNPJ existe).
 */
export async function solicitarAcesso(req: Request, dados: DadosSolicitacao) {
  const usuario = req.auth!.usuario;
  const cnpj = dados.cnpj;
  let avisoCodigo: string | null = null;

  if (dados.codigo) {
    const convite = await prisma.convite.findUnique({
      where: { codigoHash: sha256(normalizarCodigo(dados.codigo)) },
      include: { empresa: { select: { id: true, cnpj: true, razaoSocial: true, ativa: true } } },
    });
    const valido =
      !!convite &&
      !convite.usadoEm &&
      !convite.revogadoEm &&
      convite.validoAte.getTime() > Date.now() &&
      convite.empresa.cnpj === cnpj &&
      convite.empresa.ativa &&
      (!convite.email || convite.email === usuario.email);

    if (valido && convite) {
      const vinculo = await prisma.$transaction(async (tx) => {
        const usado = await tx.convite.updateMany({
          where: { id: convite.id, usadoEm: null },
          data: { usadoEm: new Date(), usadoPorId: usuario.id },
        });
        if (usado.count === 0) return null; // corrida: código acabou de ser usado
        return tx.vinculoUsuarioEmpresa.upsert({
          where: { usuarioId_cnpj: { usuarioId: usuario.id, cnpj } },
          create: {
            usuarioId: usuario.id,
            empresaId: convite.empresaId,
            cnpj,
            perfil: convite.perfil,
            status: 'APROVADO',
            origem: 'CODIGO',
            conviteId: convite.id,
            aprovadoEm: new Date(),
            aprovadoPorId: convite.criadoPorId,
          },
          update: {
            empresaId: convite.empresaId,
            perfil: convite.perfil,
            status: 'APROVADO',
            origem: 'CODIGO',
            conviteId: convite.id,
            aprovadoEm: new Date(),
            aprovadoPorId: convite.criadoPorId,
            motivo: null,
            revogadoEm: null,
            revogadoPorId: null,
          },
        });
      });
      if (vinculo) {
        await auditar({
          req,
          acao: 'vinculo.aprovado_por_codigo',
          entidade: 'VinculoUsuarioEmpresa',
          entidadeId: vinculo.id,
          empresaId: convite.empresaId,
          depois: { perfil: vinculo.perfil, conviteId: convite.id },
        });
        return {
          resultado: 'APROVADO' as const,
          mensagem: `Acesso liberado à empresa ${convite.empresa.razaoSocial} como ${ROTULO_PERFIL_EXTERNO[vinculo.perfil as PerfilExterno]}.`,
          empresaId: convite.empresaId,
        };
      }
    }
    avisoCodigo = 'O código informado não é válido, já foi utilizado ou expirou. Registramos uma solicitação comum para análise do escritório.';
    await auditar({ req, acao: 'convite.codigo_invalido', depois: { cnpj } });
  }

  const empresa = await prisma.empresa.findUnique({ where: { cnpj }, select: { id: true, razaoSocial: true, ativa: true } });
  const existente = await prisma.vinculoUsuarioEmpresa.findUnique({
    where: { usuarioId_cnpj: { usuarioId: usuario.id, cnpj } },
  });

  if (existente?.status === 'APROVADO' && empresa?.ativa) {
    return { resultado: 'APROVADO' as const, mensagem: 'Você já possui acesso a esta empresa.', empresaId: empresa.id };
  }

  const perfil = dados.perfilSolicitado ?? 'RESPONSAVEL';
  let vinculoId: string;
  if (existente && existente.status === 'SOLICITADO') {
    vinculoId = existente.id;
  } else {
    const v = await prisma.vinculoUsuarioEmpresa.upsert({
      where: { usuarioId_cnpj: { usuarioId: usuario.id, cnpj } },
      create: { usuarioId: usuario.id, empresaId: empresa?.id ?? null, cnpj, perfil, status: 'SOLICITADO', origem: 'SOLICITACAO' },
      update: { empresaId: empresa?.id ?? null, perfil, status: 'SOLICITADO', origem: 'SOLICITACAO', motivo: null, aprovadoEm: null, aprovadoPorId: null },
    });
    vinculoId = v.id;
    const aprovadores = await usuariosInternosComCapacidade('vinculo.aprovar');
    await notificar(aprovadores, {
      tipo: 'VINCULO_SOLICITADO',
      titulo: 'Nova solicitação de acesso',
      mensagem: `${usuario.nome} (${usuario.email}) solicitou acesso ao CNPJ ${formatarCnpj(cnpj)}${empresa ? ` — ${empresa.razaoSocial}` : ' (CNPJ não cadastrado na base)'}.`,
      link: '/interno/vinculos',
      empresaId: empresa?.id ?? null,
    });
  }
  await auditar({
    req,
    acao: 'vinculo.solicitado',
    entidade: 'VinculoUsuarioEmpresa',
    entidadeId: vinculoId,
    empresaId: empresa?.id ?? null,
    depois: { cnpj, perfil, empresaCadastrada: !!empresa },
  });
  return { resultado: 'SOLICITADO' as const, mensagem: MENSAGEM_SOLICITACAO_NEUTRA, avisoCodigo };
}

/** Vínculos/solicitações do próprio cliente. Nome da empresa só aparece quando APROVADO. */
export async function listarMeusVinculos(usuarioId: string) {
  const vinculos = await prisma.vinculoUsuarioEmpresa.findMany({
    where: { usuarioId },
    include: { empresa: { select: { razaoSocial: true, nomeFantasia: true, ativa: true } } },
    orderBy: { criadoEm: 'desc' },
  });
  return vinculos.map((v) => ({
    id: v.id,
    cnpj: v.cnpj,
    perfil: v.perfil,
    status: v.status,
    origem: v.origem,
    motivo: v.status === 'RECUSADO' || v.status === 'REVOGADO' ? v.motivo : null,
    empresa: v.status === 'APROVADO' && v.empresa?.ativa ? { id: v.empresaId, razaoSocial: v.empresa.razaoSocial, nomeFantasia: v.empresa.nomeFantasia } : null,
    criadoEm: v.criadoEm,
    aprovadoEm: v.aprovadoEm,
  }));
}

// ─────────────── Equipe interna ───────────────

export async function listarVinculos(filtro: { status?: string; empresaId?: string; busca?: string; pagina: number; porPagina: number }) {
  const where = {
    ...(filtro.status ? { status: filtro.status } : {}),
    ...(filtro.empresaId ? { empresaId: filtro.empresaId } : {}),
    ...(filtro.busca
      ? {
          OR: [
            { cnpj: { contains: filtro.busca.replace(/[^0-9A-Za-z]/g, '').toUpperCase() || '§' } },
            { usuario: { email: { contains: filtro.busca.toLowerCase() } } },
            { empresa: { busca: { contains: filtro.busca.toLowerCase() } } },
          ],
        }
      : {}),
  };
  const [itens, total] = await Promise.all([
    prisma.vinculoUsuarioEmpresa.findMany({
      where,
      include: {
        usuario: { select: { id: true, nome: true, email: true, telefone: true, status: true } },
        empresa: { select: { id: true, razaoSocial: true, cnpj: true, ativa: true } },
        aprovadoPor: { select: { nome: true } },
      },
      orderBy: { criadoEm: 'desc' },
      skip: (filtro.pagina - 1) * filtro.porPagina,
      take: filtro.porPagina,
    }),
    prisma.vinculoUsuarioEmpresa.count({ where }),
  ]);
  return { itens, total, pagina: filtro.pagina, porPagina: filtro.porPagina };
}

async function obterVinculo(id: string) {
  const v = await prisma.vinculoUsuarioEmpresa.findUnique({
    where: { id },
    include: { usuario: true, empresa: { select: { id: true, razaoSocial: true, ativa: true } } },
  });
  if (!v) throw erro.naoEncontrado('Solicitação não encontrada.');
  return v;
}

export async function aprovarVinculo(req: Request, id: string, perfil: PerfilExterno) {
  const v = await obterVinculo(id);
  if (v.status === 'APROVADO' && v.perfil === perfil) return v;
  if (!v.empresaId || !v.empresa) {
    throw erro.regra('Este CNPJ não está cadastrado. Cadastre a empresa antes de aprovar o acesso.');
  }
  const atualizado = await prisma.vinculoUsuarioEmpresa.update({
    where: { id },
    data: { status: 'APROVADO', perfil, aprovadoPorId: req.auth!.usuario.id, aprovadoEm: new Date(), motivo: null, revogadoEm: null, revogadoPorId: null },
  });
  await auditar({
    req,
    acao: v.status === 'APROVADO' ? 'vinculo.perfil_alterado' : 'vinculo.aprovado',
    entidade: 'VinculoUsuarioEmpresa',
    entidadeId: id,
    empresaId: v.empresaId,
    antes: { status: v.status, perfil: v.perfil },
    depois: { status: 'APROVADO', perfil },
  });
  await notificar([v.usuarioId], {
    tipo: 'VINCULO_APROVADO',
    titulo: 'Acesso aprovado',
    mensagem: `Seu acesso à empresa ${v.empresa.razaoSocial} foi aprovado com o perfil ${ROTULO_PERFIL_EXTERNO[perfil]}.`,
    link: `/empresas/${v.empresaId}`,
    empresaId: v.empresaId,
  });
  return atualizado;
}

export async function recusarVinculo(req: Request, id: string, motivo: string) {
  const v = await obterVinculo(id);
  if (v.status !== 'SOLICITADO') throw erro.regra('Somente solicitações em análise podem ser recusadas.');
  await prisma.vinculoUsuarioEmpresa.update({ where: { id }, data: { status: 'RECUSADO', motivo } });
  await auditar({ req, acao: 'vinculo.recusado', entidade: 'VinculoUsuarioEmpresa', entidadeId: id, empresaId: v.empresaId, antes: { status: v.status }, depois: { status: 'RECUSADO', motivo } });
  await notificar([v.usuarioId], {
    tipo: 'VINCULO_RECUSADO',
    titulo: 'Solicitação de acesso não aprovada',
    mensagem: `Sua solicitação de acesso ao CNPJ ${formatarCnpj(v.cnpj)} não foi aprovada. Motivo: ${motivo}`,
    link: '/perfil',
  });
}

/** Revogação imediata: o acesso é recalculado a cada requisição. */
export async function revogarVinculo(req: Request, id: string, motivo: string) {
  const v = await obterVinculo(id);
  if (v.status === 'REVOGADO') return;
  await prisma.vinculoUsuarioEmpresa.update({
    where: { id },
    data: { status: 'REVOGADO', motivo, revogadoEm: new Date(), revogadoPorId: req.auth!.usuario.id },
  });
  await auditar({ req, acao: 'vinculo.revogado', entidade: 'VinculoUsuarioEmpresa', entidadeId: id, empresaId: v.empresaId, antes: { status: v.status, perfil: v.perfil }, depois: { status: 'REVOGADO', motivo } });
}

/** Liga solicitações "órfãs" (CNPJ ainda não cadastrado) quando a empresa é criada. */
export async function vincularSolicitacoesOrfas(empresaId: string, cnpj: string) {
  await prisma.vinculoUsuarioEmpresa.updateMany({ where: { cnpj, empresaId: null }, data: { empresaId } });
}

export { encerrarSessoesDoUsuario };
