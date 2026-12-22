import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarMeses } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { analisarNomeECaminho, carregarPadroes, ehRelatorioDaAutomacao } from '../src/modules/lotes/lotes.service';
import { storage } from '../src/modules/arquivos/storage.service';
import { pdfDasSintetico } from '../../prisma/seed-util';
import { calcularDigitosCnpj } from '../../shared/cnpj';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * 8.8 — Guias da automação de coleta: estrutura "<RAZÃO SOCIAL> - MM.AAAA/SN_DAS_<CNPJ>_<AAAA-MM>.pdf"
 * (dados SINTÉTICOS). Toda guia importada entra "Aguardando conferência": o cliente não vê e não é
 * avisado até o "Conferir e publicar" (quem e quando na auditoria), que repete a checagem de CNPJ.
 */

const comp = somarMeses(hoje().getUTCFullYear(), hoje().getUTCMonth() + 1, -1);
const MM = String(comp.mes).padStart(2, '0');
const AAAA_MM = `${comp.ano}-${MM}`;
const vencimento = new Date(Date.UTC(comp.ano, comp.mes, 20));
const cnpjDe = (base8: string) => base8 + '0001' + calcularDigitosCnpj(base8 + '0001');
const das = (cnpj: string, razaoSocial: string, valorCentavos: number) =>
  pdfDasSintetico({ cnpj, razaoSocial, ano: comp.ano, mes: comp.mes, vencimento, valorCentavos, numeroDocumento: '07.20.26314.5873691-2' });
/** Caminho exatamente como a automação grava (subpasta com a razão social e "MM.AAAA") */
const caminhoAutomacao = (razao: string, cnpj: string) => `guias-coletadas/${razao} - ${MM}.${comp.ano}/SN_DAS_${cnpj}_${AAAA_MM}.pdf`;

async function enviar(c: ClienteHttp, loteId: string, arquivos: { caminho: string; conteudo: Buffer }[]) {
  const t = await c.garantirCsrf();
  let r = c.agente.post(`/api/interno/lotes/${loteId}/arquivos`).set('X-CSRF-Token', t).field('caminhos', JSON.stringify(arquivos.map((a) => a.caminho)));
  for (const a of arquivos) r = r.attach('arquivo', a.conteudo, { filename: a.caminho.split('/').pop()!, contentType: 'application/octet-stream' });
  return r;
}

describe('8.8 — nome da automação: a subpasta não identifica nem contradiz', () => {
  it('usa CNPJ e competência do NOME; ignora a pasta "<RAZÃO> - MM.AAAA" e a pasta _relatorios', async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    const padroes = await carregarPadroes();
    const cnpj = cnpjDe('12345678');
    const a = analisarNomeECaminho(`ALFA COMERCIO LTDA - 10.2026/SN_DAS_${cnpj}_2026-10.pdf`, padroes);
    expect(a).toMatchObject({ cnpj, competencia: { ano: 2026, mes: 10 }, problemas: [] });
    expect(a.padrao?.prefixo).toBe('SN_DAS');
    // Pasta com outra data e números no nome da empresa: não vira contradição
    const b = analisarNomeECaminho(`2026 SERVICOS 98765432 LTDA - 09.2026/SN_DAS_${cnpj}_2026-10.pdf`, padroes);
    expect(b).toMatchObject({ cnpj, competencia: { ano: 2026, mes: 10 }, problemas: [] });
    // Estrutura /AAAA/MM/CNPJ/ continua valendo
    expect(analisarNomeECaminho(`2026/10/${cnpj}/SN_DAS.pdf`, padroes)).toMatchObject({ cnpj, competencia: { ano: 2026, mes: 10 } });
    expect(ehRelatorioDaAutomacao('guias/_relatorios/coleta.csv')).toBe(true);
    expect(ehRelatorioDaAutomacao('guias/_RELATORIOS/x.pdf')).toBe(true);
    expect(ehRelatorioDaAutomacao('guias/ALFA - 10.2026/SN_DAS_x.pdf')).toBe(false);
  });
});

