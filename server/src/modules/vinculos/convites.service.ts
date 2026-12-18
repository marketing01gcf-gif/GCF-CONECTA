import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { codigoLegivel, normalizarCodigo, sha256 } from '../../lib/cripto';
import { formatarCnpj } from '../../../../shared/cnpj';
import { ROTULO_PERFIL_EXTERNO, type PerfilExterno } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { enviarEmailDireto } from '../notificacoes/canais';
import { env } from '../../config/env';

/** Gera um código de convite. O código em claro é devolvido UMA única vez. */
export async function gerarConvite(
  req: Request,
  dados: { empresaId: string; perfil: PerfilExterno; email?: string | null; validadeDias: number },
) {
  const empresa = await prisma.empresa.findUnique({ where: { id: dados.empresaId } });
  if (!empresa) throw erro.naoEncontrado('Empresa não encontrada.');
  if (!empresa.ativa) throw erro.regra('Não é possível convidar para uma empresa inativa.');

  const codigo = `GCF-${codigoLegivel(8)}`;
  const convite = await prisma.convite.create({
    data: {
      empresaId: empresa.id,
      email: dados.email ?? null,
      perfil: dados.perfil,
      codigoHash: sha256(normalizarCodigo(codigo)),
      codigoFinal: codigo.slice(-4),
      validoAte: new Date(Date.now() + dados.validadeDias * 24 * 3600 * 1000),
      criadoPorId: req.auth!.usuario.id,
    },
  });
  await auditar({
    req,
    acao: 'convite.gerado',
    entidade: 'Convite',
    entidadeId: convite.id,
    empresaId: empresa.id,
    depois: { perfil: dados.perfil, email: dados.email ?? null, validoAte: convite.validoAte },
  });

  let emailEnviado = false;
  if (dados.email) {
    emailEnviado = await enviarEmailDireto(dados.email, dados.email, {
      tipo: 'CONVITE',
      titulo: `Convite de acesso — ${empresa.razaoSocial}`,
      mensagem:
        `Você foi convidado(a) a acompanhar a empresa ${empresa.razaoSocial} (CNPJ ${formatarCnpj(empresa.cnpj)}) ` +
        `no Portal Fiscal GCF, com o perfil ${ROTULO_PERFIL_EXTERNO[dados.perfil]}.\n\n` +
        `1. Crie sua conta (ou entre, se já tiver uma).\n2. Em "Solicitar acesso", informe o CNPJ e o código: ${codigo}\n\n` +
        `O código vale até ${convite.validoAte.toLocaleDateString('pt-BR')}.`,
      link: `${env.APP_URL}/cadastro`,
    }).catch(() => false);
  }

  return { convite: { ...convite, codigoHash: undefined }, codigo, emailEnviado };
}

export async function listarConvites(empresaId: string) {
  const convites = await prisma.convite.findMany({
    where: { empresaId },
    include: { criadoPor: { select: { nome: true } }, usadoPor: { select: { nome: true, email: true } } },
    orderBy: { criadoEm: 'desc' },
  });
  return convites.map(({ codigoHash: _h, ...c }) => ({
    ...c,
    situacao: c.revogadoEm ? 'REVOGADO' : c.usadoEm ? 'USADO' : c.validoAte.getTime() < Date.now() ? 'EXPIRADO' : 'VALIDO',
  }));
}

export async function revogarConvite(req: Request, id: string) {
  const c = await prisma.convite.findUnique({ where: { id } });
  if (!c) throw erro.naoEncontrado('Convite não encontrado.');
  if (c.usadoEm || c.revogadoEm) return;
  await prisma.convite.update({ where: { id }, data: { revogadoEm: new Date() } });
  await auditar({ req, acao: 'convite.revogado', entidade: 'Convite', entidadeId: id, empresaId: c.empresaId });
}
