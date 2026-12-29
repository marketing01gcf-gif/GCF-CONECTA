import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

interface Pessoa {
  id: string;
  nome: string;
}

/** Quem pode responder por uma rotina ou empresa. */
export function useEquipe() {
  return useQuery({ queryKey: ['interno', 'equipe'], queryFn: () => api.get<Pessoa[]>('/interno/equipe'), staleTime: 300_000 });
}

/**
 * Opções de responsável: quem trabalha nas rotinas (Fiscal e Administrador, D324). Se quem responde hoje não está mais
 * na lista (virou Gestor ou foi desativado), o nome continua à mostra até escolherem outra pessoa — sem isso, o campo
 * mostraria "Sem responsável" por engano.
 */
export function OpcoesEquipe({ equipe, atual }: { equipe: Pessoa[] | undefined; atual?: Pessoa | null }) {
  if (!equipe) return atual ? <option value={atual.id}>{atual.nome}</option> : null;
  const foraDaLista = !!atual && !equipe.some((u) => u.id === atual.id);
  return (
    <>
      {foraDaLista && <option value={atual.id}>{atual.nome} (não trabalha mais nas rotinas)</option>}
      {equipe.map((u) => (
        <option key={u.id} value={u.id}>
          {u.nome}
        </option>
      ))}
    </>
  );
}
