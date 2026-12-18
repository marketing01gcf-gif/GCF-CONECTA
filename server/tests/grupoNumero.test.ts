import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { formatarCnpj } from '../../shared/cnpj';
import { grupoPorExtenso, lerGrupoDaPlanilha, numeroDoGrupoNaBusca, siglaGrupo } from '../../shared/grupo';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/** D314 — "G54" no lugar do nome do grupo, nas telas da equipe. */
describe('D314 — número do grupo', () => {
  it('sigla, nome por extenso e leitura da busca e da planilha', () => {
    expect(siglaGrupo({ nome: 'Grupo Exemplo', numero: 54 })).toBe('G54');
    expect(siglaGrupo({ nome: 'Grupo Exemplo', numero: null })).toBe('Grupo Exemplo');
    expect(grupoPorExtenso({ nome: 'Grupo Exemplo', numero: 54 })).toBe('G54 · Grupo Exemplo');
    expect(['G54', 'g 54', 'g-54', 'Grupo 54', 'G054', 'G5'].map(numeroDoGrupoNaBusca)).toEqual(['54', '54', '54', '54', '54', '5']);
    expect(['54', 'Gama 54', 'G', 'G0', 'G54 Ltda'].map(numeroDoGrupoNaBusca)).toEqual([null, null, null, null, null]);
    expect(lerGrupoDaPlanilha('G54 - Grupo Exemplo')).toEqual({ numero: 54, nome: 'Grupo Exemplo' });
    expect(lerGrupoDaPlanilha('54')).toEqual({ numero: 54, nome: null });
    expect(lerGrupoDaPlanilha('Grupo Exemplo')).toEqual({ numero: null, nome: 'Grupo Exemplo' });
    expect(lerGrupoDaPlanilha('  ')).toEqual({ numero: null, nome: null });
  });

  describe('na API', () => {
    let admin: ClienteHttp;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      await limparBanco();
      await garantirCatalogoPadrao();
      await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
      admin = await logar('admin@gcf.test');
    });

    it('cadastro: opcional, inteiro de 1 a 99999 e único (409 com mensagem clara)', async () => {
      const a = await admin.post('/api/interno/grupos', { nome: 'Grupo Aroeira', numero: 54 });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      ids.aroeira = a.body.id;
      const b = await admin.post('/api/interno/grupos', { nome: 'Grupo Babaçu' });
      expect(b.status).toBe(201);
      expect(b.body.numero).toBeNull();
      ids.babacu = b.body.id;
      const repetido = await admin.post('/api/interno/grupos', { nome: 'Grupo Carnaúba', numero: 54 });
      expect(repetido.status).toBe(409);
      expect(repetido.body.erro).toContain('O número G54 já é do grupo Grupo Aroeira');
      for (const numero of [0, -1, 1.5, 100_000, '54']) expect((await admin.post('/api/interno/grupos', { nome: 'Grupo Ruim', numero })).status, String(numero)).toBe(400);
    });

    it('edição: troca, mantém quando ausente, limpa com null e recusa número de outro grupo', async () => {
      const numero = async () => (await prisma.grupoEmpresarial.findUniqueOrThrow({ where: { id: ids.babacu } })).numero;
      expect((await admin.patch(`/api/interno/grupos/${ids.babacu}`, { nome: 'Grupo Babaçu', numero: 54 })).status).toBe(409);
      expect((await admin.patch(`/api/interno/grupos/${ids.babacu}`, { nome: 'Grupo Babaçu', numero: 12 })).status).toBe(200);
      expect((await admin.patch(`/api/interno/grupos/${ids.babacu}`, { nome: 'Grupo Babaçu Novo' })).status).toBe(200);
      expect(await numero()).toBe(12);
      expect((await admin.patch(`/api/interno/grupos/${ids.babacu}`, { nome: 'Grupo Babaçu', numero: null })).status).toBe(200);
      expect(await numero()).toBeNull();
    });

    it('lista agrupada: pela ordem do número; grupo sem número vem depois, pelo nome; "Sem grupo" por último', async () => {
      const g2 = await prisma.grupoEmpresarial.create({ data: { nome: 'Zeta', numero: 2 } });
      await criarEmpresa({ razaoSocial: 'Um Ltda', grupoId: ids.aroeira });
      await criarEmpresa({ razaoSocial: 'Dois Ltda', grupoId: ids.babacu });
      await criarEmpresa({ razaoSocial: 'Três Ltda', grupoId: g2.id });
      await criarEmpresa({ razaoSocial: 'Quatro Ltda' });
      const r = await admin.get('/api/interno/empresas?agrupar=true&porPagina=50');
      expect(r.body.grupos.map((g: { numero: number | null; nome: string }) => [g.numero, g.nome])).toEqual([[2, 'Zeta'], [54, 'Grupo Aroeira'], [null, 'Grupo Babaçu'], [null, 'Sem grupo']]);
    });

    it('importação: "G54" usa o grupo do cadastro, "G60 - Nome" cria, número desconhecido sozinho é erro e nada é renomeado', async () => {
      const linha = (cnpj: string, razao: string, grupo: string) => `${formatarCnpj(cnpj)};${razao};Simples Nacional;MA;São Luís;${grupo}`;
      const cabecalho = 'cnpj;razao_social;regime;uf;municipio;grupo';
      const [c1, c2, c3, c4] = [cnpjTeste(), cnpjTeste(), cnpjTeste(), cnpjTeste()];
      const boa = [cabecalho, linha(c1, 'Planilha Um Ltda', 'G54'), linha(c2, 'Planilha Dois Ltda', 'G60 - Grupo Novo'), linha(c3, 'Planilha Três Ltda', 'G60'), linha(c4, 'Planilha Quatro Ltda', 'G54 - Outro Nome')].join('\r\n');
      const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'grupos.csv', conteudo: Buffer.from(boa, 'utf8') });
      expect(previa.body.linhas[3].avisos.join(' ')).toContain('vale o cadastro');
      const r = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'grupos.csv', conteudo: Buffer.from(boa, 'utf8') });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const grupoDe = async (cnpj: string) => (await prisma.empresa.findUniqueOrThrow({ where: { cnpj }, select: { grupo: { select: { numero: true, nome: true } } } })).grupo;
      expect(await grupoDe(c1)).toEqual({ numero: 54, nome: 'Grupo Aroeira' });
      expect(await grupoDe(c2)).toEqual({ numero: 60, nome: 'Grupo Novo' });
      expect(await grupoDe(c3)).toEqual({ numero: 60, nome: 'Grupo Novo' });
      expect(await grupoDe(c4)).toEqual({ numero: 54, nome: 'Grupo Aroeira' });

      const ruim = [cabecalho, linha(cnpjTeste(), 'Planilha Cinco Ltda', 'G999'), linha(cnpjTeste(), 'Planilha Seis Ltda', 'G77 - Grupo Aroeira')].join('\r\n');
      const erros = (await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'ruim.csv', conteudo: Buffer.from(ruim, 'utf8') })).body.linhas.map((l: { erros: string[] }) => l.erros.join(' '));
      expect(erros[0]).toContain('Grupo G999 não cadastrado');
      expect(erros[1]).toContain('já tem outro número');
    });
  });
});
