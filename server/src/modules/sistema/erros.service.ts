import { prisma } from '../../lib/prisma';

/**
 * Bloco 9 — Registro de erros (servidor, telas e rotinas automáticas) para a página /saude.
 * Nunca lança: falhar ao registrar um erro não pode derrubar a resposta ao usuário.
 * Não grava corpo de requisição, senhas, tokens nem conteúdo de arquivos.
 */

export type OrigemErro = 'SERVIDOR' | 'TELA' | 'ROTINA';

const corta = (s: string | null | undefined, max: number) => (s == null ? null : s.length > max ? `${s.slice(0, max)}…` : s);

/** Tira da rota valores que identificam alguém (token, e-mail, CNPJ, CPF). */
export function limparRota(rota: string | null | undefined) {
  if (!rota) return null;
  return rota
    .replace(/([?&](token|senha|codigo|email|cnpj)=)[^&]*/gi, '$1***')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***@***')
    .replace(/\d{11,14}/g, '***');
}

export async function registrarErro(dados: { origem: OrigemErro; mensagem: string; detalhe?: string | null; rota?: string | null; metodo?: string | null; status?: number | null; usuarioId?: string | null }) {
  try {
    await prisma.registroErro.create({
      data: {
        origem: dados.origem,
        mensagem: corta(dados.mensagem || 'Erro sem mensagem', 500)!,
        detalhe: corta(dados.detalhe ?? null, 4000),
        rota: corta(limparRota(dados.rota), 300),
        metodo: dados.metodo ?? null,
        status: dados.status ?? null,
        usuarioId: dados.usuarioId ?? null,
      },
    });
  } catch (e) {
    console.error('[erro] não foi possível registrar o erro no banco', (e as Error).message);
  }
}

export async function errosRecentes(horas = 24, limite = 30) {
  const desde = new Date(Date.now() - horas * 3_600_000);
  const [total, porOrigem, itens] = await Promise.all([
    prisma.registroErro.count({ where: { criadoEm: { gte: desde } } }),
    prisma.registroErro.groupBy({ by: ['origem'], where: { criadoEm: { gte: desde } }, _count: { _all: true } }),
    prisma.registroErro.findMany({
      where: { criadoEm: { gte: desde } },
      orderBy: { criadoEm: 'desc' },
      take: limite,
      select: { id: true, criadoEm: true, origem: true, rota: true, metodo: true, status: true, mensagem: true },
    }),
  ]);
  return { horas, total, porOrigem: Object.fromEntries(porOrigem.map((p) => [p.origem, p._count._all])), itens };
}

/** Limpeza (rotina diária): mantém 90 dias de registros. */
export async function limparErrosAntigos(dias = 90) {
  const { count } = await prisma.registroErro.deleteMany({ where: { criadoEm: { lt: new Date(Date.now() - dias * 86_400_000) } } });
  return { removidos: count };
}
