import { prisma } from '../lib/prisma';

/**
 * D608 — situação de cada rotina automática: ativa ou pausada. Fica na tabela de configurações, uma linha por rotina, e só o
 * Administrador muda, em Configurações › Rotinas automáticas. Sem linha, vale o padrão da rotina (`pausadaPorPadrao`).
 * A leitura vai direto ao banco, sem memória: pausar vale já para o próximo horário.
 */
const chave = (nome: string) => `rotina.pausada:${nome}`;

export async function rotinaPausada(nome: string, padrao: boolean): Promise<boolean> {
  const linha = await prisma.configuracao.findUnique({ where: { chave: chave(nome) } });
  return linha ? JSON.parse(linha.valor) === true : padrao;
}

export async function definirPausa(nome: string, pausada: boolean, usuarioId: string): Promise<void> {
  await prisma.configuracao.upsert({
    where: { chave: chave(nome) },
    create: { chave: chave(nome), valor: JSON.stringify(pausada), atualizadoPor: usuarioId },
    update: { valor: JSON.stringify(pausada), atualizadoPor: usuarioId },
  });
}
