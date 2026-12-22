import { prisma } from './lib/prisma';
import { env } from './config/env';
import { gerarHashSenha } from './modules/auth/senha';
import { problemasSenha } from '../../shared/dominio';
import { garantirCatalogoPadrao } from './modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from './modules/documentos/catalogo';
import { garantirPadroesIniciais } from './modules/lotes/padroes.service';
import { garantirTiposEntregaIniciais } from './modules/entregas/tiposEntrega.service';
import { garantirFeriadosNacionais, recalcularDatasRecomendadas } from './modules/preventivo/preventivo.service';
import { hoje } from './lib/datas';

/**
 * Executado ao iniciar o servidor:
 * - cria o administrador inicial (ADMIN_EMAIL/ADMIN_SENHA_INICIAL) se não houver nenhum;
 * - cria os feriados nacionais do ano atual e do próximo (uma vez por ano) e preenche a data recomendada
 *   das rotinas abertas antes do calendário preventivo.
 */
export async function bootstrap() {
  await garantirCatalogoPadrao();
  await garantirTiposDocumentoPadrao();
  await garantirPadroesIniciais();
  await garantirTiposEntregaIniciais();
  const ano = hoje().getUTCFullYear();
  await garantirFeriadosNacionais([ano, ano + 1]);
  await recalcularDatasRecomendadas({ somenteSemData: true });
  await criarAdminInicial();
}

async function criarAdminInicial() {
  const existeAdmin = await prisma.usuario.count({ where: { tipo: 'INTERNO', perfilInterno: 'ADMIN' } });
  if (existeAdmin > 0) return;
  if (!env.ADMIN_EMAIL || !env.ADMIN_SENHA_INICIAL) {
    console.warn('[bootstrap] Nenhum administrador cadastrado. Defina ADMIN_EMAIL e ADMIN_SENHA_INICIAL no .env.');
    return;
  }
  const problemas = problemasSenha(env.ADMIN_SENHA_INICIAL);
  if (problemas.length) {
    console.error(`[bootstrap] ADMIN_SENHA_INICIAL fraca: deve ${problemas.join(', ')}.`);
    return;
  }
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const existente = await prisma.usuario.findUnique({ where: { email } });
  if (existente) {
    console.error(`[bootstrap] O e-mail ${email} já pertence a outro usuário; administrador não criado.`);
    return;
  }
  await prisma.usuario.create({
    data: {
      nome: env.ADMIN_NOME ?? 'Administrador GCF',
      email,
      senhaHash: await gerarHashSenha(env.ADMIN_SENHA_INICIAL),
      tipo: 'INTERNO',
      perfilInterno: 'ADMIN',
      status: 'ATIVO',
      senhaAlteradaEm: new Date(),
    },
  });
  console.info(`[bootstrap] Administrador inicial criado: ${email}. Troque a senha no primeiro acesso.`);
}
