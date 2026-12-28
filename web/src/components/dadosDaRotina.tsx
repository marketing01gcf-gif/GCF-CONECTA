import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Lock } from 'lucide-react';
import { ROTULO_STATUS_ROTINA, type StatusRotina } from '@shared/dominio';
import { useAuth } from '../auth/AuthContext';
import { api, mensagemErro } from '../lib/api';
import { formatarData, formatarDataHora } from '../lib/formato';
import type { DetalheInterno } from '../pages/interno/RotinaExecucao';
import { MovimentoDoMes } from './movimento';
import { Botao, CampoTexto, Carregando, Cartao, EstadoErro, ItemDefinicao, SemMoldura, TabelaResponsiva, useToast } from './ui';
import { BotaoVerMais } from './verMais';

const ROTULO_ATOR: Record<string, string> = { SISTEMA: 'Automático', INTERNO: 'Equipe', CLIENTE: 'Cliente' };

export function HistoricoDaRotina({ historico }: { historico: DetalheInterno['historico'] }) {
  return (
    <TabelaResponsiva>
      <ul className="divide-y divide-borda text-sm">
        {[...historico].reverse().map((h) => (
          <li key={h.id} className="px-4 py-2">
            <p className="font-medium text-texto">
              {h.de ? `${ROTULO_STATUS_ROTINA[h.de as StatusRotina]} → ` : ''}
              {ROTULO_STATUS_ROTINA[h.para as StatusRotina]}
            </p>
            <p className="text-xs text-texto-secundario">
              {formatarDataHora(h.criadoEm)} · {ROTULO_ATOR[h.ator]}
              {h.usuario && ` (${h.usuario.nome})`}
            </p>
            {h.justificativa && <p className="mt-0.5 text-xs text-texto-secundario italic">“{h.justificativa}”</p>}
          </li>
        ))}
      </ul>
    </TabelaResponsiva>
  );
}

/** Recado ao cliente e observação interna: na página da rotina e na aba Rotina da janela da empresa. */
export function Observacoes({ r, aoSalvar }: { r: DetalheInterno; aoSalvar: (d: DetalheInterno) => void }) {
  const [internas, setInternas] = useState(r.observacoesInternas ?? '');
  const [cliente, setCliente] = useState(r.observacoesCliente ?? '');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.patch<DetalheInterno>(`/interno/rotinas/${r.id}`, { observacoesInternas: internas || null, observacoesCliente: cliente || null }),
    onSuccess: (d) => {
      toast('sucesso', 'Observações salvas.');
      aoSalvar(d);
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const alterado = internas !== (r.observacoesInternas ?? '') || cliente !== (r.observacoesCliente ?? '');
  // D601 — quem só consulta lê o texto, sem campos de escrever (nem desabilitados)
  if (!r.podeOperar)
    return (
      <Cartao titulo="Observações">
        <dl className="grid gap-3 sm:grid-cols-2">
          <ItemDefinicao rotulo="Internas (nunca visíveis ao cliente)">
            <span className="whitespace-pre-wrap">{r.observacoesInternas || '—'}</span>
          </ItemDefinicao>
          <ItemDefinicao rotulo="Recado ao cliente">
            <span className="whitespace-pre-wrap">{r.observacoesCliente || '—'}</span>
          </ItemDefinicao>
        </dl>
      </Cartao>
    );
  return (
    <Cartao titulo="Observações" acoes={<Botao tamanho="sm" carregando={m.isPending} disabled={!alterado} onClick={() => m.mutate()}>Salvar</Botao>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoTexto
          rotulo={
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" /> Internas (nunca visíveis ao cliente)
            </span>
          }
          rows={4}
          value={internas}
          onChange={(e) => setInternas(e.target.value)}
        />
        <CampoTexto rotulo="Recado ao cliente" rows={4} value={cliente} onChange={(e) => setCliente(e.target.value)} ajuda="Aparece no dashboard e no detalhe da rotina." />
      </div>
    </Cartao>
  );
}

/**
 * D546 — a aba Rotina da janela da empresa: as datas e o responsável de cada rotina do mês, numa linha, e o "Sem movimento", que
 * vale para a empresa no mês inteiro. O recado, a observação e o histórico ficam fechados até o clique.
 */
export function AbaRotina({ rotinas }: { rotinas: { id: string; nome: string }[] }) {
  return (
    <div className="space-y-3" data-testid="aba-rotina-conteudo">
      {rotinas.map((r, i) => (
        <DadosDaRotina key={r.id} id={r.id} nome={r.nome} comMovimento={i === rotinas.length - 1} />
      ))}
    </div>
  );
}

const dia = (data: string | null) => (data ? formatarData(data).slice(0, 5) : 'sem data');

function DadosDaRotina({ id, nome, comMovimento }: { id: string; nome: string; comMovimento: boolean }) {
  const { tem, sessao } = useAuth();
  const cache = useQueryClient();
  const [recado, setRecado] = useState(false);
  const [historico, setHistorico] = useState(false);
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  if (error) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  if (!r) return <Carregando linhas={2} />;
  return (
    <>
      <section className="rounded-xl border border-borda px-4 py-3" aria-label={nome} data-testid="dados-da-rotina">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h3 className="text-sm font-semibold text-texto">{nome}</h3>
          {/* O Fiscal faz tudo aqui: a página completa é do Supervisor e do Administrador */}
          {sessao?.usuario.perfilInterno !== 'FISCAL' && (
            <Link to={`/interno/rotinas/${id}`} className="link inline-flex min-h-11 items-center gap-1 text-sm sm:min-h-8">
              Abrir a página completa <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </div>
        <p className="text-sm text-texto-secundario" data-testid="linha-da-rotina">
          Vence {dia(r.vencimentoFiscal)} · Prazo interno {dia(r.prazoInterno)} · Responsável: {r.responsavel?.nome ?? r.empresa.responsavelFiscal?.nome ?? 'sem responsável'}
        </p>
        <div className="mt-1 -ml-2 flex flex-wrap gap-x-2">
          <BotaoVerMais rotuloAberto="Fechar recado e observação" aberto={recado} aoClicar={() => setRecado(!recado)} rotulo={r.observacoesCliente || r.observacoesInternas ? 'Recado e observação (com anotação)' : 'Recado ao cliente e observação interna'} testid="ver-recado" />
          <BotaoVerMais aberto={historico} aoClicar={() => setHistorico(!historico)} rotulo="Ver histórico" rotuloAberto="Fechar histórico" testid="ver-historico" />
        </div>
        {recado && (
          <SemMoldura>
            <Observacoes r={r} aoSalvar={(d) => cache.setQueryData(['interno', 'rotina', id], d)} />
          </SemMoldura>
        )}
        {historico && <HistoricoDaRotina historico={r.historico} />}
      </section>
      {comMovimento && r.movimento && <MovimentoDoMes rotinaId={id} movimento={r.movimento} podeAlterar={r.podeOperar && tem('rotina.alterarStatus')} />}
    </>
  );
}
