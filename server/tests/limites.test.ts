import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { ClienteHttp, criarUsuario, limparBanco } from './helpers';

/**
 * O escritório inteiro (≈25 pessoas) sai pelo mesmo IP público: o limite de login
 * precisa ser por conta, sem bloquear a equipe toda de manhã.
 */
describe('Rate limit de login (escritório atrás de um único IP)', () => {
  beforeAll(async () => {
    await limparBanco();
    for (let i = 1; i <= 25; i++) await criarUsuario({ email: `pessoa${i}@gcf.test`, tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    env.RATE_LIMIT_DESATIVADO = false;
  });
  afterAll(() => {
    env.RATE_LIMIT_DESATIVADO = true;
  });

  it('25 pessoas diferentes entram a partir do mesmo IP', async () => {
    for (let i = 1; i <= 25; i++) {
      const r = await new ClienteHttp().post('/api/auth/login', { email: `pessoa${i}@gcf.test`, senha: 'SenhaForte123', contexto: 'EQUIPE' });
      expect(r.status, `login da pessoa ${i}`).toBe(200);
    }
  });

  it('insistência numa mesma conta é limitada', async () => {
    const c = new ClienteHttp();
    const status: number[] = [];
    for (let i = 0; i < 12; i++) status.push((await c.post('/api/auth/login', { email: 'alvo-inexistente@gcf.test', senha: 'Errada12345' })).status);
    expect(status.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(status.slice(10)).toEqual([429, 429]);
  });
});
