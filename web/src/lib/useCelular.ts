import { useEffect, useState } from 'react';

/** Celular: a mesma largura em que a barra de baixo aparece e o menu vira folha (até 767 px, D250). */
const CONSULTA = '(max-width: 767.98px)';

/** `true` enquanto a tela tem largura de celular; acompanha a rotação e o redimensionamento. */
export function useCelular() {
  const [celular, setCelular] = useState(() => window.matchMedia(CONSULTA).matches);
  useEffect(() => {
    const mq = window.matchMedia(CONSULTA);
    const f = () => setCelular(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return celular;
}
