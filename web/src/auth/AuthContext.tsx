import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, avisarFimDaSessao, ErroApi, EVENTO_SESSAO_EXPIRADA, marcarSessao } from '../lib/api';
import type { Sessao } from '../lib/tipos';
import { esquecerAvisosAoEntrar } from '../components/avisosAoEntrar';

interface ContextoAuth {
  sessao: Sessao | null;
  carregando: boolean;
  recarregar: () => Promise<unknown>;
  /** Encerra a sessão. Com `destino`, as telas protegidas levam direto a ele (sem "voltar"), em vez do login com o endereço atual. */
  sair: (destino?: string) => Promise<void>;
  /** Tela de login escolhida na última saída voluntária (zerada ao entrar de novo). */
  destinoSaida: string | null;
  /** Chamado pela tela de login: a saída já levou ao destino. */
  esquecerSaida: () => void;
  /** A sessão acabou sozinha (inatividade/expiração), não por "Sair": o login mostra o aviso (zerada ao entrar de novo). */
  sessaoExpirada: boolean;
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
      // Com a sessão já aberta é só uma conferência: não conta como uso do portal (a sessão parada continua expirando)
      const passiva = !!qc.getQueryData(CHAVE_SESSAO);
      try {
        const s = await api.get<Sessao>('/auth/me', { passiva });
        if (!passiva) marcarSessao(true); // só ao entrar: a conferência no meio de uma saída não reabre
        return s;
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) {
          // Expirou com a tela aberta: vai ao login com o aviso de sessão expirada, como nas outras consultas
          avisarFimDaSessao(e.codigo);
          return null;
        }
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
    // D407 (E-32) — cliente: o acesso aprovado (ou retirado) pelo escritório aparece sem recarregar, no ritmo do sino
    refetchInterval: (q) => (q.state.data?.usuario.tipo === 'EXTERNO' && !q.state.data.mfaPendente ? 60_000 : false),
    refetchIntervalInBackground: false,
  });

  // Mudaram as empresas do cliente: a lista de pedidos de acesso, o sino e as telas da empresa são buscados de novo
  const acessos = data?.usuario.tipo === 'EXTERNO' ? `${data.usuario.id}|${data.empresas.map((e) => `${e.id}:${e.perfis.join('+')}`).join(',')}` : null;
  const acessosAntes = useRef<string | null>(null);
  useEffect(() => {
    const antes = acessosAntes.current;
    acessosAntes.current = acessos;
    if (!antes || !acessos || antes === acessos || antes.split('|')[0] !== acessos.split('|')[0]) return;
    void qc.invalidateQueries({ queryKey: ['cliente'] });
    void qc.invalidateQueries({ queryKey: ['notificacoes'] });
  }, [acessos, qc]);

  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  useEffect(() => {
    const aoExpirar = () => {
      // Antes da sessão vazia: a tela protegida redireciona ao login JÁ com o aviso de sessão expirada
      setSessaoExpirada(true);
      esquecerAvisosAoEntrar();
      qc.setQueryData(CHAVE_SESSAO, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_SESSAO[0] });
    };
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
    return () => window.removeEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
  }, [qc]);

  const [destinoSaida, setDestinoSaida] = useState<string | null>(null);
  const sair = useCallback(async (destino?: string) => {
    marcarSessao(false); // D551 — o que ainda estiver carregando vai voltar com 401, e isso não é sessão expirada
    await api.post('/auth/logout').catch(() => undefined);
    // Uma conferência da sessão ainda em andamento não pode trazer de volta a sessão encerrada
    await qc.cancelQueries({ queryKey: CHAVE_SESSAO });
    setDestinoSaida(destino ?? null);
    // A próxima entrada nesta aba volta a mostrar as notificações não lidas
    esquecerAvisosAoEntrar();
    // Mesma ordem da sessão expirada: primeiro a sessão vazia (na MESMA consulta que a tela observa),
    // depois os demais dados do usuário. Com qc.clear() antes, a consulta da sessão era recriada e a tela
    // ainda via a sessão antiga: a tela de login mandava de volta para a área interna, em ciclo.
    qc.setQueryData(CHAVE_SESSAO, null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_SESSAO[0] });
    qc.getMutationCache().clear();
    try {
      localStorage.removeItem('gcf:empresaAtual');
    } catch {
      /* armazenamento indisponível */
    }
  }, [qc]);

  const sessao = data ?? null;
  useEffect(() => {
    if (sessao) {
      setDestinoSaida(null);
      setSessaoExpirada(false);
    }
  }, [sessao]);
  const esquecerSaida = useCallback(() => setDestinoSaida(null), []);
  const tem = useCallback((cap: string) => !!sessao?.capacidades.includes(cap), [sessao]);
  const temNaEmpresa = useCallback(
    (empresaId: string | undefined, cap: string) => !!sessao?.empresas.find((e) => e.id === empresaId)?.capacidades.includes(cap),
    [sessao],
  );

  return <Ctx.Provider value={{ sessao, carregando: isLoading, recarregar: refetch, sair, destinoSaida, esquecerSaida, sessaoExpirada, tem, temNaEmpresa }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fora do ProvedorAuth');
  return c;
}
