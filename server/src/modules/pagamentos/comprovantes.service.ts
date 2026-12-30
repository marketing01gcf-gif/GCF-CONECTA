import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { formatarData, hoje, somarDias } from '../../lib/datas';
import { rotuloCompetencia } from '../../../../shared/dominio';
import { DIAS_LEMBRETE_COMPROVANTE, DIAS_PRAZO_COMPROVANTE, prazoDoComprovante } from '../../../../shared/guias';
import { notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';
import { filtroComprovanteAtrasado, GUIA_SEM_COMPROVANTE } from './pagamentos.regras';

/**
 * D356 — prazo do comprovante: o cliente envia até 5 dias corridos depois do vencimento da guia.
 * O número de dias e a regra ficam em shared/guias.ts; aqui, a lista da equipe e o lembrete diário do cliente.
 */

/** D520 — comprovantes que o cliente enviou e que esperam a baixa do fiscal. */
export const filtroComprovanteParaBaixa = {
  tipo: 'GUIA',
  controlePagamento: true,
  canceladaEm: null,
  substituidaEm: null,
  disponibilizadaEm: { not: null },
  pagamentoStatus: { in: ['COMPROVANTE_ANEXADO', 'CONFERIDO'] },
} satisfies Prisma.EntregaWhereInput;

/**
 * "Comprovantes atrasados" da Gestão, contados em ROTINAS de todas as competências:
 * o total é o da lista que o Painel abre com `?competencia=todas&comprovanteAtrasado=true` (D355).
 */
export async function comprovantesAtrasados(escopo: Prisma.RotinaCompetenciaWhereInput, dataHoje: Date, limite: number) {
  const guias = await prisma.entrega.findMany({
    where: { ...filtroComprovanteAtrasado(dataHoje), rotinaCompetencia: escopo },
    select: {
      titulo: true,
      vencimento: true,
      rotinaCompetencia: {
        select: { id: true, competencia: true, empresa: { select: { id: true, numero: true, razaoSocial: true } }, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } },
      },
    },
    orderBy: [{ vencimento: 'asc' }, { id: 'asc' }],
  });
  // As guias vêm do prazo mais antigo para o mais novo: a primeira de cada rotina dá a ordem e o prazo dela
  const porRotina = new Map<string, { id: string; empresa: { id: string; numero: string | null; razaoSocial: string }; rotina: string; guias: string[]; prazo: Date | null }>();
  for (const { titulo, vencimento, rotinaCompetencia: r } of guias) {
    const atual = porRotina.get(r.id);
    if (atual) atual.guias.push(titulo);
    else {
      const nome = r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
      porRotina.set(r.id, { id: r.id, empresa: r.empresa, rotina: `${nome} ${rotuloCompetencia(r.competencia)}`, guias: [titulo], prazo: prazoDoComprovante(vencimento) });
    }
  }
  return { total: porRotina.size, itens: [...porRotina.values()].slice(0, limite) };
}

/**
 * Lembrete diário: faltam até 2 dias para o fim do prazo e a guia continua sem comprovante. Uma única vez por guia, só para
 * quem informa o pagamento, num aviso por EMPRESA (nunca mistura empresas). Usa o tipo GUIA_VENCIDA: nesta altura a guia já
 * venceu, e os tipos de aviso ficam com os textos de e-mail (templates.ts), que não mudam aqui.
 */
export async function lembrarComprovantes(dataHoje: Date = hoje(), diasAMais = 0) {
  const guias = await prisma.entrega.findMany({
    where: {
      ...GUIA_SEM_COMPROVANTE,
      // D610 — `diasAMais`: na sexta, a rodada já traz o que seria lembrado no fim de semana
      vencimento: { gte: somarDias(dataHoje, -DIAS_PRAZO_COMPROVANTE), lte: somarDias(dataHoje, DIAS_LEMBRETE_COMPROVANTE - DIAS_PRAZO_COMPROVANTE + diasAMais) },
    },
    select: { id: true, titulo: true, vencimento: true, empresaId: true, empresa: { select: { razaoSocial: true } } },
    orderBy: [{ vencimento: 'asc' }, { id: 'asc' }],
  });
  const porEmpresa = new Map<string, { linhas: string[]; prazo: Date | null }>();
  let lembradas = 0;
  for (const g of guias) {
    try {
      await prisma.alertaEnviado.create({ data: { chave: `comprovante:${g.id}` } });
    } catch {
      continue; // já lembrada (chave única)
    }
    lembradas++;
    const prazo = prazoDoComprovante(g.vencimento);
    const daEmpresa = porEmpresa.get(g.empresaId) ?? { linhas: [], prazo };
    daEmpresa.linhas.push(`• ${g.titulo} — ${g.empresa.razaoSocial} — envie até ${formatarData(prazo)}`);
    porEmpresa.set(g.empresaId, daEmpresa);
  }
  for (const [empresaId, { linhas, prazo }] of porEmpresa) {
    await notificar(await usuariosClienteComCapacidade(empresaId, 'pagamento.informar'), {
      tipo: 'GUIA_VENCIDA',
      titulo: linhas.length === 1 ? `Envie o comprovante até ${formatarData(prazo).slice(0, 5)}` : `${linhas.length} guias esperando o comprovante`,
      mensagem:
        linhas.slice(0, 20).join('\n') +
        (linhas.length > 20 ? `\n… e mais ${linhas.length - 20}.` : '') +
        '\nSe já pagou, informe o pagamento no portal e anexe o comprovante.',
      link: `/empresas/${empresaId}`,
      empresaId,
      capacidade: 'pagamento.informar',
    });
  }
  return lembradas;
}
