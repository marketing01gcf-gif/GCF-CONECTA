import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, mensagemErro } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { ROTULO_GRAVIDADE, ROTULO_TIPO_DIVERGENCIA, type Gravidade, type TipoDivergencia } from '@shared/dominio';
import { Alerta, Badge, Botao, CampoTexto, Modal, useToast, type CorBadge } from './ui';

export interface Divergencia {
  id: string;
  tipo: TipoDivergencia;
  gravidade: Gravidade;
  mensagem: string;
  status: 'ABERTA' | 'RESOLVIDA';
  abertaEm: string;
  atualizadaEm: string;
  resolvidaEm: string | null;
  resolvidaPor: string | null;
  resolucao: 'MANUAL' | 'AUTOMATICA' | null;
  conclusao: string | null;
  rotina: { id: string; nome: string; status: string; competencia: string };
  empresa: { id: string; razaoSocial: string; cnpj: string };
  responsavel: { id: string; nome: string } | null;
}

const COR_GRAVIDADE: Record<Gravidade, CorBadge> = { CRITICA: 'vermelho', ATENCAO: 'ambar', INFORMATIVA: 'azul' };

export function BadgeGravidade({ gravidade }: { gravidade?: string | null }) {
  if (!gravidade) return null;
  return <Badge cor={COR_GRAVIDADE[gravidade as Gravidade] ?? 'cinza'}>{ROTULO_GRAVIDADE[gravidade as Gravidade] ?? gravidade}</Badge>;
}

export function rotuloTipoDivergencia(tipo: string) {
  return ROTULO_TIPO_DIVERGENCIA[tipo as TipoDivergencia] ?? tipo;
}

/** Resolução manual: conclusão obrigatória (fica no histórico e na auditoria). */
export function ModalResolverDivergencia({ divergencia, aoFechar, aoConcluir }: { divergencia: Pick<Divergencia, 'id' | 'tipo' | 'gravidade' | 'mensagem'>; aoFechar: () => void; aoConcluir: () => void }) {
  const [conclusao, setConclusao] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/interno/divergencias/${divergencia.id}/resolver`, { conclusao: conclusao.trim() }),
    onSuccess: () => {
      toast('sucesso', 'Divergência resolvida.');
      aoConcluir();
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Resolver divergência"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={conclusao.trim().length < 10} onClick={() => m.mutate()}>
            Resolver
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <div className="flex flex-wrap items-center gap-2">
          <BadgeGravidade gravidade={divergencia.gravidade} />
          <span className="text-sm font-medium text-texto">{rotuloTipoDivergencia(divergencia.tipo)}</span>
        </div>
        <p className="text-sm text-texto">{divergencia.mensagem}</p>
        <CampoTexto
          rotulo="Conclusão da verificação"
          obrigatorio
          value={conclusao}
          onChange={(e) => setConclusao(e.target.value)}
          ajuda="Mínimo de 10 caracteres. Fica registrada no histórico da divergência e na auditoria. Uma divergência resolvida manualmente não é reaberta pelo sistema."
          maxLength={2000}
        />
      </div>
    </Modal>
  );
}

/** Divergências de uma rotina (tela de execução). */
export function ListaDivergenciasRotina({ itens, podeResolver, aoMudar }: { itens: Divergencia[]; podeResolver: boolean; aoMudar: () => void }) {
  const { tem } = useAuth();
  const [resolver, setResolver] = useState<Divergencia | null>(null);
  const abertas = itens.filter((d) => d.status === 'ABERTA');
  const resolvidas = itens.filter((d) => d.status === 'RESOLVIDA').slice(0, 5);
  if (itens.length === 0) return <p className="text-xs text-texto-secundario">Nenhuma divergência registrada.</p>;
  return (
    <div className="space-y-2">
      {abertas.map((d) => (
        <div key={d.id} className="rounded-lg border border-borda p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <BadgeGravidade gravidade={d.gravidade} />
              <span className="text-xs font-medium text-texto">{rotuloTipoDivergencia(d.tipo)}</span>
            </span>
            {podeResolver && (
              <Botao tamanho="sm" variante="secundario" onClick={() => setResolver(d)}>
                Resolver
              </Botao>
            )}
          </div>
          <p className="mt-1 text-xs text-texto-secundario">{d.mensagem}</p>
        </div>
      ))}
      {resolvidas.length > 0 && (
        <details className="text-xs text-texto-secundario">
          <summary className="cursor-pointer">Resolvidas recentemente ({resolvidas.length})</summary>
          <ul className="mt-1 space-y-1">
            {resolvidas.map((d) => (
              <li key={d.id}>
                {rotuloTipoDivergencia(d.tipo)} — {d.resolucao === 'AUTOMATICA' ? 'automaticamente' : `por ${d.resolvidaPor}`} em {formatarDataHora(d.resolvidaEm)}
                {d.conclusao && d.resolucao === 'MANUAL' && `: “${d.conclusao}”`}
              </li>
            ))}
          </ul>
        </details>
      )}
      {tem('divergencia.resolver') && (
        <Link to="/interno/divergencias" className="link text-xs">
          Ver todas as divergências
        </Link>
      )}
      {resolver && <ModalResolverDivergencia divergencia={resolver} aoFechar={() => setResolver(null)} aoConcluir={aoMudar} />}
    </div>
  );
}
