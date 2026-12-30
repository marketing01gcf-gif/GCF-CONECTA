import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, TriangleAlert } from 'lucide-react';
import { datasParaEquipe, duasDatas } from '@shared/datasDaRotina';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, ROTULO_STATUS_ROTINA, type StatusRotina } from '@shared/dominio';
import { useAuth } from '../auth/AuthContext';
import { api, mensagemErro } from '../lib/api';
import { formatarData, formatarDataHora } from '../lib/formato';
import type { DetalheInterno } from '../lib/detalheInterno';
import { ModalDatas, ModalResponsavel, ModalVoltarEtapa } from './janelasDaRotina';
import { AvisosAoCliente } from './leituraCliente';
import { MovimentoDoMes } from './movimento';
import { Botao, CampoTexto, Carregando, Cartao, EstadoErro, ItemDefinicao, SemMoldura, TabelaResponsiva, useToast } from './ui';
import { BotaoVerMais } from './verMais';

const ROTULO_ATOR: Record<string, string> = { SISTEMA: 'Automático', INTERNO: 'Equipe', CLIENTE: 'Cliente' };

function HistoricoDaRotina({ historico }: { historico: DetalheInterno['historico'] }) {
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

/** Recado ao cliente e observação interna. */
function Observacoes({ r, aoSalvar }: { r: DetalheInterno; aoSalvar: (d: DetalheInterno) => void }) {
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
 * vale para a empresa no mês inteiro. O recado, o histórico, os outros dados e os avisos ficam fechados até o clique (D549).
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

/** D563 — "Guia vence 24/12 · prazo legal 21/12"; sem guia publicada, "Prazo legal 21/12"; rotina sem data, "Prazo legal sem data". */
function datasDaLinha(r: DetalheInterno): string {
  const d = duasDatas(r, r.entregas);
  const texto = datasParaEquipe(d, dia) + (d.prazoLegal ? '' : `${d.guia ? ' · ' : ''}prazo legal sem data`);
  return texto[0].toUpperCase() + texto.slice(1);
}

type Janela = 'datas' | 'responsavel' | 'voltar';

function DadosDaRotina({ id, nome, comMovimento }: { id: string; nome: string; comMovimento: boolean }) {
  const { tem } = useAuth();
  const cache = useQueryClient();
  const [aberto, setAberto] = useState({ recado: false, historico: false, dados: false, avisos: false });
  const [janela, setJanela] = useState<Janela | null>(null);
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  if (error) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  if (!r) return <Carregando linhas={2} />;
  const alternar = (o: keyof typeof aberto) => () => setAberto((a) => ({ ...a, [o]: !a[o] }));
  const retrocessos = r.transicoes.filter((t) => t.retrocesso);
  const avisos = r.leiturasCliente ?? [];
  // D545 e D549 — só o Supervisor e o Administrador
  const acoes: [Janela, string, boolean][] = [
    ['datas', 'Editar datas', r.podeOperar && tem('rotina.editarDatas')],
    ['responsavel', 'Trocar responsável', tem('carteira.redistribuir')],
    ['voltar', 'Reabrir / voltar etapa', retrocessos.length > 0],
  ];
  const permitidas = acoes.filter(([, , pode]) => pode);
  const fechar = () => setJanela(null);
  // A data e a situação mudam também a lista, o calendário e os avisos do menu
  const atualizar = () => cache.invalidateQueries({ queryKey: ['interno'] });
  return (
    <>
      <section className="rounded-xl border border-borda px-4 py-3" aria-label={nome} data-testid="dados-da-rotina">
        <h3 className="text-sm font-semibold text-texto">{nome}</h3>
        <p className="text-sm text-texto-secundario" data-testid="linha-da-rotina">
          {datasDaLinha(r)} · Prazo interno {dia(r.prazoInterno)} · Responsável: {r.responsavel?.nome ?? r.empresa.responsavelFiscal?.nome ?? 'sem responsável'}
        </p>
        {r.alertaPreferencia && (
          <p className="mt-1 flex items-start gap-1.5 text-sm text-atencao" data-testid="alerta-preferencia">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {r.alertaPreferencia}
          </p>
        )}
        {permitidas.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2 [&_button]:min-h-11 sm:[&_button]:min-h-8">
            {permitidas.map(([qual, rotulo]) => (
              <Botao key={qual} tamanho="sm" variante="secundario" onClick={() => setJanela(qual)}>
                {rotulo}
              </Botao>
            ))}
          </div>
        )}
        <div className="mt-1 -ml-2 flex flex-wrap gap-x-2">
          <BotaoVerMais rotuloAberto="Fechar recado e observação" aberto={aberto.recado} aoClicar={alternar('recado')} rotulo={r.observacoesCliente || r.observacoesInternas ? 'Recado e observação (com anotação)' : 'Recado ao cliente e observação interna'} testid="ver-recado" />
          <BotaoVerMais aberto={aberto.historico} aoClicar={alternar('historico')} rotulo="Ver histórico" rotuloAberto="Fechar histórico" testid="ver-historico" />
          <BotaoVerMais aberto={aberto.dados} aoClicar={alternar('dados')} rotulo="Ver mais dados" rotuloAberto="Fechar mais dados" testid="ver-mais-dados" />
          {avisos.length > 0 && (
            <BotaoVerMais
              aberto={aberto.avisos}
              aoClicar={alternar('avisos')}
              rotulo={`Avisos ao cliente (${avisos.filter((l) => l.leituraConfirmadaEm).length} de ${avisos.length} lido${avisos.length === 1 ? '' : 's'})`}
              rotuloAberto="Fechar avisos ao cliente"
              testid="ver-avisos"
            />
          )}
        </div>
        {aberto.recado && (
          <SemMoldura>
            <Observacoes r={r} aoSalvar={(d) => cache.setQueryData(['interno', 'rotina', id], d)} />
          </SemMoldura>
        )}
        {aberto.historico && <HistoricoDaRotina historico={r.historico} />}
        {aberto.dados && <MaisDados r={r} />}
        {aberto.avisos && (
          <SemMoldura>
            <AvisosAoCliente leituras={avisos} />
          </SemMoldura>
        )}
      </section>
      {comMovimento && r.movimento && <MovimentoDoMes rotinaId={id} movimento={r.movimento} podeAlterar={r.podeOperar && tem('rotina.alterarStatus')} />}
      {janela === 'datas' && <ModalDatas rotina={r} aoFechar={fechar} aoConcluir={atualizar} />}
      {janela === 'responsavel' && <ModalResponsavel rotina={r} aoFechar={fechar} aoConcluir={atualizar} />}
      {janela === 'voltar' && <ModalVoltarEtapa rotinaId={id} opcoes={retrocessos} aoFechar={fechar} aoConcluir={atualizar} />}
    </>
  );
}

/** D549 — o que se consulta de vez em quando: as datas internas, a preferência da empresa e quando a guia chegou ao cliente. */
function MaisDados({ r }: { r: DetalheInterno }) {
  return (
    <dl className="grid gap-3 pt-2 pb-1 sm:grid-cols-2" data-testid="mais-dados-da-rotina">
      <ItemDefinicao rotulo="Prazo do cliente para os documentos">{formatarData(r.inicioPrevisto)}</ItemDefinicao>
      <ItemDefinicao rotulo="Data recomendada de entrega">
        <span data-testid="data-recomendada">{formatarData(r.dataRecomendada)}</span>
        {r.dataRecomendadaOrigem && <span className="text-texto-secundario"> ({ROTULO_ORIGEM_DATA_RECOMENDADA[r.dataRecomendadaOrigem]})</span>}
        {r.recomendadaNaoAtendidaEm && <span className="block text-atencao">Preferência não atendida: saiu em {formatarDataHora(r.recomendadaNaoAtendidaEm)}</span>}
      </ItemDefinicao>
      {r.prazoInternoManual && <ItemDefinicao rotulo="Prazo interno">{formatarData(r.prazoInterno)} (mudado pela equipe)</ItemDefinicao>}
      {(r.preferenciaEntrega || r.empresa.preferenciaEntregaObservacao) && (
        <ItemDefinicao rotulo="Preferência da empresa">
          {r.preferenciaEntrega ? `Receber ${r.preferenciaEntrega}` : 'Sem preferência'}
          {r.empresa.preferenciaEntregaObservacao && <span className="block text-texto-secundario">{r.empresa.preferenciaEntregaObservacao}</span>}
        </ItemDefinicao>
      )}
      {r.disponibilizadoEm && <ItemDefinicao rotulo="Guia disponível em">{formatarDataHora(r.disponibilizadoEm)}</ItemDefinicao>}
      {r.confirmadoEm && <ItemDefinicao rotulo="Recebimento confirmado em">{formatarDataHora(r.confirmadoEm)}</ItemDefinicao>}
    </dl>
  );
}
