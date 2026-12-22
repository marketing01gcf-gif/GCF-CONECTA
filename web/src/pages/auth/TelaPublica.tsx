import { useRef, type ReactNode } from 'react';
import { CircleCheck, FileText, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FundoParticulas } from '../../components/FundoParticulas';
import { MarcaGCF } from '../../components/LogoGCF';
import { SeletorTema } from '../../components/seletorTema';
import { NOME_SISTEMA } from '@shared/dominio';

/**
 * Moldura das telas públicas (login do cliente e da equipe, cadastro, confirmar e-mail, recuperar/definir/trocar senha
 * e MFA) — D333, refeita na D523 com o desenho do sistema de ponto.
 * - Computador (1024 px ou mais): duas colunas. À esquerda, a logo e o formulário, direto no fundo branco; à direita, o
 *   painel em tinta, de cantos redondos, com uma frase, a rede de partículas e uma amostra das rotinas (dados inventados).
 * - Celular e tablet: só o formulário, com a logo no alto.
 *
 * `marca`: nome do sistema; no login da equipe, "GCF Conecta — Equipe GCF" (o que vem depois do travessão fica menor).
 */
export function TelaPublica({ titulo, subtitulo, children, rodape, marca = NOME_SISTEMA }: { titulo: string; subtitulo?: ReactNode; children: ReactNode; rodape?: ReactNode; marca?: string }) {
  const conteudo = useRef<HTMLDivElement>(null);
  const equipe = marca.includes('Equipe');
  return (
    <div className="tela-publica flex min-h-dvh bg-superficie">
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col px-5 pt-5 pb-6 sm:px-8 lg:px-12 lg:pt-7">
        <header className="flex items-center justify-between gap-3">
          <MarcaGCF className="h-8 sm:h-10" />
          <div className="flex items-center gap-2">
            <span className="hidden h-8 items-center gap-1.5 rounded-full border border-borda bg-subnivel px-3 text-xs font-medium text-texto-secundario sm:inline-flex">
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden />
              {equipe ? 'Acesso restrito à equipe' : 'Área do cliente'}
            </span>
            <SeletorTema />
          </div>
        </header>
        <main className="m-auto w-full max-w-[25rem] py-8 lg:py-10">
          <p className="sobretitulo mb-3" data-testid="marca-tela-publica">
            {marca}
          </p>
          <h1 className="titulo-entrada">{titulo}</h1>
          {subtitulo && <div className="mt-3 text-[0.9375rem] leading-6 text-texto-secundario">{subtitulo}</div>}
          <div className="mt-7">{children}</div>
          {rodape && <div className="mt-6 border-t border-borda pt-5 text-sm text-texto-secundario">{rodape}</div>}
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-texto-secundario">
          <span>Grupo Conceito Fiscal</span>
          <Link to="/termos" className="hover:underline">
            Termo de uso e política de privacidade
          </Link>
        </footer>
      </div>
      <aside className="painel-marca relative m-3 ml-0 hidden w-[52%] shrink-0 flex-col justify-between overflow-hidden rounded-4xl p-10 text-sobre-menu-ativo lg:sticky lg:top-3 lg:flex lg:h-[calc(100dvh-1.5rem)] xl:p-12" aria-label="Sobre o sistema">
        <FundoParticulas protegido={conteudo} />
        <div ref={conteudo} className="relative max-w-lg">
          <p className="sobretitulo mb-3 text-sobre-menu">Acompanhamento fiscal</p>
          <p className="font-display text-3xl leading-[1.12] font-medium tracking-[-0.02em] xl:text-4xl">
            As rotinas fiscais da empresa em um só lugar. <span className="block text-sobre-menu">Documentos, guias e prazos, mês a mês.</span>
          </p>
        </div>
        <AmostraDeRotinas />
        <p className="relative text-xs text-sobre-menu">Cada empresa vê só o que é dela.</p>
      </aside>
    </div>
  );
}

/** Enfeite do painel: uma apuração de exemplo, com nomes e valores inventados. */
function AmostraDeRotinas() {
  const linhas = [
    ['Notas do mês', 'Recebidas'],
    ['Apuração', 'Concluída'],
    ['Guia DAS', 'Disponível'],
  ];
  return (
    <div className="relative grid grid-cols-[1.35fr_1fr] items-center gap-4" aria-hidden>
      <div className="cartao-tinta">
        <p className="flex items-center gap-2 text-sm font-medium">
          <FileText className="h-4 w-4 text-menu-marca" /> Simples Nacional
        </p>
        <p className="mt-0.5 text-xs text-sobre-menu">Empresa de exemplo</p>
        {linhas.map(([nome, estado]) => (
          <p key={nome} className="mt-1.5 flex items-center justify-between gap-2 rounded-[10px] bg-menu-ativo px-2.5 py-1.5 text-xs text-sobre-menu">
            {nome} <span className="font-medium text-sobre-menu-ativo">{estado}</span>
          </p>
        ))}
      </div>
      <div className="flex flex-col gap-3.5">
        <div className="cartao-tinta">
          <p className="text-xs text-sobre-menu">Rotinas em dia</p>
          <p className="numero-grande mt-1">12 de 12</p>
        </div>
        <div className="cartao-tinta flex items-center gap-2 text-xs text-sobre-menu">
          <CircleCheck className="h-4 w-4 shrink-0 text-sucesso-faixa" /> Pagamento conferido
        </div>
      </div>
    </div>
  );
}
