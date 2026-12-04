import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { ROTULO_STATUS_PAGAMENTO, type StatusPagamento } from '@shared/dominio';
import { api } from '../../lib/api';
import { formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import { Badge, CabecalhoPagina, Carregando, Cartao, EstadoErro } from '../../components/ui';
import { BadgeStatusRotina } from '../../components/status';
import { BadgeGravidade, rotuloTipoDivergencia } from '../../components/divergencias';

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
  aguardandoCliente: Lista<{ id: string; empresa: Ref; rotina: string; prazoInterno: string | null; faltam: string[] }>;
  pagamentosAConferir: Lista<{ id: string; titulo: string; valorCentavos: number | null; vencimento: string | null; pagamentoStatus: StatusPagamento; informadoEm: string | null; empresa: Ref; rotina: { id: string; nome: string } }>;
  pedidosNovaGuia: Lista<{ id: string; mensagem: string | null; criadoEm: string; guia: string | null; solicitadoPor: string | null; empresa: Ref; rotina: { id: string; nome: string } }>;
}

/**
 * Tela inicial do Fiscal: só a carteira dele, o que precisa ser feito, e um botão direto em cada item.
 * Sem números do escritório inteiro (esses ficam na "Gestão do escritório", do Gestor e do Administrador).
 */
export function MinhaCarteira() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'minha-carteira'], queryFn: () => api.get<RespostaCarteira>('/interno/minha-carteira') });
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const d = data;

  const secoes: { chave: string; titulo: string; total: number; verTodos: { para: string; rotulo: string }; conteudo: ReactNode }[] = [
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
    {
      chave: 'prazos',
      titulo: `Prazos nos próximos ${d.diasAntecedencia} dias (e atrasados)`,
      total: d.prazosProximos.total,
      verTodos: { para: `/interno/painel?prazoDias=${d.diasAntecedencia}&minhaCarteira=true&ordenar=prazo`, rotulo: 'Ver todos no Painel' },
      conteudo: d.prazosProximos.itens.map((r) => (
        <Item
          key={r.id}
          empresa={r.empresa.razaoSocial}
          detalhe={`${r.rotina} · prazo interno ${formatarData(r.prazoInterno)}${r.vencimentoFiscal ? ` · vencimento ${formatarData(r.vencimentoFiscal)}` : ''}`}
          extra={<>{r.atrasada && <Badge cor="vermelho">Atrasada</Badge>} <BadgeStatusRotina status={r.status} /></>}
          acao={{ para: `/interno/rotinas/${r.id}`, rotulo: 'Abrir rotina' }}
        />
      )),
    },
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
      verTodos: { para: '/interno/painel?aguardandoCliente=true&minhaCarteira=true', rotulo: 'Ver todos no Painel' },
      conteudo: d.aguardandoCliente.itens.map((r) => (
        <Item
          key={r.id}
          empresa={r.empresa.razaoSocial}
          detalhe={`${r.rotina}${r.prazoInterno ? ` · prazo interno ${formatarData(r.prazoInterno)}` : ''}`}
          extra={r.faltam.length > 0 && <span className="text-xs text-atencao">Falta{r.faltam.length > 1 ? 'm' : ''} {r.faltam.length}: {r.faltam.join(', ')}</span>}
          acao={{ para: `/interno/rotinas/${r.id}`, rotulo: 'Abrir rotina' }}
        />
      )),
    },
    {
      chave: 'pagamentos',
      titulo: 'Pagamentos informados para conferir',
      total: d.pagamentosAConferir.total,
      verTodos: { para: '/interno/painel?minhaCarteira=true', rotulo: 'Ver o Painel' },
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
      chave: 'pedidos',
      titulo: 'Pedidos de nova guia',
      total: d.pedidosNovaGuia.total,
      verTodos: { para: '/interno/painel?minhaCarteira=true', rotulo: 'Ver o Painel' },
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
  const comPendencia = secoes.filter((s) => s.total > 0);
  const emDia = secoes.filter((s) => s.total === 0);

  return (
    <>
      <CabecalhoPagina titulo="Minha carteira — o que fazer hoje" subtitulo={`Só as empresas e rotinas pelas quais você responde (${d.empresas} empresa${d.empresas === 1 ? '' : 's'}).`} />
      {comPendencia.length === 0 ? (
        <Cartao>
          <p className="flex items-center gap-2 text-sm text-texto" data-testid="carteira-em-dia">
            <CheckCircle2 className="h-5 w-5 text-sucesso" aria-hidden /> Tudo em dia na sua carteira.
          </p>
        </Cartao>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2" data-testid="minha-carteira">
          {comPendencia.map((s) => (
            <Cartao
              key={s.chave}
              semPadding
              titulo={
                <h2 className="text-base font-semibold text-texto">
                  {s.titulo} <span className="text-texto-secundario">({s.total})</span>
                </h2>
              }
              acoes={
                <Link to={s.verTodos.para} className="text-xs link">
                  {s.verTodos.rotulo}
                </Link>
              }
            >
              <ul className="divide-y divide-borda" data-testid={`carteira-${s.chave}`}>
                {s.conteudo}
              </ul>
              {s.total > 8 && <p className="border-t border-borda px-4 py-2 text-xs text-texto-secundario">Mostrando os 8 mais urgentes de {s.total}.</p>}
            </Cartao>
          ))}
        </div>
      )}
      {emDia.length > 0 && comPendencia.length > 0 && (
        <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-texto-secundario" data-testid="carteira-em-dia">
          <CheckCircle2 className="h-4 w-4 text-sucesso" aria-hidden /> Em dia: {emDia.map((s) => s.titulo.replace(/ \(e atrasados\)$/, '')).join(' · ')}
        </p>
      )}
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
      <Link to={acao.para} className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg bg-destaque px-3 py-1.5 text-sm font-medium text-sobre-destaque hover:bg-destaque-hover">
        {acao.rotulo}
      </Link>
    </li>
  );
}
