import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, CheckCheck } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { escolherEmpresaAtual } from '../../lib/empresaAtual';
import { formatarCnpj, formatarDataHora } from '../../lib/formato';
import type { Notificacao, Paginado } from '../../lib/tipos';
import { ATUALIZACAO_DOS_AVISOS } from '../../components/layout/barraInferior';
import { useGestao } from '../../components/verMais';
import { Botao, CabecalhoPagina, Carregando, Checkbox, cx, EstadoErro, EstadoVazio, Paginacao } from '../../components/ui';

/**
 * Cliente: os avisos da EMPRESA ABERTA (e os gerais da conta), cada um identificado com a empresa.
 * Uma empresa por vez — para ver os de outra, troque no seletor. Equipe: todos os seus avisos.
 */
export function Notificacoes() {
  const [pagina, setPagina] = useState(1);
  const [naoLidas, setNaoLidas] = useState(false);
  // D534 — textos com mais de 3 linhas e os que a pessoa abriu por inteiro
  const [cortadas, setCortadas] = useState<ReadonlySet<string>>(new Set());
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const alternar = (id: string) =>
    setAbertas((v) => {
      const nova = new Set(v);
      if (!nova.delete(id)) nova.add(id);
      return nova;
    });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { sessao } = useAuth();
  const gestao = useGestao();
  const cliente = sessao?.usuario.tipo === 'EXTERNO';
  const empresas = sessao?.empresas ?? [];
  const empresa = cliente ? escolherEmpresaAtual(empresas) : null;
  const empresaId = empresa?.id ?? null;
  const chave = ['notificacoes', 'lista', empresaId, pagina, naoLidas];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: chave,
    // Com a lista já aberta é só uma conferência: não conta como uso do portal (a sessão parada continua expirando)
    queryFn: () => api.get<Paginado<Notificacao> & { naoLidas: number }>(`/notificacoes${qs({ pagina, porPagina: 20, naoLidas, empresaId })}`, { passiva: !!qc.getQueryData(chave) }),
    ...ATUALIZACAO_DOS_AVISOS,
  });
  const marcar = useMutation({
    mutationFn: (id: string) => api.post(`/notificacoes/${id}/lida${qs({ empresaId })}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notificacoes'] }),
  });
  const todas = useMutation({
    mutationFn: () => api.post(`/notificacoes/ler-todas${qs({ empresaId })}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notificacoes'] }),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Notificações"
        subtitulo={
          cliente && empresa
            ? `${empresa.razaoSocial} · CNPJ ${formatarCnpj(empresa.cnpj)}${data ? ` · ${data.naoLidas} não lida(s)` : ''}`
            : data && !gestao // D305 — na gestão, o número já está no sino
              ? `${data.naoLidas} não lida(s)`
              : undefined
        }
        acoes={
          <>
            <Checkbox rotulo="Somente não lidas" checked={naoLidas} onChange={(e) => { setNaoLidas(e.target.checked); setPagina(1); }} />
            <Botao variante="secundario" icone={<CheckCheck className="h-4 w-4" />} onClick={() => todas.mutate()} carregando={todas.isPending} disabled={!data?.naoLidas}>
              Marcar todas como lidas
            </Botao>
          </>
        }
      />
      {cliente && !empresa && empresas.length > 1 && (
        <p className="mb-3 rounded-lg border border-info-borda bg-info-fundo px-4 py-3 text-sm text-texto" data-testid="aviso-escolher-empresa">
          Os avisos são mostrados por empresa. Escolha uma empresa no seletor do topo para ver os avisos dela; aqui aparecem só os avisos gerais da sua conta.
        </p>
      )}
      <div className="sombra-suave overflow-hidden rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error && !data ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Bell className="h-10 w-10" />} titulo="Nenhuma notificação" descricao="Avisos sobre documentos, guias e prazos aparecerão aqui." />
        ) : (
          <>
            <ul className="branco-no-claro divide-y divide-borda">
              {data!.itens.map((n) => (
                <li key={n.id} className={cx('flex gap-3 px-4 py-3', !n.lidaEm && 'bg-destaque-suave/60')}>
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.lidaEm ? 'bg-transparent' : 'bg-destaque-texto')} aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-1 md:flex-row md:gap-3" data-testid="notificacao">
                    <div className="w-full min-w-0 md:flex-1">
                      <button
                        type="button"
                        className="block max-w-full text-left [overflow-wrap:anywhere]"
                        onClick={() => {
                          if (!n.lidaEm) marcar.mutate(n.id);
                          if (n.link) navigate(n.link);
                        }}
                      >
                        {n.empresa && (
                          <span className="mb-0.5 inline-flex max-w-full items-center gap-1 text-xs font-medium text-texto-secundario" data-testid="empresa-da-notificacao">
                            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            <span className="truncate">{n.empresa.razaoSocial}</span>
                          </span>
                        )}
                        <p className="font-medium text-texto">{n.titulo}</p>
                        <MensagemCurta texto={n.mensagem} aberta={abertas.has(n.id)} aoCortar={() => setCortadas((v) => new Set(v).add(n.id))} />
                      </button>
                      {cortadas.has(n.id) && (
                        <button type="button" aria-expanded={abertas.has(n.id)} onClick={() => alternar(n.id)} className="link block text-sm max-md:min-h-11" data-testid="texto-completo">
                          {abertas.has(n.id) ? 'Mostrar menos' : 'Ler o texto completo'}
                        </button>
                      )}
                      <p className="mt-1 text-xs text-texto-terciario">{formatarDataHora(n.criadoEm)}</p>
                    </div>
                    {!n.lidaEm && (
                      <Botao variante="fantasma" tamanho="sm" className="shrink-0 max-md:-ml-2.5" onClick={() => marcar.mutate(n.id)}>
                        Marcar como lida
                      </Botao>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Paginacao pagina={pagina} porPagina={20} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
    </>
  );
}

/** D534 — o texto do aviso em até 3 linhas; avisa a tela quando ficou cortado, para oferecer o texto completo. */
function MensagemCurta({ texto, aberta, aoCortar }: { texto: string; aberta: boolean; aoCortar: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const avisar = useRef(aoCortar);
  avisar.current = aoCortar;
  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    // Mede de novo quando a largura muda (girar o celular, abrir o menu)
    const medir = new ResizeObserver(() => {
      if (p.scrollHeight > p.clientHeight + 1) avisar.current();
    });
    medir.observe(p);
    return () => medir.disconnect();
  }, [texto]);
  return (
    <p ref={ref} className={cx('text-sm whitespace-pre-line text-texto-secundario', !aberta && 'line-clamp-3')} data-testid="texto-da-notificacao">
      {texto}
    </p>
  );
}
