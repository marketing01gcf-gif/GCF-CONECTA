import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Inbox, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarDataHora, formatarMoeda, normalizarCnpj } from '../../lib/formato';
import { MOTIVOS_CONFERENCIA, ORIGENS_CONFERENCIA, ROTULO_MOTIVO_CONFERENCIA, ROTULO_ORIGEM_CONFERENCIA, ROTULO_STATUS_CONFERENCIA, nomeComNumero, parseCompetencia, type MotivoConferencia, type OrigemConferencia, type StatusConferencia } from '@shared/dominio';
import { MOTIVOS } from '@shared/motivos';
import { ROTULO_TRIBUTACAO_ENTREGA, sugerirTipoEntrega, tiposOferecidos, type TributacaoEntrega } from '@shared/tiposEntrega';
import { useCompetencias, chave } from '../../lib/competencias';
import type { Paginado } from '../../lib/tipos';
import { CampoMotivo } from '../../components/motivo';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, Checkbox, EstadoErro, EstadoVazio, Modal, Paginacao, PainelFiltros, TabelaResponsiva, useToast } from '../../components/ui';
import { OpcoesTipoEntrega, useTiposEntrega } from '../../components/tiposEntrega';
import { useGestao } from '../../components/verMais';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import type { EmpresaInterna } from './Empresas';

export interface ItemConferencia {
  id: string;
  origem: OrigemConferencia;
  motivo: MotivoConferencia;
  status: StatusConferencia;
  titulo: string;
  mensagem: string;
  competencia: string | null;
  dados: Record<string, unknown> | null;
  empresa: { id: string; razaoSocial: string; cnpj: string } | null;
  rotina: { id: string; nome: string; competencia: string; empresa: string } | null;
  ocorrencias: number;
  arquivo: { nome: string; caminho: string | null; tamanho: number | null; disponivel: boolean } | null;
  loteId: string | null;
  criadoEm: string;
  ultimaOcorrenciaEm: string;
  resolvidoEm: string | null;
  resolvidoPor: string | null;
  resolucao: string | null;
}

interface Resposta extends Paginado<ItemConferencia> {
  resumo: Record<string, number>;
}

const PARAMS = ['status', 'origem', 'motivo', 'busca', 'minhaCarteira', 'responsavelId'] as const;
type Param = (typeof PARAMS)[number];

