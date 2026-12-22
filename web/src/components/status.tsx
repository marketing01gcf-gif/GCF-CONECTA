import { AlarmClock } from 'lucide-react';
import {
  ROTULO_EVIDENCIA,
  ROTULO_SITUACAO_DOCUMENTO_CLIENTE,
  ROTULO_SITUACAO_GESTOR,
  ROTULO_STATUS_ROTINA,
  ROTULO_STATUS_SOLICITACAO,
  ROTULO_STATUS_VINCULO,
  type StatusRotina,
  type StatusSolicitacao,
  type StatusVinculo,
  type Evidencia,
  type SituacaoGestor,
} from '@shared/dominio';
import { ROTULO_ETAPA, ROTULO_ETAPA_CLIENTE, type Etapa, type EtapaCliente } from '@shared/etapa';
import { ROTULO_ETAPA_DO_CLIENTE, type EtapaDoCliente } from '@shared/etapaCliente';
import { formatarData } from '../lib/formato';
import { Badge, cx, type CorBadge } from './ui';

// Cores de status consistentes em todo o sistema (especificação, seção 10).
export const COR_STATUS_ROTINA: Record<StatusRotina, CorBadge> = {
  PROGRAMADO: 'cinza',
  AGUARDANDO_CLIENTE: 'ambar',
  DOCUMENTOS_EM_ANALISE: 'azul',
  EM_ANDAMENTO: 'indigo',
  DISPONIVEL: 'verde',
  RECEBIMENTO_CONFIRMADO: 'verdeEscuro',
};

/** Status interno da rotina — SOMENTE nas telas da equipe. O cliente vê `BadgeEtapaDoCliente`. */
export function BadgeStatusRotina({ status }: { status: string }) {
  return <Badge cor={COR_STATUS_ROTINA[status as StatusRotina] ?? 'cinza'}>{ROTULO_STATUS_ROTINA[status as StatusRotina] ?? status}</Badge>;
}

// Etapa real (Bloco 2.5) — sempre com texto; a cor apenas reforça
const COR_ETAPA: Record<Etapa, CorBadge> = {
  APURACAO_NAO_IDENTIFICADA: 'cinza',
  DOCUMENTO_PRONTO: 'marca',
  ENVIADO: 'azul',
  VISUALIZADO: 'indigo',
  RECEBIDO: 'verde',
  PAGAMENTO_PENDENTE: 'ambar',
  PAGO: 'verdeEscuro',
};

export function BadgeEtapa({ etapa }: { etapa?: string | null }) {
  if (!etapa) return null;
  return <Badge cor={COR_ETAPA[etapa as Etapa] ?? 'cinza'} titulo="Etapa real do processo (evidência, entrega e pagamento)">{ROTULO_ETAPA[etapa as Etapa] ?? etapa}</Badge>;
}

const COR_ETAPA_CLIENTE: Record<EtapaCliente, CorBadge> = {
  EM_PREPARACAO: 'cinza',
  ENVIADO: 'azul',
  VISUALIZADO: 'indigo',
  RECEBIDO: 'verde',
  PAGAMENTO_PENDENTE: 'ambar',
  PAGO: 'verdeEscuro',
};

export function BadgeEtapaCliente({ etapa }: { etapa?: string | null }) {
  if (!etapa) return null;
  return <Badge cor={COR_ETAPA_CLIENTE[etapa as EtapaCliente] ?? 'cinza'}>{ROTULO_ETAPA_CLIENTE[etapa as EtapaCliente] ?? etapa}</Badge>;
}

// Os 4 passos do cliente (shared/etapaCliente.ts) — sempre com texto; a cor apenas reforça
export const COR_ETAPA_DO_CLIENTE: Record<EtapaDoCliente, CorBadge> = {
  ENVIAR_DOCUMENTOS: 'ambar',
  ESCRITORIO_TRABALHANDO: 'indigo',
  GUIA_DISPONIVEL: 'azul',
  CONCLUIDO: 'verde',
};

/** Passo do cliente ("Enviar documentos", "Escritório trabalhando", "Guia disponível", "Pago"). `titulo` troca o texto (ex.: "Documento disponível"). */
export function BadgeEtapaDoCliente({ etapa, titulo }: { etapa?: string | null; titulo?: string }) {
  if (!etapa) return null;
  return (
    <Badge cor={COR_ETAPA_DO_CLIENTE[etapa as EtapaDoCliente] ?? 'cinza'}>
      <span data-testid="etapa-do-cliente">{titulo ?? ROTULO_ETAPA_DO_CLIENTE[etapa as EtapaDoCliente] ?? etapa}</span>
    </Badge>
  );
}

const COR_EVIDENCIA: Record<Evidencia, CorBadge> = { NAO_LOCALIZADA: 'cinza', EM_CONFERENCIA: 'azul', IDENTIFICADA: 'verde', DIVERGENTE: 'vermelho' };

