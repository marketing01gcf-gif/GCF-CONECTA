import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Router } from 'express';
import { prisma } from '../src/lib/prisma';
import { dataDia } from '../src/lib/datas';
import { montarRotas } from '../src/rotas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { canais, type CanalNotificacao, type MensagemCanal } from '../src/modules/notificacoes/canais';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { pdfDasSintetico } from '../../prisma/seed-util';
import { formatarCnpj, ocultarCnpj } from '../../shared/cnpj';
import { ClienteHttp, PDF, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * ISOLAMENTO ENTRE EMPRESAS — a regra mais importante do portal: uma empresa nunca vê, recebe ou
 * altera nada de outra. Dados 100% sintéticos (CNPJs gerados, PDFs de teste).
 *
 * Cenário: empresas X e Y; usuário só da X; usuário só da Y; usuário da X (Responsável) e da Y
 * (Financeiro); usuário com vínculo removido. O teste "percorre TODAS as rotas" lê as rotas
 * montadas em /api/cliente e falha se aparecer uma rota nova sem caso de isolamento.
 */

const VENCIMENTO = '2026-12-20';
const dasDe = (cnpj: string, razaoSocial: string, valorCentavos = 12345) =>
  pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date(`${VENCIMENTO}T00:00:00Z`), valorCentavos, numeroDocumento: '07.20.00000.0000000-0' });

interface Ids {
  x: { id: string; cnpj: string; razaoSocial: string };
  y: { id: string; cnpj: string; razaoSocial: string };
  rotinaX: string;
  rotinaY: string;
  solicitacaoX: string;
  solicitacaoY: string;
  entregaX: string;
  entregaY: string;
  arquivoGuiaY: string;
  arquivoClienteY: string;
  /** Notificação do usuário da Y, da empresa Y (confirmação de leitura). */
  notificacaoY: string;
}

// ─────────── Mapa de TODAS as rotas do cliente ───────────

type Camada = { route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: Camada[] }; rawPath?: unknown };

/** Lê as rotas realmente montadas (não uma lista escrita à mão): rota nova aparece aqui sozinha. */
function rotasMontadas(): string[] {
  const rotas: string[] = [];
  const andar = (pilha: Camada[], prefixo: string) => {
    for (const c of pilha) {
      if (c.route) for (const m of Object.keys(c.route.methods)) rotas.push(`${m.toUpperCase()} ${prefixo}${c.route.path}`);
      else if (c.handle?.stack) andar(c.handle.stack, prefixo + (typeof c.rawPath === 'string' && c.rawPath !== '/' ? c.rawPath : ''));
    }
  };
  andar((montarRotas() as unknown as Router & { stack: Camada[] }).stack, '/api');
  return rotas.filter((r) => r.split(' ')[1].startsWith('/api/cliente/'));
}

interface Caso {
  /** Arquivo enviado (rotas de upload): o ataque precisa passar da validação do arquivo para chegar no id. */
  upload?: boolean;
  /** Corpo/campos válidos — com os ids da OUTRA empresa quando o id vai no corpo. */
  corpo?: (ids: Ids) => Record<string, string>;
  /** Ataques além da troca de ids da URL (ex.: id de outra empresa só no corpo). */
  extras?: (ids: Ids) => { url: string; corpo: Record<string, string> }[];
}

/**
 * Como chamar cada rota do cliente. ROTA NOVA em /api/cliente sem entrada aqui = teste falha
 * (o isolamento dela precisa ser pensado e testado antes de ir para o ar).
 */
const CASOS: Record<string, Caso> = {
  'POST /api/cliente/vinculos/solicitar': {},
  'GET /api/cliente/vinculos': {},
  'GET /api/cliente/empresas': {},
  'GET /api/cliente/empresas/:empresaId': {},
  'GET /api/cliente/empresas/:empresaId/competencias': {},
  'GET /api/cliente/empresas/:empresaId/dashboard': {},
  'GET /api/cliente/empresas/:empresaId/rotinas/:rotinaId': {},
  'GET /api/cliente/empresas/:empresaId/documentos/disponibilizados': {},
  'POST /api/cliente/empresas/:empresaId/rotinas/:rotinaId/confirmar': {},
  'POST /api/cliente/empresas/:empresaId/entregas/:entregaId/confirmar': {},
  'GET /api/cliente/empresas/:empresaId/arquivos/:arquivoId': {},
  'GET /api/cliente/empresas/:empresaId/documentos': {},
  'POST /api/cliente/empresas/:empresaId/solicitacoes/:solicitacaoId/arquivos': {
    upload: true,
    // A própria solicitação da X, substituindo um arquivo da Y
    extras: (i) => [{ url: `/api/cliente/empresas/${i.x.id}/solicitacoes/${i.solicitacaoX}/arquivos`, corpo: { substituiArquivoId: i.arquivoClienteY } }],
  },
  'POST /api/cliente/empresas/:empresaId/documentos/avulso': {
    upload: true,
    corpo: (i) => ({ rotinaCompetenciaId: i.rotinaY, descricao: 'Tentativa entre empresas' }),
  },
  'GET /api/cliente/empresas/:empresaId/calendario': {},
  'POST /api/cliente/empresas/:empresaId/entregas/:entregaId/pagamento': { upload: true, corpo: () => ({ dataPagamento: '2026-12-01' }) },
  'POST /api/cliente/empresas/:empresaId/entregas/:entregaId/comprovante': { upload: true },
  'POST /api/cliente/empresas/:empresaId/entregas/:entregaId/nova-guia': { corpo: () => ({ mensagem: 'Tentativa entre empresas' }) },
  // "Li e estou ciente": notificação de outra pessoa e de outra empresa → 404
  'POST /api/cliente/empresas/:empresaId/notificacoes/:id/confirmar-leitura': {},
};

