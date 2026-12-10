import { useQuery } from '@tanstack/react-query';
import { ROTULO_REGIME, type Regime } from '@shared/dominio';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import { formatarCnpj } from '../lib/formato';

interface EmpresaDoCliente {
  id: string;
  razaoSocial: string;
  cnpj: string;
  regime: string;
  uf: string;
  municipio: string;
}

/**
 * Dados da empresa aberta (rota do cliente, com o isolamento por empresa no servidor).
 * A chave leva o ID da empresa: trocar de empresa nunca mostra os dados da anterior.
 */
export function useEmpresaCliente(empresaId: string, habilitada = true) {
  return useQuery({
    queryKey: ['cliente', 'empresa', empresaId],
    queryFn: () => api.get<EmpresaDoCliente>(`/cliente/empresas/${empresaId}`),
    enabled: habilitada && !!empresaId,
    staleTime: 300_000,
  });
}

/** Cabeçalho da empresa nas telas do cliente: razão social · CNPJ · regime. */
export function SubtituloEmpresaCliente({ empresaId }: { empresaId: string }) {
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const { data } = useEmpresaCliente(empresaId, !!empresa);
  if (!empresa) return null;
  const regime = data?.regime ?? empresa.regime;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5" data-testid="cabecalho-empresa-cliente">
      <span className="font-medium text-texto">{empresa.razaoSocial}</span>
      <span aria-hidden>·</span>
      <span className="dado-empresa">{formatarCnpj(empresa.cnpj)}</span>
      {regime && (
        <>
          <span aria-hidden>·</span>
          <span className="dado-empresa" data-testid="regime-empresa-cliente">{ROTULO_REGIME[regime as Regime] ?? regime}</span>
        </>
      )}
    </span>
  );
}
