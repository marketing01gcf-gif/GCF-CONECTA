/**
 * Rede de partículas do painel marinho das telas públicas (login, cadastro, senha e MFA; D333).
 * Só a lógica (pura, sem DOM): quantidade, movimento, reação ao mouse e ligações.
 * O desenho no canvas fica em components/FundoParticulas.tsx.
 */

export interface Particula {
  x: number;
  y: number;
  vx: number;
  vy: number;
  raio: number;
}

export interface Ponto {
  x: number;
  y: number;
}

export const REDE = {
  /** Uma partícula a cada N px² do painel, entre o mínimo e o máximo. */
  areaPorParticula: 14000,
  minimo: 18,
  maximo: 90,
  /** Velocidade em px por quadro (~60 quadros/s). */
  velocidadeMin: 0.08,
  velocidadeMax: 0.3,
  raioMin: 1.2,
  raioMax: 2.6,
  /** Distância máxima para ligar duas partículas por uma linha. */
  distanciaLigacao: 130,
  /** Distância em que o mouse liga linhas às partículas e as afasta de leve. */
  distanciaMouse: 170,
  forcaMouse: 0.6,
  /** Opacidades máximas. O tom é o token "particula" (#43627F), já próximo do marinho do painel. */
  opacidadePonto: 0.85,
  opacidadeLinha: 0.6,
  opacidadeLinhaMouse: 0.75,
} as const;

export function quantidadeDeParticulas(largura: number, altura: number) {
  const n = Math.round((Math.max(0, largura) * Math.max(0, altura)) / REDE.areaPorParticula);
  return Math.min(REDE.maximo, Math.max(REDE.minimo, n));
}

export function criarParticula(largura: number, altura: number, aleatorio: () => number = Math.random): Particula {
  const angulo = aleatorio() * Math.PI * 2;
  const velocidade = REDE.velocidadeMin + aleatorio() * (REDE.velocidadeMax - REDE.velocidadeMin);
  return {
    x: aleatorio() * largura,
    y: aleatorio() * altura,
    vx: Math.cos(angulo) * velocidade,
    vy: Math.sin(angulo) * velocidade,
    raio: REDE.raioMin + aleatorio() * (REDE.raioMax - REDE.raioMin),
  };
}

/** Ajusta a lista à quantidade da tela atual: mantém as existentes, cria ou descarta o excedente. */
export function ajustarParticulas(atuais: Particula[], largura: number, altura: number, aleatorio: () => number = Math.random): Particula[] {
  const alvo = quantidadeDeParticulas(largura, altura);
  const mantidas = atuais.slice(0, alvo).map((p) => ({ ...p, x: Math.min(p.x, largura), y: Math.min(p.y, altura) }));
  while (mantidas.length < alvo) mantidas.push(criarParticula(largura, altura, aleatorio));
  return mantidas;
}

/**
 * Avança um quadro: cada partícula anda na sua direção e quica nas bordas; perto do mouse
 * é empurrada de leve para longe (o deslocamento extra não altera a velocidade própria).
 * `passo` é a fração de quadro (1 = 1/60 s), limitada para não "saltar" depois de uma pausa.
 */
export function avancar(particulas: Particula[], largura: number, altura: number, mouse: Ponto | null, passo = 1) {
  const p0 = Math.min(Math.max(passo, 0), 3);
  for (const p of particulas) {
    p.x += p.vx * p0;
    p.y += p.vy * p0;
    if (mouse) {
      const dx = p.x - mouse.x;
      const dy = p.y - mouse.y;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < REDE.distanciaMouse) {
        const empurrao = (1 - d / REDE.distanciaMouse) * REDE.forcaMouse * p0;
        p.x += (dx / d) * empurrao;
        p.y += (dy / d) * empurrao;
      }
    }
    if (p.x < 0) { p.x = 0; p.vx = Math.abs(p.vx); }
    else if (p.x > largura) { p.x = largura; p.vx = -Math.abs(p.vx); }
    if (p.y < 0) { p.y = 0; p.vy = Math.abs(p.vy); }
    else if (p.y > altura) { p.y = altura; p.vy = -Math.abs(p.vy); }
  }
}

/** Opacidade de uma linha: some com a distância, até zero no limite. */
export function opacidadeLigacao(distancia: number, limite: number, maxima: number) {
  if (distancia >= limite) return 0;
  return maxima * (1 - distancia / limite);
}

/** Pares de partículas a ligar, com a opacidade de cada linha. */
export function ligacoes(particulas: Particula[], limite: number = REDE.distanciaLigacao, maxima: number = REDE.opacidadeLinha) {
  const pares: { a: number; b: number; opacidade: number }[] = [];
  const limite2 = limite * limite;
  for (let i = 0; i < particulas.length; i++) {
    for (let j = i + 1; j < particulas.length; j++) {
      const dx = particulas[i].x - particulas[j].x;
      const dy = particulas[i].y - particulas[j].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < limite2) pares.push({ a: i, b: j, opacidade: opacidadeLigacao(Math.sqrt(d2), limite, maxima) });
    }
  }
  return pares;
}

/** "#5cb6ff" → "92, 182, 255" (para montar rgba). */
export function hexParaRgb(hex: string, padrao = '92, 182, 255') {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return padrao;
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
