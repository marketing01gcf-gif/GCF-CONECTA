import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function TelaPublica({ titulo, subtitulo, children, rodape }: { titulo: string; subtitulo?: ReactNode; children: ReactNode; rodape?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-marca-50 to-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/logo.svg" alt="GCF" className="mb-3 h-14 w-14" />
          <p className="text-sm font-semibold tracking-wide text-marca-700 uppercase">Portal de Acompanhamento Fiscal</p>
          <p className="text-xs text-slate-500">Grupo Conceito Fiscal</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-xl font-bold text-slate-900">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm text-slate-500">{subtitulo}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {rodape && <div className="mt-4 text-center text-sm text-slate-600">{rodape}</div>}
        <p className="mt-6 text-center text-xs text-slate-400">
          <Link to="/termos" className="hover:underline">
            Termo de uso e política de privacidade
          </Link>
        </p>
      </div>
    </div>
  );
}
