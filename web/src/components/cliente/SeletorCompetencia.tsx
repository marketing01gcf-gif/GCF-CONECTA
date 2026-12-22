/** Opção "Todas" do seletor de competência, só em "Meus envios" (?competencia=todas). */
export const TODAS_COMPETENCIAS = 'todas';

/** `comTodas`: só em "Meus envios" (D344), com a opção "Todas" no começo da lista. */
export function SeletorCompetencia({ competencias, valor, aoMudar, comTodas = false }: { competencias: { chave: string; rotulo: string }[]; valor: string; aoMudar: (c: string) => void; comTodas?: boolean }) {
  if (competencias.length === 0) return null;
  return (
    <select className="campo-input w-32" aria-label="Competência" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      {comTodas && <option value={TODAS_COMPETENCIAS}>Todas</option>}
      {competencias.map((c) => (
        <option key={c.chave} value={c.chave}>
          {c.rotulo}
        </option>
      ))}
    </select>
  );
}
