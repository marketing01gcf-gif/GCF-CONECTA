import type { Request } from 'express';
import QRCode from 'qrcode';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { cifrar, decifrar } from '../../lib/cripto';
import { gerarSegredoTotp, urlOtpAuth, verificarTotp } from './totp';
import { verificarSenha } from './senha';
import { auditar } from '../auditoria/auditoria.service';
import { encerrarSessoesDoUsuario } from './sessao.service';
import { obterConfig } from '../config/config.service';

/** Gera (ou regenera) um segredo pendente e devolve o QR Code para o app autenticador. */
export async function iniciarConfiguracaoMfa(req: Request) {
  const { usuario } = req.auth!;
  if (usuario.mfaAtivo) throw erro.regra('A verificação em duas etapas já está ativa.');
  const segredo = gerarSegredoTotp();
  await prisma.usuario.update({ where: { id: usuario.id }, data: { mfaSegredo: cifrar(segredo), mfaUltimoPasso: null } });
  const url = urlOtpAuth(segredo, usuario.email);
  const qrCode = await QRCode.toDataURL(url, { margin: 1, width: 220 });
  await auditar({ req, acao: 'mfa.configuracao_iniciada' });
  return { segredo, url, qrCode };
}

export async function ativarMfa(req: Request, codigo: string) {
  const { usuario, sessao } = req.auth!;
  if (usuario.mfaAtivo) throw erro.regra('A verificação em duas etapas já está ativa.');
  if (!usuario.mfaSegredo) throw erro.regra('Inicie a configuração antes de ativar.');
  const passo = verificarTotp(decifrar(usuario.mfaSegredo), codigo);
  if (passo === null) throw erro.requisicao('Código inválido. Confira o aplicativo autenticador.');
  await prisma.$transaction([
    prisma.usuario.update({
      where: { id: usuario.id },
      data: { mfaAtivo: true, mfaConfirmadoEm: new Date(), mfaUltimoPasso: passo },
    }),
    prisma.sessao.update({ where: { id: sessao.id }, data: { mfaVerificado: true } }),
  ]);
  await encerrarSessoesDoUsuario(usuario.id, sessao.id);
  await auditar({ req, acao: 'mfa.ativado', entidade: 'Usuario', entidadeId: usuario.id });
}

export async function desativarMfa(req: Request, senha: string, codigo: string) {
  const { usuario } = req.auth!;
  if (!usuario.mfaAtivo || !usuario.mfaSegredo) throw erro.regra('A verificação em duas etapas não está ativa.');
  if (usuario.tipo === 'INTERNO' && (await obterConfig('mfa.obrigatorioInternos'))) {
    throw erro.regra('A verificação em duas etapas é obrigatória para a equipe interna.');
  }
  if (!(await verificarSenha(usuario.senhaHash, senha))) throw erro.requisicao('Senha incorreta.');
  if (verificarTotp(decifrar(usuario.mfaSegredo), codigo, usuario.mfaUltimoPasso) === null) {
    throw erro.requisicao('Código inválido.');
  }
  await prisma.usuario.update({
    where: { id: usuario.id },
    data: { mfaAtivo: false, mfaSegredo: null, mfaConfirmadoEm: null, mfaUltimoPasso: null },
  });
  await auditar({ req, acao: 'mfa.desativado', entidade: 'Usuario', entidadeId: usuario.id });
}

/** Admin: remove o MFA de um usuário que perdeu o dispositivo. */
export async function redefinirMfaDeUsuario(req: Request, usuarioId: string) {
  await prisma.usuario.update({
    where: { id: usuarioId },
    data: { mfaAtivo: false, mfaSegredo: null, mfaConfirmadoEm: null, mfaUltimoPasso: null },
  });
  await encerrarSessoesDoUsuario(usuarioId);
  await auditar({ req, acao: 'mfa.redefinido_pelo_admin', entidade: 'Usuario', entidadeId: usuarioId });
}
