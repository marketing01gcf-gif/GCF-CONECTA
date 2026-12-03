import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileUp } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import { ROTULO_STATUS_ROTINA, ROTULO_TIPO_ENTREGA, STATUS_ROTINA, type StatusRotina } from '@shared/dominio';
import type { RotinaCliente } from '../../lib/tiposRotinas';
import { Alerta, Badge, Botao, CabecalhoPagina, Cartao, Carregando, cx, EstadoErro, EstadoVazio, ItemDefinicao } from '../../components/ui';
import { BadgeAtrasada, BadgeEtapaCliente, BadgeNovo, BadgeStatusRotina, BadgeStatusSolicitacao } from '../../components/status';
import { ArquivosEntregaCliente, BadgeGuiaVencida, PagamentoGuiaCliente } from '../../components/pagamentos';
import { useConfirmarRecebimento } from './Dashboard';

type Detalhe = RotinaCliente & { linhaDoTempo: { status: StatusRotina; data: string }[] };

export function RotinaDetalhe() {
  const { empresaId = '', rotinaId = '' } = useParams();
  const { temNaEmpresa } = useAuth();
  const { data: r, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'rotina', empresaId, rotinaId],
    queryFn: () => api.get<Detalhe>(`/cliente/empresas/${empresaId}/rotinas/${rotinaId}`),
  });
  const confirmar = useConfirmarRecebimento(empresaId);
  const qc = useQueryClient();
  // Bloco 8.6 — abrir a rotina registra a visualização (servidor): o selo "Novo" aparece nesta visita e some na próxima.
  // As listas do cliente (painel e Central) são recarregadas para refletir isso ao voltar.
  const tinhaNovo = !!r?.entregas.some((e) => e.novo);
  useEffect(() => {
    if (!tinhaNovo) return;
    void qc.invalidateQueries({ queryKey: ['cliente', 'dashboard', empresaId] });
    void qc.invalidateQueries({ queryKey: ['cliente', 'disponibilizados', empresaId] });
  }, [tinhaNovo, qc, empresaId]);

  if (isLoading) return <Carregando />;
  if (error || !r) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  // Etapas percorridas: última data em que cada status foi atingido
  const atingido = new Map<StatusRotina, string>();
  for (const l of r.linhaDoTempo) atingido.set(l.status, l.data);
  const indiceAtual = STATUS_ROTINA.indexOf(r.status);

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to={`/empresas/${empresaId}`} className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Meu acompanhamento
          </Link>
        }
        titulo={r.nome}
        subtitulo={`Competência ${r.competencia}`}
        acoes={
          <div className="flex items-center gap-2">
            <BadgeStatusRotina status={r.status} />
            {r.etapaReal && r.etapaReal !== 'EM_PREPARACAO' && <BadgeEtapaCliente etapa={r.etapaReal} />}
            <BadgeAtrasada motivo={r.atraso} />
          </div>
        }
      />

      {r.podeConfirmar && (
        <Alerta tipo="info" className="mb-4" titulo="Guia disponível">
          Baixe os arquivos abaixo e confirme o recebimento.
          <div className="mt-2">
            <Botao variante="sucesso" carregando={confirmar.isPending} onClick={() => confirmar.mutate(r.id, { onSuccess: () => refetch() })} icone={<CheckCircle2 className="h-4 w-4" />}>
              Confirmar recebimento
            </Botao>
          </div>
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Cartao titulo="Situação">
            <p className="text-sm text-texto">{r.etapa}</p>
            {r.observacoesCliente && (
              <div className="mt-3 rounded-lg bg-destaque-suave p-3 text-sm text-destaque">
                <p className="font-medium">Recado do escritório</p>
                <p className="mt-1 whitespace-pre-line">{r.observacoesCliente}</p>
              </div>
            )}
            <dl className="mt-4 grid gap-4 sm:grid-cols-3">
              <ItemDefinicao rotulo="Envio de documentos até">{formatarData(r.inicioPrevisto)}</ItemDefinicao>
              <ItemDefinicao rotulo="Vencimento fiscal">{formatarData(r.vencimentoFiscal)}</ItemDefinicao>
              <ItemDefinicao rotulo="Disponibilizado em">{formatarData(r.disponibilizadoEm)}</ItemDefinicao>
              <ItemDefinicao rotulo="Recebimento confirmado em">{formatarData(r.confirmadoEm)}</ItemDefinicao>
            </dl>
          </Cartao>

          {r.solicitacoes && (
            <Cartao
              titulo="Documentos solicitados"
              acoes={
                temNaEmpresa(empresaId, 'documento.enviar') && r.solicitacoes.some((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO') ? (
                  <Link to={`/empresas/${empresaId}/documentos`}>
                    <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
                      Enviar documentos
                    </Botao>
                  </Link>
                ) : undefined
              }
              semPadding
            >
              {r.solicitacoes.length === 0 ? (
                <EstadoVazio titulo="Nenhum documento solicitado para esta rotina" />
              ) : (
                <ul className="divide-y divide-borda">
                  {r.solicitacoes.map((s) => (
                    <li key={s.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-texto">
                          {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>}
                        </p>
                        <BadgeStatusSolicitacao status={s.status} />
                      </div>
                      {s.instrucoes && <p className="mt-1 text-sm text-texto-secundario">{s.instrucoes}</p>}
                      {s.status === 'COMPLEMENTO_SOLICITADO' && s.motivoRecusa && <p className="mt-1 text-sm text-perigo">Motivo: {s.motivoRecusa}</p>}
                      {s.arquivos.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-xs text-texto-secundario">
                          {s.arquivos.map((a) => (
                            <li key={a.id}>
                              {a.nome} · enviado em {formatarDataHora(a.criadoEm)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          )}

          {temNaEmpresa(empresaId, 'entrega.visualizar') && (
            <Cartao titulo="Entregas publicadas" semPadding>
              {r.entregas.length === 0 ? (
                <EstadoVazio titulo="Nenhuma entrega publicada ainda" descricao="Quando a guia ou o cálculo estiver pronto, ele aparecerá aqui e você será avisado." />
              ) : (
                <ul className="divide-y divide-borda">
                  {r.entregas.map((e) => (
                    <li key={e.id} className={cx('px-4 py-3', e.substituida && 'bg-superficie-elevada opacity-75')} data-testid="entrega-cliente">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="flex flex-wrap items-center gap-2 font-medium text-texto">
                            <span>{e.titulo}</span>
                            {e.novo && <BadgeNovo />}
                            {e.substituida && <Badge cor="cinza">Substituída</Badge>}
                            {e.bloqueio?.codigo === 'GUIA_VENCIDA' && <BadgeGuiaVencida />}
                          </p>
                          <p className="text-xs text-texto-secundario">
                            {ROTULO_TIPO_ENTREGA[e.tipo]} · publicado em {formatarDataHora(e.publicadoEm)}
                            {e.confirmadaEm && ` · recebimento confirmado em ${formatarDataHora(e.confirmadaEm)}`}
                          </p>
                        </div>
                        <div className="text-right text-sm">
                          {e.valorCentavos !== null && <p className="font-semibold text-texto">{formatarMoeda(e.valorCentavos)}</p>}
                          {e.vencimento && <p className="text-xs text-texto-secundario">Vencimento {formatarData(e.vencimento)}</p>}
                        </div>
                      </div>
                      {e.observacao && <p className="mt-1 text-sm text-texto-secundario">{e.observacao}</p>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <ArquivosEntregaCliente empresaId={empresaId} entrega={e} compacto />
                      </div>
                      <PagamentoGuiaCliente empresaId={empresaId} entrega={e} />
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          )}
        </div>

        <Cartao titulo="Linha do tempo">
          <ol className="relative space-y-4 border-l-2 border-borda pl-5">
            {STATUS_ROTINA.map((s, i) => {
              const data = atingido.get(s);
              const feito = i <= indiceAtual && !!data;
              const atual = s === r.status;
              return (
                <li key={s} className="relative">
                  <span
                    className={cx(
                      'absolute top-1 -left-[27px] h-3.5 w-3.5 rounded-full border-2',
                      atual ? 'border-destaque bg-destaque' : feito ? 'border-sucesso-solido bg-sucesso-solido' : 'border-borda-forte bg-superficie',
                    )}
                  />
                  <p className={cx('text-sm', atual ? 'font-semibold text-destaque' : feito ? 'text-texto' : 'text-texto-terciario')}>{ROTULO_STATUS_ROTINA[s]}</p>
                  {feito && <p className="text-xs text-texto-secundario">{formatarDataHora(data)}</p>}
                </li>
              );
            })}
          </ol>
        </Cartao>
      </div>
    </>
  );
}
