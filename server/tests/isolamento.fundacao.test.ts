import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

describe('Isolamento multiempresa — fundação', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let gama: { id: string; cnpj: string };
  let foraDoGrupo: { id: string; cnpj: string };

  beforeAll(async () => {
    await limparBanco();
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Exemplo' } });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', grupoId: grupo.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', grupoId: grupo.id });
    gama = await criarEmpresa({ razaoSocial: 'Empresa Gama', grupoId: grupo.id });
    foraDoGrupo = await criarEmpresa({ razaoSocial: 'Empresa Independente' });

    const uAlfa = await criarUsuario({ email: 'alfa@cliente.test' });
    await vincular(uAlfa.id, alfa, 'RESPONSAVEL');
    const uAdmGrupo = await criarUsuario({ email: 'admgrupo@cliente.test' });
    await vincular(uAdmGrupo.id, alfa, 'ADMIN_GRUPO');
    const uMulti = await criarUsuario({ email: 'multi@cliente.test' });
    await vincular(uMulti.id, alfa, 'FINANCEIRO');
    await vincular(uMulti.id, beta, 'ADMINISTRATIVO');
    const uPendente = await criarUsuario({ email: 'pendente@cliente.test' });
    await vincular(uPendente.id, beta, 'RESPONSAVEL', 'SOLICITADO');
  });

  it('usuário da Alfa lista somente a Alfa e não acessa a Beta (404)', async () => {
    const c = await logar('alfa@cliente.test');
    const lista = await c.get('/api/cliente/empresas');
    expect(lista.body.empresas.map((e: { id: string }) => e.id)).toEqual([alfa.id]);
    expect((await c.get(`/api/cliente/empresas/${beta.id}`)).status).toBe(404);
    expect((await c.get(`/api/cliente/empresas/id-inventado`)).status).toBe(404);
    // tentativa é auditada
    expect(await prisma.auditLog.count({ where: { acao: 'acesso.negado', entidadeId: beta.id } })).toBeGreaterThan(0);
  });

  it('acesso a um CNPJ não libera outros; cada empresa tem seu perfil', async () => {
    const c = await logar('multi@cliente.test');
    const lista = await c.get('/api/cliente/empresas');
    const porId = Object.fromEntries(lista.body.empresas.map((e: { id: string; perfis: string[] }) => [e.id, e.perfis]));
    expect(porId).toEqual({ [alfa.id]: ['FINANCEIRO'], [beta.id]: ['ADMINISTRATIVO'] });
    expect((await c.get(`/api/cliente/empresas/${gama.id}`)).status).toBe(404);
  });

  it('administrador do grupo vê todas as empresas do grupo, e só elas', async () => {
    const c = await logar('admgrupo@cliente.test');
    const lista = await c.get('/api/cliente/empresas');
    const ids = lista.body.empresas.map((e: { id: string }) => e.id).sort();
    expect(ids).toEqual([alfa.id, beta.id, gama.id].sort());
    expect(lista.body.grupo).toBe('Grupo Exemplo');
    expect((await c.get(`/api/cliente/empresas/${foraDoGrupo.id}`)).status).toBe(404);
  });

  it('vínculo apenas SOLICITADO não dá acesso', async () => {
    const c = await logar('pendente@cliente.test');
    expect((await c.get('/api/cliente/empresas')).body.empresas).toHaveLength(0);
    expect((await c.get(`/api/cliente/empresas/${beta.id}`)).status).toBe(404);
  });

  it('empresa inativada deixa de ser acessível', async () => {
    await prisma.empresa.update({ where: { id: alfa.id }, data: { ativa: false } });
    const c = await logar('alfa@cliente.test');
    expect((await c.get(`/api/cliente/empresas/${alfa.id}`)).status).toBe(404);
    await prisma.empresa.update({ where: { id: alfa.id }, data: { ativa: true } });
  });

  it('cliente não lê notificações de outra pessoa', async () => {
    const outro = await prisma.usuario.findUniqueOrThrow({ where: { email: 'multi@cliente.test' } });
    const n = await prisma.notificacao.create({ data: { usuarioId: outro.id, tipo: 'SISTEMA', titulo: 'Privada', mensagem: 'x' } });
    const c = await logar('alfa@cliente.test');
    const lista = await c.get('/api/notificacoes');
    expect(lista.body.itens.find((i: { id: string }) => i.id === n.id)).toBeUndefined();
    await c.post(`/api/notificacoes/${n.id}/lida`);
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: n.id } })).lidaEm).toBeNull();
  });
});
