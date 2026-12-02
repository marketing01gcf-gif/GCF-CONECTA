import { Check, Circle } from 'lucide-react';

const REGRAS: { texto: string; ok: (s: string) => boolean }[] = [
  { texto: 'Pelo menos 10 caracteres', ok: (s) => s.length >= 10 },
  { texto: 'Uma letra minúscula', ok: (s) => /[a-z]/.test(s) },
  { texto: 'Uma letra maiúscula', ok: (s) => /[A-Z]/.test(s) },
  { texto: 'Um número', ok: (s) => /[0-9]/.test(s) },
];

export function IndicadorSenha({ senha }: { senha: string }) {
  return (
    <ul className="mt-2 grid grid-cols-2 gap-1 text-xs">
      {REGRAS.map((r) => {
        const ok = r.ok(senha);
        return (
          <li key={r.texto} className={ok ? 'flex items-center gap-1 text-sucesso' : 'flex items-center gap-1 text-texto-secundario'}>
            {ok ? <Check className="h-3 w-3" /> : <Circle className="h-3 w-3" />} {r.texto}
          </li>
        );
      })}
    </ul>
  );
}
