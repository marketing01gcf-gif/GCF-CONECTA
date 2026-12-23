import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellDot, CheckCircle2, ChevronDown, ChevronRight, Paperclip } from 'lucide-react';
import { EXTENSOES_ACEITAS } from '../arquivos';
import { api, enviarArquivo, mensagemErro, qs } from '../../lib/api';
import { ID_DOCUMENTOS_PEDIDOS } from '../../lib/linkDocumentos';
import { urlMeusEnvios } from '../../lib/inicioCliente';
import type { ArquivoInfo } from '../arquivos';
import { ModalPerguntaEnvio, useEnvioParaEmpresa } from '../envioParaEmpresa';
import { PrazoDoPedido } from '../status';
import { Alerta, Carregando, cx, EstadoErro, useToast } from '../ui';

/** Pedidos de documento e envios do cliente: o que o Início (D524) e a tela Meus envios leem da mesma consulta. */
export interface Solicitacao {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  /** ESCRITORIO (pedido da equipe ou da configuração) | CLIENTE (envio avulso do cliente) */
  origem: string;
  /** D351 — até quando enviar: o prazo do pedido ou, sem ele, a data da rotina; null se não falta enviar */
  prazoEnvio: string | null;
  status: string;
  motivoRecusa: string | null;
  /** D344 — quando o escritório aceitou (só nos aceitos) */
  aceitoEm: string | null;
  rotina: { id: string; nome: string };
  podeEnviar: boolean;
  /** Do mais novo para o mais antigo; `substituido`: versão anterior, trocada por outra */
  arquivos: (ArquivoInfo & { substituido: boolean })[];
}

/** Um envio de "Meus envios", com a competência dele (com "Todas", a lista junta várias). */
export type Envio = Solicitacao & { competencia: { chave: string; rotulo: string } };

export interface Central {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  solicitacoes: Solicitacao[];
  rotinas: { id: string; nome: string; status: string; prazoEnvio: string | null }[];
  historico: (ArquivoInfo & { solicitacao: string | null; status: string | null })[];
  pendentesEmOutrasCompetencias?: { chave: string; rotulo: string; pendentes: number }[];
  /** D263 — a empresa recebe pedidos de documento pelo portal; desligado, não há o botão "Enviar documento" (D295) */
  pedirDocumentosPortal: boolean;
}

export const STATUS_PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];

export const consultaDocumentos = (empresaId: string, competencia?: string) => ({
  queryKey: ['cliente', 'documentos', empresaId, competencia],
  queryFn: () => api.get<Central>(`/cliente/empresas/${empresaId}/documentos${qs({ competencia })}`),
});

/**
 * Tudo o que a equipe pediu e falta enviar, de TODAS as competências: a consulta da competência mais recente diz em quais
 * outras há pedido, e cada uma é lida pela mesma rota (a que já filtra pela empresa do vínculo). Prazo mais antigo primeiro;
 * sem prazo, no fim.
 */
function usePedidosDaEquipe(empresaId: string) {
  const base = useQuery(consultaDocumentos(empresaId));
  const outras = useQueries({ queries: (base.data?.pendentesEmOutrasCompetencias ?? []).map((c) => consultaDocumentos(empresaId, c.chave)) });
  const pedidos = [base.data, ...outras.map((o) => o.data)]
    .flatMap((d): Envio[] => (d?.competencia ? d.solicitacoes.filter((s) => STATUS_PENDENTE.includes(s.status)).map((s) => ({ ...s, competencia: d.competencia! })) : []))
    .sort((a, b) => (a.prazoEnvio ?? '9999').localeCompare(b.prazoEnvio ?? '9999'));
  return {
    pedidos,
    carregando: base.isLoading || outras.some((o) => o.isLoading),
    erro: base.error ?? outras.find((o) => o.error)?.error ?? null,
    tentarNovamente: () => [base, ...outras].forEach((q) => q.error && void q.refetch()),
  };
}

/**
 * Envio de arquivos num documento (pedido pendente ou envio já feito): confirma para qual empresa vai (isolamento),
 * avisa do CNPJ divergente, mostra o progresso e o erro. `enviar` devolve true quando algum arquivo foi enviado.
 */
export function useEnvioDeArquivos(empresaId: string, solicitacaoId: string) {
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const envio = useEnvioParaEmpresa(empresaId);

  async function enviar(arquivos: File[], substituiArquivoId: string | null) {
    setErro(null);
    // Isolamento: confirma para qual empresa vai o documento antes de enviar
    if (!(await envio.confirmarEmpresa(arquivos))) return false;
    let algum = false;
    for (const arquivo of arquivos) {
      try {
        setProgresso(0);
        const r = await envio.enviarComAviso(
          arquivo,
          (confirmar) => {
            setProgresso(0);
            return enviarArquivo(
              `/cliente/empresas/${empresaId}/solicitacoes/${solicitacaoId}/arquivos`,
              arquivo,
              { substituiArquivoId: substituiArquivoId ?? undefined, confirmarCnpjDivergente: confirmar ? 'true' : undefined },
              setProgresso,
            );
          },
          () => setProgresso(null),
        );
        if (r === null) toast('info', `"${arquivo.name}" não foi enviado.`);
        else {
          algum = true;
          toast('sucesso', `"${arquivo.name}" enviado. A equipe fiscal vai analisar.`);
        }
      } catch (e) {
        setErro(`${arquivo.name}: ${mensagemErro(e)}`);
        break;
      }
    }
    setProgresso(null);
    qc.invalidateQueries({ queryKey: ['cliente'] });
    return algum;
  }

  return { progresso, erro, enviar, envio };
}

