import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, RefreshCw, XCircle } from 'lucide-react';
import { MOTIVOS } from '@shared/motivos';
import { api, mensagemErro } from '../lib/api';
import { formatarData, formatarMoeda } from '../lib/formato';
import type { DetalheInterno } from '../lib/detalheInterno';
import { AcoesArquivo, type ArquivoInfo } from './arquivos';
import { ModalPublicar } from './janelasDaRotina';
import { CampoMotivo } from './motivo';
import { Botao, Carregando, Cartao, EstadoErro, Modal, useToast } from './ui';

/**
 * D520 — o ciclo da guia, do lado da equipe: a que venceu sem pagamento volta para o fiscal reenviar com juros e novo
 * vencimento; o comprovante que o cliente manda chega aqui, para a baixa.
 */

type Guia = DetalheInterno['entregas'][number];

const publicada = (e: Guia) => e.tipo === 'GUIA' && e.controlePagamento && !!e.disponibilizadaEm && !e.canceladaEm && !e.substituidaEm;
export const esperaReenvio = (e: Guia) => publicada(e) && !!e.vencida && e.pagamentoStatus === 'NAO_INFORMADO';
const informadaSemComprovante = (e: Guia) => publicada(e) && e.pagamentoStatus === 'INFORMADO';
export const esperaBaixa = (e: Guia) => publicada(e) && (e.pagamentoStatus === 'COMPROVANTE_ANEXADO' || e.pagamentoStatus === 'CONFERIDO');

/** A janela de publicar, já no lugar da guia que venceu. */
export function JanelaReenviarGuia({ rotinaId, guiaId, aoFechar }: { rotinaId: string; guiaId: string; aoFechar: () => void }) {
  const cache = useQueryClient();
  const { data: rotina, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', rotinaId], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${rotinaId}`) });
  const guia = rotina?.entregas.find((e) => e.id === guiaId);
  if (rotina && guia)
    return <ModalPublicar rotina={rotina} documento={null} guiasValidas={rotina.entregas.filter(publicada)} reenviar={guia} titulo="Reenviar guia com juros" aoFechar={aoFechar} aoConcluir={() => cache.invalidateQueries({ queryKey: ['interno'] })} />;
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Reenviar guia com juros">
      {error ? <EstadoErro erro={error} tentarNovamente={refetch} /> : <Carregando />}
    </Modal>
  );
}

export function BotaoReenviarGuia({ rotinaId, guia }: { rotinaId: string; guia: { id: string; titulo: string } }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <Botao tamanho="sm" className="min-h-11 sm:min-h-8" icone={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setAberta(true)} aria-label={`Reenviar com juros: ${guia.titulo}`} data-testid="reenviar-guia">
        Reenviar com juros
      </Botao>
      {aberta && <JanelaReenviarGuia rotinaId={rotinaId} guiaId={guia.id} aoFechar={() => setAberta(false)} />}
    </>
  );
}

/**
 * D548 — o pagamento, para a equipe, em dois botões: dar baixa, ou recusar e devolver ao cliente com o motivo. `soRecusar`:
 * informado sem comprovante (dado antigo) não recebe baixa (D348).
 */
export function BaixaDoComprovante({ guia, soRecusar }: { guia: { id: string; titulo: string; comprovantes: ArquivoInfo[] }; soRecusar?: boolean }) {
  const cache = useQueryClient();
  const toast = useToast();
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: (acao: 'confirmar' | 'recusar') => api.post(`/interno/entregas/${guia.id}/pagamento/${acao}`, acao === 'recusar' ? { motivo } : undefined),
    onSuccess: (_r, acao) => {
      toast('sucesso', acao === 'confirmar' ? 'Baixa feita: pagamento verificado.' : 'Comprovante recusado. O cliente foi avisado.');
      setRecusando(false);
      return cache.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const comprovante = guia.comprovantes[guia.comprovantes.length - 1];
  return (
    <span className="flex flex-wrap items-center gap-2 [&_button]:min-h-11 sm:[&_button]:min-h-8">
      {comprovante && <AcoesArquivo url={`/api/interno/arquivos/${comprovante.id}`} nome={comprovante.nome} compacto />}
      <Botao tamanho="sm" variante="secundario" icone={<XCircle className="h-3.5 w-3.5" />} disabled={m.isPending} onClick={() => setRecusando(true)} aria-label={`Recusar comprovante: ${guia.titulo}`}>
        Recusar
      </Botao>
      {!soRecusar && (
        <Botao tamanho="sm" variante="sucesso" icone={<BadgeCheck className="h-3.5 w-3.5" />} carregando={m.isPending && m.variables === 'confirmar'} onClick={() => m.mutate('confirmar')} aria-label={`Dar baixa: ${guia.titulo}`} data-testid="dar-baixa">
          Dar baixa
        </Botao>
      )}
      <Modal
        aberto={recusando}
        aoFechar={() => setRecusando(false)}
        titulo="Recusar comprovante"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setRecusando(false)}>
              Cancelar
            </Botao>
            <Botao variante="perigo" disabled={motivo.trim().length < 5} carregando={m.isPending} onClick={() => m.mutate('recusar')}>
              Recusar e avisar o cliente
            </Botao>
          </>
        }
      >
        <CampoMotivo opcoes={MOTIVOS.RECUSAR_COMPROVANTE} valor={motivo} aoMudar={setMotivo} ajuda="O cliente verá este motivo." maxLength={1000} />
      </Modal>
    </span>
  );
}

