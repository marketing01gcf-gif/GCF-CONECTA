import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { diasEntre, hoje, somarDias } from '../../lib/datas';
import { rotuloCompetencia, STATUS_CONCLUIDOS, type AlertaVencimento } from '../../../../shared/dominio';
import { etapaReal, type Etapa, type EtapaCliente } from '../../../../shared/etapa';
import type { EtapaDoCliente } from '../../../../shared/etapaCliente';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { motivoAtraso } from '../rotinas/atraso';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { filtroResponsavelRotina } from '../acesso/acesso.service';
import { etapaClienteDaRotina, FILTRO_PEDIDO_DA_EQUIPE } from '../rotinas/cliente.service';
import { prazoDoPedido, SOLICITACAO_PENDENTE } from '../rotinas/prazoCliente';
import { filtroNaoRecolhida } from '../pagamentos/pagamentos.regras';
import { ENTREGA_VISIVEL_AO_CLIENTE } from '../entregas/entregas.service';
import { paraEtapa } from '../pagamentos/pagamentos.regras';
import { calendariosPara } from '../preventivo/preventivo.service';

/** DATA_RECOMENDADA: meta interna do calendário preventivo (Bloco 6) — nunca aparece para o cliente. */
export type TipoEvento = 'VENCIMENTO' | 'PRAZO_DOCUMENTOS' | 'PRAZO_INTERNO' | 'ENTREGA_DISPONIVEL' | 'GUIA_VENCE' | 'DATA_RECOMENDADA';

export interface Evento {
  data: Date;
  tipo: TipoEvento;
  titulo: string;
  rotinaId: string;
  /** Somente no calendário interno (o número do grupo é da equipe, D314) */
  empresa?: { id: string; razaoSocial: string; grupo: { id: string; nome: string; numero: number | null } | null };
  status: string;
  concluido: boolean;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  valorCentavos?: number | null;
  /** Etapa real da rotina (equipe) ou, no calendário do cliente, o passo do cliente (shared/etapaCliente.ts) */
  etapa: Etapa | EtapaCliente | EtapaDoCliente;
  /** Somente no calendário interno: vencimento em fim de semana/feriado (conferência; a data NÃO é ajustada) */
  alerta?: AlertaVencimento | null;
  /** Somente em DATA_RECOMENDADA: de onde veio a data e se foi disponibilizada depois dela */
  origem?: string | null;
  naoAtendida?: boolean;
}

const SELECAO_ETAPA = { tipo: true, disponibilizadaEm: true, visualizadaEm: true, baixadaEm: true, abertaEm: true, canceladaEm: true, substituidaEm: true, vencimento: true, pagamentoStatus: true, controlePagamento: true } as const;
/** Pedidos de documentos da rotina (passo "Enviar documentos" do cliente) */
const SELECAO_SOLICITACOES = { select: { status: true, obrigatorio: true, titulo: true } } as const;

const MAX_DIAS = 120;

function validarPeriodo(de: Date, ate: Date) {
  if (ate < de) throw erro.requisicao('O período é inválido.');
  if (diasEntre(de, ate) > MAX_DIAS) throw erro.requisicao(`Consulte no máximo ${MAX_DIAS} dias por vez.`);
}

const incluir = {
  tipoRotina: { select: { nome: true } },
  rotinaEmpresa: { select: { descricao: true } },
  competencia: true,
  empresa: { select: { id: true, razaoSocial: true } },
} satisfies Prisma.RotinaCompetenciaInclude;

