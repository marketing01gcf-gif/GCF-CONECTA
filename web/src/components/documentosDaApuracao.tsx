import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Undo2, Upload } from 'lucide-react';
import { SITUACAO_PARA_CLIENTE, SITUACAO_PARA_EQUIPE, ehDoTipo, type SituacaoDoPrevisto } from '@shared/documentosApuracao';
import type { TipoEntrega } from '@shared/dominio';
import { api, mensagemErro } from '../lib/api';
import { useCelularDaEquipe } from '../lib/celularDaEquipe';
import type { DocumentoDaApuracao } from '../lib/tiposRotinas';
import type { DetalheInterno } from '../pages/interno/RotinaExecucao';
import { formatarData } from '../lib/formato';
import { Badge, Botao, Cartao, cx, useToast } from './ui';

const textoParaCliente = (d: DocumentoDaApuracao, vencimento: string | null) =>
  d.situacao === 'DEBITO_EM_CONTA' && vencimento ? `${SITUACAO_PARA_CLIENTE.DEBITO_EM_CONTA} em ${formatarData(vencimento)}` : SITUACAO_PARA_CLIENTE[d.situacao];

/** D408 — o cliente vê o que recebe nesta apuração e o que o escritório ainda vai enviar. */
export function DocumentosDaApuracaoCliente({ empresaId, rotinaId, documentos, vencimento }: { empresaId: string; rotinaId: string; documentos: DocumentoDaApuracao[]; vencimento: string | null }) {
  const disponiveis = documentos.filter((d) => d.situacao === 'DISPONIVEL').length;
  // Um documento só, e já disponível: a lista "Entregas publicadas" diz tudo
  if (documentos.length === 0 || (documentos.length === 1 && disponiveis === 1)) return null;
  return (
    <div data-testid="documentos-da-apuracao">
      <Cartao
        titulo="Documentos desta apuração"
        semPadding
        acoes={
          <span className="text-sm text-texto-secundario">
            {disponiveis} de {documentos.length} disponíve{disponiveis === 1 ? 'l' : 'is'}
          </span>
        }
      >
        <ul className="divide-y divide-borda">
          {documentos.map((d) => (
            <li key={d.tipo} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2" data-testid="documento-da-apuracao">
              <span className="flex items-center gap-2 text-sm font-medium text-texto">
                {d.situacao === 'DISPONIVEL' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-sucesso" aria-hidden /> : <Clock className="h-4 w-4 shrink-0 text-texto-terciario" aria-hidden />}
                {d.nome}
              </span>
              <span className="flex items-center gap-3 text-sm">
                <span className={cx(d.situacao === 'DISPONIVEL' ? 'text-sucesso' : 'text-texto-secundario')}>{textoParaCliente(d, vencimento)}</span>
                {d.situacao === 'DISPONIVEL' && d.rotinaId && d.rotinaId !== rotinaId && (
                  <Link to={`/empresas/${empresaId}/rotinas/${d.rotinaId}`} className="inline-flex min-h-11 items-center link">
                    Abrir
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Cartao>
    </div>
  );
}

export interface RotinaAReceber {
  rotina: { id: string; nome: string };
  vencimento: string | null;
  documentos: DocumentoDaApuracao[];
}

/** D412 — na aba Guias, o que ainda vai chegar na competência, por rotina. */
export function DocumentosAReceber({ rotinas }: { rotinas: RotinaAReceber[] }) {
  if (rotinas.length === 0) return null;
  return (
    <section data-testid="documentos-a-receber">
      <Cartao titulo="O que ainda vai chegar" semPadding>
        <ul className="divide-y divide-borda">
          {rotinas.map((r) => (
            <li key={r.rotina.id} className="px-4 py-3">
              <p className="text-sm font-medium text-texto">{r.rotina.nome}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-texto-secundario">
                {r.documentos.map((d) => (
                  <li key={d.tipo}>
                    {d.nome}
                    {/* O título já diz que falta chegar: aqui só o que foge disso (débito em conta, depois do pagamento) */}
                    {d.situacao !== 'A_ENVIAR' && ` (${textoParaCliente(d, r.vencimento).replace(/^./, (c) => c.toLowerCase())})`}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Cartao>
    </section>
  );
}

const COR_EQUIPE: Record<SituacaoDoPrevisto, 'verde' | 'marca' | 'ambar' | 'vermelho' | 'cinza'> = {
  DISPONIVEL: 'verde',
  VENCIDA: 'vermelho',
  PREPARADO: 'marca',
  A_ENVIAR: 'ambar',
  DEPOIS_DO_PAGAMENTO: 'cinza',
  DEBITO_EM_CONTA: 'cinza',
  NAO_HA: 'cinza',
};

interface ListaDaEquipe {
  documentos: DocumentoDaApuracao[];
  /** D542 — o que sai sozinho quando a guia for publicada */
  guardados?: DetalheInterno['entregas'];
  podePublicar: boolean;
  salvando: boolean;
  rotuloEnviar?: string;
  aoPublicar: (d: DocumentoDaApuracao) => void;
  aoDispensar: (d: DocumentoDaApuracao, dispensado: boolean) => void;
}

/** D412 — a equipe vê o que falta enviar, publica cada documento e marca o que não há neste mês. */
export function DocumentosDaApuracaoEquipe(props: ListaDaEquipe) {
  const { documentos } = props;
  if (documentos.length === 0) return null;
  const faltam = documentos.filter((d) => ['A_ENVIAR', 'PREPARADO', 'VENCIDA'].includes(d.situacao)).length;
  return (
    <div data-testid="documentos-da-apuracao">
      <Cartao titulo="Documentos da apuração" semPadding acoes={<span className="text-sm text-texto-secundario">{faltam === 0 ? 'Nada pendente' : `Falta${faltam === 1 ? '' : 'm'} ${faltam} de ${documentos.length}`}</span>}>
        <ListaDeDocumentosDaApuracao {...props} />
      </Cartao>
    </div>
  );
}

/** Marca ou desmarca "Não há neste mês" em um documento da rotina. */
export function useDispensarDocumento(rotinaId: string) {
  const toast = useToast();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (d: { tipo: TipoEntrega; dispensado: boolean }) => api.patch<DetalheInterno>(`/interno/rotinas/${rotinaId}/documentos-previstos`, d),
    onSuccess: (detalhe) => {
      cache.setQueryData(['interno', 'rotina', rotinaId], detalhe);
      for (const chave of ['painel', 'checklist-empresas']) cache.invalidateQueries({ queryKey: ['interno', chave] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
}

export function ListaDeDocumentosDaApuracao({ documentos, guardados = [], podePublicar, salvando, rotuloEnviar = 'Enviar', aoPublicar, aoDispensar }: ListaDaEquipe) {
  const celular = useCelularDaEquipe();
  const vemGuia = documentos.some((d) => d.tipo === 'GUIA' && ['A_ENVIAR', 'PREPARADO', 'VENCIDA'].includes(d.situacao));
  const situacao = (d: DocumentoDaApuracao) =>
    d.situacao === 'PREPARADO' && vemGuia && guardados.some((e) => ehDoTipo(d.tipo, e)) ? 'Guardado, sai com a guia' : SITUACAO_PARA_EQUIPE[d.situacao];
  return (
    <ul className="divide-y divide-borda">
      {documentos.map((d) => {
        // A vencida tem o "Reenviar com juros" na própria guia (D520)
        const semDocumento = !['DISPONIVEL', 'PREPARADO', 'VENCIDA'].includes(d.situacao);
        return (
          <li key={d.tipo} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2" data-testid="documento-da-apuracao">
            <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-texto">
              {d.nome}
              <Badge cor={COR_EQUIPE[d.situacao]}>{situacao(d)}</Badge>
            </span>
            {podePublicar && semDocumento && (
              <span className={celular ? 'flex w-full gap-2 [&>button]:min-h-11 [&>button]:flex-1' : 'flex gap-1'}>
                {d.situacao === 'NAO_HA' ? (
                  <Botao tamanho="sm" variante="fantasma" icone={<Undo2 className="h-3.5 w-3.5" />} disabled={salvando} onClick={() => aoDispensar(d, false)} aria-label={`Desfazer: ${d.nome}`}>
                    Desfazer
                  </Botao>
                ) : (
                  <>
                    <Botao tamanho="sm" variante="secundario" icone={<Upload className="h-3.5 w-3.5" />} onClick={() => aoPublicar(d)} aria-label={`${rotuloEnviar}: ${d.nome}`}>
                      {rotuloEnviar}
                    </Botao>
                    <Botao tamanho="sm" variante="fantasma" disabled={salvando} onClick={() => aoDispensar(d, true)} aria-label={`Não há neste mês: ${d.nome}`}>
                      Não há neste mês
                    </Botao>
                  </>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
