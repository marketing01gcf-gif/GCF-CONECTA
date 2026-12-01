import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Lock, Send, Upload } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarDataHora, formatarMoeda, parseMoeda } from '../../lib/formato';
import { ROTULO_STATUS_ROTINA, ROTULO_TIPO_ENTREGA, TIPOS_ENTREGA, type StatusRotina, type TipoEntrega } from '@shared/dominio';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, CampoTexto, Cartao, Carregando, EstadoErro, EstadoVazio, ItemDefinicao, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeAtrasada, BadgeStatusRotina } from '../../components/status';
import { AcoesArquivo, AreaUpload, ListaArquivosSelecionados, type ArquivoInfo } from '../../components/arquivos';
import { useEquipe } from './Empresas';
import { SolicitacoesRotina } from './documentos/SolicitacoesRotina';

interface Transicao {
  para: StatusRotina;
  rotulo: string;
  exigeJustificativa: boolean;
  retrocesso: boolean;
}

export interface DetalheInterno {
  id: string;
  status: StatusRotina;
  empresa: { id: string; razaoSocial: string; cnpj: string; regime: string; responsavelFiscal: { nome: string } | null };
  tipoRotina: { nome: string; codigo: string };
  rotinaEmpresa: { descricao: string | null };
  competenciaRotulo: string;
  competenciaId: string;
  responsavel: { id: string; nome: string } | null;
  inicioPrevisto: string | null;
  prazoInterno: string | null;
  vencimentoFiscal: string | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  observacoesInternas: string | null;
  observacoesCliente: string | null;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  podeOperar: boolean;
  transicoes: Transicao[];
  historico: { id: string; de: string | null; para: string; ator: string; justificativa: string | null; criadoEm: string; usuario: { nome: string } | null }[];
  entregas: {
    id: string;
    tipo: TipoEntrega;
    titulo: string;
    valorCentavos: number | null;
    vencimento: string | null;
    observacao: string | null;
    publicadoEm: string;
    publicadoPor: { nome: string } | null;
    canceladaEm: string | null;
    motivoCancelamento: string | null;
    arquivos: ArquivoInfo[];
    confirmacoes: { id: string; criadoEm: string; ip: string | null; usuario: { nome: string; email: string } }[];
  }[];
}

const ROTULO_ATOR: Record<string, string> = { SISTEMA: 'Automático', INTERNO: 'Equipe', CLIENTE: 'Cliente' };

