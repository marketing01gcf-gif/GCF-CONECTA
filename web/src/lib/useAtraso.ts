import { useEffect, useState } from 'react';

/** D313 — o valor só "assenta" depois de um instante sem mudar: quem digita rápido não dispara uma consulta por tecla. */
export function useAtraso<T>(valor: T, espera = 250): T {
  const [assentado, setAssentado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAssentado(valor), espera);
    return () => clearTimeout(t);
  }, [valor, espera]);
  return assentado;
}