/** Valor da OUTRA empresa (Y) para cada parâmetro de rota. Parâmetro novo sem entrada aqui = teste falha. */
function idDaY(param: string, i: Ids): string {
  const mapa: Record<string, string> = {
    empresaId: i.y.id,
    rotinaId: i.rotinaY,
    arquivoId: i.arquivoGuiaY,
    solicitacaoId: i.solicitacaoY,
    entregaId: i.entregaY,
    id: i.notificacaoY,
  };
  if (!mapa[param]) throw new Error(`Parâmetro de rota sem caso de isolamento: ":${param}". Inclua-o em idDaY().`);
  return mapa[param];
}

describe('Isolamento entre empresas', () => {
  const ids = {} as Ids;
  let admin: ClienteHttp;
  let fiscal: ClienteHttp;
  let soX: ClienteHttp;
  let soY: ClienteHttp;
  let ambos: ClienteHttp;
  let removido: ClienteHttp;
  const usuario: Record<'soX' | 'soY' | 'ambos' | 'removido', string> = { soX: '', soY: '', ambos: '', removido: '' };
  let vinculoRemovido = '';

  // "E-mail" de teste: um canal falso registra cada envio (quem recebe e o que vai na mensagem)
  const enviados: { usuarioId: string; msg: MensagemCanal }[] = [];
  const canalTeste: CanalNotificacao = { nome: 'teste', ativo: () => true, enviar: async (d, msg) => void enviados.push({ usuarioId: d.id, msg }) };
  const esperarEnvios = () => new Promise((r) => setTimeout(r, 80));

  /** Nada que identifique a Y (id, CNPJ, nome, ids dos recursos) aparece na resposta. */
  function semRastroDaY(corpo: unknown) {
    const texto = JSON.stringify(corpo ?? null);
    for (const v of [ids.y.id, ids.y.cnpj, formatarCnpj(ids.y.cnpj), ids.y.razaoSocial, ids.rotinaY, ids.entregaY, ids.arquivoGuiaY, ids.arquivoClienteY, ids.solicitacaoY]) {
      expect(texto, `vazou "${v}"`).not.toContain(v);
    }
  }

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await garantirPadroesIniciais();
    canais.push(canalTeste);
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const f = await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const x = await criarEmpresa({ razaoSocial: 'Empresa Xis Teste Ltda', cnpj: cnpjTeste(), responsavelFiscalId: f.id });
    const y = await criarEmpresa({ razaoSocial: 'Empresa Ipsilon Teste Ltda', cnpj: cnpjTeste(), responsavelFiscalId: f.id });
    ids.x = { id: x.id, cnpj: x.cnpj, razaoSocial: x.razaoSocial };
    ids.y = { id: y.id, cnpj: y.cnpj, razaoSocial: y.razaoSocial };

    usuario.soX = (await criarUsuario({ email: 'so-x@cliente.test' })).id;
    await vincular(usuario.soX, x, 'RESPONSAVEL');
    usuario.soY = (await criarUsuario({ email: 'so-y@cliente.test' })).id;
    await vincular(usuario.soY, y, 'RESPONSAVEL');
    usuario.ambos = (await criarUsuario({ email: 'ambos@cliente.test' })).id;
    await vincular(usuario.ambos, x, 'RESPONSAVEL');
    await vincular(usuario.ambos, y, 'FINANCEIRO');
    usuario.removido = (await criarUsuario({ email: 'removido@cliente.test' })).id;
    vinculoRemovido = (await vincular(usuario.removido, x, 'RESPONSAVEL')).id;

    admin = await logar('admin@gcf.test');
    fiscal = await logar('fiscal@gcf.test');
    // Rotina de DAS nas duas (com os documentos padrão pedidos ao cliente)
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    for (const e of [x, y]) expect((await admin.post(`/api/interno/empresas/${e.id}/rotinas`, { tipoRotinaId: das.id })).status).toBeLessThan(300);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBeLessThan(300);
    const rcX = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: x.id }, include: { solicitacoes: true } });
    const rcY = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: y.id }, include: { solicitacoes: true } });
    ids.rotinaX = rcX.id;
    ids.rotinaY = rcY.id;
    ids.solicitacaoX = rcX.solicitacoes[0].id;
    ids.solicitacaoY = rcY.solicitacoes[0].id;

    soX = await logar('so-x@cliente.test');
    soY = await logar('so-y@cliente.test');
    ambos = await logar('ambos@cliente.test');
    removido = await logar('removido@cliente.test');

    // Y: documento enviado pelo cliente e guia publicada pela equipe
    expect((await soY.upload(`/api/cliente/empresas/${y.id}/solicitacoes/${ids.solicitacaoY}/arquivos`, { nome: 'extrato-y.pdf', conteudo: PDF })).status).toBe(201);
    ids.arquivoClienteY = (await prisma.arquivo.findFirstOrThrow({ where: { empresaId: y.id, origem: 'CLIENTE' } })).id;
    for (const [rotina, e] of [[ids.rotinaX, x], [ids.rotinaY, y]] as const) {
      await fiscal.post(`/api/interno/rotinas/${rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Teste de isolamento entre empresas' });
      const r = await fiscal.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: 'das.pdf', conteudo: dasDe(e.cnpj, e.razaoSocial) }, { tipo: 'GUIA', titulo: 'DAS 11/2026', valorCentavos: '12345', vencimento: VENCIMENTO });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    ids.entregaX = (await prisma.entrega.findFirstOrThrow({ where: { empresaId: x.id } })).id;
    ids.entregaY = (await prisma.entrega.findFirstOrThrow({ where: { empresaId: y.id } })).id;
    ids.arquivoGuiaY = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ids.entregaY } })).id;
    ids.notificacaoY = (await prisma.notificacao.findFirstOrThrow({ where: { usuarioId: usuario.soY, empresaId: y.id } })).id;
    await esperarEnvios();
  });

  afterAll(() => {
    canais.splice(canais.indexOf(canalTeste), 1);
  });

  // ─────────── 1. Todas as rotas do cliente com ids da outra empresa ───────────

  it('toda rota de /api/cliente tem caso de isolamento (rota nova sem caso = falha)', () => {
    const montadas = rotasMontadas();
    expect(montadas.length).toBeGreaterThan(10);
    const semCaso = montadas.filter((r) => !CASOS[r]);
    expect(semCaso, `Rotas do cliente sem caso de isolamento — inclua em CASOS: ${semCaso.join(', ')}`).toEqual([]);
    const sobrando = Object.keys(CASOS).filter((r) => !montadas.includes(r));
    expect(sobrando, `Casos de rotas que não existem mais: ${sobrando.join(', ')}`).toEqual([]);
  });

  it('o usuário da X recebe 404 em TODAS as rotas do cliente com ids da Y — e nada da Y muda', async () => {
    const antes = {
      arquivosY: await prisma.arquivo.count({ where: { empresaId: ids.y.id } }),
      confirmacoesY: await prisma.confirmacaoRecebimento.count({ where: { entrega: { empresaId: ids.y.id } } }),
      pedidosY: await prisma.pedidoCliente.count({ where: { empresaId: ids.y.id } }),
      solicitacoesY: await prisma.solicitacaoDocumento.count({ where: { empresaId: ids.y.id } }),
      entregaY: await prisma.entrega.findUniqueOrThrow({ where: { id: ids.entregaY }, select: { pagamentoStatus: true, visualizadaEm: true, baixadaEm: true } }),
      notificacaoY: await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notificacaoY }, select: { lidaEm: true, leituraConfirmadaEm: true } }),
    };
    let ataques = 0;
    for (const rota of rotasMontadas()) {
      const [metodo, molde] = rota.split(' ');
      const caso = CASOS[rota];
      const params = [...molde.matchAll(/:(\w+)/g)].map((m) => m[1]);
      if (params.length === 0) {
        // Rotas sem empresa na URL (listas da própria pessoa): nada da Y na resposta
        const r = metodo === 'GET' ? await soX.get(molde) : await soX.post(molde, { cnpj: cnpjTeste() });
        expect(r.status, rota).toBeLessThan(400);
        semRastroDaY(r.body);
        continue;
      }
      // (a) URL inteira com ids da Y; (b) empresa da própria X com ids filhos da Y
      const urls = [molde.replace(/:(\w+)/g, (_, p: string) => idDaY(p, ids))];
      if (params.length > 1 || caso.corpo) urls.push(molde.replace(/:(\w+)/g, (_, p: string) => (p === 'empresaId' ? ids.x.id : idDaY(p, ids))));
      const tentativas = [...urls.map((url) => ({ url, corpo: caso.corpo?.(ids) ?? {} })), ...(caso.extras?.(ids) ?? [])];
      for (const t of tentativas) {
        const r =
          metodo === 'GET'
            ? await soX.get(t.url)
            : caso.upload
              ? await soX.upload(t.url, { nome: 'tentativa.pdf', conteudo: PDF, tipo: 'application/pdf' }, t.corpo)
              : await soX.post(t.url, t.corpo);
        expect(r.status, `${metodo} ${t.url} → ${r.status} ${JSON.stringify(r.body)}`).toBe(404);
        semRastroDaY(r.body);
        ataques++;
      }
    }
    expect(ataques).toBeGreaterThanOrEqual(20);
    expect({
      arquivosY: await prisma.arquivo.count({ where: { empresaId: ids.y.id } }),
      confirmacoesY: await prisma.confirmacaoRecebimento.count({ where: { entrega: { empresaId: ids.y.id } } }),
      pedidosY: await prisma.pedidoCliente.count({ where: { empresaId: ids.y.id } }),
      solicitacoesY: await prisma.solicitacaoDocumento.count({ where: { empresaId: ids.y.id } }),
      entregaY: await prisma.entrega.findUniqueOrThrow({ where: { id: ids.entregaY }, select: { pagamentoStatus: true, visualizadaEm: true, baixadaEm: true } }),
      notificacaoY: await prisma.notificacao.findUniqueOrThrow({ where: { id: ids.notificacaoY }, select: { lidaEm: true, leituraConfirmadaEm: true } }),
    }).toEqual(antes);
  });

  it('downloads de arquivos da Y com a sessão da X: 404 por qualquer caminho', async () => {
    for (const arq of [ids.arquivoGuiaY, ids.arquivoClienteY]) {
      for (const empresa of [ids.x.id, ids.y.id]) {
        for (const q of ['', '?inline=1']) expect((await soX.get(`/api/cliente/empresas/${empresa}/arquivos/${arq}${q}`)).status).toBe(404);
      }
      expect((await soX.get(`/api/interno/arquivos/${arq}`)).status).toBe(403);
    }
    // O arquivo é guardado com nome aleatório, fora da pasta pública: não há caminho adivinhável
    const a = await prisma.arquivo.findUniqueOrThrow({ where: { id: ids.arquivoGuiaY } });
    expect(a.chaveArmazenamento).toMatch(/^\d{4}\/\d{2}\/[0-9a-f]{48}$/);
    // (endereços fora da API caem na tela do portal ou em 404 — nunca no conteúdo do arquivo)
    for (const url of [`/${a.chaveArmazenamento}`, `/storage/${a.chaveArmazenamento}`, `/api/${a.chaveArmazenamento}`]) {
      const r = await soX.get(url);
      expect(String(r.headers['content-type'] ?? ''), url).not.toContain('pdf');
      expect(r.text ?? '', url).not.toContain('%PDF');
    }
  });

  it('alertas diários: um aviso por empresa (nunca um resumo misturando a X e a Y)', async () => {
    await executarAlertasDiarios(dataDia(2026, 12, 18)); // vencimento em 20/12: "vencimento próximo"
    await executarAlertasDiarios(dataDia(2026, 12, 21)); // venceu sem pagamento: "guia vencida"
    for (const tipo of ['VENCIMENTO_PROXIMO', 'GUIA_VENCIDA']) {
      const avisos = await prisma.notificacao.findMany({ where: { usuarioId: usuario.ambos, tipo } });
      expect(avisos.map((a) => a.empresaId).sort(), tipo).toEqual([ids.x.id, ids.y.id].sort());
      for (const a of avisos) {
        const [dela, outra] = a.empresaId === ids.x.id ? [ids.x, ids.y] : [ids.y, ids.x];
        expect(a.titulo).toContain(dela.razaoSocial);
        expect(`${a.titulo} ${a.mensagem} ${a.link}`).not.toContain(outra.razaoSocial);
        expect(a.link).toBe(`/empresas/${dela.id}`);
      }
      const soDaY = await prisma.notificacao.findMany({ where: { usuarioId: usuario.soY, tipo } });
      expect(soDaY.every((a) => a.empresaId === ids.y.id)).toBe(true);
    }
  });

  it('lista de empresas, painel, competências, calendário e Central da X não contêm nada da Y', async () => {
    const empresas = await soX.get('/api/cliente/empresas');
    expect(empresas.body.empresas.map((e: { id: string }) => e.id)).toEqual([ids.x.id]);
    for (const url of [
      `/api/cliente/empresas/${ids.x.id}`,
      `/api/cliente/empresas/${ids.x.id}/dashboard`,
      `/api/cliente/empresas/${ids.x.id}/competencias`,
      `/api/cliente/empresas/${ids.x.id}/calendario?de=2026-11-01&ate=2027-01-31`,
      `/api/cliente/empresas/${ids.x.id}/documentos`,
      `/api/cliente/empresas/${ids.x.id}/documentos/disponibilizados`,
      `/api/cliente/empresas/${ids.x.id}/rotinas/${ids.rotinaX}`,
      `/api/notificacoes?empresaId=${ids.x.id}`,
      `/api/auth/me`,
    ]) {
      const r = await soX.get(url);
      expect(r.status, url).toBe(200);
      semRastroDaY(r.body);
    }
    // O calendário da X tem os eventos da X (a guia publicada) — e só dela
    const cal = await soX.get(`/api/cliente/empresas/${ids.x.id}/calendario?de=2026-11-01&ate=2027-01-31`);
    expect(cal.body.length).toBeGreaterThan(0);
  });

  // ─────────── 2. Perfil por empresa e usuário de duas empresas ───────────

  it('usuário de duas empresas: o perfil muda conforme a empresa aberta', async () => {
    const me = await ambos.get('/api/auth/me');
    const caps = (id: string) => me.body.empresas.find((e: { id: string }) => e.id === id).capacidades as string[];
    expect(caps(ids.x.id)).toContain('documento.enviar');
    expect(caps(ids.y.id)).not.toContain('documento.enviar');
    expect(caps(ids.y.id)).toContain('entrega.visualizar');
    // Na X (Responsável) envia documento; na Y (Financeiro) não — 403, a empresa é dele
    expect((await ambos.upload(`/api/cliente/empresas/${ids.x.id}/solicitacoes/${ids.solicitacaoX}/arquivos`, { nome: 'extrato-x.pdf', conteudo: PDF })).status).toBe(201);
    expect((await ambos.upload(`/api/cliente/empresas/${ids.y.id}/solicitacoes/${ids.solicitacaoY}/arquivos`, { nome: 'extrato.pdf', conteudo: PDF })).status).toBe(403);
    expect((await ambos.get(`/api/cliente/empresas/${ids.y.id}/documentos`)).status).toBe(403);
    expect((await ambos.get(`/api/cliente/empresas/${ids.y.id}/documentos/disponibilizados`)).status).toBe(200);
  });

  it('usuário de duas empresas: na X só vê a X; na Y só vê a Y (telas e notificações)', async () => {
    const rastros = (e: Ids['x'], extras: string[]) => [e.id, e.cnpj, e.razaoSocial, ...extras];
    const naoContem = (corpo: unknown, valores: string[]) => {
      const t = JSON.stringify(corpo);
      for (const v of valores) expect(t).not.toContain(v);
    };
    for (const [aberta, outra, outrosIds] of [
      [ids.x, ids.y, [ids.rotinaY, ids.entregaY, ids.arquivoGuiaY]],
      [ids.y, ids.x, [ids.rotinaX, ids.entregaX]],
    ] as const) {
      for (const url of [`/api/cliente/empresas/${aberta.id}/dashboard`, `/api/cliente/empresas/${aberta.id}/calendario?de=2026-11-01&ate=2027-01-31`, `/api/cliente/empresas/${aberta.id}/documentos/disponibilizados`]) {
        const r = await ambos.get(url);
        expect(r.status, url).toBe(200);
        naoContem(r.body, rastros(outra, [...outrosIds]));
      }
      const n = await ambos.get(`/api/notificacoes?empresaId=${aberta.id}`);
      expect(n.status).toBe(200);
      expect(n.body.itens.length).toBeGreaterThan(0);
      for (const item of n.body.itens) {
        expect(item.empresaId === null || item.empresaId === aberta.id).toBe(true);
        if (item.empresaId) {
          expect(item.titulo).toContain(aberta.razaoSocial);
          expect(item.empresa).toEqual({ id: aberta.id, razaoSocial: aberta.razaoSocial });
        }
      }
      naoContem(n.body, rastros(outra, []));
      const c = await ambos.get(`/api/notificacoes/contagem?empresaId=${aberta.id}`);
      const esperado = await prisma.notificacao.count({ where: { usuarioId: usuario.ambos, lidaEm: null, OR: [{ empresaId: null }, { empresaId: aberta.id }] } });
      expect(c.body.naoLidas).toBe(esperado);
    }
    // Sem empresa aberta: só os avisos gerais da conta (nunca uma lista juntando empresas)
    const geral = await ambos.get('/api/notificacoes');
    expect(geral.body.itens.every((i: { empresaId: string | null }) => i.empresaId === null)).toBe(true);
  });

  // ─────────── 3. Notificações e e-mails ───────────

  it('notificação/e-mail de guia da X não chega a quem é só da Y; um aviso por empresa, com o nome dela, sem anexo', async () => {
    const guiaX = await prisma.notificacao.findMany({ where: { tipo: 'ENTREGA_DISPONIVEL', empresaId: ids.x.id } });
    expect(guiaX.map((n) => n.usuarioId).sort()).toEqual([usuario.soX, usuario.ambos, usuario.removido].sort());
    expect(guiaX.every((n) => n.titulo.includes(ids.x.razaoSocial))).toBe(true);
    const guiaY = await prisma.notificacao.findMany({ where: { tipo: 'ENTREGA_DISPONIVEL', empresaId: ids.y.id } });
    expect(guiaY.map((n) => n.usuarioId).sort()).toEqual([usuario.soY, usuario.ambos].sort());
    // Documentos pedidos à Y: o Financeiro (ambos, na Y) não tem 'documento.enviar' → não recebe
    const docsY = await prisma.notificacao.findMany({ where: { tipo: 'DOCUMENTO_SOLICITADO', empresaId: ids.y.id } });
    expect(docsY.map((n) => n.usuarioId)).toEqual([usuario.soY]);
    // "E-mail" (canal): mesmos destinatários, título com a empresa, só aviso + link (sem anexo)
    const emailsX = enviados.filter((e) => e.msg.tipo === 'ENTREGA_DISPONIVEL' && e.msg.titulo.includes(ids.x.razaoSocial));
    expect(emailsX.map((e) => e.usuarioId).sort()).toEqual([usuario.soX, usuario.ambos, usuario.removido].sort());
    for (const e of enviados) expect(Object.keys(e.msg).sort()).toEqual(['link', 'mensagem', 'tipo', 'titulo']); // o título do portal (D553) não vai no e-mail
    expect(enviados.filter((e) => e.usuarioId === usuario.soY && JSON.stringify(e.msg).includes(ids.x.razaoSocial))).toEqual([]);
  });

  it('cliente não lê nem marca notificação de outra pessoa ou de empresa sem acesso (404)', async () => {
    const deY = await prisma.notificacao.findFirstOrThrow({ where: { usuarioId: usuario.soY, empresaId: ids.y.id } });
    expect((await soX.post(`/api/notificacoes/${deY.id}/lida`)).status).toBe(404);
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: deY.id } })).lidaEm).toBeNull();
    expect((await soX.get(`/api/notificacoes?empresaId=${ids.y.id}`)).status).toBe(404);
    expect((await soX.get(`/api/notificacoes/contagem?empresaId=${ids.y.id}`)).status).toBe(404);
    expect((await soX.post(`/api/notificacoes/ler-todas?empresaId=${ids.y.id}`)).status).toBe(404);
  });

  // ─────────── 4. Vínculo removido ───────────

  it('vínculo removido: a sessão aberta perde o acesso no pedido seguinte e para de receber avisos', async () => {
    expect((await removido.get(`/api/cliente/empresas/${ids.x.id}/dashboard`)).status).toBe(200);
    const antigas = await prisma.notificacao.count({ where: { usuarioId: usuario.removido, empresaId: ids.x.id } });
    expect(antigas).toBeGreaterThan(0);
    expect((await admin.post(`/api/interno/vinculos/${vinculoRemovido}/revogar`, { motivo: 'Saiu da empresa (teste)' })).status).toBe(200);

    // Mesma sessão, pedido seguinte
    expect((await removido.get(`/api/cliente/empresas/${ids.x.id}/dashboard`)).status).toBe(404);
    expect((await removido.get(`/api/cliente/empresas/${ids.x.id}/arquivos/${(await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ids.entregaX } })).id}`)).status).toBe(404);
    expect((await removido.get('/api/auth/me')).body.empresas).toEqual([]);
    expect((await removido.get('/api/cliente/empresas')).body.empresas).toEqual([]);
    // As notificações antigas da X somem da tela dele (continuam no banco, para auditoria)
    expect((await removido.get(`/api/notificacoes?empresaId=${ids.x.id}`)).status).toBe(404);
    const lista = await removido.get('/api/notificacoes');
    expect(lista.body.itens.filter((i: { empresaId: string | null }) => i.empresaId === ids.x.id)).toEqual([]);
    expect((await removido.get('/api/notificacoes/contagem')).body.naoLidas).toBe(0);

    // Nova guia da X: não recebe aviso nem "e-mail"
    await esperarEnvios();
    enviados.length = 0;
    const r = await fiscal.upload(`/api/interno/rotinas/${ids.rotinaX}/entregas`, { nome: 'recibo.pdf', conteudo: dasDe(ids.x.cnpj, ids.x.razaoSocial) }, { tipo: 'RECIBO', titulo: 'Recibo de entrega' });
    expect(r.status).toBe(201);
    await esperarEnvios();
    expect(await prisma.notificacao.count({ where: { usuarioId: usuario.removido, empresaId: ids.x.id } })).toBe(antigas);
    expect(enviados.map((e) => e.usuarioId)).not.toContain(usuario.removido);
    expect(enviados.map((e) => e.usuarioId).sort()).toEqual([usuario.soX, usuario.ambos].sort());
  });

  it('notificar confere o vínculo na hora: aviso da X para quem só é da Y é descartado', async () => {
    const { notificar } = await import('../src/modules/notificacoes/notificacoes.service');
    await notificar([usuario.soY, usuario.soX], { tipo: 'SISTEMA', titulo: 'Aviso de teste', mensagem: 'x', empresaId: ids.x.id, capacidade: 'entrega.visualizar' });
    const n = await prisma.notificacao.findMany({ where: { titulo: { startsWith: 'Aviso de teste' } } });
    expect(n.map((i) => i.usuarioId)).toEqual([usuario.soX]);
    expect(n[0].titulo).toBe(`Aviso de teste — ${ids.x.razaoSocial}`);
  });

  // ─────────── 5. Proteção na entrada de documentos ───────────

  it('equipe: guia com CNPJ da Y publicada na X é BLOQUEADA, com mensagem clara e CNPJ oculto', async () => {
    const antes = await prisma.entrega.count({ where: { empresaId: ids.x.id } });
    const r = await fiscal.upload(`/api/interno/rotinas/${ids.rotinaX}/entregas`, { nome: 'das-errado.pdf', conteudo: dasDe(ids.y.cnpj, ids.y.razaoSocial) }, { tipo: 'GUIA', titulo: 'DAS 11/2026' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('CNPJ_DE_OUTRA_EMPRESA');
    expect(r.body.erro).toContain('Publicação bloqueada');
    expect(r.body.erro).toContain(ids.x.razaoSocial);
    expect(r.body.erro).toContain(ocultarCnpj(ids.x.cnpj));
    expect(r.body.erro).toContain(ocultarCnpj(ids.y.cnpj));
    expect(r.body.erro).not.toContain(ids.y.cnpj);
    expect(r.body.erro).not.toContain(formatarCnpj(ids.y.cnpj));
    expect(await prisma.entrega.count({ where: { empresaId: ids.x.id } })).toBe(antes);
    const aud = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'documento.cnpj_bloqueado', empresaId: ids.x.id } });
    expect(aud.depois).toContain(ocultarCnpj(ids.y.cnpj));
    expect(aud.depois).not.toContain(ids.y.cnpj);
    // "Pronta para envio" também passa pela mesma checagem
    const pronta = await fiscal.upload(`/api/interno/rotinas/${ids.rotinaX}/entregas`, { nome: 'das-errado.pdf', conteudo: dasDe(ids.y.cnpj, ids.y.razaoSocial) }, { tipo: 'GUIA', titulo: 'DAS', prontaParaEnvio: 'true' });
    expect(pronta.status).toBe(422);
    // PDF da própria X e PDF sem CNPJ legível seguem normalmente
    expect((await fiscal.upload(`/api/interno/rotinas/${ids.rotinaX}/entregas`, { nome: 'das-x.pdf', conteudo: dasDe(ids.x.cnpj, ids.x.razaoSocial) }, { tipo: 'GUIA', titulo: 'DAS', prontaParaEnvio: 'true' })).status).toBe(201);
    expect((await fiscal.upload(`/api/interno/rotinas/${ids.rotinaX}/entregas`, { nome: 'calculo.pdf', conteudo: PDF }, { tipo: 'CALCULO', titulo: 'Memória de cálculo', prontaParaEnvio: 'true' })).status).toBe(201);
  });

  it('equipe: o vínculo manual na conferência também bloqueia PDF com CNPJ de outra empresa', async () => {
    const lote = await admin.post('/api/interno/lotes', { nome: 'Isolamento' });
    const t = await admin.garantirCsrf();
    const envio = await admin.agente
      .post(`/api/interno/lotes/${lote.body.id}/arquivos`)
      .set('X-CSRF-Token', t)
      .field('caminhos', JSON.stringify(['Fiscal/documento sem padrao.pdf']))
      .attach('arquivo', dasDe(ids.y.cnpj, ids.y.razaoSocial, 54321), { filename: 'documento sem padrao.pdf', contentType: 'application/octet-stream' });
    const itemId = envio.body.resultados[0].itemId as string;
    expect(itemId).toBeTruthy();
    // D529 — quem vincula é o Supervisor ou o Administrador
    expect((await fiscal.post(`/api/interno/conferencia/${itemId}/vincular`, { rotinaCompetenciaId: ids.rotinaY })).status).toBe(403);
    const r = await admin.post(`/api/interno/conferencia/${itemId}/vincular`, { rotinaCompetenciaId: ids.rotinaX });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('CNPJ_DE_OUTRA_EMPRESA');
    expect((await prisma.itemConferencia.findUniqueOrThrow({ where: { id: itemId } })).status).not.toBe('VINCULADO');
    // Para a empresa certa (Y), o vínculo funciona
    expect((await admin.post(`/api/interno/conferencia/${itemId}/vincular`, { rotinaCompetenciaId: ids.rotinaY })).status).toBe(200);
  });

  it('cliente: PDF com CNPJ de outra empresa pede confirmação explícita (não bloqueia) e tudo vai para a auditoria', async () => {
    const url = `/api/cliente/empresas/${ids.x.id}/solicitacoes/${ids.solicitacaoX}/arquivos`;
    const arquivosAntes = await prisma.arquivo.count({ where: { empresaId: ids.x.id } });
    const pdfY = { nome: 'nota-fornecedor.pdf', conteudo: dasDe(ids.y.cnpj, ids.y.razaoSocial), tipo: 'application/pdf' };
    const sem = await soX.upload(url, pdfY);
    expect(sem.status).toBe(422);
    expect(sem.body.codigo).toBe('CNPJ_DE_OUTRA_EMPRESA');
    expect(sem.body.detalhes).toEqual({ cnpjsEncontrados: [ocultarCnpj(ids.y.cnpj)], empresa: { razaoSocial: ids.x.razaoSocial, cnpj: ocultarCnpj(ids.x.cnpj) } });
    expect(sem.body.erro).not.toContain(ids.y.cnpj);
    expect(await prisma.arquivo.count({ where: { empresaId: ids.x.id } })).toBe(arquivosAntes); // nada gravado
    expect(await prisma.auditLog.count({ where: { acao: 'documento.cnpj_divergente_avisado', empresaId: ids.x.id } })).toBe(1);

    const com = await soX.upload(url, pdfY, { confirmarCnpjDivergente: 'true' });
    expect(com.status).toBe(201);
    const aud = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'documento.enviado', entidadeId: com.body.id } });
    expect(JSON.parse(aud.depois!)).toMatchObject({ enviadoPara: { razaoSocial: ids.x.razaoSocial, cnpj: ocultarCnpj(ids.x.cnpj) }, cnpjDoArquivo: 'OUTRO_CNPJ', cnpjsEncontrados: [ocultarCnpj(ids.y.cnpj)], envioConfirmadoPeloCliente: true });

    // Envio avulso: mesma regra
    const avulso = `/api/cliente/empresas/${ids.x.id}/documentos/avulso`;
    expect((await soX.upload(avulso, pdfY, { rotinaCompetenciaId: ids.rotinaX, descricao: 'Nota do fornecedor' })).status).toBe(422);
    expect((await soX.upload(avulso, pdfY, { rotinaCompetenciaId: ids.rotinaX, descricao: 'Nota do fornecedor', confirmarCnpjDivergente: 'true' })).status).toBe(201);

    // PDF da própria empresa: segue direto, e a auditoria registra para qual empresa foi
    const proprio = await soX.upload(url, { nome: 'extrato-x.pdf', conteudo: dasDe(ids.x.cnpj, ids.x.razaoSocial), tipo: 'application/pdf' });
    expect(proprio.status).toBe(201);
    const audProprio = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'documento.enviado', entidadeId: proprio.body.id } });
    expect(JSON.parse(audProprio.depois!)).toMatchObject({ enviadoPara: { razaoSocial: ids.x.razaoSocial }, cnpjDoArquivo: 'CONFERE' });
  });

  it('pedido de acesso a um CNPJ existente não revela a empresa (mesma resposta de um CNPJ inexistente)', async () => {
    const existente = await soX.post('/api/cliente/vinculos/solicitar', { cnpj: ids.y.cnpj });
    const inexistente = await soX.post('/api/cliente/vinculos/solicitar', { cnpj: cnpjTeste() });
    expect(existente.status).toBe(inexistente.status);
    expect(existente.body).toEqual(inexistente.body);
    expect(JSON.stringify(existente.body)).not.toContain(ids.y.razaoSocial);
    // E o pedido em análise não dá acesso
    expect((await soX.get(`/api/cliente/empresas/${ids.y.id}`)).status).toBe(404);
    const meus = await soX.get('/api/cliente/vinculos');
    expect(JSON.stringify(meus.body)).not.toContain(ids.y.razaoSocial);
  });
});
