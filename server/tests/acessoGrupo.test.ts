import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D354 (D-25 da auditoria) — pôr uma empresa num grupo pode dar a um cliente o acesso aos dados de outra empresa: o
 * Administrador do grupo vê todas as empresas ativas do grupo. Antes de gravar, a equipe confirma quem passará a ver o quê.
 */
describe('D354 — empresa e grupo: acesso só com confirmação', () => {
  const ids: Record<string, string> = {};
  let alfa: { id: string; cnpj: string };
  let gama: { id: string; cnpj: string };
  let gestor: ClienteHttp;
  let admin: ClienteHttp;
  let carlos: ClienteHttp;
  let dora: ClienteHttp;

  const ve = async (quem: ClienteHttp, empresaId: string) => (await quem.get(`/api/cliente/empresas/${empresaId}/dashboard`)).status === 200;
  const grupoDe = async (id: string) => (await prisma.empresa.findUniqueOrThrow({ where: { id } })).grupoId;
  const liberacoes = () => prisma.auditLog.findMany({ where: { acao: 'grupo.acesso_liberado' } });
  const novaEmpresa = (extras: object = {}) => ({ razaoSocial: 'Empresa Nova Ltda', cnpj: cnpjTeste(), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', ...extras });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bia = (await criarUsuario({ email: 'bia@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.carlos = (await criarUsuario({ email: 'carlos@alfa.test', nome: 'Carlos do Grupo' })).id;
    ids.dora = (await criarUsuario({ email: 'dora@gama.test', nome: 'Dora da Gama' })).id;
    ids.rui = (await criarUsuario({ email: 'rui@alfa.test', nome: 'Rui Responsável' })).id;
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    carlos = await logar('carlos@alfa.test');
    dora = await logar('dora@gama.test');
  });

  // Alfa no Grupo Um, com o Carlos como Administrador do grupo; a Gama é de outro cliente e está fora de grupo
  beforeEach(async () => {
    await prisma.vinculoUsuarioEmpresa.deleteMany({});
    await prisma.empresa.deleteMany({});
    await prisma.grupoEmpresarial.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { acao: 'grupo.acesso_liberado' } });
    ids.um = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Um', numero: 1 } })).id;
    ids.dois = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Dois', numero: 2 } })).id;
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', grupoId: ids.um });
    gama = await criarEmpresa({ razaoSocial: 'Empresa Gama' });
    await vincular(ids.carlos, alfa, 'ADMIN_GRUPO');
  });

  it('ficha da empresa: sem confirmar, 409 com quem passará a ver, e nada muda; confirmando, entra e fica na auditoria', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GRUPO_COM_ACESSO');
    expect(r.body.erro).toContain('Estas pessoas passarão a ver esta empresa: Carlos do Grupo');
    expect(r.body.detalhes.acessos).toEqual([{ empresa: { id: gama.id, razaoSocial: 'Empresa Gama' }, pessoas: [{ id: ids.carlos, nome: 'Carlos do Grupo' }] }]);
    expect(await grupoDe(gama.id)).toBeNull();
    expect(await ve(carlos, gama.id)).toBe(false);
    expect(await liberacoes()).toHaveLength(0);

    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um, confirmarAcessoGrupo: true })).status).toBe(200);
    expect(await grupoDe(gama.id)).toBe(ids.um);
    expect(await ve(carlos, gama.id)).toBe(true);
    const [l, ...resto] = await liberacoes();
    expect(resto).toHaveLength(0);
    expect(l.empresaId).toBe(gama.id);
    expect(JSON.stringify(l)).toContain('Carlos do Grupo');
  });

  it('o outro sentido: quem administra o grupo pela empresa que entra passa a ver as outras do grupo, e isso também é avisado', async () => {
    await prisma.vinculoUsuarioEmpresa.deleteMany({});
    await vincular(ids.dora, gama, 'ADMIN_GRUPO');
    const r = await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um });
    expect(r.status).toBe(409);
    expect(r.body.detalhes.acessos).toEqual([{ empresa: { id: alfa.id, razaoSocial: 'Empresa Alfa' }, pessoas: [{ id: ids.dora, nome: 'Dora da Gama' }] }]);
    expect(r.body.erro).toContain('Empresa Alfa: Dora da Gama');
    expect(await ve(dora, alfa.id)).toBe(false);
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um, confirmarAcessoGrupo: true })).status).toBe(200);
    expect(await ve(dora, alfa.id)).toBe(true);
  });

  it('não pergunta à toa: quem já tem acesso, outros perfis, usuário bloqueado, grupo sem cliente, sair do grupo e outros campos', async () => {
    // O Carlos já tem vínculo com a Gama
    const direto = await vincular(ids.carlos, gama, 'FINANCEIRO');
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um })).status).toBe(200);
    // Já no grupo: mudar outro campo (a ficha manda o formulário inteiro) não pergunta de novo
    await prisma.vinculoUsuarioEmpresa.delete({ where: { id: direto.id } });
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um, municipio: 'Imperatriz' })).status).toBe(200);
    // Empresa solitária: sair do grupo só tira acesso
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: null })).status).toBe(200);
    expect(await ve(carlos, gama.id)).toBe(false);
    // Grupo sem Administrador do grupo do lado do cliente
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.dois })).status).toBe(200);
    // Só o Administrador do grupo vê as outras empresas; o Responsável e o usuário bloqueado, não
    await prisma.vinculoUsuarioEmpresa.deleteMany({});
    await vincular(ids.rui, alfa, 'RESPONSAVEL');
    const bloqueado = await criarUsuario({ email: `bloqueado-${Date.now()}@alfa.test`, status: 'BLOQUEADO' });
    await vincular(bloqueado.id, alfa, 'ADMIN_GRUPO');
    expect((await gestor.patch(`/api/interno/empresas/${gama.id}`, { grupoId: ids.um })).status).toBe(200);
    expect(await liberacoes()).toHaveLength(0);
  });

  it('empresa nova: sem confirmar, não é cadastrada; confirmando, entra no grupo', async () => {
    const dados = novaEmpresa({ grupoId: ids.um });
    const r = await gestor.post('/api/interno/empresas', dados);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GRUPO_COM_ACESSO');
    expect(r.body.erro).toContain('Estas pessoas passarão a ver esta empresa: Carlos do Grupo');
    expect(await prisma.empresa.count({ where: { cnpj: dados.cnpj } })).toBe(0);
    const ok = await gestor.post('/api/interno/empresas', { ...dados, confirmarAcessoGrupo: true });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(await ve(carlos, ok.body.id)).toBe(true);
    expect((await liberacoes()).map((l) => l.empresaId)).toEqual([ok.body.id]);
  });

  it('empresa inativa num grupo não abre acesso; reativar abre, e por isso pergunta', async () => {
    const parada = await criarEmpresa({ razaoSocial: 'Empresa Parada', ativa: false });
    expect((await gestor.patch(`/api/interno/empresas/${parada.id}`, { grupoId: ids.um })).status).toBe(200);
    expect(await ve(carlos, parada.id)).toBe(false);
    const r = await gestor.patch(`/api/interno/empresas/${parada.id}`, { ativa: true });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GRUPO_COM_ACESSO');
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: parada.id } })).ativa).toBe(false);
    expect((await gestor.patch(`/api/interno/empresas/${parada.id}`, { ativa: true, confirmarAcessoGrupo: true })).status).toBe(200);
  });

  it('ficha do grupo e grupo novo com empresas: a mesma confirmação', async () => {
    const r = await gestor.patch(`/api/interno/grupos/${ids.um}`, { nome: 'Grupo Um', empresaIds: [alfa.id, gama.id] });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GRUPO_COM_ACESSO');
    expect(await grupoDe(gama.id)).toBeNull();
    const novo = await gestor.post('/api/interno/grupos', { nome: 'Grupo Três', empresaIds: [alfa.id, gama.id] });
    expect(novo.status).toBe(409);
    expect(await prisma.grupoEmpresarial.count({ where: { nome: 'Grupo Três' } })).toBe(0);
    expect((await gestor.patch(`/api/interno/grupos/${ids.um}`, { nome: 'Grupo Um', empresaIds: [alfa.id, gama.id], confirmarAcessoGrupo: true })).status).toBe(200);
    expect(await grupoDe(gama.id)).toBe(ids.um);
    expect(await liberacoes()).toHaveLength(1);
    // A Alfa sai no mesmo pedido em que a Gama entra: o Carlos (da Alfa) não ganha nada, e não há o que perguntar
    await prisma.empresa.update({ where: { id: gama.id }, data: { grupoId: null } });
    expect((await gestor.patch(`/api/interno/grupos/${ids.um}`, { nome: 'Grupo Um', empresaIds: [gama.id] })).status).toBe(200);
    expect(await ve(carlos, gama.id)).toBe(false);
  });

  it('com conflito de responsabilidade: primeiro o conflito, depois o acesso; as duas respostas juntas gravam', async () => {
    await prisma.grupoEmpresarial.update({ where: { id: ids.um }, data: { responsavelFiscalId: ids.ana } });
    await prisma.empresa.update({ where: { id: alfa.id }, data: { responsavelFiscalId: ids.ana } });
    await prisma.empresa.update({ where: { id: gama.id }, data: { responsavelFiscalId: ids.bia } });
    const corpo = { grupoId: ids.um };
    expect((await admin.patch(`/api/interno/empresas/${gama.id}`, corpo)).body.codigo).toBe('CONFLITO_RESPONSABILIDADE');
    const excecao = { ...corpo, resolucaoConflito: 'EXCECAO', motivoResolucao: 'Cliente pediu para manter a fiscal' };
    const r = await admin.patch(`/api/interno/empresas/${gama.id}`, excecao);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GRUPO_COM_ACESSO');
    expect(await grupoDe(gama.id)).toBeNull();
    // "Manter" cancela a entrada no grupo: nenhum acesso se abre, nada a confirmar
    expect((await admin.patch(`/api/interno/empresas/${gama.id}`, { ...corpo, resolucaoConflito: 'MANTER' })).status).toBe(200);
    expect(await grupoDe(gama.id)).toBeNull();
    expect((await admin.patch(`/api/interno/empresas/${gama.id}`, { ...excecao, confirmarAcessoGrupo: true })).status).toBe(200);
    expect(await grupoDe(gama.id)).toBe(ids.um);
  });

  it('importação: a prévia avisa na linha; sem confirmar, a linha é ignorada e as outras entram; confirmando, grava', async () => {
    const outro = cnpjTeste();
    const linha = (cnpj: string, razao: string, grupo: string) => `${formatarCnpj(cnpj)};${razao};Simples Nacional;MA;São Luís;${grupo}`;
    const conteudo = Buffer.from(['cnpj;razao_social;regime;uf;municipio;grupo', linha(gama.cnpj, 'Empresa Gama', 'G1'), linha(outro, 'Empresa Solta Ltda', '')].join('\r\n'), 'utf8');
    const planilha = { nome: 'empresas.csv', conteudo };
    const previa = await gestor.upload('/api/interno/empresas/importacao/previa', planilha);
    expect(previa.body.acessos).toBe(1);
    expect(previa.body.linhas[0].acessoGrupo).toContain('Estas pessoas passarão a ver esta empresa: Carlos do Grupo');
    expect(previa.body.linhas[1].acessoGrupo).toBeNull();

    const sem = await gestor.upload('/api/interno/empresas/importacao/confirmar', planilha);
    expect(sem.body.resultado).toMatchObject({ criadas: 1, atualizadas: 0, ignoradas: 1 });
    expect(sem.body.erros[0].erros.join(' ')).toContain('não confirmado');
    expect(await grupoDe(gama.id)).toBeNull();

    const com = await gestor.upload('/api/interno/empresas/importacao/confirmar', planilha, { confirmarAcessoGrupo: 'true' });
    expect(com.body.resultado).toMatchObject({ atualizadas: 2, ignoradas: 0 });
    expect(await grupoDe(gama.id)).toBe(ids.um);
    expect((await liberacoes()).map((l) => l.empresaId)).toEqual([gama.id]);
  });

  it('grupo novo direto na ficha: cria com número e nome; recusa repetido e os dois campos juntos', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${gama.id}`, { novoGrupo: { nome: 'Grupo Gama', numero: 77 } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const grupo = await prisma.grupoEmpresarial.findUniqueOrThrow({ where: { numero: 77 } });
    expect(grupo.nome).toBe('Grupo Gama');
    expect(await grupoDe(gama.id)).toBe(grupo.id);

    const criada = await gestor.post('/api/interno/empresas', novaEmpresa({ novoGrupo: { nome: 'Grupo da Nova' } }));
    expect(criada.status, JSON.stringify(criada.body)).toBe(201);
    expect((await prisma.grupoEmpresarial.findFirstOrThrow({ where: { nome: 'Grupo da Nova' } })).id).toBe(await grupoDe(criada.body.id));

    const repetido = await gestor.patch(`/api/interno/empresas/${alfa.id}`, { novoGrupo: { nome: 'Outro Nome', numero: 77 } });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro).toContain('O número G77 já é do grupo Grupo Gama');
    const mesmoNome = await gestor.patch(`/api/interno/empresas/${alfa.id}`, { novoGrupo: { nome: 'grupo  gama' } });
    expect(mesmoNome.status).toBe(409);
    expect(mesmoNome.body.erro).toContain('G77');
    expect((await gestor.patch(`/api/interno/empresas/${alfa.id}`, { grupoId: ids.dois, novoGrupo: { nome: 'Grupo Ambíguo' } })).status).toBe(400);
    expect(await grupoDe(alfa.id)).toBe(ids.um);
    expect(await prisma.grupoEmpresarial.count({ where: { nome: { in: ['Outro Nome', 'Grupo Ambíguo'] } } })).toBe(0);
  });
});
