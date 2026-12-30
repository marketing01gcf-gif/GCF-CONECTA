import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, mensagemErro } from '../../lib/api';
import { Botao, CabecalhoPagina, Cartao, Carregando, EstadoErro, useToast } from '../../components/ui';

interface ItemConfig {
  chave: string;
  descricao: string;
  tipo: 'boolean' | 'number';
  valor: boolean | number;
  padrao: boolean | number;
}

/** D608 — cada rotina automática tem a situação Ativa ou Pausada; pausada, não roda no horário nem pelo "Executar agora". */
interface RotinaAutomatica {
  nome: string;
  descricao: string;
  expressao: string;
  quando: string;
  observacao?: string | null;
  pausada: boolean;
}

export function Configuracoes() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'config'], queryFn: () => api.get<ItemConfig[]>('/interno/configuracoes') });
  const tarefas = useQuery({ queryKey: ['interno', 'tarefas'], queryFn: () => api.get<RotinaAutomatica[]>('/interno/tarefas') });
  const situacao = useMutation({
    mutationFn: ({ nome, pausada }: { nome: string; pausada: boolean }) => api.put<RotinaAutomatica[]>(`/interno/tarefas/${nome}/situacao`, { pausada }),
    onSuccess: (lista, { pausada }) => {
      qc.setQueryData(['interno', 'tarefas'], lista);
      toast('sucesso', pausada ? 'Rotina pausada.' : 'Rotina ativada.');
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const salvar = useMutation({
    mutationFn: ({ chave, valor }: { chave: string; valor: boolean | number }) => api.put(`/interno/configuracoes/${chave}`, { valor }),
    onSuccess: () => {
      toast('sucesso', 'Configuração salva.');
      qc.invalidateQueries({ queryKey: ['interno', 'config'] });
      qc.invalidateQueries({ queryKey: ['sessao'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const executar = useMutation({
    mutationFn: (nome: string) => api.post<{ resultado: unknown }>(`/interno/tarefas/${nome}/executar`),
    onSuccess: (r, nome) => toast('sucesso', `Tarefa "${nome}" executada: ${JSON.stringify(r.resultado ?? {})}`),
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Configurações"
        subtitulo="Parâmetros gerais do portal. Todas as alterações são auditadas."
        acoes={
          <>
            <Link to="/interno/feriados">
              <Botao variante="secundario">Feriados</Botao>
            </Link>
            <Link to="/interno/padroes-documento">
              <Botao variante="secundario">Padrões de nome de documentos</Botao>
            </Link>
          </>
        }
      />
      <div className="space-y-5">
        <Cartao semPadding titulo="Parâmetros">
          {isLoading ? (
            <Carregando />
          ) : error ? (
            <EstadoErro erro={error} tentarNovamente={refetch} />
          ) : (
            <ul className="divide-y divide-borda">
              {data!.map((c) => (
                <li key={c.chave} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-texto">{c.descricao}</p>
                    <p className="text-xs text-texto-terciario">
                      <code>{c.chave}</code> · padrão: {String(c.padrao)}
                    </p>
                  </div>
                  {c.tipo === 'boolean' ? (
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" className="peer sr-only" checked={c.valor as boolean} onChange={(e) => salvar.mutate({ chave: c.chave, valor: e.target.checked })} />
                      <span className="relative h-6 w-11 rounded-full bg-borda-controle transition peer-checked:bg-destaque after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-sobre-destaque after:transition peer-checked:after:translate-x-5" />
                      <span className="w-14 text-sm text-texto-secundario">{c.valor ? 'Sim' : 'Não'}</span>
                    </label>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      defaultValue={c.valor as number}
                      aria-label={c.descricao}
                      className="campo-input w-24"
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isInteger(v) && v !== c.valor) salvar.mutate({ chave: c.chave, valor: v });
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Cartao>

        <Cartao semPadding titulo="Rotinas automáticas">
          <ul className="divide-y divide-borda">
            {(tarefas.data ?? []).map((t) => (
              <li key={t.nome} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="rotina-automatica" data-nome={t.nome} data-situacao={t.pausada ? 'PAUSADA' : 'ATIVA'}>
                <div className="min-w-0">
                  <p className="font-medium text-texto">{t.descricao}</p>
                  <p className="text-xs text-texto-secundario">{t.quando}</p>
                  {t.observacao && <p className="text-xs text-texto-secundario">{t.observacao}</p>}
                  <p className="text-xs text-texto-terciario">
                    <code>{t.nome}</code> · agendamento (cron): <code>{t.expressao}</code>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      role="switch"
                      className="peer sr-only"
                      aria-label={`${t.descricao}: rotina ativa`}
                      checked={!t.pausada}
                      disabled={situacao.isPending}
                      onChange={(e) => situacao.mutate({ nome: t.nome, pausada: !e.target.checked })}
                    />
                    <span className="relative h-6 w-11 rounded-full bg-borda-controle transition peer-checked:bg-destaque peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-destaque after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-sobre-destaque after:transition peer-checked:after:translate-x-5" />
                    <span className="w-16 text-sm text-texto-secundario">{t.pausada ? 'Pausada' : 'Ativa'}</span>
                  </label>
                  <Botao
                    tamanho="sm"
                    variante="secundario"
                    icone={<Play className="h-3.5 w-3.5" />}
                    disabled={t.pausada}
                    title={t.pausada ? 'Rotina pausada: ative para executar.' : undefined}
                    carregando={executar.isPending && executar.variables === t.nome}
                    onClick={() => executar.mutate(t.nome)}
                  >
                    Executar agora
                  </Botao>
                </div>
              </li>
            ))}
          </ul>
          <p className="px-4 py-3 text-xs text-texto-secundario">
            Os horários seguem o fuso de São Luís (America/Fortaleza), e as rotinas só rodam com JOBS_ATIVOS=true. A rotina pausada não roda no horário nem pelo “Executar agora”; ativar e pausar ficam na auditoria. Os alertas nunca são enviados duas vezes para o mesmo evento.
          </p>
        </Cartao>
      </div>
    </>
  );
}
