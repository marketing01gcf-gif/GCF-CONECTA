import { describe, expect, it } from 'vitest';
import { hoje } from '../src/lib/datas';

/** D330 — os testes rodam sempre no mesmo dia (e2e/relogio.cjs), seja qual for a data do computador. */
describe('relógio dos testes', () => {
  it('"hoje" é 10/12/2026, e as datas informadas não mudam', () => {
    expect(hoje().toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(Math.abs(Date.now() - new Date().getTime())).toBeLessThan(1000);
    expect(new Date('2027-03-01T12:00:00Z').toISOString()).toBe('2027-03-01T12:00:00.000Z');
    expect(new Date(2026, 0, 31).getDate()).toBe(31);
    expect(new Date()).toBeInstanceOf(Date);
  });
});
