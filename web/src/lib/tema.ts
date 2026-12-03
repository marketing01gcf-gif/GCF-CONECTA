import type { CSSProperties } from 'react';

/**
 * Cores do tema que precisam de valor literal (gráficos SVG do Recharts e marcadores do calendário).
 * Espelham os tokens de web/src/index.css; se mudar um lá, mude aqui e rode `npm run contraste`.
 *
 * Séries: slots 1–3 da paleta categórica validada (azul, laranja, verde-água), nos degraus para
 * fundo escuro. Validadas na superfície dos cartões (#111b2e) com todos os pares (daltonismo e
 * visão normal) e contraste >= 3:1 contra o fundo, a superfície e a superfície elevada (DECISOES D135).
 */
export const SERIE = ['#338ced', '#e76624', '#00a888'] as const;

export const CORES_GRAFICO = {
  superficie: '#111b2e',
  superficieElevada: '#1a2740',
  grade: '#26354f', // = borda (linha fina, recessiva)
  eixo: '#5d73a0', // = borda-forte
  tinta: '#f1f5fb', // = texto
  tintaSecundaria: '#a9b7cd', // = texto-secundario
} as const;

/**
 * Véu das telas públicas: na área do conteúdo (logo, cartão e textos de fora), o canvas do fundo apaga
 * as partículas com esta opacidade, esmaecendo na margem de 80 px em volta (components/FundoParticulas).
 * `npm run contraste` confere os textos fora do cartão contra o pior caso — a cor "destaque" opaca
 * embaixo do véu — com 5 pontos de margem de segurança.
 */
export const VEU_TELA_PUBLICA = 0.9;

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
