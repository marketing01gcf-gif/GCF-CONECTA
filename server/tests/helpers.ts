import request from 'supertest';
import type { Express } from 'express';
import { PrismaClient } from '@prisma/client';
import { criarApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { gerarHashSenha } from '../src/modules/auth/senha';
import { montarBusca } from '../src/modules/empresas/empresas.service';
import { calcularDigitosCnpj } from '../../shared/cnpj';
import { contextoDoTipo, type ContextoLogin } from '../../shared/dominio';
import { limparCacheConfig } from '../src/modules/config/config.service';

export const SENHA_PADRAO = 'SenhaForte123';

/** PDF mínimo válido (assinatura %PDF) para testes de upload. */
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

let app: Express | null = null;
export function obterApp(): Express {
  if (!app) app = criarApp();
  return app;
}

/** Cliente HTTP com cookies persistentes e token CSRF automático. */
export class ClienteHttp {
  agente = request.agent(obterApp());
  csrf: string | null = null;

  async garantirCsrf() {
    if (!this.csrf) {
      const r = await this.agente.get('/api/auth/csrf');
      this.csrf = r.body.csrfToken;
    }
    return this.csrf!;
  }

  get(url: string) {
    return this.agente.get(url);
  }

  async post(url: string, corpo?: object) {
    const t = await this.garantirCsrf();
    return this.agente.post(url).set('X-CSRF-Token', t).send(corpo ?? {});
  }

  async patch(url: string, corpo?: object) {
    const t = await this.garantirCsrf();
    return this.agente.patch(url).set('X-CSRF-Token', t).send(corpo ?? {});
  }

  async put(url: string, corpo?: object) {
    const t = await this.garantirCsrf();
    return this.agente.put(url).set('X-CSRF-Token', t).send(corpo ?? {});
  }

  async delete(url: string) {
    const t = await this.garantirCsrf();
    return this.agente.delete(url).set('X-CSRF-Token', t);
  }

  /** Upload multipart com campos adicionais. */
  async upload(url: string, arquivo: { nome: string; conteudo: Buffer; tipo?: string }, campos: Record<string, string> = {}) {
    const t = await this.garantirCsrf();
    let r = this.agente.post(url).set('X-CSRF-Token', t);
    for (const [k, v] of Object.entries(campos)) r = r.field(k, v);
    return r.attach('arquivo', arquivo.conteudo, { filename: arquivo.nome, contentType: arquivo.tipo ?? 'application/octet-stream' });
  }

  /** Entra pela tela certa do usuário (8.2): equipe para internos, cliente para os demais. */
  async login(email: string, senha = SENHA_PADRAO, contexto?: ContextoLogin) {
    const tipo = (await prisma.usuario.findUnique({ where: { email }, select: { tipo: true } }))?.tipo;
    const r = await this.post('/api/auth/login', { email, senha, contexto: contexto ?? contextoDoTipo(tipo ?? 'EXTERNO') });
    if (r.status !== 200) throw new Error(`Login falhou para ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    return this;
  }
}

export async function logar(email: string, senha = SENHA_PADRAO) {
  return new ClienteHttp().login(email, senha);
}

/**
 * Cliente só da limpeza, com UMA conexão. `PRAGMA foreign_keys` vale para a conexão em que roda, e o cliente do sistema
 * tem várias: por ele, o "desligar" ia para uma conexão e parte dos DELETE para outra, quando ainda havia consulta de fundo
 * do teste anterior ("FOREIGN KEY constraint failed", de vez em quando), e uma conexão do sistema podia ficar com as chaves
 * desligadas pelo resto do arquivo de teste. Teste: `limparBanco.test.ts`.
 */
let clienteDaLimpeza: PrismaClient | null = null;
function limpeza(): PrismaClient {
  if (!clienteDaLimpeza) {
    const url = process.env.DATABASE_URL!;
    clienteDaLimpeza = new PrismaClient({ datasources: { db: { url: `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` } }, log: ['error'] });
  }
  return clienteDaLimpeza;
}

/** Apaga todos os dados. As chaves estrangeiras ficam desligadas só durante a limpeza, e só na conexão dela. */
export async function limparBanco() {
  const db = limpeza();
  const tabelas = await db.$queryRawUnsafe<{ name: string }[]>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_prisma%' AND name NOT LIKE 'sqlite_%'",
  );
  await db.$executeRawUnsafe('PRAGMA foreign_keys = OFF');
  try {
    for (const t of tabelas) await db.$executeRawUnsafe(`DELETE FROM "${t.name}"`);
  } finally {
    await db.$executeRawUnsafe('PRAGMA foreign_keys = ON');
  }
  limparCacheConfig();
}

let hashPadrao: string | null = null;
async function hash() {
  if (!hashPadrao) hashPadrao = await gerarHashSenha(SENHA_PADRAO);
  return hashPadrao;
}

export async function criarUsuario(dados: { email: string; nome?: string; tipo?: 'INTERNO' | 'EXTERNO'; perfilInterno?: string; status?: string }) {
  return prisma.usuario.create({
    data: {
      email: dados.email,
      nome: dados.nome ?? dados.email.split('@')[0],
      senhaHash: await hash(),
      tipo: dados.tipo ?? 'EXTERNO',
      perfilInterno: dados.tipo === 'INTERNO' ? (dados.perfilInterno ?? 'FISCAL') : null,
      status: dados.status ?? 'ATIVO',
      termoVersao: '2026-11',
      termoAceitoEm: new Date(),
    },
  });
}

let seqCnpj = 1000;
export function cnpjTeste(): string {
  const base = `${String(seqCnpj++).padStart(8, '0')}0001`;
  return base + calcularDigitosCnpj(base);
}

export async function criarEmpresa(dados: { razaoSocial: string; cnpj?: string; grupoId?: string | null; responsavelFiscalId?: string | null; regime?: string; ativa?: boolean }) {
  const cnpj = dados.cnpj ?? cnpjTeste();
  return prisma.empresa.create({
    data: {
      razaoSocial: dados.razaoSocial,
      cnpj,
      regime: dados.regime ?? 'SIMPLES_NACIONAL',
      uf: 'MA',
      municipio: 'São Luís',
      grupoId: dados.grupoId ?? null,
      responsavelFiscalId: dados.responsavelFiscalId ?? null,
      ativa: dados.ativa ?? true,
      busca: montarBusca({ razaoSocial: dados.razaoSocial, cnpj }),
    },
  });
}

export async function vincular(usuarioId: string, empresa: { id: string; cnpj: string }, perfil = 'RESPONSAVEL', status = 'APROVADO') {
  return prisma.vinculoUsuarioEmpresa.create({
    data: { usuarioId, empresaId: empresa.id, cnpj: empresa.cnpj, perfil, status, origem: 'ESCRITORIO', aprovadoEm: new Date() },
  });
}

/**
 * O cliente abre (baixa) os documentos publicados de uma rotina — pré-requisito do "Confirmar recebimento"
 * (abrir/baixar não confirma sozinho; o botão só aparece depois da abertura).
 */
export async function abrirEntregasDaRotina(cliente: ClienteHttp, empresaId: string, rotinaId: string) {
  const arquivos = await prisma.arquivo.findMany({ where: { empresaId, entrega: { rotinaCompetenciaId: rotinaId, canceladaEm: null, substituidaEm: null } } });
  for (const a of arquivos) await cliente.get(`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`);
}
