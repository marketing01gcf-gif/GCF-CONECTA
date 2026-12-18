import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';

export interface EmpresasPorResponsavel {
  responsaveis: { id: string; nome: string; empresas: number }[];
  semResponsavel: number;
}

/** Quantas empresas cada responsável acompanha (só Gestor e Administrador). `ativa`: 'true', 'false' ou '' (todas). */
export function useEmpresasPorResponsavel(ativa: string = 'true', ligada = true) {
  return useQuery({
    queryKey: ['interno', 'empresas', 'responsaveis', ativa],
    queryFn: () => api.get<EmpresasPorResponsavel>(`/interno/empresas/responsaveis${qs({ ativa })}`),
    staleTime: 60_000,
    enabled: ligada,
  });
}

/** Nome de quem está no filtro (para "Filtros em uso"). */
export function nomeDoResponsavel(dados: EmpresasPorResponsavel | undefined, id: string): string {
  return id === 'sem' ? 'Sem responsável' : (dados?.responsaveis.find((r) => r.id === id)?.nome ?? 'o escolhido');
}

const contagem = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;

/**
 * D317 — filtro "Responsável": cada pessoa com a quantidade de empresas que acompanha. O valor fica na URL
 * (`?responsavelId=`), por conta de cada tela. `comSem` acrescenta "Sem responsável" (só em Empresas).
 */
export function FiltroResponsavel({ valor, aoMudar, ativa = 'true', comSem = false, className = 'campo-input' }: { valor: string; aoMudar: (id: string) => void; ativa?: string; comSem?: boolean; className?: string }) {
  const { data } = useEmpresasPorResponsavel(ativa);
  const lista = data?.responsaveis ?? [];
  return (
    <select className={className} aria-label="Responsável" value={valor} onChange={(e) => aoMudar(e.target.value)} data-testid="filtro-responsavel">
      <option value="">Todos os responsáveis</option>
      {lista.map((r) => (
        <option key={r.id} value={r.id}>
          {r.nome} ({contagem(r.empresas)})
        </option>
      ))}
      {comSem && <option value="sem">Sem responsável ({contagem(data?.semResponsavel ?? 0)})</option>}
      {/* Link com alguém que não está na lista: o filtro continua valendo e aparece escolhido */}
      {valor && valor !== 'sem' && data && !lista.some((r) => r.id === valor) && <option value={valor}>Outro responsável</option>}
    </select>
  );
}