export function BadgeEvidencia({ evidencia }: { evidencia?: string | null }) {
  if (!evidencia) return null;
  return <Badge cor={COR_EVIDENCIA[evidencia as Evidencia] ?? 'cinza'}>Documento: {ROTULO_EVIDENCIA[evidencia as Evidencia] ?? evidencia}</Badge>;
}

const COR_SITUACAO_GESTOR: Record<SituacaoGestor, CorBadge> = { NAO_INFORMADO: 'cinza', PENDENTE: 'ambar', CONCLUIDO_INFORMADO: 'azul' };

export function BadgeSituacaoGestor({ situacao }: { situacao?: string | null }) {
  if (!situacao) return null;
  return <Badge cor={COR_SITUACAO_GESTOR[situacao as SituacaoGestor] ?? 'cinza'}>Gestor atual: {ROTULO_SITUACAO_GESTOR[situacao as SituacaoGestor] ?? situacao}</Badge>;
}

export function BadgeAtrasada({ motivo }: { motivo?: 'CLIENTE' | 'INTERNO' | null }) {
  if (!motivo) return null;
  return (
    <Badge cor="vermelho" titulo={motivo === 'CLIENTE' ? 'Atrasada por documentação do cliente' : 'Atrasada internamente'}>
      <AlarmClock className="h-3 w-3" aria-hidden />
      {motivo === 'CLIENTE' ? 'Atrasada (documentação)' : 'Atrasada'}
    </Badge>
  );
}

const COR_SOLICITACAO: Record<StatusSolicitacao, CorBadge> = {
  PENDENTE: 'ambar',
  EM_ANALISE: 'azul',
  ACEITO: 'verde',
  COMPLEMENTO_SOLICITADO: 'vermelho',
};

/** Situação do documento pedido — telas da equipe ("Recebido", "Complemento solicitado"). */
export function BadgeStatusSolicitacao({ status }: { status: string }) {
  return <Badge cor={COR_SOLICITACAO[status as StatusSolicitacao] ?? 'cinza'}>{ROTULO_STATUS_SOLICITACAO[status as StatusSolicitacao] ?? status}</Badge>;
}

/** D344 — a mesma situação nas telas do cliente, com os nomes dele: Pendente, Em análise, Aceito e Complemento pedido. */
export function BadgeSituacaoDocumento({ status }: { status: string }) {
  return <Badge cor={COR_SOLICITACAO[status as StatusSolicitacao] ?? 'cinza'}>{ROTULO_SITUACAO_DOCUMENTO_CLIENTE[status as StatusSolicitacao] ?? status}</Badge>;
}

/**
 * D351 — até quando enviar um documento pedido, igual em todas as telas do cliente. A data vem pronta do servidor
 * (`prazoEnvio`: o prazo do pedido ou, sem ele, a data da rotina); sem data, não mostra nada.
 */
export function PrazoDoPedido({ prazo }: { prazo: string | null }) {
  if (!prazo) return null;
  const vencido = prazo.slice(0, 10) < new Date().toLocaleDateString('sv-SE');
  return (
    <span className={cx('mt-0.5 block text-xs font-medium', vencido ? 'text-perigo' : 'text-texto-secundario')} data-testid="prazo-pedido-cliente">
      {vencido ? `Prazo vencido em ${formatarData(prazo)}` : `Enviar até ${formatarData(prazo)}`}
    </span>
  );
}

const COR_VINCULO: Record<StatusVinculo, CorBadge> = {
  SOLICITADO: 'ambar',
  APROVADO: 'verde',
  RECUSADO: 'vermelho',
  REVOGADO: 'cinza',
};

export function BadgeStatusVinculo({ status }: { status: string }) {
  return <Badge cor={COR_VINCULO[status as StatusVinculo] ?? 'cinza'}>{ROTULO_STATUS_VINCULO[status as StatusVinculo] ?? status}</Badge>;
}

export function BadgeStatusUsuario({ status, bloqueadoTemporariamente }: { status: string; bloqueadoTemporariamente?: boolean }) {
  if (status === 'ATIVO' && bloqueadoTemporariamente) return <Badge cor="ambar">Bloqueio temporário</Badge>;
  const cor: CorBadge = status === 'ATIVO' ? 'verde' : status === 'BLOQUEADO' ? 'ambar' : 'vermelho';
  const texto = status === 'ATIVO' ? 'Ativo' : status === 'BLOQUEADO' ? 'Bloqueado' : 'Revogado';
  return <Badge cor={cor}>{texto}</Badge>;
}

/** Bloco 8.6 — selo "Novo": documento disponibilizado que o cliente ainda não visualizou nem baixou. */
export function BadgeNovo({ className }: { className?: string }) {
  return (
    <Badge cor="azul" className={className} titulo="Disponibilizado pelo escritório e ainda não aberto">
      <span data-testid="selo-novo">Novo</span>
    </Badge>
  );
}
