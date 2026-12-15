import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, Search, Users2 } from 'lucide-react';
import { siglaGrupo } from '@shared/grupo';
import { api, qs } from '../lib/api';
import { formatarCnpj } from '../lib/formato';
import { useAtraso } from '../lib/useAtraso';
import { cx } from './ui';

const MINIMO = 2;
export const semAcento = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Trecho que casou com a busca, em negrito (sem depender de cor). */
export function Trecho({ texto, busca }: { texto: string; busca: string }) {
  // Letra por letra, para os acentos não deslocarem a posição
  const base = [...texto].map((c) => semAcento(c) || c).join('');
  const i = base.length === texto.length ? base.indexOf(semAcento(busca.trim())) : -1;
  if (i < 0 || !busca.trim()) return <>{texto}</>;
  const f = i + semAcento(busca.trim()).length;
  return (
    <>
      {texto.slice(0, i)}
      <mark className="bg-transparent font-bold text-inherit">{texto.slice(i, f)}</mark>
      {texto.slice(f)}
    </>
  );
}

export interface Sugestao {
  id: string;
  secao: string;
  icone: ReactNode;
  titulo: ReactNode;
  detalhe?: ReactNode;
  escolher: () => void;
}

/**
 * D313 — caixa de busca com sugestões (padrão "combobox" acessível). Setas percorrem, Enter escolhe, Esc fecha; sem
 * nada escolhido, Enter só confirma o texto digitado. As sugestões abrem quando a pessoa digita, nunca sozinhas.
 */
