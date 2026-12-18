import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { ROTULO_STATUS_PAGAMENTO, type StatusPagamento } from '@shared/dominio';
import { TODAS_COMPETENCIAS } from '@shared/competencia';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import { CabecalhoPagina, Carregando, Cartao, EstadoErro, classeBotao } from '../../components/ui';
import { BadgeGravidade, rotuloTipoDivergencia } from '../../components/divergencias';
import { ProgressoApuracao } from '../../components/apuracao';
import { Vencimentos } from '../../components/vencimentos';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';

/** D355 — as seções contam todas as competências: o Painel abre com "Todas", na carteira da pessoa. */
const PAINEL_DE_TODAS = `/interno/painel?competencia=${TODAS_COMPETENCIAS}`;

/** Os títulos das seções, na ordem da tela (o esqueleto do celular usa os mesmos, para ter a mesma altura) */
const TITULOS_SECOES = ['Apurações em andamento', 'Guias para conferir', 'Divergências abertas', 'Documentos para analisar', 'Aguardando o cliente', 'Pagamentos informados para conferir', 'Comprovantes atrasados', 'Pedidos de nova guia'];

interface Ref {
  id: string;
  razaoSocial: string;
}
interface Lista<T> {
  total: number;
  itens: T[];
}
interface RespostaCarteira {
  empresas: number;
  diasAntecedencia: number;
  guiasParaConferir: Lista<{ id: string; titulo: string; vencimento: string | null; valorCentavos: number | null; empresa: Ref; rotina: { id: string; nome: string } }>;
  documentosParaAnalisar: Lista<{ id: string; documento: string; enviadoEm: string | null; empresa: Ref; rotina: { id: string; nome: string } }>;
  divergencias: Lista<{ id: string; tipo: string; gravidade: string; mensagem: string; empresa: Ref; rotina: { id: string; nome: string } }> & { porGravidade: Record<'CRITICA' | 'ATENCAO' | 'INFORMATIVA', number> };
  prazosProximos: Lista<{ id: string; empresa: Ref; rotina: string; status: string; prazoInterno: string | null; vencimentoFiscal: string | null; atrasada: boolean }>;
  /** D504 — apurações começadas e com etapa por marcar */
  apuracoes: Lista<{ id: string; empresa: Ref; rotina: string; status: string; etapasApuracao: number; prazoInterno: string | null }>;
  aguardandoCliente: Lista<{ id: string; empresa: Ref; rotina: string; status: string; etapasApuracao: number; prazoInterno: string | null; faltam: string[] }>;
  pagamentosAConferir: Lista<{ id: string; titulo: string; valorCentavos: number | null; vencimento: string | null; pagamentoStatus: StatusPagamento; informadoEm: string | null; empresa: Ref; rotina: { id: string; nome: string } }>;
  /** D356 — em rotinas, com as guias sem comprovante depois do prazo */
  comprovantesAtrasados: Lista<{ id: string; empresa: Ref; rotina: string; guias: string[]; prazo: string | null }>;
  pedidosNovaGuia: Lista<{ id: string; mensagem: string | null; criadoEm: string; guia: string | null; solicitadoPor: string | null; empresa: Ref; rotina: { id: string; nome: string } }>;
}

// D271 — as seções viram gavetas (começam fechadas); as abertas ficam guardadas no navegador
const CHAVE_ABERTAS = 'gcf:minhas-atividades:abertas';

