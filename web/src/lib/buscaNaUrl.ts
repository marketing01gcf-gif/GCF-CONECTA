import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

const ESPERA_MS = 300;

/**
 * D302 — busca que filtra a cada tecla e também fica na URL (`?busca=`), para o link abrir a lista já filtrada.
 * O texto digitado muda na hora; a URL é gravada um instante depois. Com `ligada` falso (Fiscal), a busca fica só na tela.
 */
export function useBuscaNaUrl(ligada: boolean): [string, (valor: string) => void] {
  const [sp, setSp] = useSearchParams();
  const naUrl = ligada ? (sp.get('busca') ?? '') : '';
  const [busca, setBusca] = useState(naUrl);
  const gravada = useRef(naUrl);
  const gravar = useRef(setSp);
  gravar.current = setSp;
  const tela = useRef('');
  tela.current = useLocation().pathname;

  // A URL mudou por fora (voltar do navegador, menu, "Limpar filtros"): a caixa acompanha
  useEffect(() => {
    if (naUrl === gravada.current) return;
    gravada.current = naUrl;
    setBusca(naUrl);
  }, [naUrl]);

  useEffect(() => {
    if (!ligada || busca === gravada.current) return;
    const espera = setTimeout(() => {
      // A pessoa já abriu outra página, que ainda está carregando: gravar agora a traria de volta para a lista
      if (window.location.pathname !== tela.current) return;
      gravada.current = busca;
      gravar.current(
        (atual) => {
          const novo = new URLSearchParams(atual);
          if (busca) novo.set('busca', busca);
          else novo.delete('busca');
          return novo;
        },
        { replace: true },
      );
    }, ESPERA_MS);
    return () => clearTimeout(espera);
  }, [busca, ligada]);

  return [busca, setBusca];
}
