import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTIVOS, OUTRO_MOTIVO } from '../../shared/motivos';

/** D557 — a lista de motivos vale em todas as janelas da equipe, e o servidor aceita cada frase como ela é. */
describe('D557 — justificativas prontas', () => {
  const listas = Object.entries(MOTIVOS) as [string, readonly string[]][];

  it('cada frase passa nas regras de tamanho do servidor e não repete na lista', () => {
    for (const [nome, opcoes] of listas) {
      const minimo = nome === 'TROCAR_FISCAL_DO_GRUPO' ? 10 : 5;
      for (const o of opcoes) {
        expect(o.trim(), nome).toBe(o);
        expect(o.length, `${nome}: ${o}`).toBeGreaterThanOrEqual(minimo);
        expect(o.length, `${nome}: ${o}`).toBeLessThanOrEqual(60); // cabe na linha do celular
        expect(o.endsWith('.'), `${nome}: ${o}`).toBe(false); // a tela do cliente põe o ponto
      }
      expect(new Set([...opcoes, OUTRO_MOTIVO]).size, nome).toBe(opcoes.length + 1);
    }
  });

  it('nenhuma janela da equipe pede o motivo só em texto', () => {
    const web = path.join(__dirname, '../../web/src');
    const telas = fs.readdirSync(web, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    const soTexto = telas.filter((f) => /<CampoTexto[^>]*rotulo=("|\{')(Motivo|Justificativa)/.test(fs.readFileSync(path.join(web, f), 'utf8')));
    expect(soTexto).toEqual([]);
    const usadas = telas.map((f) => fs.readFileSync(path.join(web, f), 'utf8')).join('\n');
    for (const [nome] of listas) expect(usadas, nome).toContain(`MOTIVOS.${nome}`);
  });
});
