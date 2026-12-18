import { describe, expect, it } from 'vitest';
import { REDE, ajustarParticulas, avancar, criarParticula, hexParaRgb, ligacoes, opacidadeLigacao, quantidadeDeParticulas, type Particula } from '../../web/src/lib/redeParticulas';

/** Gerador determinístico para os testes. */
function sequencia(valores: number[]) {
  let i = 0;
  return () => valores[i++ % valores.length];
}

const particula = (x: number, y: number, vx = 0, vy = 0): Particula => ({ x, y, vx, vy, raio: 1.5 });

describe('Fundo das telas públicas — rede de partículas (lógica)', () => {
  it('quantidade proporcional à área da janela, com mínimo e máximo', () => {
    expect(quantidadeDeParticulas(1366, 900)).toBe(Math.round((1366 * 900) / REDE.areaPorParticula));
    expect(quantidadeDeParticulas(320, 480)).toBe(REDE.minimo);
    expect(quantidadeDeParticulas(3840, 2160)).toBe(REDE.maximo);
    expect(quantidadeDeParticulas(0, 0)).toBe(REDE.minimo);
  });

  it('cria partículas dentro da tela, com velocidade e raio nos limites', () => {
    const p = criarParticula(1000, 500, sequencia([0.5, 1, 0.25, 0.75, 0]));
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(1000);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(500);
    expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(REDE.velocidadeMax, 5);
    expect(p.raio).toBeGreaterThanOrEqual(REDE.raioMin);
    expect(p.raio).toBeLessThanOrEqual(REDE.raioMax);
  });

  it('ao redimensionar, mantém as partículas existentes, completa ou descarta e traz para dentro da tela', () => {
    const atuais = ajustarParticulas([], 1366, 900, sequencia([0.9, 0.1, 0.5]));
    expect(atuais).toHaveLength(quantidadeDeParticulas(1366, 900));
    const menor = ajustarParticulas(atuais, 400, 300);
    expect(menor).toHaveLength(quantidadeDeParticulas(400, 300));
    expect(menor.every((p) => p.x <= 400 && p.y <= 300)).toBe(true);
    const maior = ajustarParticulas(menor, 1920, 1080);
    expect(maior).toHaveLength(quantidadeDeParticulas(1920, 1080));
    expect(maior[0].vx).toBe(menor[0].vx); // as que já existiam continuam as mesmas
  });

  it('anda na sua direção e quica nas bordas', () => {
    const p = particula(5, 50, -0.3, 0);
    avancar([p], 100, 100, null, 1);
    expect(p.x).toBeCloseTo(4.7, 5);
    const borda = particula(0.1, 99.9, -0.3, 0.3);
    avancar([borda], 100, 100, null, 1);
    expect(borda.x).toBe(0);
    expect(borda.vx).toBeGreaterThan(0);
    expect(borda.y).toBe(100);
    expect(borda.vy).toBeLessThan(0);
  });

  it('o mouse afasta de leve as partículas próximas e não mexe nas distantes', () => {
    const perto = particula(110, 100);
    const longe = particula(500, 500);
    avancar([perto, longe], 1000, 1000, { x: 100, y: 100 }, 1);
    expect(perto.x).toBeGreaterThan(110); // empurrada para longe do mouse
    expect(perto.x - 110).toBeLessThanOrEqual(REDE.forcaMouse);
    expect(perto.y).toBeCloseTo(100, 5);
    expect(longe.x).toBe(500);
    expect(perto.vx).toBe(0); // a velocidade própria não muda
  });

  it('limita o passo depois de uma pausa (sem saltos ao voltar para a aba)', () => {
    const p = particula(50, 50, 0.3, 0);
    avancar([p], 1000, 1000, null, 600); // 10 s parado
    expect(p.x).toBeCloseTo(50 + 0.3 * 3, 5);
  });

  it('liga só partículas próximas, com linha mais fraca quanto mais longe', () => {
    const ps = [particula(0, 0), particula(30, 0), particula(120, 0), particula(400, 0)];
    const pares = ligacoes(ps);
    expect(pares.map((p) => `${p.a}-${p.b}`)).toEqual(['0-1', '0-2', '1-2']);
    const forca = Object.fromEntries(pares.map((p) => [`${p.a}-${p.b}`, p.opacidade]));
    expect(forca['0-1']).toBeGreaterThan(forca['1-2']);
    expect(forca['1-2']).toBeGreaterThan(forca['0-2']);
    expect(Math.max(...pares.map((p) => p.opacidade))).toBeLessThanOrEqual(REDE.opacidadeLinha);
    expect(opacidadeLigacao(0, 100, 0.3)).toBe(0.3);
    expect(opacidadeLigacao(100, 100, 0.3)).toBe(0);
  });

  it('as opacidades são discretas (nenhum elemento opaco)', () => {
    for (const v of [REDE.opacidadePonto, REDE.opacidadeLinha, REDE.opacidadeLinhaMouse]) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(0.9);
    }
  });

  it('converte a cor do token para rgb, com padrão quando não consegue ler', () => {
    expect(hexParaRgb(' #5cb6ff')).toBe('92, 182, 255');
    expect(hexParaRgb('')).toBe('92, 182, 255');
    expect(hexParaRgb('#000000')).toBe('0, 0, 0');
  });
});
