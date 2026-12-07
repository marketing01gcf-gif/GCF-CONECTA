import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerTemas, lerTokens, lerVeu, misturar, nomesSeries, paresDoTema, paresTelaPublica, razaoContraste, verificarContraste, verificarTemaDoProjeto } from '../../scripts/contraste';

describe('Temas escuro e claro — contraste (Bloco 8.1; ajustes do supervisor, item 9)', () => {
  it('calcula a razão de contraste WCAG', () => {
    expect(razaoContraste('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(razaoContraste('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(razaoContraste('#777777', '#777777')).toBe(1);
    expect(razaoContraste('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5); // cinza AA clássico
  });

  it('lê os tokens dos dois temas (o claro sobrepõe o escuro) e as séries', () => {
    expect(lerTokens('@theme {\n  --color-fundo: #0B1220;\n  --font-sans: x;\n}')).toEqual({ fundo: '#0b1220' });
    const css =
      "@theme {\n  --color-fundo: #0b1220;\n  --color-texto: #f1f5fb;\n}\n:root {\n  --color-serie-2: #e76624;\n  --color-serie-1: #338ced;\n}\n" +
      "html[data-tema='claro'] {\n  color-scheme: light;\n  --color-fundo: #F3F6FA;\n  --color-serie-1: #1f6fd0;\n}\nhtml[data-tema='claro'] .selo-logo {\n  --tw-ring-color: var(--color-borda-forte);\n}";
    const { escuro, claro } = lerTemas(css);
    expect(escuro).toEqual({ fundo: '#0b1220', texto: '#f1f5fb', 'serie-2': '#e76624', 'serie-1': '#338ced' });
    expect(claro).toEqual({ fundo: '#f3f6fa', texto: '#f1f5fb', 'serie-2': '#e76624', 'serie-1': '#1f6fd0' });
    expect(nomesSeries(claro)).toEqual(['serie-1', 'serie-2']);
  });

  it('mistura cores e lê o véu das telas públicas', () => {
    expect(misturar('#ffffff', '#000000', 1)).toBe('#ffffff');
    expect(misturar('#ffffff', '#000000', 0)).toBe('#000000');
    expect(misturar('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(lerVeu('export const VEU_TELA_PUBLICA = 0.85;')).toBe(0.85);
    expect(lerVeu('nada')).toBeNull();
  });

  it('telas públicas: textos fora do cartão passam AA mesmo com a rede opaca sob o véu (nos dois temas)', () => {
    const resultado = verificarTemaDoProjeto().filter((r) => r.uso.startsWith('tela pública'));
    expect(resultado.filter((r) => r.tema === 'escuro').map((r) => r.frente)).toEqual(['destaque', 'texto-secundario', 'texto-terciario', 'selo-marca']);
    // no claro, o selo da logo é branco: o que se confere é o contorno dele
    expect(resultado.filter((r) => r.tema === 'claro').map((r) => r.frente)).toEqual(['destaque', 'texto-secundario', 'texto-terciario', 'borda-forte']);
    expect(resultado.every((r) => r.ok && r.minimo === (['selo-marca', 'borda-forte'].includes(r.frente) ? 3 : 4.5))).toBe(true);
    // sem véu, o pior caso (destaque opaco) não daria leitura ao texto terciário: o véu é necessário
    const semVeu = verificarContraste({ fundo: '#0b1220', destaque: '#5cb6ff', 'texto-terciario': '#8798b3', 'texto-secundario': '#a9b7cd', 'selo-marca': '#f3f5f8' }, paresTelaPublica({ fundo: '#0b1220', destaque: '#5cb6ff' }, 0.05));
    expect(semVeu.find((r) => r.frente === 'texto-terciario')?.ok).toBe(false);
  });

  it('aponta par abaixo do mínimo e token inexistente', () => {
    const [r] = verificarContraste({ a: '#8a8a8a', b: '#ffffff' }, [{ frente: 'a', fundo: 'b', minimo: 4.5, uso: 'teste' }]);
    expect(r.ok).toBe(false);
    expect(() => verificarContraste({}, [{ frente: 'x', fundo: 'y', minimo: 3, uso: 'teste' }])).toThrow(/Token não encontrado/);
  });

  it('todos os pares atendem AA nos DOIS temas (texto 4,5:1; bordas, foco, marcadores e séries 3:1)', () => {
    const resultado = verificarTemaDoProjeto();
    const series = ['serie-1', 'serie-2', 'serie-3'];
    expect(resultado.filter((r) => r.tema === 'escuro').length).toBe(paresDoTema(series, 'escuro').length + 4);
    expect(resultado.filter((r) => r.tema === 'claro').length).toBe(paresDoTema(series, 'claro').length + 4);
    expect(resultado.filter((r) => !r.ok)).toEqual([]);
    // o texto principal, secundário e terciário são lidos em todos os planos, nos dois temas
    for (const tema of ['escuro', 'claro'])
      for (const frente of ['texto', 'texto-secundario', 'texto-terciario'])
        for (const fundo of ['fundo', 'superficie', 'superficie-elevada'])
          expect(resultado.find((r) => r.tema === tema && r.frente === frente && r.fundo === fundo)?.razao).toBeGreaterThanOrEqual(4.5);
    // os temas são de fato diferentes (o claro não é o escuro repetido)
    const fundo = (tema: string) => resultado.find((r) => r.tema === tema && r.fundo === 'fundo')?.corFundo;
    expect(fundo('escuro')).toBe('#0b1220');
    expect(fundo('claro')).not.toBe(fundo('escuro'));
  });

  it('theme-color do index.html acompanha o token fundo do tema escuro (8.2; o do PWA não muda com o tema)', () => {
    const tokens = lerTemas(readFileSync(path.resolve(process.cwd(), 'web/src/index.css'), 'utf8')).escuro;
    const html = readFileSync(path.resolve(process.cwd(), 'web/index.html'), 'utf8');
    const cor = /<meta name="theme-color" content="(#[0-9a-fA-F]{6})"/.exec(html)?.[1]?.toLowerCase();
    expect(cor).toBe(tokens.fundo);
    expect(cor).toBe('#0b1220');
  });
});
