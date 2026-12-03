import { describe, expect, it } from 'vitest';
import { calcularDigitosCnpj, cnpjValido, formatarCnpj, mascararCnpj, normalizarCnpj, ocultarCnpj } from './cnpj';

describe('CNPJ', () => {
  it('oculta o CNPJ em mensagens (só 2 primeiros e 2 últimos dígitos)', () => {
    expect(ocultarCnpj('12.345.678/0001-95')).toBe('12.***.***/****-95');
    expect(ocultarCnpj('12345678000195')).toBe('12.***.***/****-95');
    expect(ocultarCnpj('')).toBe('**');
  });

  it('valida CNPJs numéricos corretos', () => {
    expect(cnpjValido('12.345.678/0001-95')).toBe(true);
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11222333000181')).toBe(true);
  });

  it('rejeita dígito verificador errado, tamanho errado e sequências', () => {
    expect(cnpjValido('12.345.678/0001-01')).toBe(false);
    expect(cnpjValido('1234567800019')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
    expect(cnpjValido('11111111111111')).toBe(false);
    expect(cnpjValido('')).toBe(false);
  });

  it('valida CNPJ alfanumérico (exemplo oficial da Receita: 12.ABC.345/01DE-35)', () => {
    expect(cnpjValido('12.ABC.345/01DE-35')).toBe(true);
    expect(cnpjValido('12abc34501de35')).toBe(true);
    expect(cnpjValido('12.ABC.345/01DE-36')).toBe(false);
    expect(calcularDigitosCnpj('12ABC34501DE')).toBe('35');
  });

  it('normaliza e formata', () => {
    expect(normalizarCnpj('12.345.678/0001-95')).toBe('12345678000195');
    expect(formatarCnpj('12345678000195')).toBe('12.345.678/0001-95');
    expect(mascararCnpj('1234567')).toBe('12.345.67');
  });
});
