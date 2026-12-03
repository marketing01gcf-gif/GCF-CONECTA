import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerSeries, lerTokens, lerVeu, misturar, paresDoTema, paresTelaPublica, razaoContraste, verificarContraste, verificarTemaDoProjeto } from '../../scripts/contraste';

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

  it('mistura cores e lê o véu das telas públicas', () => {
    expect(misturar('#ffffff', '#000000', 1)).toBe('#ffffff');
    expect(misturar('#ffffff', '#000000', 0)).toBe('#000000');
    expect(misturar('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(lerVeu('export const VEU_TELA_PUBLICA = 0.85;')).toBe(0.85);
    expect(lerVeu('nada')).toBeNull();
  });

  it('telas públicas: textos fora do cartão passam AA mesmo com a rede opaca sob o véu', () => {
    const resultado = verificarTemaDoProjeto().filter((r) => r.uso.startsWith('tela pública'));
    expect(resultado.map((r) => r.frente)).toEqual(['destaque', 'texto-secundario', 'texto-terciario', 'selo-marca']);
    expect(resultado.every((r) => r.ok && r.minimo === (r.frente === 'selo-marca' ? 3 : 4.5))).toBe(true);
    // sem véu, o pior caso (destaque opaco) não daria leitura ao texto terciário: o véu é necessário
    const semVeu = verificarContraste({ fundo: '#0b1220', destaque: '#5cb6ff', 'texto-terciario': '#8798b3', 'texto-secundario': '#a9b7cd', 'selo-marca': '#f3f5f8' }, paresTelaPublica({ fundo: '#0b1220', destaque: '#5cb6ff' }, 0.05));
    expect(semVeu.find((r) => r.frente === 'texto-terciario')?.ok).toBe(false);
  });

  it('aponta par abaixo do mínimo e token inexistente', () => {
    const [r] = verificarContraste({ a: '#8a8a8a', b: '#ffffff' }, [{ frente: 'a', fundo: 'b', minimo: 4.5, uso: 'teste' }]);
    expect(r.ok).toBe(false);
    expect(() => verificarContraste({}, [{ frente: 'x', fundo: 'y', minimo: 3, uso: 'teste' }])).toThrow(/Token não encontrado/);
  });

  it('todos os pares do tema atendem AA (texto 4,5:1; bordas, foco, marcadores e séries 3:1)', () => {
    const resultado = verificarTemaDoProjeto();
    expect(resultado.length).toBe(paresDoTema(['#000000', '#000000', '#000000']).length + 4);
    expect(resultado.filter((r) => !r.ok)).toEqual([]);
    // o texto principal, secundário e terciário são lidos em todos os planos
    for (const frente of ['texto', 'texto-secundario', 'texto-terciario'])
      for (const fundo of ['fundo', 'superficie', 'superficie-elevada'])
        expect(resultado.find((r) => r.frente === frente && r.fundo === fundo)?.razao).toBeGreaterThanOrEqual(4.5);
  });

  it('theme-color do index.html acompanha o token fundo (8.2)', () => {
    const tokens = lerTokens(readFileSync(path.resolve(process.cwd(), 'web/src/index.css'), 'utf8'));
    const html = readFileSync(path.resolve(process.cwd(), 'web/index.html'), 'utf8');
    const cor = /<meta name="theme-color" content="(#[0-9a-fA-F]{6})"/.exec(html)?.[1]?.toLowerCase();
    expect(cor).toBe(tokens.fundo);
    expect(cor).toBe('#0b1220');
  });
});
