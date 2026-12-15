import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, CheckCheck } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { escolherEmpresaAtual } from '../../lib/empresaAtual';
import { formatarCnpj, formatarDataHora } from '../../lib/formato';
import type { Notificacao, Paginado } from '../../lib/tipos';
import { ItensDoAviso, lerItensDoAviso, useEnriquecimentoDoAviso } from '../../components/itensDoAviso';
import { useGestao } from '../../components/verMais';
import { Botao, CabecalhoPagina, Carregando, Checkbox, cx, EstadoErro, EstadoVazio, Paginacao } from '../../components/ui';

/**
 * Cliente: os avisos da EMPRESA ABERTA (e os gerais da conta), cada um identificado com a empresa.
 * Uma empresa por vez — para ver os de outra, troque no seletor. Equipe: todos os seus avisos.
 */
export function Notificacoes() {
  const [pagina, setPagina] = useState(1);
  const [naoLidas, setNaoLidas] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { sessao } = useAuth();
  const gestao = useGestao();
  const cliente = sessao?.usuario.tipo === 'EXTERNO';
  const empresas = sessao?.empresas ?? [];
  const empresa = cliente ? escolherEmpresaAtual(empresas) : null;
  const empresaId = empresa?.id ?? null;
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['notificacoes', 'lista', empresaId, pagina, naoLidas],
    queryFn: () => api.get<Paginado<Notificacao> & { naoLidas: number }>(`/notificacoes${qs({ pagina, porPagina: 20, naoLidas, empresaId })}`),
  });
  // Só a equipe consulta /api/interno (o hook confere o perfil); uma consulta por página, não por cartão
  const enriquecimento = useEnriquecimentoDoAviso(data?.itens ?? []);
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
      <div className={gestao ? 'sombra-suave overflow-hidden rounded-2xl border border-borda bg-superficie' : 'rounded-xl border border-borda bg-superficie'}>
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Bell className="h-10 w-10" />} titulo="Nenhuma notificação" descricao="Avisos sobre documentos, guias e prazos aparecerão aqui." />
        ) : (
          <>
            <ul className="divide-y divide-borda">
              {data!.itens.map((n) => {
                const estruturado = !!lerItensDoAviso(n.mensagem);
                return (
                // Com cartões, no celular o "Marcar como lida" desce para a linha de baixo (os cartões ficam com a largura toda)
                <li key={n.id} className={cx('flex gap-3 px-4 py-3', estruturado && 'flex-wrap sm:flex-nowrap', !n.lidaEm && 'bg-destaque-suave/60')}>
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.lidaEm ? 'bg-transparent' : 'bg-destaque-texto')} aria-hidden />
                  <div className={cx('min-w-0 flex-1', estruturado && 'basis-[calc(100%-1.25rem)] sm:basis-0')}>
                    <button
                      type="button"
                      className="text-left"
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
                      {!estruturado && <p className="text-sm break-words whitespace-pre-line text-texto-secundario">{n.mensagem}</p>}
                    </button>
                    {/* Itens "• Empresa — Tributo MM/AAAA: …" viram cartões por empresa e rotina (mesma organização da janela ao entrar) */}
                    {estruturado && <ItensDoAviso notificacao={n} enriquecimento={enriquecimento} />}
                    <p className="mt-1 text-xs text-texto-terciario">{formatarDataHora(n.criadoEm)}</p>
                  </div>
                  {!n.lidaEm && (
                    <Botao variante="fantasma" tamanho="sm" className={cx(estruturado && 'ml-5 sm:ml-0')} onClick={() => marcar.mutate(n.id)}>
                      Marcar como lida
                    </Botao>
                  )}
                </li>
                );
              })}
            </ul>
            <Paginacao pagina={pagina} porPagina={20} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
    </>
  );
}