export function RotinaExecucao() {
  const { id = '' } = useParams();
  const { tem } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [transicao, setTransicao] = useState<Transicao | null>(null);
  const [publicar, setPublicar] = useState(false);
  const [editarDatas, setEditarDatas] = useState(false);
  const [cancelar, setCancelar] = useState<string | null>(null);
  const chaveQuery = ['interno', 'rotina', id];
  const { data: r, isLoading, error, refetch } = useQuery({ queryKey: chaveQuery, queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  const equipe = useEquipe();

  const atualizar = (d: DetalheInterno) => {
    qc.setQueryData(chaveQuery, d);
    qc.invalidateQueries({ queryKey: ['interno', 'painel'] });
  };
  const responsavel = useMutation({
    mutationFn: (responsavelId: string | null) => api.patch(`/interno/rotinas/${id}/responsavel`, { responsavelId }),
    onSuccess: () => {
      toast('sucesso', 'Responsável atualizado.');
      refetch();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  if (isLoading) return <Carregando />;
  if (error || !r) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const nome = r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
  const podePublicar = r.podeOperar && tem('entrega.publicar') && ['EM_ANDAMENTO', 'DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(r.status);

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/interno" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Painel
          </Link>
        }
        titulo={nome}
        subtitulo={
          <span className="flex flex-wrap items-center gap-2">
            <Link to={`/interno/empresas/${r.empresa.id}`} className="link">
              {r.empresa.razaoSocial}
            </Link>
            <span className="font-mono">{formatarCnpj(r.empresa.cnpj)}</span>· Competência {r.competenciaRotulo}
          </span>
        }
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <BadgeStatusRotina status={r.status} />
            <BadgeAtrasada motivo={r.atraso} />
          </div>
        }
      />
      {!r.podeOperar && (
        <Alerta tipo="aviso" className="mb-4" titulo="Somente leitura">
          Esta rotina não está na sua carteira. Você pode consultá-la, mas não alterá-la.
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {r.podeOperar && tem('rotina.alterarStatus') && r.transicoes.length > 0 && (
            <Cartao titulo="Andamento">
              <div className="flex flex-wrap gap-2">
                {r.transicoes
                  .filter((t) => !t.retrocesso)
                  .map((t) => (
                    <Botao key={t.para} onClick={() => setTransicao(t)}>
                      {t.para === 'EM_ANDAMENTO' ? 'Iniciar apuração' : `Mover para "${t.rotulo}"`}
                    </Botao>
                  ))}
                {podePublicar && (
                  <Botao variante="sucesso" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)}>
                    Publicar entrega
                  </Botao>
                )}
              </div>
              {r.transicoes.some((t) => t.retrocesso) && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">Reabrir / retroceder (exige justificativa)</p>
                  <div className="flex flex-wrap gap-2">
                    {r.transicoes
                      .filter((t) => t.retrocesso)
                      .map((t) => (
                        <Botao key={t.para} variante="secundario" tamanho="sm" onClick={() => setTransicao(t)}>
                          {t.rotulo}
                        </Botao>
                      ))}
                  </div>
                </div>
              )}
              {r.status === 'AGUARDANDO_CLIENTE' && <p className="mt-3 text-xs text-slate-500">A rotina avança sozinha para “Documentos em análise” quando o cliente envia todos os documentos obrigatórios.</p>}
            </Cartao>
          )}
          {r.podeOperar && !r.transicoes.length && podePublicar && (
            <Botao variante="sucesso" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)}>
              Publicar entrega
            </Botao>
          )}

          <SolicitacoesRotina rotina={r} />

          <Cartao
            titulo="Entregas publicadas"
            semPadding
            acoes={podePublicar && <Botao tamanho="sm" variante="sucesso" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)}>Publicar entrega</Botao>}
          >
            {r.entregas.length === 0 ? (
              <EstadoVazio titulo="Nenhuma entrega publicada" descricao={r.status === 'EM_ANDAMENTO' ? 'Publique a guia, o cálculo ou o recibo quando estiver pronto.' : 'Inicie a apuração para poder publicar.'} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {r.entregas.map((e) => (
                  <li key={e.id} className={e.canceladaEm ? 'bg-slate-50 px-4 py-3 opacity-70' : 'px-4 py-3'}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-800">
                          {e.titulo} <span className="text-xs font-normal text-slate-500">({ROTULO_TIPO_ENTREGA[e.tipo]})</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          Publicado por {e.publicadoPor?.nome ?? '—'} em {formatarDataHora(e.publicadoEm)}
                          {e.valorCentavos !== null && ` · ${formatarMoeda(e.valorCentavos)}`}
                          {e.vencimento && ` · vence ${formatarData(e.vencimento)}`}
                        </p>
                        {e.canceladaEm && <Badge cor="vermelho">Cancelada: {e.motivoCancelamento}</Badge>}
                      </div>
                      {!e.canceladaEm && r.podeOperar && tem('entrega.cancelar') && (
                        <Botao tamanho="sm" variante="fantasma" icone={<Ban className="h-3.5 w-3.5" />} onClick={() => setCancelar(e.id)}>
                          Cancelar
                        </Botao>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {e.arquivos.map((a) => (
                        <span key={a.id} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white pl-2 text-xs">
                          {a.nome}
                          <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} compacto />
                        </span>
                      ))}
                    </div>
                    {e.confirmacoes.length > 0 && (
                      <p className="mt-1 text-xs text-emerald-700">
                        Confirmado por {e.confirmacoes.map((c) => `${c.usuario.nome} (${formatarDataHora(c.criadoEm)}${c.ip ? `, IP ${c.ip}` : ''})`).join('; ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Cartao>

          <Observacoes r={r} aoSalvar={atualizar} />
        </div>

        <div className="space-y-5">
          <Cartao titulo="Dados" acoes={r.podeOperar && <Botao tamanho="sm" variante="fantasma" onClick={() => setEditarDatas(true)}>Editar datas</Botao>}>
            <dl className="space-y-3">
              <ItemDefinicao rotulo="Responsável">
                {tem('carteira.redistribuir') ? (
                  <select className="campo-input py-1" value={r.responsavel?.id ?? ''} onChange={(e) => responsavel.mutate(e.target.value || null)}>
                    <option value="">— Sem responsável —</option>
                    {(equipe.data ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                ) : (
                  (r.responsavel?.nome ?? '—')
                )}
              </ItemDefinicao>
              <ItemDefinicao rotulo="Responsável fiscal da empresa">{r.empresa.responsavelFiscal?.nome ?? '—'}</ItemDefinicao>
              <ItemDefinicao rotulo="Início previsto (prazo do cliente)">{formatarData(r.inicioPrevisto)}</ItemDefinicao>
              <ItemDefinicao rotulo="Prazo interno">{formatarData(r.prazoInterno)}</ItemDefinicao>
              <ItemDefinicao rotulo="Vencimento fiscal">{formatarData(r.vencimentoFiscal)}</ItemDefinicao>
              <ItemDefinicao rotulo="Disponibilizado em">{formatarDataHora(r.disponibilizadoEm)}</ItemDefinicao>
              <ItemDefinicao rotulo="Confirmado pelo cliente em">{formatarDataHora(r.confirmadoEm)}</ItemDefinicao>
            </dl>
          </Cartao>

          <Cartao titulo="Histórico de status" semPadding>
            <TabelaResponsiva>
              <ul className="divide-y divide-slate-100 text-sm">
                {[...r.historico].reverse().map((h) => (
                  <li key={h.id} className="px-4 py-2">
                    <p className="font-medium text-slate-800">
                      {h.de ? `${ROTULO_STATUS_ROTINA[h.de as StatusRotina]} → ` : ''}
                      {ROTULO_STATUS_ROTINA[h.para as StatusRotina]}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatarDataHora(h.criadoEm)} · {ROTULO_ATOR[h.ator]}
                      {h.usuario && ` (${h.usuario.nome})`}
                    </p>
                    {h.justificativa && <p className="mt-0.5 text-xs text-slate-600 italic">“{h.justificativa}”</p>}
                  </li>
                ))}
              </ul>
            </TabelaResponsiva>
          </Cartao>
        </div>
      </div>

      {transicao && <ModalTransicao rotinaId={r.id} transicao={transicao} aoFechar={() => setTransicao(null)} aoConcluir={atualizar} />}
      {publicar && <ModalPublicar rotina={r} aoFechar={() => setPublicar(false)} aoConcluir={() => refetch()} />}
      {editarDatas && <ModalDatas r={r} aoFechar={() => setEditarDatas(false)} aoConcluir={atualizar} />}
      {cancelar && <ModalCancelarEntrega entregaId={cancelar} aoFechar={() => setCancelar(null)} aoConcluir={() => refetch()} />}
    </>
  );
}

function ModalTransicao({ rotinaId, transicao, aoFechar, aoConcluir }: { rotinaId: string; transicao: Transicao; aoFechar: () => void; aoConcluir: (d: DetalheInterno) => void }) {
  const [justificativa, setJustificativa] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<DetalheInterno>(`/interno/rotinas/${rotinaId}/status`, { para: transicao.para, justificativa: justificativa || null }),
    onSuccess: (d) => {
      toast('sucesso', `Status alterado para "${transicao.rotulo}".`);
      aoConcluir(d);
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Mover para "${transicao.rotulo}"`}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={transicao.exigeJustificativa && justificativa.trim().length < 5} onClick={() => m.mutate()}>
            Confirmar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        {transicao.retrocesso && <Alerta tipo="aviso">Esta ação reabre/retrocede a rotina e ficará registrada na auditoria.</Alerta>}
        {transicao.exigeJustificativa ? (
          <CampoTexto rotulo="Justificativa (interna)" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} obrigatorio ajuda="Mínimo de 5 caracteres. Não é exibida ao cliente." />
        ) : (
          <p className="text-sm text-slate-600">Confirma a mudança de status?</p>
        )}
      </div>
    </Modal>
  );
}

function ModalPublicar({ rotina, aoFechar, aoConcluir }: { rotina: DetalheInterno; aoFechar: () => void; aoConcluir: () => void }) {
  const [f, setF] = useState({ tipo: 'GUIA' as TipoEntrega, titulo: `${rotina.tipoRotina.nome} ${rotina.competenciaRotulo}`, valor: '', vencimento: rotina.vencimentoFiscal?.slice(0, 10) ?? '', observacao: '' });
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const toast = useToast();

  async function enviar() {
    setErro(null);
    setEnviando(true);
    try {
      const dados = new FormData();
      dados.append('tipo', f.tipo);
      dados.append('titulo', f.titulo);
      const centavos = parseMoeda(f.valor);
      if (centavos !== null) dados.append('valorCentavos', String(centavos));
      if (f.vencimento) dados.append('vencimento', f.vencimento);
      if (f.observacao) dados.append('observacao', f.observacao);
      for (const a of arquivos) dados.append('arquivo', a);
      await api.form(`/interno/rotinas/${rotina.id}/entregas`, dados);
      toast('sucesso', 'Entrega publicada. O cliente foi notificado.');
      aoConcluir();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Publicar entrega"
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="sucesso" icone={<Send className="h-4 w-4" />} carregando={enviando} disabled={!arquivos.length || f.titulo.trim().length < 2} onClick={enviar}>
            Publicar para o cliente
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {erro && <Alerta tipo="erro" className="sm:col-span-2">{erro}</Alerta>}
        <CampoSelect rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoEntrega })}>
          {TIPOS_ENTREGA.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_ENTREGA[t]}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Título" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} obrigatorio />
        <Campo rotulo="Valor (opcional)" inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} ajuda={parseMoeda(f.valor) !== null ? formatarMoeda(parseMoeda(f.valor)) : undefined} />
        <Campo rotulo="Vencimento (opcional)" type="date" value={f.vencimento} onChange={(e) => setF({ ...f, vencimento: e.target.value })} />
        <CampoTexto rotulo="Observação ao cliente (opcional)" className="sm:col-span-2" value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
        <div className="sm:col-span-2">
          <AreaUpload multiplo compacto aoSelecionar={(l) => setArquivos((a) => [...a, ...l].slice(0, 10))} texto="Arraste a guia, o cálculo ou o recibo" />
          <ListaArquivosSelecionados arquivos={arquivos} aoRemover={(i) => setArquivos((a) => a.filter((_, j) => j !== i))} />
        </div>
      </div>
    </Modal>
  );
}

function ModalDatas({ r, aoFechar, aoConcluir }: { r: DetalheInterno; aoFechar: () => void; aoConcluir: (d: DetalheInterno) => void }) {
  const [f, setF] = useState({ inicioPrevisto: r.inicioPrevisto?.slice(0, 10) ?? '', prazoInterno: r.prazoInterno?.slice(0, 10) ?? '', vencimentoFiscal: r.vencimentoFiscal?.slice(0, 10) ?? '' });
  const m = useMutation({
    mutationFn: () => api.patch<DetalheInterno>(`/interno/rotinas/${r.id}`, { inicioPrevisto: f.inicioPrevisto || null, prazoInterno: f.prazoInterno || null, vencimentoFiscal: f.vencimentoFiscal || null }),
    onSuccess: (d) => {
      aoConcluir(d);
      aoFechar();
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Editar datas desta competência" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} onClick={() => m.mutate()}>Salvar</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Início previsto (prazo para o cliente enviar documentos)" type="date" value={f.inicioPrevisto} onChange={(e) => setF({ ...f, inicioPrevisto: e.target.value })} />
        <Campo rotulo="Prazo interno" type="date" value={f.prazoInterno} onChange={(e) => setF({ ...f, prazoInterno: e.target.value })} />
        <Campo rotulo="Vencimento fiscal" type="date" value={f.vencimentoFiscal} onChange={(e) => setF({ ...f, vencimentoFiscal: e.target.value })} />
        <p className="text-xs text-slate-500">Altera apenas esta competência. Para mudar o padrão, edite a rotina na ficha da empresa.</p>
      </div>
    </Modal>
  );
}

function ModalCancelarEntrega({ entregaId, aoFechar, aoConcluir }: { entregaId: string; aoFechar: () => void; aoConcluir: () => void }) {
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/interno/entregas/${entregaId}/cancelar`, { motivo }),
    onSuccess: () => {
      aoConcluir();
      aoFechar();
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Cancelar entrega" rodape={<><Botao variante="secundario" onClick={aoFechar}>Voltar</Botao><Botao variante="perigo" carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>Cancelar entrega</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Alerta tipo="aviso">O cliente deixará de ver esta entrega. Sem outras entregas ativas, a rotina volta para “Em andamento”.</Alerta>
        <CampoTexto rotulo="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} obrigatorio />
      </div>
    </Modal>
  );
}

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
  return (
    <Cartao titulo="Observações" acoes={r.podeOperar && <Botao tamanho="sm" carregando={m.isPending} disabled={!alterado} onClick={() => m.mutate()}>Salvar</Botao>}>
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
          disabled={!r.podeOperar}
        />
        <CampoTexto rotulo="Recado ao cliente" rows={4} value={cliente} onChange={(e) => setCliente(e.target.value)} disabled={!r.podeOperar} ajuda="Aparece no dashboard e no detalhe da rotina." />
      </div>
    </Cartao>
  );
}
