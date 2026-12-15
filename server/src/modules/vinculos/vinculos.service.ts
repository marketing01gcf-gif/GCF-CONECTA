import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarCodigo, sha256 } from '../../lib/cripto';
import { formatarCnpj } from '../../../../shared/cnpj';
import { ROTULO_PERFIL_EXTERNO, type PerfilExterno } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { notificar, usuariosInternosComCapacidade } from '../notificacoes/notificacoes.service';
import { encerrarSessoesDoUsuario } from '../auth/sessao.service';
import { obterConfig } from '../config/config.service';
import { emailEhContatoDaEmpresa, paresQueConferem } from '../empresas/emailsContato.service';
import { comTrava } from '../../lib/trava';
import { filtroBuscaEmpresa } from '../empresas/empresas.service';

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
  // 8.4 — e-mail de contato DESTA empresa (nunca de outra): marca o pedido para o escritório
  const emailConfere = !!empresa && (await emailEhContatoDaEmpresa(empresa.id, usuario.email));
  // …e, com a configuração ligada e o e-mail confirmado, aprova sozinho como Responsável
  const automatico = emailConfere && (await elegivelAprovacaoPorEmail(usuario, empresa, existente?.status === 'SOLICITADO' ? existente.perfil : perfil));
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
    if (!automatico) {
      const aprovadores = await usuariosInternosComCapacidade('vinculo.aprovar');
      await notificar(aprovadores, {
        tipo: 'VINCULO_SOLICITADO',
        titulo: 'Nova solicitação de acesso',
        mensagem: `${usuario.nome} (${usuario.email}) solicitou acesso ao CNPJ ${formatarCnpj(cnpj)}${empresa ? ` — ${empresa.razaoSocial}` : ' (CNPJ não cadastrado na base)'}.${emailConfere ? ' O e-mail confere com o cadastro da empresa.' : ''}`,
        link: '/interno/vinculos',
        empresaId: empresa?.id ?? null,
      });
    }
  }
  await auditar({
    req,
    acao: 'vinculo.solicitado',
    entidade: 'VinculoUsuarioEmpresa',
    entidadeId: vinculoId,
    empresaId: empresa?.id ?? null,
    depois: { cnpj, perfil, empresaCadastrada: !!empresa, ...(emailConfere ? { emailConfere: true } : {}) },
  });
  if (automatico && empresa) await aprovarPorEmail(req, vinculoId, usuario, empresa);
  // Resposta SEMPRE neutra (mesmo aprovado sozinho): o cliente é avisado pela notificação "Acesso aprovado"
  return { resultado: 'SOLICITADO' as const, mensagem: MENSAGEM_SOLICITACAO_NEUTRA, avisoCodigo };
}

// ─────────────── 8.4 — aprovação automática por e-mail de contato ───────────────

interface UsuarioParaAprovacao {
  id: string;
  nome: string;
  email: string;
  tipo: string;
  status: string;
  emailConfirmadoEm: Date | null;
}

/**
 * Pode aprovar sozinho? Só com TUDO isto: configuração ligada; empresa cadastrada e ativa; cliente
 * ativo com e-mail CONFIRMADO; perfil pedido = Responsável; e-mail na lista de contatos DESTA empresa.
 */
async function elegivelAprovacaoPorEmail(usuario: UsuarioParaAprovacao, empresa: { id: string; ativa: boolean } | null, perfil: string): Promise<boolean> {
  if (!empresa?.ativa) return false;
  if (usuario.tipo !== 'EXTERNO' || usuario.status !== 'ATIVO' || !usuario.emailConfirmadoEm) return false;
  if (perfil !== 'RESPONSAVEL') return false;
  if (!(await obterConfig('vinculo.aprovarAutomaticoPorEmail'))) return false;
  return emailEhContatoDaEmpresa(empresa.id, usuario.email);
}