/** Na janela da empresa, em cima dos documentos da rotina: o que venceu e o que já foi pago. */
export function AvisosDasGuias({ rotina }: { rotina: DetalheInterno }) {
  if (!rotina.podeOperar) return null;
  return (
    <>
      {rotina.entregas.filter(esperaReenvio).map((g) => (
        <Faixa key={g.id} testid="guia-vencida-da-rotina" texto={`${g.titulo}: venceu em ${formatarData(g.vencimento)} sem pagamento e saiu da página do cliente.`}>
          <BotaoReenviarGuia rotinaId={rotina.id} guia={g} />
        </Faixa>
      ))}
      {rotina.entregas.filter(esperaBaixa).map((g) => (
        <Faixa key={g.id} testid="comprovante-da-rotina" texto={`${g.titulo}: o cliente enviou o comprovante.`}>
          <BaixaDoComprovante guia={g} />
        </Faixa>
      ))}
      {rotina.entregas.filter(informadaSemComprovante).map((g) => (
        <Faixa key={g.id} testid="aguardando-comprovante" texto={`${g.titulo}: o cliente informou o pagamento, mas falta o comprovante. A baixa só acontece depois dele.`}>
          <BaixaDoComprovante guia={g} soRecusar />
        </Faixa>
      ))}
    </>
  );
}

function Faixa({ texto, testid, children }: { texto: string; testid: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda bg-atencao-fundo px-4 py-2 text-sm text-atencao" data-testid={testid}>
      <span className="min-w-0 flex-1 basis-56">{texto}</span>
      {children}
    </div>
  );
}

interface GuiaDaLista {
  id: string;
  titulo: string;
  valorCentavos: number | null;
  empresa: { razaoSocial: string };
  rotina: { id: string; nome: string };
}
export interface PendenciasDeGuias {
  guiasVencidas: { total: number; itens: (GuiaDaLista & { vencimento: string | null })[] };
  comprovantesParaBaixa: { total: number; itens: (GuiaDaLista & { pagoEm: string | null; comprovantes: ArquivoInfo[] })[] };
}

/** Em Minhas atividades, logo abaixo do resumo. Só aparece quando há algo a fazer. */
export function GuiasParaResolver({ guiasVencidas: v, comprovantesParaBaixa: c }: PendenciasDeGuias) {
  return (
    <>
      <Lista testid="guias-vencidas" titulo="Guias vencidas sem pagamento" total={v.total}>
        {v.itens.map((g) => (
          <Linha key={g.id} guia={g} detalhe={`venceu em ${formatarData(g.vencimento)}`}>
            <BotaoReenviarGuia rotinaId={g.rotina.id} guia={g} />
          </Linha>
        ))}
      </Lista>
      <Lista testid="comprovantes-para-baixa" titulo="Comprovantes para dar baixa" total={c.total}>
        {c.itens.map((g) => (
          <Linha key={g.id} guia={g} detalhe={g.pagoEm ? `pago em ${formatarData(g.pagoEm)}` : 'pago'}>
            <BaixaDoComprovante guia={g} />
          </Linha>
        ))}
      </Lista>
    </>
  );
}

function Lista({ titulo, total, testid, children }: { titulo: string; total: number; testid: string; children: ReactNode }) {
  if (total === 0) return null;
  return (
    <section className="mb-3" data-testid={testid}>
      <Cartao titulo={<h2 className="titulo-secao">{`${titulo} (${total})`}</h2>} semPadding>
        <ul className="divide-y divide-borda">{children}</ul>
        {total > 8 && <p className="border-t border-borda px-4 py-2 text-xs text-texto-secundario">Mostrando as 8 mais antigas de {total}.</p>}
      </Cartao>
    </section>
  );
}

function Linha({ guia, detalhe, children }: { guia: GuiaDaLista; detalhe: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2" data-testid="guia-para-resolver">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium text-texto">{guia.empresa.razaoSocial}</p>
        <p className="text-xs text-texto-secundario">
          <Link to={`/interno/rotinas/${guia.rotina.id}?aba=documentos`} className="link relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:-top-5 max-md:after:-bottom-3 max-md:after:content-['']">
            {guia.titulo}
          </Link>
          {guia.valorCentavos !== null && ` · ${formatarMoeda(guia.valorCentavos)}`} · {detalhe}
        </p>
      </div>
      {children}
    </li>
  );
}
