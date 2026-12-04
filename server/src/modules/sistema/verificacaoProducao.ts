import fs from 'node:fs';
import path from 'node:path';
import { arquivoDoBanco, dentroDe, problemasPastasDeDados } from '../../lib/pastasDados';

/**
 * `npm run verificar-producao` (D216): confere a configuração de produção e lista OK / AVISO / PROBLEMA.
 * Recebe os valores já lidos (do .env e do ambiente) — não importa config/env.ts, que encerraria o processo
 * com configuração inválida. NUNCA devolve valores secretos (chave, senhas, usuário e e-mails).
 */

export const DOMINIO_PRODUCAO = 'conecta.grupoconceitofiscal.app.br';

/** Chave usada só nos testes automatizados (vitest.config.ts): nunca serve para produção. */
const CHAVE_DOS_TESTES = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const DISCO_MINIMO_BYTES = 1024 ** 3;
const DISCO_MINIMO_PERCENTUAL = 10;

export type Situacao = 'OK' | 'AVISO' | 'PROBLEMA';
export interface ItemVerificacao {
  situacao: Situacao;
  item: string;
  detalhe: string;
}

type Valores = Record<string, string | undefined>;

const vazio = (v: string | undefined) => v === undefined || v.trim() === '';
const pendente = (v: string | undefined) => !!v && /PENDENTE/i.test(v);
const ligado = (v: string | undefined, padrao: boolean) => (vazio(v) ? padrao : ['1', 'true', 'sim', 'yes'].includes(v!.trim().toLowerCase()));
const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} GB`;

function podeEscrever(pasta: string): boolean {
  const teste = path.join(pasta, `.verificar-producao-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(teste, 'ok');
    fs.rmSync(teste, { force: true });
    return true;
  } catch {
    return false;
  }
}

function existenteMaisProxima(alvo: string): string | null {
  let d = path.resolve(alvo);
  for (;;) {
    if (fs.existsSync(d)) return d;
    const acima = path.dirname(d);
    if (acima === d) return null;
    d = acima;
  }
}