export function CampoBusca({
  valor,
  aoMudar,
  aoConfirmar,
  aoDigitar,
  sugestoes,
  pesquisando,
  rotulo,
  placeholder,
  className,
}: {
  valor: string;
  aoMudar: (valor: string) => void;
  aoConfirmar?: (valor: string) => void;
  /** Avisa que a lista está aberta (para só então consultar as sugestões) */
  aoDigitar?: (aberta: boolean) => void;
  sugestoes: Sugestao[];
  pesquisando?: boolean;
  rotulo: string;
  placeholder: string;
  className?: string;
}) {
  const [aberta, setAberta] = useState(false);
  const [atual, setAtual] = useState(-1);
  const id = useId();
  const lista = useRef<HTMLDivElement>(null);
  const texto = valor.trim();
  const mostrar = aberta && texto.length >= MINIMO && (sugestoes.length > 0 || !pesquisando);
  const mudarAberta = (v: boolean) => {
    setAberta(v);
    setAtual(-1);
    aoDigitar?.(v);
  };
  // A lista mudou enquanto a pessoa digitava: a escolha antiga não vale mais
  const chaves = sugestoes.map((s) => s.id).join('|');
  useEffect(() => setAtual(-1), [chaves]);
  useEffect(() => {
    if (atual >= 0) lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [atual]);

  const escolher = (s: Sugestao) => {
    mudarAberta(false);
    s.escolher();
  };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (texto.length < MINIMO) return;
      e.preventDefault();
      if (!aberta) return mudarAberta(true);
      if (!sugestoes.length) return;
      const passo = e.key === 'ArrowDown' ? 1 : -1;
      setAtual((i) => (i < 0 ? (passo > 0 ? 0 : sugestoes.length - 1) : (i + passo + sugestoes.length) % sugestoes.length));
    } else if (e.key === 'Enter') {
      if (mostrar && atual >= 0 && sugestoes[atual]) {
        e.preventDefault();
        escolher(sugestoes[atual]);
      } else {
        mudarAberta(false);
        aoConfirmar?.(valor);
      }
    } else if (e.key === 'Escape' && aberta) {
      e.preventDefault();
      e.stopPropagation();
      mudarAberta(false);
    }
  };

  const secoes = [...new Set(sugestoes.map((s) => s.secao))];
  return (
    <div
      className={cx('relative', className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && aberta) mudarAberta(false);
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-texto-terciario" aria-hidden />
      <input
        className="campo-input pl-9"
        role="combobox"
        aria-label={rotulo}
        aria-expanded={mostrar}
        aria-controls={mostrar ? `${id}-lista` : undefined}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && atual >= 0 ? `${id}-${atual}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={valor}
        onChange={(e) => {
          aoMudar(e.target.value);
          mudarAberta(true);
        }}
        onKeyDown={tecla}
      />
      <span className="sr-only" role="status">
        {mostrar ? (sugestoes.length ? `${sugestoes.length} sugestão(ões). Use as setas para escolher.` : 'Nenhuma sugestão.') : ''}
      </span>
      {mostrar && (
        <div
          ref={lista}
          id={`${id}-lista`}
          role="listbox"
          aria-label="Sugestões"
          // O clique não pode tirar o foco da caixa antes da escolha
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto overscroll-contain rounded-lg border border-borda-forte bg-superficie py-1 text-left shadow-lg sm:min-w-80"
          data-testid="sugestoes-busca"
        >
          {sugestoes.length === 0 && <p className="px-3 py-2 text-sm text-texto-secundario">Nenhuma sugestão para “{texto}”.</p>}
          {secoes.map((secao) => (
            <div key={secao} role="group" aria-label={secao}>
              <p className="rotulo px-3 pt-1.5 pb-1" aria-hidden>
                {secao}
              </p>
              {sugestoes.map((s, i) =>
                s.secao !== secao ? null : (
                  <div
                    key={s.id}
                    id={`${id}-${i}`}
                    role="option"
                    aria-selected={i === atual}
                    onClick={() => escolher(s)}
                    onMouseMove={() => atual !== i && setAtual(i)}
                    className={cx('flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5', i === atual && 'bg-destaque-suave')}
                    data-testid="sugestao"
                  >
                    <span className="shrink-0 text-texto-secundario" aria-hidden>
                      {s.icone}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm break-words text-texto">{s.titulo}</span>
                      {s.detalhe && <span className="block text-xs break-words text-texto-secundario">{s.detalhe}</span>}
                    </span>
                  </div>
                ),
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface RespostaSugestoes {
  empresas: { id: string; numero: string | null; razaoSocial: string; nomeFantasia: string | null; cnpj: string; ativa: boolean; grupo: { id: string; numero: number | null; nome: string } | null }[];
  grupos: { id: string; numero: number | null; nome: string; empresas: number }[];
}

/**
 * Busca de empresas da equipe: sugere empresas (nome, CNPJ ou número) e grupos ("G54"). O servidor só devolve o que a
 * pessoa pode ver (o Fiscal, a carteira dele). Escolher uma empresa preenche o nome; um grupo, "G54" — ou, se a tela
 * tiver filtro de grupo, o próprio filtro (`aoEscolherGrupo`).
 */
export function BuscaEmpresas({
  valor,
  aoMudar,
  aoConfirmar,
  aoEscolherGrupo,
  placeholder = 'Número, razão social ou CNPJ',
  rotulo = 'Buscar empresa',
  className,
}: {
  valor: string;
  aoMudar: (valor: string) => void;
  aoConfirmar?: (valor: string) => void;
  aoEscolherGrupo?: (grupoId: string) => void;
  placeholder?: string;
  rotulo?: string;
  className?: string;
}) {
  const [consultar, setConsultar] = useState(false);
  const termo = useAtraso(valor.trim());
  const { data, isFetching } = useQuery({
    queryKey: ['interno', 'empresas', 'sugestoes', termo],
    queryFn: () => api.get<RespostaSugestoes>(`/interno/empresas/sugestoes${qs({ busca: termo })}`),
    enabled: consultar && termo.length >= MINIMO,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  const preencher = (texto: string) => {
    aoMudar(texto);
    aoConfirmar?.(texto);
  };
  const atrasado = termo !== valor.trim();
  const empresas = data?.empresas ?? [];
  const sugestoes: Sugestao[] = [
    ...(data?.grupos ?? []).map((g) => ({
      id: `g-${g.id}`,
      secao: 'Grupos',
      icone: <Users2 className="h-4 w-4" />,
      titulo: g.numero ? (
        <>
          <strong>{siglaGrupo(g)}</strong> · <Trecho texto={g.nome} busca={valor} />
        </>
      ) : (
        <Trecho texto={g.nome} busca={valor} />
      ),
      detalhe: `${g.empresas} ${g.empresas === 1 ? 'empresa' : 'empresas'}`,
      escolher: () => (aoEscolherGrupo ? aoEscolherGrupo(g.id) : preencher(siglaGrupo(g))),
    })),
    ...empresas.map((e) => ({
      id: `e-${e.id}`,
      secao: 'Empresas',
      icone: <Building2 className="h-4 w-4" />,
      titulo: <Trecho texto={e.razaoSocial} busca={valor} />,
      detalhe: [e.numero && `Nº ${e.numero}`, formatarCnpj(e.cnpj), e.grupo && siglaGrupo(e.grupo), !e.ativa && 'Inativa'].filter(Boolean).join(' · '),
      // Duas empresas com o mesmo começo de nome (matriz e filial): o CNPJ não deixa dúvida
      escolher: () => preencher(empresas.some((o) => o.id !== e.id && semAcento(o.razaoSocial).includes(semAcento(e.razaoSocial))) ? formatarCnpj(e.cnpj) : e.razaoSocial),
    })),
  ];
  // Grupos primeiro quando a pessoa digitou "G54"; senão, as empresas
  if (!/^\s*g[\s.-]*\d/i.test(valor)) sugestoes.sort((a, b) => Number(a.secao === 'Grupos') - Number(b.secao === 'Grupos'));
  return <CampoBusca valor={valor} aoMudar={aoMudar} aoConfirmar={aoConfirmar} aoDigitar={setConsultar} sugestoes={termo.length >= MINIMO ? sugestoes : []} pesquisando={isFetching || atrasado || !data} rotulo={rotulo} placeholder={placeholder} className={className} />;
}
