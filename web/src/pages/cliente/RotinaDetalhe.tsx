import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Download, FileUp } from 'lucide-react';
import { vencimentoDaGuia } from '@shared/datasDaRotina';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import type { RotinaCliente } from '../../lib/tiposRotinas';
import { Badge, Botao, CabecalhoPagina, Cartao, Carregando, cx, EstadoErro, EstadoVazio, ItemDefinicao, useToast, classeBotao } from '../../components/ui';
import { BadgeAtrasada, BadgeNovo, BadgeSituacaoDocumento, PrazoDoPedido } from '../../components/status';
import { ArquivosEntregaCliente, GuiasVencidasCliente, PagamentoGuiaCliente } from '../../components/pagamentos';
import { PassoDoCliente } from '../../components/etapaCliente';
import { DocumentosDaApuracaoCliente } from '../../components/documentosDaApuracao';
import { useConfirmarRecebimento } from '../../components/cliente/CartaoRotinaCliente';

/** Botão de download com cara de botão primário (link: o navegador baixa o arquivo). */

export function RotinaDetalhe() {
  const { empresaId = '', rotinaId = '' } = useParams();
  const { temNaEmpresa } = useAuth();
  const { data: r, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'rotina', empresaId, rotinaId],
    queryFn: () => api.get<RotinaCliente>(`/cliente/empresas/${empresaId}/rotinas/${rotinaId}`),
  });
  const confirmar = useConfirmarRecebimento(empresaId);
  const qc = useQueryClient();
  const toast = useToast();
  // Ajustes do supervisor (item 4): confirmar o recebimento de UMA guia/documento já aberto
  const confirmarEntrega = useMutation({
    mutationFn: (entregaId: string) => api.post(`/cliente/empresas/${empresaId}/entregas/${entregaId}/confirmar`),
    onSuccess: () => {
      toast('sucesso', 'Recebimento confirmado. Obrigado!');
      void qc.invalidateQueries({ queryKey: ['cliente'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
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

  const passo = r.etapaCliente;
  const vencimentoGuia = vencimentoDaGuia(r.entregas);
  const veEntregas = temNaEmpresa(empresaId, 'entrega.visualizar');
  // "Baixar a guia": o arquivo da guia válida (senão, da primeira entrega válida); bloqueadas e substituídas ficam de fora
  const baixaveis = r.entregas.filter((e) => !e.substituida && !e.bloqueio && e.arquivos.length > 0);
  const principal = baixaveis.find((e) => e.tipo === 'GUIA') ?? baixaveis[0];
  const arquivoPrincipal = principal?.arquivos[0];
  const totalArquivos = baixaveis.reduce((n, e) => n + e.arquivos.length, 0);
  // Com um único documento, o "Confirmar recebimento" fica só no próximo passo (sem botão repetido na lista);
  // com vários, cada guia aberta pode ser confirmada na lista
  const variosDocumentos = r.entregas.filter((e) => !e.substituida).length > 1;

  const acoes = (
    <>
      {passo.acao === 'ENVIAR_DOCUMENTOS' && temNaEmpresa(empresaId, 'documento.enviar') && (
        // Na competência desta rotina (não na mais recente)
        <Link to={linkEnviarDocumentos(empresaId)}>
          <Botao icone={<FileUp className="h-4 w-4" />}>Enviar agora</Botao>
        </Link>
      )}
      {passo.acao === 'BAIXAR' && veEntregas && principal && arquivoPrincipal && (
        <a
          href={`/api/cliente/empresas/${empresaId}/arquivos/${arquivoPrincipal.id}`}
          download
          className={classeBotao()}
          // Baixar tira o selo "Novo" e libera o "Confirmar recebimento" (rastreio no servidor): recarrega as telas do cliente logo depois
          // D404: e, se o escritório cancelou a guia com esta tela aberta, ela some daqui
          onClick={() => window.setTimeout(() => void qc.invalidateQueries({ queryKey: ['cliente'] }), 1000)}
        >
          <Download className="h-4 w-4" aria-hidden /> {principal.tipo === 'GUIA' ? 'Baixar a guia' : 'Baixar o documento'}
        </a>
      )}
      {passo.acao === 'BAIXAR' && veEntregas && totalArquivos > 1 && (
        <a href="#entregas-publicadas" className="text-sm link">
          Ver todos os documentos ({totalArquivos})
        </a>
      )}
      {r.podeConfirmar && (
        <Botao variante="sucesso" carregando={confirmar.isPending} onClick={() => confirmar.mutate(r.id, { onSuccess: () => refetch() })} icone={<CheckCircle2 className="h-4 w-4" />}>
          Confirmar recebimento
        </Botao>
      )}
    </>
  );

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
<BadgeAtrasada motivo={r.atraso} />
        }
      />

      <div className="space-y-5">
        {/* Etapa atual em destaque + próximo passo (no lugar da antiga linha do tempo de status internos) */}
        <PassoDoCliente passo={passo} acoes={acoes}>
          {r.observacoesCliente && (
            <div className="mt-3 rounded-lg bg-destaque-suave p-3 text-sm text-destaque">
              <p className="font-medium">Recado do escritório</p>
              <p className="mt-1 whitespace-pre-line">{r.observacoesCliente}</p>
            </div>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-borda pt-4 sm:grid-cols-4">
            {passo.etapa === 'ENVIAR_DOCUMENTOS' && r.prazoEnvio && (
              <ItemDefinicao rotulo="Envio de documentos até">
                <span className={cx(r.documentosEmAtraso && 'font-medium text-perigo')}>{formatarData(r.prazoEnvio)}</span>
              </ItemDefinicao>
            )}
            {/* D565 — uma data só, em destaque: a da guia publicada; sem guia, o prazo da rotina */}
            <ItemDefinicao rotulo="Vence em">
              <span className="text-base font-semibold" data-testid="vencimento-do-cliente">
                {formatarData(vencimentoGuia ?? r.vencimentoFiscal)}
              </span>
            </ItemDefinicao>
            {r.disponibilizadoEm && <ItemDefinicao rotulo="Disponível em">{formatarData(r.disponibilizadoEm)}</ItemDefinicao>}
            {r.confirmadoEm && <ItemDefinicao rotulo="Recebimento confirmado em">{formatarData(r.confirmadoEm)}</ItemDefinicao>}
          </dl>
        </PassoDoCliente>

        {!!r.solicitacoes?.length && (
          <Cartao titulo="Documentos solicitados" semPadding>
              <ul className="divide-y divide-borda [overflow-wrap:anywhere]">
                {r.solicitacoes.map((s) => (
                  <li key={s.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-texto">
                        {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>}
                      </p>
                      <BadgeSituacaoDocumento status={s.status} />
                    </div>
                    <PrazoDoPedido prazo={s.prazoEnvio} />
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
          </Cartao>
        )}

        {veEntregas && <DocumentosDaApuracaoCliente empresaId={empresaId} rotinaId={r.id} documentos={r.documentosPrevistos ?? []} vencimento={r.vencimentoFiscal} />}

        {veEntregas && <GuiasVencidasCliente empresaId={empresaId} guias={r.guiasVencidas} />}

        {/* Sem nada publicado, a lista "Documentos desta apuração" já diz o que ainda vai chegar (D521) */}
        {veEntregas && (r.entregas.length > 0 || (!r.guiasVencidas?.length && !r.documentosPrevistos?.length)) && (
          <div id="entregas-publicadas" className="scroll-mt-20">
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
                          </p>
                          <p className="text-xs text-texto-secundario">
                            {e.tipoNome} · publicado em {formatarDataHora(e.publicadoEm)}
                          </p>
                          {e.confirmadaEm && (
                            <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sucesso" data-testid="recebimento-confirmado">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                              Recebimento confirmado{e.confirmadaPor ? ` por ${e.confirmadaPor}` : ''} · {formatarDataHora(e.confirmadaEm)}
                            </p>
                          )}
                        </div>
                        <div className="text-right text-sm">
                          {e.valorCentavos !== null && <p className="font-semibold text-texto">{formatarMoeda(e.valorCentavos)}</p>}
                          {e.vencimento && <p className="text-xs text-texto-secundario">Vencimento {formatarData(e.vencimento)}</p>}
                        </div>
                      </div>
                      {e.observacao && <p className="mt-1 text-sm text-texto-secundario">{e.observacao}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ArquivosEntregaCliente empresaId={empresaId} entrega={e} compacto />
                        {/* Abrir ou baixar não confirma: o botão aparece depois que o documento foi aberto ao menos uma vez */}
                        {e.podeConfirmar && (variosDocumentos || !r.podeConfirmar) && (
                          <Botao
                            tamanho="sm"
                            variante="sucesso"
                            icone={<CheckCircle2 className="h-4 w-4" />}
                            carregando={confirmarEntrega.isPending && confirmarEntrega.variables === e.id}
                            onClick={() => confirmarEntrega.mutate(e.id)}
                            data-testid="confirmar-recebimento-entrega"
                          >
                            Confirmar recebimento
                          </Botao>
                        )}
                        {!e.aberta && !e.confirmadaEm && !e.substituida && !e.bloqueio && temNaEmpresa(empresaId, 'entrega.confirmar') && (
                          <span className="text-xs text-texto-secundario" data-testid="abrir-para-confirmar">
                            Abra ou baixe o documento para confirmar o recebimento.
                          </span>
                        )}
                      </div>
                      <PagamentoGuiaCliente empresaId={empresaId} entrega={e} />
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>
        )}
      </div>
    </>
  );
}
