import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { parseCompetencia } from '@shared/dominio';
import { api, qs } from '../../../lib/api';
import { chave, rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { Alerta, Badge, Carregando, cx, Dica, EstadoErro, EstadoVazio, TabelaResponsiva } from '../../../components/ui';
import { BotaoVerMais, useGestao, useRecolhida } from '../../../components/verMais';

/** Competência vinda da URL, no formato da API (AAAA-MM); valor estranho = sem filtro. */
export function competenciaDaUrl(valor: string | null): string {
  const c = valor ? parseCompetencia(valor) : null;
  return c ? chave(c) : '';
}

interface DocumentoNaTributacao {
  tipoDocumentoId: string;
  nome: string;
  /** Empresas com o documento pedido na competência */
  empresas: number;
  /** Pendente ou com complemento pedido */
  pendentes: number;
  emAnalise: number;
  /** Aceitos, inclusive os recebidos fora do portal */
  recebidos: number;
  recebidosForaPortal: number;
}

interface Tributacao {
  regime: string;
  rotulo: string;
  empresas: number;
  rotinas: { tipoRotinaId: string; nome: string; empresas: number }[];
  documentos: DocumentoNaTributacao[];
  totais: { pendentes: number; emAnalise: number; recebidos: number };
}

interface RespostaPorTributacao {
  competencia: { chave: string; rotulo: string } | null;
  tributacoes: Tributacao[];
}

const AVISO = 'O cadastro ainda não liga documentos à tributação. Esta visão mostra o que está configurado nas empresas de cada tributação.';
const COMO_CONTA = 'Os números contam os documentos pedidos na competência, não as rotinas — por isso podem ser diferentes dos cartões do Painel. “Recebidos” inclui os recebidos fora do portal.';

const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;

/**
 * Item 4 — aba "Por tributação" da Análise de documentos (?aba=tributacao). Para cada tributação com empresas no
 * recorte (o Fiscal, só a carteira dele): quantas empresas, as rotinas configuradas nelas e os documentos pedidos na
 * competência, com pendentes, em análise e recebidos. O cadastro ainda não liga documento nem rotina à tributação:
 * a tela mostra o que está CONFIGURADO nas empresas de cada uma, e diz isso no aviso.
 * Competência na URL (?competencia=AAAA-MM); sem ela, a mais recente (a mesma do Painel).
 * `aoAbrirFila`: chamado ao seguir "Ver na fila" (a fila tira a busca digitada, para mostrar o mesmo número).
 */
export function DocumentosPorTributacao({ aoAbrirFila }: { aoAbrirFila?: () => void }) {
  const [sp, setSp] = useSearchParams();
  const competencia = competenciaDaUrl(sp.get('competencia'));
  const competencias = useCompetencias();
  const gestao = useGestao();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'documentos-por-tributacao', competencia],
    queryFn: () => api.get<RespostaPorTributacao>(`/interno/documentos/por-tributacao${qs({ competencia })}`),
    placeholderData: (anterior) => anterior,
  });
  const comp = data?.competencia ?? null;
  const escolher = (valor: string) => {
    const novo = new URLSearchParams(sp);
    if (valor) novo.set('competencia', valor);
    else novo.delete('competencia');
    setSp(novo, { replace: true });
  };

  return (
    <div data-testid="documentos-por-tributacao">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="inline-flex items-center gap-2 text-sm text-texto">
          Competência
          <select className="campo-input w-36" value={competencia || comp?.chave || ''} onChange={(e) => escolher(e.target.value)}>
            {(competencias.data ?? []).map((c) => (
              <option key={c.id} value={chave(c)}>
                {c.rotulo}
              </option>
            ))}
          </select>
        </label>
        {isFetching && !isLoading && <span className="text-xs text-texto-terciario">atualizando...</span>}
        {/* D303 — na gestão, o aviso é uma frase curta e a explicação abre no "i" */}
        {gestao && (
          <p className="text-sm text-texto-secundario" data-testid="aviso-tributacao">
            O que está configurado em cada tributação.
            <Dica
              className="ml-1"
              rotulo="Como ler estes números"
              texto={
                <span className="block space-y-1.5">
                  <span className="block">{AVISO}</span>
                  <span className="block">{COMO_CONTA}</span>
                </span>
              }
            />
          </p>
        )}
      </div>
      {!gestao && (
        <>
          <div className="mb-2" data-testid="aviso-tributacao">
            <Alerta tipo="info">{AVISO}</Alerta>
          </div>
          <p className="mb-4 text-xs text-texto-secundario">{COMO_CONTA}</p>
        </>
      )}
      {isLoading ? (
        <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !comp ? (
        <div className="rounded-2xl border border-borda bg-superficie">
          {/* Link com uma competência que não foi aberta: diz qual é, em vez de "nenhuma competência aberta" */}
          {competencia ? (
            <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo={`A competência ${rotuloDeChave(competencia)} não foi aberta`} descricao="Escolha outra competência." />
          ) : (
            <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo="Nenhuma competência aberta" descricao="Quando a competência for aberta, os documentos de cada tributação aparecem aqui." />
          )}
        </div>
      ) : data!.tributacoes.length === 0 ? (
        <div className="rounded-2xl border border-borda bg-superficie">
          <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo="Nenhuma empresa com rotina nesta competência" descricao="Nada por aqui — escolha outra competência." />
        </div>
      ) : (
        <div className={gestao ? 'space-y-3' : 'space-y-4'}>
          {data!.tributacoes.map((t) => (
            <CartaoTributacao key={t.regime} gestao={gestao} t={t} competencia={comp} aoAbrirFila={aoAbrirFila} />
          ))}
        </div>
      )}
    </div>
  );
}

