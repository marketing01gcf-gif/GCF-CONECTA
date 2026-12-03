import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FundoParticulas } from '../../components/FundoParticulas';
import { LogoGCF } from '../../components/LogoGCF';
import { NOME_SISTEMA } from '@shared/dominio';

/**
 * Moldura das telas públicas (login, cadastro, recuperar/definir senha e MFA): fundo azul-marinho
 * com a rede de partículas. A área do conteúdo (logo, cartão e textos de fora) é protegida: o próprio
 * canvas apaga as partículas ali (véu), para manter a leitura dos textos fora do cartão (o cartão é opaco).
 */
/** `marca`: linha da marca acima do cartão (padrão: o nome do sistema; no login da equipe, "GCF Conecta — Equipe GCF"). */
export function TelaPublica({ titulo, subtitulo, children, rodape, marca = NOME_SISTEMA }: { titulo: string; subtitulo?: ReactNode; children: ReactNode; rodape?: ReactNode; marca?: string }) {
  const conteudo = useRef<HTMLDivElement>(null);
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-x-hidden bg-fundo px-4 py-10">
      <FundoParticulas protegido={conteudo} />
      <div ref={conteudo} className="relative w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoGCF tamanho="grande" className="mb-3" />
          <p className="text-base font-bold tracking-wide text-destaque uppercase" data-testid="marca-tela-publica">{marca}</p>
          <p className="text-xs text-texto-secundario">Acompanhamento fiscal · Grupo Conceito Fiscal</p>
        </div>
        <div className="rounded-2xl border border-borda bg-superficie p-6 shadow-lg shadow-black/30 sm:p-8">
          <h1 className="text-xl font-bold text-texto">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm text-texto-secundario">{subtitulo}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {rodape && <div className="mt-4 text-center text-sm text-texto-secundario">{rodape}</div>}
        <p className="mt-6 text-center text-xs text-texto-terciario">
          <Link to="/termos" className="hover:underline">
            Termo de uso e política de privacidade
          </Link>
        </p>
      </div>
    </div>
  );
}
