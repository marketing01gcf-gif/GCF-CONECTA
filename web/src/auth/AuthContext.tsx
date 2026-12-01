import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ErroApi, EVENTO_SESSAO_EXPIRADA } from '../lib/api';
import type { Sessao } from '../lib/tipos';

interface ContextoAuth {
  sessao: Sessao | null;
  carregando: boolean;
  recarregar: () => Promise<unknown>;
  sair: () => Promise<void>;
  /** Capability interna (equipe) */
  tem: (cap: string) => boolean;
  /** Capability do cliente numa empresa */
  temNaEmpresa: (empresaId: string | undefined, cap: string) => boolean;
}

const Ctx = createContext<ContextoAuth | null>(null);

export const CHAVE_SESSAO = ['sessao'];

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading, refetch } = useQuery({
    queryKey: CHAVE_SESSAO,
    queryFn: async () => {
      try {
        return await api.get<Sessao>('/auth/me');
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    const aoExpirar = () => {
      qc.setQueryData(CHAVE_SESSAO, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_SESSAO[0] });
    };
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
    return () => window.removeEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
  }, [qc]);

  const sair = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    qc.clear();
    qc.setQueryData(CHAVE_SESSAO, null);
    try {
      localStorage.removeItem('gcf:empresaAtual');
    } catch {
      /* armazenamento indisponível */
    }
  }, [qc]);

  const sessao = data ?? null;
  const tem = useCallback((cap: string) => !!sessao?.capacidades.includes(cap), [sessao]);
  const temNaEmpresa = useCallback(
    (empresaId: string | undefined, cap: string) => !!sessao?.empresas.find((e) => e.id === empresaId)?.capacidades.includes(cap),
    [sessao],
  );

  return <Ctx.Provider value={{ sessao, carregando: isLoading, recarregar: refetch, sair, tem, temNaEmpresa }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fora do ProvedorAuth');
  return c;
}