function CartaoTributacao({ t, competencia, aoAbrirFila, gestao }: { gestao: boolean; t: Tributacao; competencia: { chave: string; rotulo: string }; aoAbrirFila?: () => void }) {
  const titulo = `tributacao-${t.regime}`;
  // D303 — na gestão o cartão mostra só o resumo; rotinas e documentos abrem no botão
  const [aberta, alternar] = useRecolhida(titulo);
  const detalhe = `${titulo}-detalhe`;
  return (
    <section className="sombra-suave rounded-2xl border border-borda bg-superficie" aria-labelledby={titulo} data-testid="tributacao" data-regime={t.regime}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-borda px-4 py-3">
        <div className="min-w-0">
          <h2 id={titulo} className="text-base font-semibold tracking-tight text-texto">
            {t.rotulo}
          </h2>
          <p className="text-sm text-texto-secundario" data-testid="empresas-tributacao">
            {nEmpresas(t.empresas)} com rotina em {competencia.rotulo}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" data-testid="totais-tributacao">
          <Badge cor="ambar">
            {t.totais.pendentes} {t.totais.pendentes === 1 ? 'pendente' : 'pendentes'}
          </Badge>
          <Badge cor="azul">{t.totais.emAnalise} em análise</Badge>
          <Badge cor="verde">
            {t.totais.recebidos} {t.totais.recebidos === 1 ? 'recebido' : 'recebidos'}
          </Badge>
        </div>
      </header>
      {(!gestao || aberta) && (
        <div id={gestao ? detalhe : undefined} className="grid gap-4 p-4 xl:grid-cols-3">
          <div className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-texto-secundario uppercase">Rotinas configuradas</h3>
            <ul className="divide-y divide-borda text-sm" data-testid="rotinas-tributacao">
              {t.rotinas.map((r) => (
                <li key={r.tipoRotinaId} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="min-w-0 text-texto">{r.nome}</span>
                  <span className="shrink-0 text-texto-secundario tabular-nums">{nEmpresas(r.empresas)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-w-0 xl:col-span-2">
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-texto-secundario uppercase">Documentos pedidos em {competencia.rotulo}</h3>
            {t.documentos.length === 0 ? (
              <p className="text-sm text-texto-secundario">Nenhum documento pedido nesta competência.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-borda">
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Documento</th>
                        <th>Empresas</th>
                        <th>Pendentes</th>
                        <th>Em análise</th>
                        <th>Recebidos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {t.documentos.map((d) => (
                        <tr key={d.tipoDocumentoId} data-testid="documento-tributacao">
                          <td>{d.nome}</td>
                          <td className="tabular-nums">{d.empresas}</td>
                          <td className="tabular-nums">{d.pendentes}</td>
                          <td className="tabular-nums">{d.emAnalise}</td>
                          <td className="tabular-nums">
                            {d.recebidos}
                            {d.recebidosForaPortal > 0 && <span className="block text-xs text-texto-secundario">{d.recebidosForaPortal} fora do portal</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabelaResponsiva>
              </div>
            )}
          </div>
        </div>
      )}
      {/* O Painel usa o mesmo recorte (competência + carteira + tributação): o número de empresas é o mesmo lá */}
      <footer className={gestao ? cx('flex flex-wrap items-center gap-x-5 gap-y-1 border-borda px-4 py-0.5 text-sm', aberta && 'border-t') : 'flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-borda px-4 py-2 text-sm'}>
        {gestao && <span className="-ml-2 inline-flex"><BotaoVerMais aberto={aberta} aoClicar={alternar} rotulo="Ver detalhes" controla={detalhe} testid="ver-mais-tributacao" /></span>}
        <Link to={`/interno/painel${qs({ competencia: competencia.chave, regime: t.regime })}`} className="link" data-testid="ver-no-painel">
          Ver no Painel
        </Link>
        {t.totais.emAnalise > 0 && (
          <Link to={`/interno/documentos${qs({ regime: t.regime, competencia: competencia.chave })}`} className="link" data-testid="ver-na-fila" onClick={aoAbrirFila}>
            {gestao ? 'Ver na fila' : `Ver na fila (${t.totais.emAnalise} em análise)`}
          </Link>
        )}
      </footer>
    </section>
  );
}
