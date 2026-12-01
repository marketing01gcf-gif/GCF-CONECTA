import { AlarmClock } from 'lucide-react';
import {
  ROTULO_STATUS_ROTINA,
  ROTULO_STATUS_SOLICITACAO,
  ROTULO_STATUS_VINCULO,
  type StatusRotina,
  type StatusSolicitacao,
  type StatusVinculo,
} from '@shared/dominio';
import { Badge, type CorBadge } from './ui';

// Cores de status consistentes em todo o sistema (especificação, seção 10).
export const COR_STATUS_ROTINA: Record<StatusRotina, CorBadge> = {
  PROGRAMADO: 'cinza',
  AGUARDANDO_CLIENTE: 'ambar',
  DOCUMENTOS_EM_ANALISE: 'azul',
  EM_ANDAMENTO: 'indigo',
  DISPONIVEL: 'verde',
  RECEBIMENTO_CONFIRMADO: 'verdeEscuro',
};

export function BadgeStatusRotina({ status }: { status: string }) {
  return <Badge cor={COR_STATUS_ROTINA[status as StatusRotina] ?? 'cinza'}>{ROTULO_STATUS_ROTINA[status as StatusRotina] ?? status}</Badge>;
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

export function BadgeStatusSolicitacao({ status }: { status: string }) {
  return <Badge cor={COR_SOLICITACAO[status as StatusSolicitacao] ?? 'cinza'}>{ROTULO_STATUS_SOLICITACAO[status as StatusSolicitacao] ?? status}</Badge>;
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