function nome(r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; competencia: { ano: number; mes: number } }) {
  return `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;
}

/**
 * Calendário do CLIENTE: SOMENTE o que a equipe adicionou ou publicou para ele (ajustes do supervisor, item 5):
 * pedidos de documento criados pela equipe, no prazo que ela definiu (sem ele, na data da rotina: D351), e guias/documentos
 * publicados (data de publicação e vencimento da guia). Os prazos gerados automaticamente pelas rotinas (vencimento fiscal,
 * "enviar documentos" da configuração) continuam só no calendário da equipe. Prazos internos NUNCA aparecem.
 */
export async function calendarioCliente(empresaId: string, caps: Set<CapacidadeExterna>, de: Date, ate: Date) {
  validarPeriodo(de, ate);
  const dataHoje = hoje();
  const fimExclusivo = somarDias(ate, 1);
  const eventos: Evento[] = [];

  if (caps.has('documento.visualizar')) {
    const pedidos = await prisma.solicitacaoDocumento.findMany({
      where: { ...FILTRO_PEDIDO_DA_EQUIPE, empresaId, OR: [{ prazo: { gte: de, lt: fimExclusivo } }, { prazo: null, rotinaCompetencia: { inicioPrevisto: { gte: de, lt: fimExclusivo } } }] },
      select: {
        titulo: true,
        prazo: true,
        status: true,
        obrigatorio: true,
        rotinaCompetencia: { include: { ...incluir, entregas: { where: ENTREGA_VISIVEL_AO_CLIENTE, select: SELECAO_ETAPA }, solicitacoes: SELECAO_SOLICITACOES } },
      },
    });
    for (const s of pedidos) {
      const r = s.rotinaCompetencia;
      // Já enviado: só o prazo do próprio pedido (o evento concluído não aparece na tela, D274)
      const data = prazoDoPedido(s, r) ?? s.prazo;
      if (!data) continue;
      // O cliente vê o passo dele (Enviar documentos, Escritório trabalhando, Guia disponível, Pago ou confirmado)
      const etapa = etapaClienteDaRotina(r, caps, dataHoje).etapaCliente.etapa;
      const pendente = SOLICITACAO_PENDENTE.includes(s.status);
      eventos.push({
        rotinaId: r.id,
        status: r.status,
        concluido: !pendente,
        atraso: pendente && data < dataHoje ? 'CLIENTE' : null,
        etapa,
        data,
        tipo: 'PRAZO_DOCUMENTOS',
        titulo: `Enviar ${s.titulo} — ${nome(r)}`,
      });
    }
  }

  if (caps.has('entrega.visualizar')) {
    const entregas = await prisma.entrega.findMany({
      where: {
        empresaId,
        canceladaEm: null,
        substituidaEm: null,
        disponibilizadaEm: { not: null },
        // D520 — a guia que venceu sem pagamento saiu da página do cliente, e do calendário também
        AND: [filtroNaoRecolhida(dataHoje), { OR: [{ vencimento: { gte: de, lt: fimExclusivo } }, { disponibilizadaEm: { gte: de, lt: fimExclusivo } }] }],
      },
      include: { rotinaCompetencia: { include: { ...incluir, entregas: { where: ENTREGA_VISIVEL_AO_CLIENTE, select: SELECAO_ETAPA }, solicitacoes: SELECAO_SOLICITACOES } } },
    });
    for (const e of entregas) {
      const r = e.rotinaCompetencia;
      const etapa = etapaClienteDaRotina(r, caps, dataHoje).etapaCliente.etapa;
      const base = { rotinaId: r.id, status: r.status, concluido: r.status === 'RECEBIMENTO_CONFIRMADO', atraso: null, valorCentavos: e.valorCentavos, etapa };
      const disp = e.disponibilizadaEm!;
      if (disp >= de && disp < fimExclusivo) eventos.push({ ...base, data: disp, tipo: 'ENTREGA_DISPONIVEL', titulo: `${e.tipo === 'GUIA' ? 'Guia disponível' : 'Documento disponível'} — ${e.titulo}` });
      // D349 (GN1) — o vencimento da guia sob controle de pagamento só sai do calendário com o pagamento informado:
      // "Confirmar recebimento" não esconde um prazo de pagamento ainda em aberto (complementa a D274)
      const guiaPaga = e.tipo === 'GUIA' && e.controlePagamento ? e.pagamentoStatus !== 'NAO_INFORMADO' : base.concluido;
      if (e.vencimento && e.vencimento >= de && e.vencimento < fimExclusivo) eventos.push({ ...base, concluido: guiaPaga, data: e.vencimento, tipo: 'GUIA_VENCE', titulo: `Guia vence — ${e.titulo}` });
    }
  }
  return eventos.sort((a, b) => a.data.getTime() - b.data.getTime());
}

/**
 * Calendário INTERNO: prazos internos, datas recomendadas (calendário preventivo) e vencimentos da carteira.
 * Vencimentos em fim de semana ou feriado aplicável à empresa vêm marcados com alerta de conferência.
 */
export async function calendarioInterno(usuarioId: string, visualizaTudo: boolean, f: { de: Date; ate: Date; responsavelId?: string; minhaCarteira?: boolean; somentePendentes?: boolean }) {
  validarPeriodo(f.de, f.ate);
  const dataHoje = hoje();
  const fimExclusivo = somarDias(f.ate, 1);
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: {
      AND: [
        !visualizaTudo || f.minhaCarteira ? filtroCarteiraRotina(usuarioId) : {},
        f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {},
        f.somentePendentes ? { status: { notIn: [...STATUS_CONCLUIDOS] } } : {},
        {
          OR: [
            { vencimentoFiscal: { gte: f.de, lt: fimExclusivo } },
            { prazoInterno: { gte: f.de, lt: fimExclusivo } },
            { dataRecomendada: { gte: f.de, lt: fimExclusivo } },
          ],
        },
      ],
    },
    include: {
      ...incluir,
      empresa: { select: { id: true, razaoSocial: true, uf: true, municipio: true, grupo: { select: { id: true, nome: true, numero: true } } } },
      entregas: { where: { canceladaEm: null }, select: SELECAO_ETAPA },
    },
    take: 5000,
  });
  const calendario = await calendariosPara(rotinas.map((r) => r.vencimentoFiscal));
  const dentro = (d: Date | null): d is Date => !!d && d >= f.de && d < fimExclusivo;
  const eventos: Evento[] = [];
  for (const r of rotinas) {
    const concluido = (STATUS_CONCLUIDOS as readonly string[]).includes(r.status);
    const empresa = { id: r.empresa.id, razaoSocial: r.empresa.razaoSocial, grupo: r.empresa.grupo };
    const etapa = etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) });
    const base = { rotinaId: r.id, status: r.status, concluido, atraso: motivoAtraso(r, dataHoje), empresa, etapa };
    if (dentro(r.prazoInterno)) eventos.push({ ...base, data: r.prazoInterno, tipo: 'PRAZO_INTERNO', titulo: nome(r) });
    if (dentro(r.dataRecomendada)) {
      eventos.push({
        ...base,
        data: r.dataRecomendada,
        tipo: 'DATA_RECOMENDADA',
        titulo: nome(r),
        concluido: !!r.disponibilizadoEm || concluido,
        origem: r.dataRecomendadaOrigem,
        naoAtendida: !!r.recomendadaNaoAtendidaEm,
      });
    }
    if (dentro(r.vencimentoFiscal)) {
      eventos.push({ ...base, data: r.vencimentoFiscal, tipo: 'VENCIMENTO', titulo: nome(r), alerta: calendario(r.empresa).alertaVencimento(r.vencimentoFiscal) });
    }
  }
  return eventos.sort((a, b) => a.data.getTime() - b.data.getTime() || (a.empresa?.razaoSocial ?? '').localeCompare(b.empresa?.razaoSocial ?? ''));
}
