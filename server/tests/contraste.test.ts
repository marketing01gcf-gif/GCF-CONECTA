import { describe, expect, it } from 'vitest';
import { lerSeries, lerTokens, paresDoTema, razaoContraste, verificarContraste, verificarTemaDoProjeto } from '../../scripts/contraste';

describe('Tema escuro — contraste (Bloco 8.1)', () => {
  it('calcula a razão de contraste WCAG', () => {
    expect(razaoContraste('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(razaoContraste('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(razaoContraste('#777777', '#777777')).toBe(1);
    expect(razaoContraste('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5); // cinza AA clássico
  });

  it('lê os tokens do @theme e as séries do tema', () => {
    expect(lerTokens('@theme {\n  --color-fundo: #0B1220;\n  --font-sans: x;\n}')).toEqual({ fundo: '#0b1220' });
    expect(lerSeries("export const SERIE = ['#338ced', '#E76624'] as const;")).toEqual(['#338ced', '#e76624']);
  });

  it('aponta par abaixo do mínimo e token inexistente', () => {
    const [r] = verificarContraste({ a: '#8a8a8a', b: '#ffffff' }, [{ frente: 'a', fundo: 'b', minimo: 4.5, uso: 'teste' }]);
    expect(r.ok).toBe(false);
    expect(() => verificarContraste({}, [{ frente: 'x', fundo: 'y', minimo: 3, uso: 'teste' }])).toThrow(/Token não encontrado/);
  });

  it('todos os pares do tema atendem AA (texto 4,5:1; bordas, foco, marcadores e séries 3:1)', () => {
    const resultado = verificarTemaDoProjeto();
    expect(resultado.length).toBe(paresDoTema(['#000000', '#000000', '#000000']).length);
    expect(resultado.filter((r) => !r.ok)).toEqual([]);
    // o texto principal, secundário e terciário são lidos em todos os planos
    for (const frente of ['texto', 'texto-secundario', 'texto-terciario'])
      for (const fundo of ['fundo', 'superficie', 'superficie-elevada'])
        expect(resultado.find((r) => r.frente === frente && r.fundo === fundo)?.razao).toBeGreaterThanOrEqual(4.5);
  });
});