describe('8.8 — importar as guias da automação e "Conferir e publicar"', () => {
  let supervisora: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let admin: ClienteHttp;
  const cnpj = { alfa: cnpjDe('11111111'), beta: cnpjDe('22222222'), gama: cnpjDe('33333333'), fora: cnpjDe('55555555') };
  const ids = {} as Record<'alfa' | 'beta' | 'gama' | 'rotAlfa' | 'rotBeta' | 'rotGama' | 'ana' | 'supervisora', string>;
  const entrega = {} as Record<'alfa' | 'beta' | 'gama', string>;
  const pasta = () => [
    { caminho: caminhoAutomacao('EMPRESA ALFA LTDA', cnpj.alfa), conteudo: das(cnpj.alfa, 'Empresa Alfa', 123401) },
    { caminho: caminhoAutomacao('EMPRESA BETA LTDA', cnpj.beta), conteudo: das(cnpj.beta, 'Empresa Beta', 223402) },
    { caminho: caminhoAutomacao('EMPRESA FORA DO PORTAL LTDA', cnpj.fora), conteudo: das(cnpj.fora, 'Fora do Portal', 323403) },
    { caminho: 'guias-coletadas/_relatorios/coleta.csv', conteudo: Buffer.from('cnpj;situacao\n') },
    { caminho: 'guias-coletadas/Thumbs.db', conteudo: Buffer.from('x') },
  ];

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Admin', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    ids.supervisora = (await criarUsuario({ email: 'supervisora@gcf.test', nome: 'Supervisora', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' })).id;
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    ids.ana = uAna.id;
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Empresa Alfa', cnpj: cnpj.alfa, responsavelFiscalId: uAna.id })).id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Empresa Beta', cnpj: cnpj.beta, responsavelFiscalId: uBruno.id })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Empresa Gama', cnpj: cnpj.gama, responsavelFiscalId: uAna.id })).id;
    const cliAlfa = await criarUsuario({ email: 'cliente@alfa.test' });
    await vincular(cliAlfa.id, { id: ids.alfa, cnpj: cnpj.alfa });
    const cliBeta = await criarUsuario({ email: 'cliente@beta.test' });
    await vincular(cliBeta.id, { id: ids.beta, cnpj: cnpj.beta });
    admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [ids.alfa, ids.beta, ids.gama] });
    await admin.post('/api/interno/competencias/abrir', { competencia: AAAA_MM });
    ids.rotAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.alfa } })).id;
    ids.rotBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.beta } })).id;
    ids.rotGama = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.gama } })).id;
    supervisora = await logar('supervisora@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
  });

  it('importa pela estrutura da automação: identificadas entram "aguardando conferência"; empresa inexistente vai para o relatório', async () => {
    const lote = (await admin.post('/api/interno/lotes', { nome: 'guias-coletadas' })).body;
    const r = await enviar(admin, lote.id, pasta());
    expect(r.status).toBe(200);
    const res = r.body.resultados as { resultado: string; mensagem: string; entregaId?: string }[];
    expect(res.map((x) => x.resultado)).toEqual(['IDENTIFICADO', 'IDENTIFICADO', 'SEM_EMPRESA', 'IGNORADO', 'IGNORADO']);
    expect(res[0].mensagem).toContain('aguardando conferência');
    expect(res[2].mensagem).toContain('Empresa não cadastrada');
    expect(res[2].mensagem).toContain('55.***.***/****-');
    expect(res[3].mensagem).toContain('Relatório da automação');
    entrega.alfa = res[0].entregaId!;
    entrega.beta = res[1].entregaId!;
    const concluido = (await admin.post(`/api/interno/lotes/${lote.id}/concluir`)).body;
    expect(concluido).toMatchObject({ totalArquivos: 5, identificados: 2, semEmpresa: 1, jaImportados: 0, conferencia: 0, duplicados: 0, ignorados: 2 });
    // Nada é cadastrado sozinho
    expect(await prisma.empresa.count({ where: { cnpj: cnpj.fora } })).toBe(0);
    for (const id of [entrega.alfa, entrega.beta]) {
      expect(await prisma.entrega.findUniqueOrThrow({ where: { id } })).toMatchObject({ aguardandoConferencia: true, disponibilizadaEm: null, conferidaEm: null, conferidaPorId: null, notificadaEm: null });
    }
  });

  it('o cliente não vê nada e não recebe aviso nem e-mail antes da conferência', async () => {
    expect(await prisma.notificacao.count()).toBe(0);
    const cli = await logar('cliente@alfa.test');
    const rotina = await cli.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.rotAlfa}`);
    expect(rotina.status).toBe(200);
    expect(rotina.body.entregas ?? []).toEqual([]);
    const disp = await cli.get(`/api/cliente/empresas/${ids.alfa}/documentos/disponibilizados?competencia=${AAAA_MM}`);
    expect(disp.body.entregas).toEqual([]);
    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: entrega.alfa } });
    expect((await cli.get(`/api/cliente/empresas/${ids.alfa}/arquivos/${arquivo.id}`)).status).toBe(404);
    // A tela de conferência é só da equipe
    expect((await cli.get('/api/interno/guias-importadas')).status).toBe(403);
    expect((await cli.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.alfa] })).status).toBe(403);
  });

  it('importar a mesma pasta de novo não duplica: "Já importado" (contagem separada)', async () => {
    const lote = (await admin.post('/api/interno/lotes', { nome: 'guias-coletadas (de novo)' })).body;
    const r = await enviar(admin, lote.id, pasta());
    expect(r.body.resultados.map((x: { resultado: string }) => x.resultado)).toEqual(['JA_IMPORTADO', 'JA_IMPORTADO', 'SEM_EMPRESA', 'IGNORADO', 'IGNORADO']);
    expect(r.body.resultados[0].mensagem).toContain('Já importado');
    expect(r.body.lote).toMatchObject({ identificados: 0, jaImportados: 2, semEmpresa: 1, duplicados: 0, conferencia: 0 });
    expect(await prisma.entrega.count()).toBe(2);
    expect(await prisma.itemConferencia.count({ where: { motivo: 'DUPLICADO' } })).toBe(0);
  });

  it('só o duplicado que conflita (mesmo conteúdo com outra empresa no nome) vai para a conferência', async () => {
    const lote = (await admin.post('/api/interno/lotes', {})).body;
    const r = await enviar(admin, lote.id, [{ caminho: caminhoAutomacao('EMPRESA GAMA LTDA', cnpj.gama), conteudo: das(cnpj.alfa, 'Empresa Alfa', 123401) }]);
    expect(r.body.resultados[0].resultado).toBe('DUPLICADO');
    expect(r.body.resultados[0].mensagem).toContain('33.***.***/****-');
    expect(r.body.lote).toMatchObject({ duplicados: 1, jaImportados: 0 });
    expect(await prisma.itemConferencia.count({ where: { motivo: 'DUPLICADO', status: 'PENDENTE' } })).toBe(1);
    expect(await prisma.entrega.count()).toBe(2);
  });

  it('tela de conferência: só Supervisor e Administrador (D529), CNPJ da guia mascarado e situação do CNPJ', async () => {
    for (const url of ['/api/interno/guias-importadas', '/api/interno/guias-importadas/contagem']) expect((await ana.get(url)).status, url).toBe(403);
    const daSupervisora = (await supervisora.get('/api/interno/guias-importadas')).body;
    const porEmpresa = Object.fromEntries(daSupervisora.itens.map((i: { empresa: { razaoSocial: string }; podeOperar: boolean }) => [i.empresa.razaoSocial, i.podeOperar]));
    expect(porEmpresa).toEqual({ 'Empresa Alfa': true, 'Empresa Beta': true });
    const g = daSupervisora.itens.find((i: { empresa: { razaoSocial: string } }) => i.empresa.razaoSocial === 'Empresa Alfa');
    expect(g).toMatchObject({ situacaoCnpj: 'CONFERE', valorCentavos: 123401, competencia: `${MM}/${comp.ano}`, podeOperar: true });
    expect(g.cnpjGuia).toMatch(/^11\.\*\*\*\.\*\*\*\/\*\*\*\*-\d{2}$/);
    expect(JSON.stringify(daSupervisora)).not.toContain(cnpj.alfa);
    expect(g.arquivos).toHaveLength(1);
    const tudo = (await admin.get('/api/interno/guias-importadas')).body;
    expect(tudo.total).toBe(2);
    expect((await admin.get('/api/interno/guias-importadas/contagem')).body.total).toBe(2);
  });

  it('o Fiscal não confere, nem na própria carteira (D529); o "Disponibilizar" comum também não publica a guia importada', async () => {
    for (const fiscal of [ana, bruno]) expect((await fiscal.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.alfa] })).status).toBe(403);
    const d = await ana.post(`/api/interno/entregas/${entrega.alfa}/disponibilizar`, { confirmarSugestao: true });
    expect(d.status).toBe(422);
    expect(d.body.erro?.mensagem ?? d.body.mensagem ?? JSON.stringify(d.body)).toContain('Conferir e publicar');
    expect(await prisma.entrega.findUniqueOrThrow({ where: { id: entrega.alfa } })).toMatchObject({ aguardandoConferencia: true, disponibilizadaEm: null });
  });

  it('"Conferir e publicar": publica, avisa o cliente uma vez e registra quem e quando', async () => {
    const r = await supervisora.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.alfa] });
    expect(r.status).toBe(200);
    expect(r.body.publicadas).toEqual([expect.objectContaining({ entregaId: entrega.alfa, empresa: 'Empresa Alfa' })]);
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: entrega.alfa } });
    expect(e).toMatchObject({ aguardandoConferencia: false, conferidaPorId: ids.supervisora, disponibilizadaPorId: ids.supervisora, sugestaoPendente: false });
    expect(e.conferidaEm).not.toBeNull();
    expect(e.disponibilizadaEm).not.toBeNull();
    const auditoria = await prisma.auditLog.findMany({ where: { acao: 'entrega.conferida', entidadeId: entrega.alfa } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0].usuarioId).toBe(ids.supervisora);
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL', empresaId: ids.alfa } })).toBe(1);
    const cli = await logar('cliente@alfa.test');
    const disp = await cli.get(`/api/cliente/empresas/${ids.alfa}/documentos/disponibilizados?competencia=${AAAA_MM}`);
    expect(disp.body.entregas.map((x: { id: string }) => x.id)).toEqual([entrega.alfa]);
    // Isolamento: o cliente da Beta não recebeu nada
    expect(await prisma.notificacao.count({ where: { empresaId: ids.beta } })).toBe(0);
  });

  it('duplo clique e duas pessoas ao mesmo tempo não publicam nem avisam duas vezes', async () => {
    const de_novo = await supervisora.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.alfa] });
    expect(de_novo.body.publicadas).toEqual([]);
    expect(de_novo.body.ignoradas[0].motivo).toContain('Já conferida');
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL', empresaId: ids.alfa } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.conferida', entidadeId: entrega.alfa } })).toBe(1);
    // A Supervisora e o Administrador clicam juntos
    const [x, y] = await Promise.all([
      supervisora.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.beta] }),
      admin.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.beta] }),
    ]);
    expect(x.body.publicadas.length + y.body.publicadas.length).toBe(1);
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL', empresaId: ids.beta } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.conferida', entidadeId: entrega.beta } })).toBe(1);
  });

  it('CNPJ do PDF diferente do da empresa: publicação bloqueada (mesma checagem do isolamento) e auditada', async () => {
    const lote = (await admin.post('/api/interno/lotes', {})).body;
    const r = await enviar(admin, lote.id, [{ caminho: caminhoAutomacao('EMPRESA GAMA LTDA', cnpj.gama), conteudo: das(cnpj.gama, 'Empresa Gama', 423404) }]);
    entrega.gama = r.body.resultados[0].entregaId;
    expect(r.body.resultados[0].resultado).toBe('IDENTIFICADO');
    // Arquivo guardado trocado por um PDF de outra empresa (ex.: troca na pasta depois da leitura)
    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: entrega.gama } });
    const chave = await storage.salvar(das(cnpj.beta, 'Empresa Beta', 423404));
    await prisma.arquivo.update({ where: { id: arquivo.id }, data: { chaveArmazenamento: chave } });
    const c = await supervisora.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.gama] });
    expect(c.body.publicadas).toEqual([]);
    expect(c.body.bloqueadas).toHaveLength(1);
    expect(c.body.bloqueadas[0].motivo).toContain('Publicação bloqueada');
    expect(c.body.bloqueadas[0].motivo).toContain('22.***.***/****-');
    expect(await prisma.entrega.findUniqueOrThrow({ where: { id: entrega.gama } })).toMatchObject({ aguardandoConferencia: true, disponibilizadaEm: null, conferidaEm: null });
    expect(await prisma.auditLog.count({ where: { acao: 'documento.cnpj_bloqueado', empresaId: ids.gama } })).toBe(1);
    expect(await prisma.notificacao.count({ where: { empresaId: ids.gama } })).toBe(0);
  });

  it('a guia continua aguardando quando a rotina espera documentos do cliente (a marca de conferência é desfeita)', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.rotGama }, data: { status: 'AGUARDANDO_CLIENTE' } });
    // Arquivo certo de novo (para passar da checagem de CNPJ)
    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: entrega.gama } });
    await prisma.arquivo.update({ where: { id: arquivo.id }, data: { chaveArmazenamento: await storage.salvar(das(cnpj.gama, 'Empresa Gama', 423404)) } });
    const c = await supervisora.post('/api/interno/guias-importadas/conferir', { entregaIds: [entrega.gama] });
    expect(c.body.publicadas).toEqual([]);
    expect(c.body.ignoradas[0].motivo).toContain('aguarda documentos do cliente');
    expect(await prisma.entrega.findUniqueOrThrow({ where: { id: entrega.gama } })).toMatchObject({ aguardandoConferencia: true, conferidaEm: null, conferidaPorId: null, disponibilizadaEm: null });
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.conferida', entidadeId: entrega.gama } })).toBe(0);
  });
});
