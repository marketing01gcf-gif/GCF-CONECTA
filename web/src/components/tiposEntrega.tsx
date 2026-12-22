import { useQuery } from '@tanstack/react-query';
import { ehTipoGeral, type TipoDocumentoEntrega } from '@shared/tiposEntrega';
import { api } from '../lib/api';

/** Cadastro "Tipos de entrega" (D506), na ordem em que aparece ao publicar. */
export const useTiposEntrega = () =>
  useQuery({ queryKey: ['interno', 'tipos-entrega'], queryFn: () => api.get<TipoDocumentoEntrega[]>('/interno/tipos-entrega'), staleTime: 60_000 });

const opcoes = (tipos: TipoDocumentoEntrega[]) =>
  tipos.map((t) => (
    <option key={t.id} value={t.id}>
      {t.nome}
    </option>
  ));

/** As opções do campo "Tipo": as da tributação e, no fim, em "Outros", as que servem a todas (ex.: a guia de ISS). */
export function OpcoesTipoEntrega({ tipos, grupo }: { tipos: TipoDocumentoEntrega[]; grupo: string }) {
  const proprios = tipos.filter((t) => !ehTipoGeral(t));
  const gerais = tipos.filter(ehTipoGeral);
  if (!proprios.length || !gerais.length) return <>{opcoes(tipos)}</>;
  return (
    <>
      <optgroup label={grupo}>{opcoes(proprios)}</optgroup>
      <optgroup label="Outros">{opcoes(gerais)}</optgroup>
    </>
  );
}