function lerAbertas(): string[] {
  try {
    const bruto = window.localStorage.getItem(CHAVE_ABERTAS);
    if (!bruto) return [];
    const lista: unknown = JSON.parse(bruto);
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function gravarAbertas(abertas: string[]) {
  try {
    window.localStorage.setItem(CHAVE_ABERTAS, JSON.stringify(abertas));
  } catch {
    // navegador sem armazenamento (modo privado etc.): só não guarda
  }
}

/**
 * Tela inicial do Fiscal ("Minhas atividades"): só a carteira dele, o que precisa ser feito, e um botão direto em cada item.
 * Sem números do escritório inteiro (esses ficam na "Gestão do escritório").
 * D602 — o Supervisor trabalha em todas as carteiras: a mesma tela junta o que há para fazer em todas.
 */
export function MinhaCarteira() {
  const todas = useAuth().sessao?.usuario.perfilInterno === 'SUPERVISOR';
  const PAINEL_DA_CARTEIRA = todas ? PAINEL_DE_TODAS : `${PAINEL_DE_TODAS}&minhaCarteira=true`;
  const escopo = todas ? 'escritorio' : 'carteira';
  const subtitulo = todas ? 'De todas as carteiras' : undefined;
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'minha-carteira'], queryFn: () => api.get<RespostaCarteira>(`/interno/minha-carteira${todas ? '?todas=true' : ''}`) });
  const [abertas, setAbertas] = useState<string[]>(lerAbertas);
  const alternar = (chave: string) => {
    setAbertas((atual) => {
      const nova = atual.includes(chave) ? atual.filter((c) => c !== chave) : [...atual, chave];
      gravarAbertas(nova);
      return nova;
    });
  };
  // D341 — no celular, enquanto carrega: o título já no topo, os números e a lista no lugar e as seções com os nomes
  // (a tela não pula quando os dados chegam). No computador e no tablet, como antes.
  const celular = useCelularDaEquipe();
  if (isLoading && celular)
    return (
      <>
        <CabecalhoPagina titulo="Minhas atividades" subtitulo={subtitulo} />
        <Vencimentos escopo={escopo} />
        <div className="flex min-w-0 flex-col gap-3" role="status" aria-busy="true" data-testid="carregando">
          <span className="sr-only">Carregando...</span>
          {TITULOS_SECOES.map((titulo) => (
            <Cartao key={titulo} semPadding className="min-w-0">
              <p className="titulo-secao flex min-h-11 items-center gap-2 px-4 py-2 text-texto-secundario" aria-hidden>
                <span className="min-w-0 break-words">
                  {titulo} <span className="esqueleto inline-block h-3 w-6 align-middle" />
                </span>
              </p>
            </Cartao>
          ))}
        </div>
      </>
    );
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const d = data;

  const secoes: { chave: string; titulo: string; total: number; verTodos: { para: string; rotulo: string }; conteudo: ReactNode }[] = [
    {
      chave: 'apuracoes',
      titulo: 'Apurações em andamento',
      total: d.apuracoes.total,
      verTodos: { para: `${PAINEL_DA_CARTEIRA}&etapaApuracao=EM_CURSO`, rotulo: 'Ver todas no Painel' },
      conteudo: d.apuracoes.itens.map((r) => (
        <Item
          key={r.id}
          empresa={r.empresa.razaoSocial}
          detalhe={`${r.rotina}${r.prazoInterno ? ` · prazo interno ${formatarData(r.prazoInterno)}` : ''}`}
          extra={<ProgressoApuracao feitas={r.etapasApuracao} status={r.status} comEtapa />}
          acao={{ para: `/interno/rotinas/${r.id}`, rotulo: 'Continuar' }}
        />
      )),
    },
    {
      chave: 'guias',
      titulo: 'Guias para conferir',
      total: d.guiasParaConferir.total,
      verTodos: { para: '/interno/conferencia?aba=guias', rotulo: 'Ver todas na Conferência' },
      conteudo: d.guiasParaConferir.itens.map((g) => (
        <Item key={g.id} empresa={g.empresa.razaoSocial} detalhe={`${g.titulo}${g.vencimento ? ` · vence ${formatarData(g.vencimento)}` : ''}${g.valorCentavos !== null ? ` · ${formatarMoeda(g.valorCentavos)}` : ''}`} acao={{ para: `/interno/conferencia?aba=guias&rotina=${g.rotina.id}`, rotulo: 'Conferir' }} />
      )),
    },
    {
      chave: 'divergencias',
      titulo: 'Divergências abertas',
      total: d.divergencias.total,
      verTodos: { para: '/interno/divergencias', rotulo: 'Ver todas em Divergências' },
      conteudo: d.divergencias.itens.map((v) => (
        <Item key={v.id} empresa={v.empresa.razaoSocial} detalhe={`${v.rotina.nome} · ${rotuloTipoDivergencia(v.tipo)}`} extra={<><BadgeGravidade gravidade={v.gravidade} /> <span className="text-xs text-texto-secundario">{v.mensagem}</span></>} acao={{ para: `/interno/rotinas/${v.rotina.id}`, rotulo: 'Resolver' }} />
      )),
    },
    // Os prazos (atrasados, hoje e próximos dias) ficam na faixa de vencimento do topo, com a lista por empresa
    {
      chave: 'documentos',
      titulo: 'Documentos para analisar',
      total: d.documentosParaAnalisar.total,
      verTodos: { para: '/interno/documentos', rotulo: 'Ver todos em Análise de documentos' },
      conteudo: d.documentosParaAnalisar.itens.map((x) => (
        <Item key={x.id} empresa={x.empresa.razaoSocial} detalhe={`${x.documento} · ${x.rotina.nome}${x.enviadoEm ? ` · enviado em ${formatarDataHora(x.enviadoEm)}` : ''}`} acao={{ para: `/interno/rotinas/${x.rotina.id}`, rotulo: 'Analisar' }} />
      )),
    },
    {
      chave: 'aguardando',
      titulo: 'Aguardando o cliente',
      total: d.aguardandoCliente.total,
      verTodos: { para: `${PAINEL_DA_CARTEIRA}&aguardandoCliente=true`, rotulo: 'Ver todos no Painel' },
      conteudo: d.aguardandoCliente.itens.map((r) => (
        <Item
          key={r.id}
          empresa={r.empresa.razaoSocial}
          detalhe={`${r.rotina}${r.prazoInterno ? ` · prazo interno ${formatarData(r.prazoInterno)}` : ''}`}
          extra={
            <>
              {r.faltam.length > 0 && <span className="text-xs text-atencao">Falta{r.faltam.length > 1 ? 'm' : ''} {r.faltam.length}: {r.faltam.join(', ')}</span>}
              {r.etapasApuracao > 0 && <ProgressoApuracao feitas={r.etapasApuracao} status={r.status} />}
            </>
          }
          acao={{ para: `/interno/rotinas/${r.id}`, rotulo: 'Abrir rotina' }}
        />
      )),
    },
    {
      chave: 'pagamentos',
      titulo: 'Pagamentos informados para conferir',
      total: d.pagamentosAConferir.total,
      verTodos: { para: PAINEL_DA_CARTEIRA, rotulo: 'Ver o Painel' },
      conteudo: d.pagamentosAConferir.itens.map((p) => (
        <Item
          key={p.id}
          empresa={p.empresa.razaoSocial}
          detalhe={`${p.titulo}${p.valorCentavos !== null ? ` · ${formatarMoeda(p.valorCentavos)}` : ''} · ${ROTULO_STATUS_PAGAMENTO[p.pagamentoStatus] ?? p.pagamentoStatus}${p.informadoEm ? ` em ${formatarData(p.informadoEm)}` : ''}`}
          acao={{ para: `/interno/rotinas/${p.rotina.id}`, rotulo: 'Conferir pagamento' }}
        />
      )),
    },
    {
      chave: 'comprovantes',
      titulo: 'Comprovantes atrasados',
      total: d.comprovantesAtrasados.total,
      verTodos: { para: `${PAINEL_DA_CARTEIRA}&comprovanteAtrasado=true`, rotulo: 'Ver todos no Painel' },
      conteudo: d.comprovantesAtrasados.itens.map((r) => (
        <Item
          key={r.id}
          empresa={r.empresa.razaoSocial}
          detalhe={`${r.rotina} · ${r.guias.join(', ')}`}
          extra={r.prazo && <span className="text-xs text-atencao">O cliente tinha até {formatarData(r.prazo)} para enviar o comprovante</span>}
          acao={{ para: `/interno/rotinas/${r.id}`, rotulo: 'Abrir rotina' }}
        />
      )),
    },
    {
      chave: 'pedidos',
      titulo: 'Pedidos de nova guia',
      total: d.pedidosNovaGuia.total,
      verTodos: { para: PAINEL_DA_CARTEIRA, rotulo: 'Ver o Painel' },
      conteudo: d.pedidosNovaGuia.itens.map((p) => (
        <Item
          key={p.id}
          empresa={p.empresa.razaoSocial}
          detalhe={`${p.rotina.nome}${p.guia ? ` · ${p.guia}` : ''} · pedido em ${formatarData(p.criadoEm)}${p.solicitadoPor ? ` por ${p.solicitadoPor}` : ''}`}
          extra={p.mensagem && <span className="text-xs text-texto-secundario italic">“{p.mensagem}”</span>}
          acao={{ para: `/interno/rotinas/${p.rotina.id}`, rotulo: 'Atender' }}
        />
      )),
    },
  ];
  const tudoEmDia = secoes.every((s) => s.total === 0);

  return (
    <>
      <CabecalhoPagina titulo="Minhas atividades" subtitulo={subtitulo} />
      <Vencimentos escopo={escopo} />
      {tudoEmDia && (
        <p className="mb-3 flex items-center gap-2 text-sm text-texto-secundario" data-testid="carteira-em-dia">
          <CheckCircle2 className="h-4 w-4 text-sucesso" aria-hidden /> Tudo em dia.
        </p>
      )}
      <div className="flex min-w-0 flex-col gap-3" data-testid="minha-carteira">
        {secoes.map((s) => {
          const vazia = s.total === 0;
          // Seção que ficou vazia aparece fechada (mesmo que estivesse aberta antes)
          const aberta = !vazia && abertas.includes(s.chave);
          const idPainel = `gaveta-painel-${s.chave}`;
          return (
            <Cartao key={s.chave} semPadding className="min-w-0">
              <h2 className="titulo-secao">
                <button
                  type="button"
                  data-testid={`gaveta-${s.chave}`}
                  aria-expanded={aberta}
                  aria-controls={aberta ? idPainel : undefined}
                  aria-disabled={vazia || undefined}
                  onClick={() => {
                    if (!vazia) alternar(s.chave);
                  }}
                  className={
                    'flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left transition-colors duration-150 ' +
                    (aberta ? 'rounded-t-2xl ' : 'rounded-2xl ') +
                    (vazia ? 'cursor-default text-texto-secundario' : 'text-texto hover:bg-superficie-elevada')
                  }
                >
                  <span className="min-w-0 break-words">
                    {s.titulo} <span className="text-texto-secundario">({s.total})</span>
                  </span>
                  <ChevronRight className={'h-4 w-4 shrink-0 text-texto-secundario transition-transform duration-150' + (aberta ? ' rotate-90' : '')} aria-hidden />
                </button>
              </h2>
              {aberta && (
                <div id={idPainel} data-testid={idPainel} className="border-t border-borda">
                  <ul className="divide-y divide-borda" data-testid={`carteira-${s.chave}`}>
                    {s.conteudo}
                  </ul>
                  {s.total > 8 && <p className="border-t border-borda px-4 py-2 text-xs text-texto-secundario">Mostrando os 8 mais urgentes de {s.total}.</p>}
                  <div className="border-t border-borda px-4 py-2">
                    <Link to={s.verTodos.para} className="inline-flex min-h-11 items-center text-sm link">
                      {s.verTodos.rotulo}
                    </Link>
                  </div>
                </div>
              )}
            </Cartao>
          );
        })}
      </div>
    </>
  );
}

function Item({ empresa, detalhe, extra, acao }: { empresa: string; detalhe: string; extra?: ReactNode; acao: { para: string; rotulo: string } }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-texto">{empresa}</p>
        <p className="text-xs text-texto-secundario">{detalhe}</p>
        {extra && <div className="mt-1 flex flex-wrap items-center gap-1.5">{extra}</div>}
      </div>
      <Link to={acao.para} className={classeBotao('primario', 'md', 'shrink-0')}>
        {acao.rotulo}
      </Link>
    </li>
  );
}