async function aprovarPorEmail(req: Request | undefined, vinculoId: string, usuario: UsuarioParaAprovacao, empresa: { id: string; razaoSocial: string }) {
  // Só o pedido ainda em análise (corrida/duplo clique: aprova uma vez só)
  const r = await prisma.vinculoUsuarioEmpresa.updateMany({
    where: { id: vinculoId, status: 'SOLICITADO' },
    data: { status: 'APROVADO', perfil: 'RESPONSAVEL', origem: 'EMAIL_CONTATO', aprovadoEm: new Date(), aprovadoPorId: null, motivo: null, revogadoEm: null, revogadoPorId: null },
  });
  if (r.count === 0) return false;
  await auditar({
    req,
    usuarioId: usuario.id,
    usuarioEmail: usuario.email,
    acao: 'vinculo.aprovado_por_email',
    entidade: 'VinculoUsuarioEmpresa',
    entidadeId: vinculoId,
    empresaId: empresa.id,
    antes: { status: 'SOLICITADO' },
    depois: { status: 'APROVADO', perfil: 'RESPONSAVEL', regra: 'vinculo.aprovarAutomaticoPorEmail', emailConfirmado: true, emailDeContato: true },
  });
  await notificar([usuario.id], {
    tipo: 'VINCULO_APROVADO',
    titulo: 'Acesso aprovado',
    mensagem: `Seu acesso à empresa ${empresa.razaoSocial} foi aprovado com o perfil ${ROTULO_PERFIL_EXTERNO.RESPONSAVEL}.`,
    link: `/empresas/${empresa.id}`,
    empresaId: empresa.id,
  });
  // O escritório fica sabendo (pode revogar a qualquer momento)
  await notificar(await usuariosInternosComCapacidade('vinculo.aprovar'), {
    tipo: 'VINCULO_SOLICITADO',
    titulo: 'Acesso aprovado automaticamente',
    mensagem: `${usuario.nome} (${usuario.email}) recebeu acesso à empresa ${empresa.razaoSocial} como ${ROTULO_PERFIL_EXTERNO.RESPONSAVEL}: e-mail confirmado e cadastrado nos contatos da empresa.`,
    link: '/interno/vinculos',
    empresaId: empresa.id,
  });
  return true;
}

/** Depois de confirmar o e-mail: pedidos ainda em análise passam pela regra (se ligada). */
export async function aprovarPendentesPorEmail(req: Request | undefined, usuarioId: string) {
  if (!(await obterConfig('vinculo.aprovarAutomaticoPorEmail'))) return 0;
  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { id: true, nome: true, email: true, tipo: true, status: true, emailConfirmadoEm: true } });
  if (!usuario) return 0;
  const pendentes = await prisma.vinculoUsuarioEmpresa.findMany({
    where: { usuarioId, status: 'SOLICITADO', empresaId: { not: null } },
    include: { empresa: { select: { id: true, razaoSocial: true, ativa: true } } },
  });
  let aprovados = 0;
  for (const v of pendentes) {
    if (!v.empresa || !(await elegivelAprovacaoPorEmail(usuario, v.empresa, v.perfil))) continue;
    if (await aprovarPorEmail(req, v.id, usuario, v.empresa)) aprovados++;
  }
  return aprovados;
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
            { empresa: filtroBuscaEmpresa(filtro.busca) },
          ],
        }
      : {}),
  };
  const [itens, total] = await Promise.all([
    prisma.vinculoUsuarioEmpresa.findMany({
      where,
      include: {
        usuario: { select: { id: true, nome: true, email: true, telefone: true, status: true, emailConfirmadoEm: true } },
        empresa: { select: { id: true, razaoSocial: true, cnpj: true, ativa: true } },
        aprovadoPor: { select: { nome: true } },
      },
      orderBy: { criadoEm: 'desc' },
      skip: (filtro.pagina - 1) * filtro.porPagina,
      take: filtro.porPagina,
    }),
    prisma.vinculoUsuarioEmpresa.count({ where }),
  ]);
  // 8.4 — "e-mail confere com o cadastro": e-mail do usuário na lista de contatos DA EMPRESA do pedido
  const conferem = await paresQueConferem(itens.map((v) => ({ empresaId: v.empresaId, email: v.usuario.email })));
  return {
    itens: itens.map(({ usuario: { emailConfirmadoEm, ...u }, ...v }) => ({
      ...v,
      usuario: { ...u, emailConfirmado: !!emailConfirmadoEm },
      emailConfere: !!v.empresaId && conferem.has(`${v.empresaId}|${u.email.trim().toLowerCase()}`),
    })),
    total,
    pagina: filtro.pagina,
    porPagina: filtro.porPagina,
  };
}

async function obterVinculo(id: string) {
  const v = await prisma.vinculoUsuarioEmpresa.findUnique({
    where: { id },
    include: { usuario: true, empresa: { select: { id: true, razaoSocial: true, ativa: true } } },
  });
  if (!v) throw erro.naoEncontrado('Solicitação não encontrada.');
  return v;
}

/** Duas pessoas aprovando o mesmo pedido ao mesmo tempo: uma aprova, a outra encontra já aprovado (sem aviso repetido). */
export async function aprovarVinculo(req: Request, id: string, perfil: PerfilExterno) {
  return comTrava(`vinculo:${id}`, () => aprovarVinculoSemTrava(req, id, perfil));
}

async function aprovarVinculoSemTrava(req: Request, id: string, perfil: PerfilExterno) {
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
  return comTrava(`vinculo:${id}`, () => recusarVinculoSemTrava(req, id, motivo));
}

async function recusarVinculoSemTrava(req: Request, id: string, motivo: string) {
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
