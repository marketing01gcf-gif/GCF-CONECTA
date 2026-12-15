import type { CSSProperties } from 'react';

/**
 * Cores do tema usadas fora das classes (gráficos SVG do Recharts e marcadores do calendário). São referências às
 * variáveis de web/src/index.css, então seguem o tema claro ou escuro sozinhas (ajustes do supervisor, item 9);
 * os valores ficam só no CSS e `npm run contraste` confere os dois temas.
 *
 * Séries: slots 1–3 (azul escuro, dourado e azul-claro), no degrau de cada tema, tirados da paleta azul (D326).
 * Conferidas em todos os pares (daltonismo e visão normal) e com contraste >= 3:1 contra o fundo, a superfície e a
 * superfície elevada do tema. A cor nunca vai sozinha: há sempre rótulo, valor escrito ou tabela ao lado.
 */
export const SERIE = ['var(--color-serie-1)', 'var(--color-serie-2)', 'var(--color-serie-3)'] as const;

export const CORES_GRAFICO = {
  superficie: 'var(--color-superficie)',
  superficieElevada: 'var(--color-superficie-elevada)',
  grade: 'var(--color-borda)', // linha fina, recessiva
  eixo: 'var(--color-borda-forte)',
  tinta: 'var(--color-texto)',
  tintaSecundaria: 'var(--color-texto-secundario)',
} as const;

/**
 * Véu das telas públicas: na área do conteúdo (logo, cartão e textos de fora), o canvas do fundo apaga
 * as partículas com esta opacidade, esmaecendo na margem de 80 px em volta (components/FundoParticulas).
 * `npm run contraste` confere os textos fora do cartão contra o pior caso — a cor "particula" opaca
 * embaixo do véu — com 5 pontos de margem de segurança.
 */
export const VEU_TELA_PUBLICA = 0.95;

/** Estilo das dicas (tooltip) e da legenda: o texto usa as tintas do tema, nunca a cor da série. */
export const DICA_GRAFICO: { contentStyle: CSSProperties; labelStyle: CSSProperties; itemStyle: CSSProperties } = {
  contentStyle: {
    background: CORES_GRAFICO.superficieElevada,
    border: `1px solid ${CORES_GRAFICO.eixo}`,
    borderRadius: 8,
    color: CORES_GRAFICO.tinta,
    fontSize: 12,
  },
  labelStyle: { color: CORES_GRAFICO.tinta, fontWeight: 600 },
  itemStyle: { color: CORES_GRAFICO.tinta },
};
