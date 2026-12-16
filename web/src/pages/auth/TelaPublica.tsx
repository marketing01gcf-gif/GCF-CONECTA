import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FundoParticulas } from '../../components/FundoParticulas';
import { LogoGCF } from '../../components/LogoGCF';
import { NOME_SISTEMA } from '@shared/dominio';

/**
 * Moldura das telas públicas (login do cliente e da equipe, cadastro, confirmar e-mail, recuperar/definir/trocar senha
 * e MFA) — D333.
 * - Computador (1024 px ou mais): duas colunas. À esquerda, o painel marinho com a logo, o nome do sistema, uma frase e
 *   a rede de partículas; à direita, o formulário num cartão sobre o fundo da página.
 * - Celular e tablet: o painel vira uma faixa marinho no topo, com a logo e o nome, e a tela fica só com o formulário.
 *
 * `marca`: nome do sistema; no login da equipe, "GCF Conecta — Equipe GCF" (o que vem depois do travessão fica menor).
 */
export function TelaPublica({ titulo, subtitulo, children, rodape, marca = NOME_SISTEMA }: { titulo: string; subtitulo?: ReactNode; children: ReactNode; rodape?: ReactNode; marca?: string }) {
  const conteudo = useRef<HTMLDivElement>(null);
  const [nome, complemento] = marca.split(' — ');
  return (
    <div className="tela-publica flex min-h-dvh flex-col bg-fundo lg:grid lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]">
      <header className="painel-marca relative overflow-hidden bg-menu text-sobre-menu-ativo lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-menu-borda">
        <FundoParticulas protegido={conteudo} />
        <div className="relative flex justify-center px-4 py-5 lg:h-full lg:items-center lg:justify-start lg:px-12 xl:px-16">
          <div ref={conteudo} className="flex min-w-0 items-center gap-4 lg:max-w-md lg:flex-col lg:items-start lg:gap-0">
            <LogoGCF tamanho="publica" />
            <p className="min-w-0 text-xl leading-tight font-bold tracking-[-0.01em] lg:mt-8 lg:text-5xl" data-testid="marca-tela-publica">
              {nome}
              {complemento && (
                <>
                  <span className="sr-only"> — </span>
                  <span className="block text-sm font-semibold tracking-normal text-sobre-menu lg:mt-2 lg:text-xl">{complemento}</span>
                </>
              )}
            </p>
            <p className="hidden text-lg leading-7 text-sobre-menu lg:mt-4 lg:block">Acompanhamento fiscal do Grupo Conceito Fiscal</p>
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center px-4 py-6 sm:py-10 lg:justify-center">
        <div className="w-full max-w-md">
          <div className="rounded-2xl border border-borda bg-superficie p-5 shadow-lg sm:p-7">
            <h1 className="titulo-pagina">{titulo}</h1>
            {subtitulo && <p className="mt-1 text-sm text-texto-secundario">{subtitulo}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {rodape && <div className="mt-4 text-center text-sm text-texto-secundario">{rodape}</div>}
          <p className="mt-6 text-center text-xs text-texto-secundario">
            <Link to="/termos" className="hover:underline">
              Termo de uso e política de privacidade
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
