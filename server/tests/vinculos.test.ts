import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import { formatarCnpj } from '../../shared/cnpj';
import { MENSAGEM_SOLICITACAO_NEUTRA } from '../src/modules/vinculos/vinculos.service';

describe('Vínculos, convites e aprovação', () => {
  let empresaAlfa: { id: string; cnpj: string };
  let admin: ClienteHttp;

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    empresaAlfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa Ltda' });
    admin = await logar('admin@gcf.test');
  });

  it('solicitação sem código fica SOLICITADA e a resposta é neutra (CNPJ existente ou não)', async () => {
    await criarUsuario({ email: 'joao@cliente.test' });
    const c = await logar('joao@cliente.test');
    const existente = await c.post('/api/cliente/vinculos/solicitar', { cnpj: formatarCnpj(empresaAlfa.cnpj) });
    const inexistente = await c.post('/api/cliente/vinculos/solicitar', { cnpj: cnpjTeste() });
    expect(existente.status).toBe(200);
    expect(inexistente.status).toBe(200);
    expect(existente.body).toEqual(inexistente.body);
    expect(existente.body.mensagem).toBe(MENSAGEM_SOLICITACAO_NEUTRA);

    // O cliente vê as solicitações sem o nome da empresa (não revela cadastro)
    const meus = await c.get('/api/cliente/vinculos');
    expect(meus.body).toHaveLength(2);
    for (const v of meus.body) {
      expect(v.status).toBe('SOLICITADO');
      expect(v.empresa).toBeNull();
    }
    // Ainda sem acesso
    expect((await c.get(`/api/cliente/empresas/${empresaAlfa.id}`)).status).toBe(404);
  });

  it('CNPJ com dígito verificador inválido é rejeitado', async () => {
    const c = await logar('joao@cliente.test');
    const r = await c.post('/api/cliente/vinculos/solicitar', { cnpj: '12.345.678/0001-01' });
    expect(r.status).toBe(400);
  });

  it('fiscal não pode aprovar vínculos; admin aprova definindo o perfil', async () => {
    const pendente = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { empresaId: empresaAlfa.id, status: 'SOLICITADO' } });
    const fiscal = await logar('fiscal@gcf.test');
    expect((await fiscal.post(`/api/interno/vinculos/${pendente.id}/aprovar`, { perfil: 'FINANCEIRO' })).status).toBe(403);

    const r = await admin.post(`/api/interno/vinculos/${pendente.id}/aprovar`, { perfil: 'FINANCEIRO' });
    expect(r.status).toBe(200);
    const c = await logar('joao@cliente.test');
    const emp = await c.get(`/api/cliente/empresas/${empresaAlfa.id}`);
    expect(emp.status).toBe(200);
    expect(emp.body.perfis).toEqual(['FINANCEIRO']);
    const notif = await c.get(`/api/notificacoes?empresaId=${empresaAlfa.id}`);
    expect(notif.body.itens.some((n: { tipo: string }) => n.tipo === 'VINCULO_APROVADO')).toBe(true);
  });

  it('não é possível aprovar solicitação de CNPJ não cadastrado', async () => {
    const orfa = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { empresaId: null } });
    const r = await admin.post(`/api/interno/vinculos/${orfa.id}/aprovar`, { perfil: 'RESPONSAVEL' });
    expect(r.status).toBe(422);
  });

  it('código de convite válido aprova automaticamente com o perfil do convite (uso único)', async () => {
    const g = await admin.post('/api/interno/convites', { empresaId: empresaAlfa.id, perfil: 'ADMINISTRATIVO', validadeDias: 7 });
    expect(g.status).toBe(201);
    const codigo: string = g.body.codigo;
    expect(codigo).toMatch(/^GCF-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    await criarUsuario({ email: 'ana@cliente.test' });
    const ana = await logar('ana@cliente.test');
    const r = await ana.post('/api/cliente/vinculos/solicitar', { cnpj: empresaAlfa.cnpj, codigo: codigo.toLowerCase() });
    expect(r.body.resultado).toBe('APROVADO');
    expect((await ana.get(`/api/cliente/empresas/${empresaAlfa.id}`)).body.perfis).toEqual(['ADMINISTRATIVO']);

    // Reuso do mesmo código por outra pessoa → vira solicitação comum
    await criarUsuario({ email: 'pedro@cliente.test' });
    const pedro = await logar('pedro@cliente.test');
    const r2 = await pedro.post('/api/cliente/vinculos/solicitar', { cnpj: empresaAlfa.cnpj, codigo });
    expect(r2.body.resultado).toBe('SOLICITADO');
    expect(r2.body.avisoCodigo).toBeTruthy();
    expect((await pedro.get(`/api/cliente/empresas/${empresaAlfa.id}`)).status).toBe(404);
  });

  it('convite restrito a e-mail não vale para outro usuário nem para outro CNPJ', async () => {
    const outra = await criarEmpresa({ razaoSocial: 'Empresa Outra' });
    const g = await admin.post('/api/interno/convites', { empresaId: empresaAlfa.id, perfil: 'RESPONSAVEL', email: 'convidado@cliente.test' });
    await criarUsuario({ email: 'intruso@cliente.test' });
    const intruso = await logar('intruso@cliente.test');
    expect((await intruso.post('/api/cliente/vinculos/solicitar', { cnpj: empresaAlfa.cnpj, codigo: g.body.codigo })).body.resultado).toBe('SOLICITADO');

    await criarUsuario({ email: 'convidado@cliente.test' });
    const convidado = await logar('convidado@cliente.test');
    expect((await convidado.post('/api/cliente/vinculos/solicitar', { cnpj: outra.cnpj, codigo: g.body.codigo })).body.resultado).toBe('SOLICITADO');
    expect((await convidado.post('/api/cliente/vinculos/solicitar', { cnpj: empresaAlfa.cnpj, codigo: g.body.codigo })).body.resultado).toBe('APROVADO');
  });

  it('revogação de vínculo tem efeito imediato', async () => {
    const ana = await logar('ana@cliente.test');
    expect((await ana.get(`/api/cliente/empresas/${empresaAlfa.id}`)).status).toBe(200);
    const v = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { usuario: { email: 'ana@cliente.test' } } });
    expect((await admin.post(`/api/interno/vinculos/${v.id}/revogar`, { motivo: 'Saiu da empresa' })).status).toBe(200);
    expect((await ana.get(`/api/cliente/empresas/${empresaAlfa.id}`)).status).toBe(404);
    expect((await ana.get('/api/cliente/empresas')).body.empresas).toHaveLength(0);
  });

  it('empresa criada depois herda as solicitações pendentes do CNPJ', async () => {
    const cnpj = cnpjTeste();
    await criarUsuario({ email: 'futuro@cliente.test' });
    const c = await logar('futuro@cliente.test');
    await c.post('/api/cliente/vinculos/solicitar', { cnpj });
    const criada = await admin.post('/api/interno/empresas', { razaoSocial: 'Empresa Futura', cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' });
    expect(criada.status).toBe(201);
    const v = await prisma.vinculoUsuarioEmpresa.findFirstOrThrow({ where: { cnpj } });
    expect(v.empresaId).toBe(criada.body.id);
  });
});
