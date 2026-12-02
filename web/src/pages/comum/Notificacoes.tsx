import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { formatarDataHora } from '../../lib/formato';
import type { Notificacao, Paginado } from '../../lib/tipos';
import { Botao, CabecalhoPagina, Carregando, Checkbox, cx, EstadoErro, EstadoVazio, Paginacao } from '../../components/ui';

export function Notificacoes() {
  const [pagina, setPagina] = useState(1);
  const [naoLidas, setNaoLidas] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['notificacoes', 'lista', pagina, naoLidas],
    queryFn: () => api.get<Paginado<Notificacao> & { naoLidas: number }>(`/notificacoes${qs({ pagina, porPagina: 20, naoLidas })}`),
  });
  const marcar = useMutation({
    mutationFn: (id: string) => api.post(`/notificacoes/${id}/lida`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notificacoes'] }),
  });
  const todas = useMutation({
    mutationFn: () => api.post('/notificacoes/ler-todas'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notificacoes'] }),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Notificações"
        subtitulo={data ? `${data.naoLidas} não lida(s)` : undefined}
        acoes={
          <>
            <Checkbox rotulo="Somente não lidas" checked={naoLidas} onChange={(e) => { setNaoLidas(e.target.checked); setPagina(1); }} />
            <Botao variante="secundario" icone={<CheckCheck className="h-4 w-4" />} onClick={() => todas.mutate()} carregando={todas.isPending} disabled={!data?.naoLidas}>
              Marcar todas como lidas
            </Botao>
          </>
        }
      />
      <div className="rounded-xl border border-borda bg-superficie">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Bell className="h-10 w-10" />} titulo="Nenhuma notificação" descricao="Avisos sobre documentos, guias e prazos aparecerão aqui." />
        ) : (
          <>
            <ul className="divide-y divide-borda">
              {data!.itens.map((n) => (
                <li key={n.id} className={cx('flex gap-3 px-4 py-3', !n.lidaEm && 'bg-destaque-suave/60')}>
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.lidaEm ? 'bg-transparent' : 'bg-destaque')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => {
                        if (!n.lidaEm) marcar.mutate(n.id);
                        if (n.link) navigate(n.link);
                      }}
                    >
                      <p className="font-medium text-texto">{n.titulo}</p>
                      <p className="text-sm whitespace-pre-line text-texto-secundario">{n.mensagem}</p>
                    </button>
                    <p className="mt-1 text-xs text-texto-terciario">{formatarDataHora(n.criadoEm)}</p>
                  </div>
                  {!n.lidaEm && (
                    <Botao variante="fantasma" tamanho="sm" onClick={() => marcar.mutate(n.id)}>
                      Marcar como lida
                    </Botao>
                  )}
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