export function ProgressoEnvio({ progresso }: { progresso: number }) {
  return (
    <div className="rounded-lg bg-superficie-elevada p-3">
      <p className="mb-1 text-xs text-texto-secundario">Enviando... {progresso}%</p>
      <div className="h-2 overflow-hidden rounded-full bg-borda">
        <div className="h-full bg-apoio transition-all" style={{ width: `${progresso}%` }} />
      </div>
    </div>
  );
}

/** Até quantos pedidos o Início mostra direto; acima disso, só o aviso. */
const MAXIMO_A_MOSTRA = 2;

/**
 * D525 — documentos que a equipe pediu, no Início. Com muitos, um aviso só, com a quantidade; tocar nele abre a lista ali
 * mesmo. Cada linha é o botão que anexa o arquivo.
 */
export function DocumentosPedidos({ empresaId, podeEnviar }: { empresaId: string; podeEnviar: boolean }) {
  const { pedidos, carregando, erro, tentarNovamente } = usePedidosDaEquipe(empresaId);
  const { hash, key } = useLocation();
  const pelaAncora = hash === `#${ID_DOCUMENTOS_PEDIDOS}`;
  const [aberta, setAberta] = useState(pelaAncora);
  const ref = useRef<HTMLElement>(null);
  // Os avisos, a rotina e o Calendário trazem a pessoa a este bloco, já com a lista aberta
  useEffect(() => {
    if (carregando || !pelaAncora) return;
    setAberta(true);
    ref.current?.scrollIntoView({ block: 'start' });
  }, [carregando, pelaAncora, key]);
  const comAviso = pedidos.length > MAXIMO_A_MOSTRA;
  const hoje = new Date().toLocaleDateString('sv-SE');
  const vencidos = pedidos.filter((p) => p.prazoEnvio && p.prazoEnvio.slice(0, 10) < hoje).length;

  return (
    <section ref={ref} id={ID_DOCUMENTOS_PEDIDOS} className="sombra-suave scroll-mt-20 overflow-hidden rounded-2xl border border-borda bg-bloco" data-testid="documentos-pedidos" aria-label="Documentos para enviar">
      {carregando ? (
        <Carregando />
      ) : erro ? (
        <EstadoErro erro={erro} tentarNovamente={tentarNovamente} />
      ) : pedidos.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-texto-secundario" data-testid="sem-documentos-pedidos">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-sucesso" aria-hidden /> Nenhum documento para enviar agora.
        </p>
      ) : (
        <>
          {comAviso && (
            <button type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)} className="flex min-h-16 w-full cursor-pointer items-center gap-3 bg-atencao-fundo px-4 py-3 text-left" data-testid="aviso-documentos-pendentes">
              <BellDot className="h-5 w-5 shrink-0 text-atencao" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-texto">Você tem {pedidos.length} documentos para enviar</span>
                {vencidos > 0 && <span className="block text-sm text-texto">{vencidos === 1 ? '1 está com o prazo vencido' : `${vencidos} estão com o prazo vencido`}</span>}
              </span>
              <ChevronDown className={cx('h-5 w-5 shrink-0 text-atencao transition-transform', aberta && 'rotate-180')} aria-hidden />
            </button>
          )}
          {(!comAviso || aberta) && (
            <ul className="divide-y divide-borda">
              {pedidos.map((s) => (
                <ItemPedido key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} />
              ))}
            </ul>
          )}
        </>
      )}
      <Link to={urlMeusEnvios(empresaId)} className="flex min-h-11 items-center justify-center gap-1 border-t border-borda text-sm link" data-testid="ver-meus-envios">
        Ver o que já enviei <ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}

/** Um documento pedido. A linha inteira abre a escolha do arquivo; as orientações da equipe ficam na tela da rotina. */
function ItemPedido({ s, empresaId, podeEnviar }: { s: Envio; empresaId: string; podeEnviar: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const { progresso, erro, enviar, envio } = useEnvioDeArquivos(empresaId, s.id);
  const pode = podeEnviar && s.podeEnviar;
  const texto = (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-texto [overflow-wrap:anywhere]">{s.titulo}</span>
      <span className="block text-xs text-texto-secundario">
        {s.rotina.nome} · {s.competencia.rotulo}
        {!s.obrigatorio && ' · opcional'}
      </span>
      <PrazoDoPedido prazo={s.prazoEnvio} />
      {s.status === 'COMPLEMENTO_SOLICITADO' && (
        <span className="mt-1 block text-xs text-texto [overflow-wrap:anywhere]">
          <span className="font-medium text-atencao">Complemento pedido:</span> {s.motivoRecusa}
        </span>
      )}
    </span>
  );
  return (
    <li data-testid="pedido-escritorio">
      {pode ? (
        <button type="button" disabled={progresso !== null} onClick={() => input.current?.click()} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-superficie-elevada" aria-label={`Anexar ${s.titulo} — ${s.rotina.nome} ${s.competencia.rotulo}`} data-testid="anexar-documento">
          {texto}
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destaque-suave text-destaque" aria-hidden>
            <Paperclip className="h-4 w-4" />
          </span>
        </button>
      ) : (
        <div className="px-4 py-3">{texto}</div>
      )}
      <input
        ref={input}
        type="file"
        className="hidden"
        multiple
        accept={EXTENSOES_ACEITAS}
        onChange={(e) => {
          const lista = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (lista.length) void enviar(lista, null);
        }}
      />
      {(erro || progresso !== null) && (
        <div className="px-4 pb-3">
          {erro && <Alerta tipo="erro">{erro}</Alerta>}
          {progresso !== null && <ProgressoEnvio progresso={progresso} />}
        </div>
      )}
      <ModalPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
    </li>
  );
}