export async function verificarConfiguracao(v: Valores, op: { aplicacao: string[] }): Promise<ItemVerificacao[]> {
  const itens: ItemVerificacao[] = [];
  const add = (situacao: Situacao, item: string, detalhe: string) => itens.push({ situacao, item, detalhe });

  // Valores ainda marcados como PENDENTE (só os NOMES das variáveis)
  const comPendente = Object.entries(v).filter(([k, val]) => /^[A-Z][A-Z0-9_]*$/.test(k) && pendente(val)).map(([k]) => k);
  if (comPendente.length) add('PROBLEMA', 'Valores PENDENTE', `Ainda marcados como PENDENTE: ${comPendente.join(', ')}.`);

  // 1. Ambiente
  if (v.NODE_ENV === 'production') add('OK', 'NODE_ENV', 'production');
  else add('PROBLEMA', 'NODE_ENV', `Deve ser "production" (está "${v.NODE_ENV ?? 'não definido'}").`);

  // 2. Endereço
  let url: URL | null = null;
  try {
    url = v.APP_URL ? new URL(v.APP_URL.trim()) : null;
  } catch {
    url = null;
  }
  if (url && url.protocol === 'https:' && url.hostname === DOMINIO_PRODUCAO) add('OK', 'APP_URL', `https://${DOMINIO_PRODUCAO}`);
  else if (!url) add('PROBLEMA', 'APP_URL', `Não definida ou inválida. Use https://${DOMINIO_PRODUCAO}`);
  else if (url.protocol !== 'https:') add('PROBLEMA', 'APP_URL', `Precisa começar com https:// (use https://${DOMINIO_PRODUCAO}).`);
  else add('PROBLEMA', 'APP_URL', `O endereço de produção é https://${DOMINIO_PRODUCAO} (está ${url.origin}).`);

  // 3. Cookie seguro
  if (ligado(v.COOKIE_SECURE, true)) add('OK', 'COOKIE_SECURE', vazio(v.COOKIE_SECURE) ? 'true (padrão)' : 'true');
  else add('PROBLEMA', 'COOKIE_SECURE', 'Deve ser true em produção (sessão só por HTTPS).');

  // 4. Chave de criptografia (nunca mostrada)
  const chave = v.CHAVE_CRIPTOGRAFIA?.trim() ?? '';
  const gerar = `gere com: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" e guarde no cofre de senhas`;
  if (!chave || pendente(chave)) add('PROBLEMA', 'CHAVE_CRIPTOGRAFIA', `Não definida — ${gerar}.`);
  else if (chave === CHAVE_DOS_TESTES) add('PROBLEMA', 'CHAVE_CRIPTOGRAFIA', `É a chave dos testes automatizados — ${gerar}.`);
  else {
    const bytes = Buffer.from(chave, 'base64');
    const base64Valido = bytes.toString('base64') === chave;
    const distintos = new Set(bytes).size;
    if (base64Valido && bytes.length === 32 && distintos >= 16) add('OK', 'CHAVE_CRIPTOGRAFIA', 'definida (32 bytes aleatórios em base64; valor não mostrado)');
    else add('PROBLEMA', 'CHAVE_CRIPTOGRAFIA', `Definida, mas fraca (não são 32 bytes aleatórios em base64) — ${gerar}. Trocar a chave depois do primeiro uso invalida os MFA já ativados.`);
  }

  // 5. Banco, arquivos e backups fora da pasta da aplicação
  const pastas = { DATABASE_URL: v.DATABASE_URL ?? '', STORAGE_DIR: v.STORAGE_DIR ?? '', BACKUP_DIR: v.BACKUP_DIR ?? '' };
  const problemas = problemasPastasDeDados(pastas, op.aplicacao);
  const arquivoBanco = arquivoDoBanco(pastas.DATABASE_URL);
  const backupDentroDosArquivos =
    !problemas.some((x) => x.variavel !== 'DATABASE_URL') && !!pastas.STORAGE_DIR && !!pastas.BACKUP_DIR && dentroDe(pastas.BACKUP_DIR, pastas.STORAGE_DIR);
  for (const variavel of ['DATABASE_URL', 'STORAGE_DIR', 'BACKUP_DIR'] as const) {
    const p = problemas.find((x) => x.variavel === variavel);
    if (p) add('PROBLEMA', variavel, p.mensagem);
    else if (variavel === 'BACKUP_DIR' && backupDentroDosArquivos) add('PROBLEMA', variavel, 'Não pode ficar dentro de STORAGE_DIR (o backup copiaria a si mesmo).');
    else if (variavel === 'DATABASE_URL' && arquivoBanco === null) add('AVISO', variavel, 'Banco que não é arquivo SQLite (ex.: PostgreSQL): o backup do portal não cobre esse banco; use o backup do provedor.');
    else add('OK', variavel, `${variavel === 'DATABASE_URL' ? arquivoBanco : pastas[variavel]} (absoluto, fora da pasta da aplicação)`);
  }

  // 6. E-mails
  const modo = (v.ENVIO_EMAILS?.trim().toLowerCase() || (ligado(v.EMAIL_ATIVO, false) ? 'ligado' : 'desligado')) as string;
  if (!['desligado', 'teste', 'ligado'].includes(modo)) add('PROBLEMA', 'ENVIO_EMAILS', `Valor inválido ("${modo}"): use desligado, teste ou ligado.`);
  else if (modo === 'desligado') add('OK', 'ENVIO_EMAILS', 'desligado (recomendado no primeiro deploy)');
  else {
    add('AVISO', 'ENVIO_EMAILS', `Está "${modo}". No PRIMEIRO deploy deixe "desligado"; depois "teste" (com EMAIL_TESTE) e só então "ligado".`);
    if (vazio(v.SMTP_HOST)) add('PROBLEMA', 'SMTP_HOST', `ENVIO_EMAILS="${modo}" sem SMTP_HOST: nenhum e-mail vai sair.`);
    if (modo === 'teste' && vazio(v.EMAIL_TESTE)) add('PROBLEMA', 'EMAIL_TESTE', 'Modo teste sem EMAIL_TESTE: nenhum e-mail vai sair.');
  }

  // 7. Cloudflare e proxies
  if (ligado(v.ATRAS_DO_CLOUDFLARE, false)) add('OK', 'ATRAS_DO_CLOUDFLARE', 'true (IP real do visitante pelo CF-Connecting-IP, só vindo do Cloudflare)');
  else add('PROBLEMA', 'ATRAS_DO_CLOUDFLARE', 'Deve ser true: com o proxy do Cloudflare ligado, sem ela o rate limit e a auditoria veriam o IP do Cloudflare.');
  const proxies = vazio(v.TRUST_PROXY) ? 1 : Number.parseInt(v.TRUST_PROXY!, 10);
  if (proxies === 0 || proxies === 1) add('OK', 'TRUST_PROXY', `${proxies} (${proxies === 1 ? 'há um proxy da hospedagem na frente do Node: Nginx na VPS ou o da Hostinger' : 'o Node recebe as conexões direto'})`);
  else add('AVISO', 'TRUST_PROXY', `${v.TRUST_PROXY}: confira — deve ser o número de proxies DA HOSPEDAGEM na frente do Node (normalmente 1). Um valor alto demais deixa o IP ser forjado.`);

  // 8. Rotinas e backup automático
  if (ligado(v.JOBS_ATIVOS, true)) add('OK', 'JOBS_ATIVOS', 'true (alertas, limpezas e backup automático rodam)');
  else add('AVISO', 'JOBS_ATIVOS', 'false: alertas de prazo, limpezas e o backup automático NÃO rodam.');
  if (ligado(v.BACKUP_AUTOMATICO, false)) add('OK', 'BACKUP_AUTOMATICO', 'true (backup todo dia às 01:30; precisa de JOBS_ATIVOS=true)');
  else add('AVISO', 'BACKUP_AUTOMATICO', 'false: sem backup diário automático — ligue, ou agende "npm run backup" no painel. Backup diário é obrigatório antes do piloto.');
  if (!vazio(v.ADMIN_SENHA_INICIAL)) add('AVISO', 'ADMIN_SENHA_INICIAL', 'Definida (valor não mostrado): apague depois do primeiro acesso do administrador.');

  // 9. Permissão de escrita e espaço em disco
  const pastasDados = [
    ['pasta do banco', arquivoBanco ? path.dirname(arquivoBanco) : null],
    ['STORAGE_DIR', pastas.STORAGE_DIR || null],
    ['BACKUP_DIR', pastas.BACKUP_DIR || null],
  ] as const;
  let paraDisco: string | null = null;
  for (const [nome, pasta] of pastasDados) {
    if (!pasta || !path.isAbsolute(pasta) || pendente(pasta)) continue;
    if (fs.existsSync(pasta)) {
      paraDisco ??= pasta;
      if (podeEscrever(pasta)) add('OK', `Escrita: ${nome}`, `${pasta} (gravação testada)`);
      else add('PROBLEMA', `Escrita: ${nome}`, `${pasta}: o portal não consegue gravar aqui (permissão).`);
    } else {
      const pai = existenteMaisProxima(pasta);
      paraDisco ??= pai;
      if (pai && podeEscrever(pai)) add('AVISO', `Escrita: ${nome}`, `${pasta} ainda não existe — crie antes de iniciar (mkdir -p "${pasta}").`);
      else add('PROBLEMA', `Escrita: ${nome}`, `${pasta} não existe e não dá para criar (sem permissão em ${pai ?? 'nenhuma pasta acima'}).`);
    }
  }
  if (paraDisco) {
    try {
      const s = await fs.promises.statfs(paraDisco);
      const total = s.blocks * s.bsize;
      const livre = s.bavail * s.bsize;
      const pct = total ? Math.round((livre / total) * 1000) / 10 : 100;
      if (livre >= DISCO_MINIMO_BYTES && pct >= DISCO_MINIMO_PERCENTUAL) add('OK', 'Espaço em disco', `${gb(livre)} livres de ${gb(total)} (${String(pct).replace('.', ',')}%)`);
      else add('PROBLEMA', 'Espaço em disco', `Só ${gb(livre)} livres (${String(pct).replace('.', ',')}%): o mínimo é 1 GB e 10%.`);
    } catch {
      add('AVISO', 'Espaço em disco', 'Não foi possível medir o espaço livre.');
    }
  } else add('AVISO', 'Espaço em disco', 'Não medido: defina primeiro os caminhos das pastas de dados.');

  return itens;
}

export function formatarRelatorio(itens: ItemVerificacao[]): string {
  const largura = Math.max(...itens.map((i) => i.item.length));
  const linhas = itens.map((i) => `[${i.situacao}]${' '.repeat(9 - i.situacao.length)}${i.item.padEnd(largura)}  ${i.detalhe}`);
  const n = (s: Situacao) => itens.filter((i) => i.situacao === s).length;
  return [...linhas, '', `Resumo: ${n('OK')} OK · ${n('AVISO')} aviso(s) · ${n('PROBLEMA')} problema(s)`].join('\n');
}