export function Conferencia() {
  const { tem } = useAuth();
  const gestao = useGestao();
  const celular = useCelularDaEquipe();
  const [sp, setSp] = useSearchParams();
  const [pagina, setPagina] = useState(1);
  const [acao, setAcao] = useState<{ tipo: 'vincular' | 'descartar'; item: ItemConferencia } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<Param, string>;
  const status = f.status === 'RESOLVIDO' ? 'RESOLVIDO' : 'PENDENTE';
  // D252: o Fiscal vê só a própria carteira (o servidor garante) e não tem o filtro "Minha carteira"
  const veTudo = tem('carteira.visualizarTudo');
  const minhaCarteira = veTudo && f.minhaCarteira === 'true';
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'conferencia', f, minhaCarteira, pagina],
    queryFn: () => api.get<Resposta>(`/interno/conferencia${qs({ ...f, status, responsavelId: veTudo ? f.responsavelId : '', minhaCarteira: minhaCarteira ? 'true' : '', pagina, porPagina: 30 })}`),
    placeholderData: (anterior) => anterior,
  });
  const definir = (m: Partial<Record<Param, string>>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(m)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
    setPagina(1);
  };
  const atualizar = () => qc.invalidateQueries({ queryKey: ['interno'] });
  const reprocessar = useMutation({
    mutationFn: (id: string) => api.post<{ resolvido: boolean; mensagem: string }>(`/interno/conferencia/${id}/reprocessar`),
    onSuccess: (r) => {
      toast(r.resolvido ? 'sucesso' : 'info', r.resolvido ? r.mensagem : `Ainda sem correspondência: ${r.mensagem}`);
      atualizar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const reprocessarTodos = useMutation({
    mutationFn: () => api.post<{ avaliados: number; resolvidos: number; pendentes: number }>('/interno/conferencia/reprocessar', { origem: 'DEMANDA' }),
    onSuccess: (r) => {
      toast('sucesso', `${r.resolvidos} de ${r.avaliados} item(ns) resolvido(s); ${r.pendentes} continuam pendentes.`);
      atualizar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  const campoBusca = (
    <input className="campo-input" placeholder="CNPJ, rotina ou texto" defaultValue={f.busca} onKeyDown={(e) => e.key === 'Enter' && definir({ busca: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== f.busca && definir({ busca: e.target.value })} />
  );
  const seletorOrigem = (
    <select className="campo-input" aria-label="Origem" value={f.origem} onChange={(e) => definir({ origem: e.target.value })}>
      <option value="">Todas as origens</option>
      {ORIGENS_CONFERENCIA.map((o) => (
        <option key={o} value={o}>
          {ROTULO_ORIGEM_CONFERENCIA[o]}
        </option>
      ))}
    </select>
  );
  const seletorMotivo = (
    <select className="campo-input" aria-label="Motivo" value={f.motivo} onChange={(e) => definir({ motivo: e.target.value })}>
      <option value="">Todos os motivos</option>
      {MOTIVOS_CONFERENCIA.map((m) => (
        <option key={m} value={m}>
          {ROTULO_MOTIVO_CONFERENCIA[m]} {data?.resumo[m] ? `(${data.resumo[m]})` : ''}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <CabecalhoPagina
        titulo="Área de conferência"
        subtitulo={gestao ? 'O que o portal não identificou sozinho: vincule, reprocesse ou descarte com motivo.' : 'Tudo o que não foi identificado automaticamente. Nada é ignorado em silêncio: vincule, reprocesse depois de corrigir o cadastro ou descarte com motivo.'}
        acoes={
          status === 'PENDENTE' && (
            <Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} carregando={reprocessarTodos.isPending} onClick={() => reprocessarTodos.mutate()}>
              Reprocessar demandas pendentes
            </Botao>
          )
        }
      />
      <Abas
        abas={[
          { id: 'PENDENTE', rotulo: 'Pendentes' },
          { id: 'RESOLVIDO', rotulo: 'Resolvidos' },
        ]}
        ativa={status}
        aoMudar={(s) => definir({ status: s === 'RESOLVIDO' ? 'RESOLVIDO' : '' })}
      />
      {/* D342 — celular da equipe: a busca e "Filtros (n)" na mesma linha; origem, motivo e (para quem vê tudo) "Somente minha
          carteira" numa folha que só vale no "Aplicar"; o que está em uso aparece logo abaixo, removível */}
      {celular ? (
        <>
          <FiltrosEmFolha
            valores={{ origem: f.origem, motivo: f.motivo, minhaCarteira: minhaCarteira ? 'true' : '' }}
            vazio={{ origem: '', motivo: '', minhaCarteira: '' }}
            ativos={(f.origem ? 1 : 0) + (f.motivo ? 1 : 0) + (minhaCarteira ? 1 : 0)}
            aoAplicar={(v) => definir({ origem: v.origem, motivo: v.motivo, minhaCarteira: veTudo ? v.minhaCarteira : '' })}
            aoLado={campoBusca}
          >
            {(v, mudar) => (
              <>
                <ItemDaFolha rotulo="Origem">
                  <select className="campo-input" value={v.origem} onChange={(e) => mudar({ origem: e.target.value })}>
                    <option value="">Todas as origens</option>
                    {ORIGENS_CONFERENCIA.map((o) => (
                      <option key={o} value={o}>
                        {ROTULO_ORIGEM_CONFERENCIA[o]}
                      </option>
                    ))}
                  </select>
                </ItemDaFolha>
                <ItemDaFolha rotulo="Motivo">
                  <select className="campo-input" value={v.motivo} onChange={(e) => mudar({ motivo: e.target.value })}>
                    <option value="">Todos os motivos</option>
                    {MOTIVOS_CONFERENCIA.map((m) => (
                      <option key={m} value={m}>
                        {ROTULO_MOTIVO_CONFERENCIA[m]} {data?.resumo[m] ? `(${data.resumo[m]})` : ''}
                      </option>
                    ))}
                  </select>
                </ItemDaFolha>
                {veTudo && (
                  <div className="border-t border-borda pt-1">
                    <Checkbox rotulo="Somente minha carteira" checked={v.minhaCarteira === 'true'} onChange={(e) => mudar({ minhaCarteira: e.target.checked ? 'true' : '' })} />
                  </div>
                )}
              </>
            )}
          </FiltrosEmFolha>
          <FiltrosEmUso
            filtros={[
              ...(f.origem ? [{ chave: 'origem', rotulo: `Origem: ${ROTULO_ORIGEM_CONFERENCIA[f.origem as OrigemConferencia] ?? f.origem}`, limpar: () => definir({ origem: '' }) }] : []),
              ...(f.motivo ? [{ chave: 'motivo', rotulo: `Motivo: ${ROTULO_MOTIVO_CONFERENCIA[f.motivo as MotivoConferencia] ?? f.motivo}`, limpar: () => definir({ motivo: '' }) }] : []),
              ...(minhaCarteira ? [{ chave: 'minhaCarteira', rotulo: 'Somente minha carteira', limpar: () => definir({ minhaCarteira: '' }) }] : []),
            ]}
            limparTodos={() => definir({ origem: '', motivo: '', minhaCarteira: '' })}
          />
        </>
      ) : gestao ? (
        <PainelFiltros
          ativos={minhaCarteira ? 1 : 0}
          className="mb-3"
          sempreRecolhivel
          chaveArmazenamento="gcf:conferencia:filtros"
          rotulo="Mais filtros"
          botaoDepois
          aoLadoDoBotao={
            <>
              <div className="w-full sm:w-80">{campoBusca}</div>
              <div className="min-w-32 flex-1 sm:max-w-52">{seletorOrigem}</div>
              <div className="min-w-32 flex-1 sm:max-w-60">{seletorMotivo}</div>
            </>
          }
        >
          <div className="mb-3">
            <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />
          </div>
        </PainelFiltros>
      ) : (
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {campoBusca}
          {seletorOrigem}
          {seletorMotivo}
        </div>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Inbox className="h-10 w-10" />} titulo={status === 'PENDENTE' ? 'Nenhum item pendente de conferência' : 'Nenhum item resolvido'} descricao={status === 'PENDENTE' ? 'Nada por aqui — tudo o que chegou já foi identificado. Novos itens aparecem nesta lista.' : 'Nada por aqui — os itens resolvidos aparecem nesta lista.'} />
        ) : (
          <>
            <TabelaResponsiva cabecalhoFixo>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Motivo</th>
                    {/* Na gestão, as ocorrências vão embaixo do item */}
                    {(!gestao || status !== 'PENDENTE') && <th>{status === 'PENDENTE' ? 'Ocorrências' : 'Resolução'}</th>}
                    {status === 'PENDENTE' && <th className="text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((i) => (
                    <tr key={i.id}>
                      <td className="max-w-lg">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge cor="marca">{ROTULO_ORIGEM_CONFERENCIA[i.origem]}</Badge>
                          <span className="font-medium text-texto">{i.titulo}</span>
                        </div>
                        {i.empresa && <p className="text-xs text-texto-secundario">Empresa{i.origem === 'DOCUMENTO' && !i.rotina ? ' (pelo conteúdo do PDF)' : ''}: {i.empresa.razaoSocial}</p>}
                        <p className="mt-1 text-sm text-texto-secundario">{i.mensagem}</p>
                        {i.arquivo?.disponivel && (
                          <a href={`/api/interno/conferencia/${i.id}/arquivo?inline=1`} target="_blank" rel="noopener noreferrer" className="link mt-1 inline-flex items-center gap-1 text-xs">
                            <Eye className="h-3.5 w-3.5" /> Ver arquivo
                          </a>
                        )}
                        <LidoDoPdf dados={i.dados} />
                        {gestao && status === 'PENDENTE' && (
                          <p className="mt-1 text-xs text-texto-secundario">
                            {i.ocorrencias > 1 ? `${i.ocorrencias} vezes · última em ` : 'Recebido em '}
                            {formatarDataHora(i.ultimaOcorrenciaEm)}
                          </p>
                        )}
                      </td>
                      <td>
                        <Badge cor="ambar">{ROTULO_MOTIVO_CONFERENCIA[i.motivo]}</Badge>
                      </td>
                      {status === 'PENDENTE' ? (
                        !gestao && (
                          <td className="text-xs">
                            {i.ocorrencias}× · última em {formatarDataHora(i.ultimaOcorrenciaEm)}
                          </td>
                        )
                      ) : (
                        <td className="max-w-sm text-xs">
                          <Badge cor={i.status === 'DESCARTADO' ? 'cinza' : 'verde'}>{ROTULO_STATUS_CONFERENCIA[i.status]}</Badge>
                          <p className="mt-1 text-texto">{i.resolucao}</p>
                          <p className="text-texto-secundario">
                            {i.resolvidoPor ? `${i.resolvidoPor} · ` : ''}
                            {formatarDataHora(i.resolvidoEm)}
                          </p>
                        </td>
                      )}
                      {status === 'PENDENTE' && (
                        <td className="text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            <Botao tamanho="sm" variante="secundario" icone={<Link2 className="h-3.5 w-3.5" />} onClick={() => setAcao({ tipo: 'vincular', item: i })}>
                              Vincular
                            </Botao>
                            <Botao tamanho="sm" variante="secundario" icone={<RefreshCw className="h-3.5 w-3.5" />} carregando={reprocessar.isPending && reprocessar.variables === i.id} onClick={() => reprocessar.mutate(i.id)}>
                              Reprocessar
                            </Botao>
                            <Botao tamanho="sm" variante="fantasma" icone={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setAcao({ tipo: 'descartar', item: i })}>
                              Descartar
                            </Botao>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={30} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {acao?.tipo === 'descartar' && <ModalDescartar item={acao.item} aoFechar={() => setAcao(null)} aoConcluir={atualizar} />}
      {acao?.tipo === 'vincular' && <ModalVincular item={acao.item} aoFechar={() => setAcao(null)} aoConcluir={atualizar} />}
    </>
  );
}

/** Resumo do que foi lido do PDF (ajuda a conferência). */
function LidoDoPdf({ dados }: { dados: Record<string, unknown> | null }) {
  const l = dados?.leitura as { textoDisponivel: boolean; campos: { cnpj: string | null; periodo: { ano: number; mes: number } | null; vencimento: string | null; valorCentavos: number | null } } | undefined;
  if (!l) return null;
  if (!l.textoDisponivel) return <p className="mt-1 text-xs text-texto-secundario">PDF sem texto legível.</p>;
  const c = l.campos;
  const partes = [
    c.cnpj ? `CNPJ ${formatarCnpj(c.cnpj)}` : null,
    c.periodo ? `período ${String(c.periodo.mes).padStart(2, '0')}/${c.periodo.ano}` : null,
    c.vencimento ? `vencimento ${formatarData(c.vencimento)}` : null,
    c.valorCentavos !== null ? formatarMoeda(c.valorCentavos) : null,
  ].filter(Boolean);
  return partes.length ? <p className="mt-1 text-xs text-texto-secundario">Lido do PDF: {partes.join(' · ')}</p> : null;
}

function ModalDescartar({ item, aoFechar, aoConcluir }: { item: ItemConferencia; aoFechar: () => void; aoConcluir: () => void }) {
  const [motivo, setMotivo] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/interno/conferencia/${item.id}/descartar`, { motivo: motivo.trim() }),
    onSuccess: () => {
      toast('sucesso', 'Item descartado.');
      aoConcluir();
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Descartar item da conferência"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="perigo" carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>
            Descartar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <p className="text-sm font-medium text-texto">{item.titulo}</p>
        <p className="text-sm text-texto-secundario">{item.mensagem}</p>
        <CampoMotivo rotulo="Motivo do descarte" opcoes={MOTIVOS.DESCARTAR_ITEM} valor={motivo} aoMudar={setMotivo} ajuda="Fica registrado na auditoria. Se a mesma linha vier de novo numa importação, ela aparece como descartada." maxLength={1000} />
      </div>
    </Modal>
  );
}

function ModalVincular({ item, aoFechar, aoConcluir }: { item: ItemConferencia; aoFechar: () => void; aoConcluir: () => void }) {
  const [busca, setBusca] = useState('');
  const [empresa, setEmpresa] = useState<{ id: string; razaoSocial: string; cnpj: string } | null>(item.empresa);
  const [competencia, setCompetencia] = useState(item.competencia ?? '');
  const [rotinaId, setRotinaId] = useState('');
  const ehDocumento = item.origem === 'DOCUMENTO';
  const [tipoId, setTipoId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const competencias = useCompetencias();
  const toast = useToast();
  const candidatas = useQuery({
    queryKey: ['interno', 'empresas', 'busca-vinculo', busca],
    queryFn: () => api.get<Paginado<EmpresaInterna>>(`/interno/empresas${qs({ busca, porPagina: 10 })}`),
    enabled: !empresa && busca.trim().length >= 2,
  });
  const rotinas = useQuery({
    queryKey: ['interno', 'conferencia', 'opcoes', empresa?.id, competencia],
    queryFn: () => api.get<{ id: string; nome: string; competencia: string; status: string; tributacao: TributacaoEntrega }[]>(`/interno/conferencia/opcoes-vinculo${qs({ empresaId: empresa!.id, competencia })}`),
    enabled: !!empresa,
  });
  // D507 e D537 — os tipos seguem a rotina escolhida e a competência dela. Já vem marcado o que a importação reconheceu pelo nome do arquivo
  const cadastro = useTiposEntrega();
  const rotina = rotinas.data?.find((r) => r.id === rotinaId);
  const tipos = rotina ? tiposOferecidos(cadastro.data ?? [], rotina.tributacao, parseCompetencia(rotina.competencia)!) : [];
  const natureza = item.dados?.tipoEntrega as string | null | undefined;
  const sugerido =
    tipos.find((t) => t.id === item.dados?.tipoEntregaId) ??
    (natureza && natureza !== 'GUIA' ? tipos.find((t) => t.natureza === natureza) : undefined) ??
    (rotina ? sugerirTipoEntrega(tipos, rotina.nome) : null);
  const tipo = tipos.find((t) => t.id === tipoId) ?? sugerido;
  const m = useMutation({
    mutationFn: () => api.post<{ resolucao: string }>(`/interno/conferencia/${item.id}/vincular`, { rotinaCompetenciaId: rotinaId, ...(ehDocumento ? { tipoEntregaId: tipo!.id, ...(titulo.trim() ? { titulo: titulo.trim() } : {}) } : {}) }),
    onSuccess: (r) => {
      toast('sucesso', r.resolucao);
      aoConcluir();
      aoFechar();
    },
  });
  const cnpjLido = (item.dados?.leitura as { campos?: { cnpj?: string | null } } | undefined)?.campos?.cnpj;
  const cnpjItem = typeof item.dados?.cnpj === 'string' ? normalizarCnpj(item.dados.cnpj) : (cnpjLido ?? '');
  const cnpjDiferente = !!empresa && !!cnpjItem && empresa.cnpj !== cnpjItem;
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Vincular a uma rotina"
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={!rotinaId || (ehDocumento && !tipo)} onClick={() => m.mutate()}>
            Vincular
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <div>
          <p className="text-sm font-medium text-texto">{item.titulo}</p>
          <p className="text-sm text-texto-secundario">{item.mensagem}</p>
        </div>
        {empresa ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-borda px-3 py-2 text-sm">
            <span>
              <strong>{empresa.razaoSocial}</strong> <span className="dado-empresa">{formatarCnpj(empresa.cnpj)}</span>
            </span>
            <Botao tamanho="sm" variante="fantasma" onClick={() => { setEmpresa(null); setRotinaId(''); }}>
              Trocar
            </Botao>
          </div>
        ) : (
          <div>
            <input className="campo-input" placeholder="Buscar empresa por razão social ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
            <ul className="mt-1 max-h-48 divide-y divide-borda overflow-y-auto rounded-lg border border-borda">
              {(candidatas.data?.itens ?? []).map((e) => (
                <li key={e.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-superficie-elevada" onClick={() => setEmpresa({ id: e.id, razaoSocial: nomeComNumero(e), cnpj: e.cnpj })} data-testid="opcao-empresa">
                    {nomeComNumero(e)} <span className="dado-empresa">{formatarCnpj(e.cnpj)}</span>
                  </button>
                </li>
              ))}
              {busca.trim().length >= 2 && candidatas.data?.itens.length === 0 && <li className="px-3 py-2 text-sm text-texto-secundario">Nenhuma empresa encontrada.</li>}
            </ul>
          </div>
        )}
        {cnpjDiferente && <Alerta tipo="aviso">O CNPJ informado na linha original ({formatarCnpj(cnpjItem)}) é diferente do CNPJ da empresa escolhida. Confira antes de vincular.</Alerta>}
        {empresa && (
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoSelect rotulo="Competência" value={competencia} onChange={(e) => { setCompetencia(e.target.value); setRotinaId(''); }}>
              <option value="">Todas</option>
              {(competencias.data ?? []).map((c) => (
                <option key={c.id} value={chave(c)}>
                  {c.rotulo}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect rotulo="Rotina" value={rotinaId} onChange={(e) => setRotinaId(e.target.value)} obrigatorio>
              <option value="">— Selecione —</option>
              {(rotinas.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome} · {r.competencia}
                </option>
              ))}
            </CampoSelect>
            {ehDocumento && (
              <>
                <CampoSelect rotulo="Tipo do documento" value={tipo?.id ?? ''} onChange={(e) => setTipoId(e.target.value)} disabled={!rotina}>
                  {!tipo && <option value="">{rotina ? '— Escolha o tipo —' : 'Escolha a rotina primeiro'}</option>}
                  {rotina && <OpcoesTipoEntrega tipos={tipos} grupo={ROTULO_TRIBUTACAO_ENTREGA[rotina.tributacao]} />}
                </CampoSelect>
                <Campo rotulo="Título da entrega (opcional)" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: DAS 11/2026" />
              </>
            )}
          </div>
        )}
        {ehDocumento && empresa && <p className="text-xs text-texto-secundario">O documento vira uma entrega <strong>pronta para envio</strong> (o cliente só vê depois que você disponibilizar).</p>}
      </div>
    </Modal>
  );
}
