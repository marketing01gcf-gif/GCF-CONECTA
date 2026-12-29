// Cliente HTTP da API. Envia cookies da sessão e o token CSRF nos métodos de escrita.

export class ErroApi extends Error {
  constructor(
    public status: number,
    message: string,
    public codigo?: string,
    public detalhes?: unknown,
  ) {
    super(message);
  }
}

let csrfToken: string | null = null;

async function obterCsrf(forcar = false): Promise<string> {
  if (!csrfToken || forcar) {
    const r = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    csrfToken = (await r.json()).csrfToken as string;
  }
  return csrfToken;
}

export const EVENTO_SESSAO_EXPIRADA = 'gcf:sessao-expirada';

interface Opcoes {
  metodo?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  corpo?: unknown;
  formData?: FormData;
  /** Requisição em segundo plano: não renova o tempo de inatividade da sessão */
  passiva?: boolean;
  signal?: AbortSignal;
}

async function executar<T>(caminho: string, op: Opcoes, tentativa = 0): Promise<T> {
  const metodo = op.metodo ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (metodo !== 'GET') headers['X-CSRF-Token'] = await obterCsrf();
  if (op.corpo !== undefined) headers['Content-Type'] = 'application/json';
  if (op.passiva) headers['X-Atividade-Passiva'] = '1';

  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      headers,
      credentials: 'same-origin',
      body: op.formData ?? (op.corpo !== undefined ? JSON.stringify(op.corpo) : undefined),
      signal: op.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ErroApi(0, 'Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.', 'SEM_CONEXAO');
  }

  const tipo = resposta.headers.get('content-type') ?? '';
  const corpo = tipo.includes('application/json') ? await resposta.json().catch(() => null) : null;

  if (!resposta.ok) {
    // Token CSRF expirado/rotacionado: renova e tenta uma vez
    if (resposta.status === 403 && tentativa === 0 && corpo?.erro?.startsWith('Sessão de segurança')) {
      await obterCsrf(true);
      return executar<T>(caminho, op, 1);
    }
    avisarSessaoExpirada(resposta.status, corpo?.codigo, caminho);
    throw new ErroApi(resposta.status, corpo?.erro ?? mensagemPorStatus(resposta.status), corpo?.codigo, corpo?.detalhes);
  }
  return corpo as T;
}

/** D352 — o documento já foi analisado (por outra pessoa ou em outra aba): a tela está desatualizada e precisa recarregar. */
export const documentoJaAnalisado = (e: unknown) => e instanceof ErroApi && e.codigo === 'DOCUMENTO_JA_ANALISADO';

/**
 * D551 — há uma sessão aberta nesta aba? O aviso de sessão expirada sai uma vez só por sessão: a resposta de um pedido feito
 * antes de "Sair" (ou o segundo 401 da mesma expiração) chega quando a pessoa já está no login, e não pode levá-la a outro.
 */
let sessaoAberta = false;
export function marcarSessao(aberta: boolean) {
  sessaoAberta = aberta;
}

/** A sessão acabou sozinha: leva ao login com o aviso. */
export function avisarFimDaSessao(codigo?: string) {
  if (!sessaoAberta) return;
  sessaoAberta = false;
  window.dispatchEvent(new CustomEvent(EVENTO_SESSAO_EXPIRADA, { detail: codigo }));
}

/** 401 de sessão expirada fora das telas de login → leva ao login (inclusive no meio de um envio de arquivo). */
function avisarSessaoExpirada(status: number, codigo: string | undefined, caminho: string) {
  if (status === 401 && ['SESSAO_EXPIRADA', 'NAO_AUTENTICADO'].includes(codigo ?? '') && !caminho.startsWith('/auth/')) avisarFimDaSessao(codigo);
}

/** Mensagem em português quando a resposta não trouxe uma (ex.: proxy fora do ar, página HTML de erro). */
function mensagemPorStatus(status: number) {
  if (status === 401) return 'Sua sessão expirou. Entre novamente.';
  if (status === 403) return 'Você não tem permissão para esta ação.';
  if (status === 404) return 'Não encontramos o que você procurou.';
  if (status === 413) return 'O arquivo é grande demais.';
  if (status === 429) return 'Muitas tentativas. Aguarde um instante e tente novamente.';
  if (status >= 500) return 'O servidor está indisponível no momento. Tente novamente em instantes.';
  return 'Não foi possível concluir. Tente novamente.';
}

export const api = {
  get: <T>(caminho: string, op: Omit<Opcoes, 'metodo' | 'corpo'> = {}) => executar<T>(caminho, { ...op, metodo: 'GET' }),
  post: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'POST', corpo: corpo ?? {} }),
  patch: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'PATCH', corpo: corpo ?? {} }),
  put: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'PUT', corpo: corpo ?? {} }),
  delete: <T>(caminho: string) => executar<T>(caminho, { metodo: 'DELETE' }),
  form: <T>(caminho: string, formData: FormData) => executar<T>(caminho, { metodo: 'POST', formData }),
};

/**
 * Envio por XMLHttpRequest (barra de progresso). Renova o token CSRF e tenta uma vez se ele tiver expirado;
 * sessão expirada no meio do envio leva ao login (mesmo aviso das outras telas).
 */
async function enviarXhr<T>(caminho: string, dados: FormData, aoProgredir: ((percentual: number) => void) | undefined, tentativa = 0): Promise<T> {
  const token = await obterCsrf(tentativa > 0);
  const r = await new Promise<{ status: number; corpo: { erro?: string; codigo?: string; detalhes?: unknown } | null }>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${caminho}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-CSRF-Token', token);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aoProgredir) aoProgredir(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let corpo = null;
      try {
        corpo = JSON.parse(xhr.responseText);
      } catch {
        /* resposta vazia ou não JSON */
      }
      resolve({ status: xhr.status, corpo });
    };
    xhr.onerror = () => resolve({ status: 0, corpo: null });
    xhr.send(dados);
  });
  if (r.status >= 200 && r.status < 300) return r.corpo as T;
  if (r.status === 0) throw new ErroApi(0, 'Falha de conexão durante o envio. Verifique sua internet e tente novamente.', 'SEM_CONEXAO');
  if (r.status === 403 && tentativa === 0 && r.corpo?.erro?.startsWith('Sessão de segurança')) return enviarXhr<T>(caminho, dados, aoProgredir, 1);
  avisarSessaoExpirada(r.status, r.corpo?.codigo, caminho);
  throw new ErroApi(r.status, r.corpo?.erro ?? mensagemPorStatus(r.status), r.corpo?.codigo, r.corpo?.detalhes);
}

/** Upload com barra de progresso (XMLHttpRequest). */
export async function enviarArquivo<T>(
  caminho: string,
  arquivo: File,
  campos: Record<string, string | undefined>,
  aoProgredir?: (percentual: number) => void,
): Promise<T> {
  const dados = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) dados.append(k, v);
  dados.append('arquivo', arquivo);
  return enviarXhr<T>(caminho, dados, aoProgredir);
}

/** Envia um FormData (ex.: vários arquivos de um lote) com barra de progresso do upload. */
export async function enviarFormulario<T>(caminho: string, dados: FormData, aoProgredir?: (percentual: number) => void): Promise<T> {
  return enviarXhr<T>(caminho, dados, aoProgredir);
}

export const MENSAGEM_ERRO_INESPERADO = 'Algo deu errado nesta tela. Tente novamente; se continuar, avise o escritório.';

/**
 * Mensagem para mostrar ao usuário. Erros da API já vêm em português; qualquer outro erro (falha do
 * navegador, código) NUNCA aparece como texto técnico: vira a mensagem padrão e vai para o registro da /saude.
 */
export function mensagemErro(e: unknown): string {
  if (e instanceof ErroApi) return e.message;
  if (e instanceof Error && e.name === 'AbortError') return 'A operação foi cancelada.';
  reportarErroTela(e);
  return MENSAGEM_ERRO_INESPERADO;
}

let errosReportados = 0;
const jaReportados = new Set<string>();

/** Registra um erro de tela no servidor (página /saude). Nunca lança; no máximo 10 por carregamento da página. */
export function reportarErroTela(e: unknown, extra?: string) {
  try {
    const erro = e instanceof Error ? e : new Error(typeof e === 'string' ? e : JSON.stringify(e ?? null));
    const mensagem = `${erro.name}: ${erro.message}`.slice(0, 2000);
    if (jaReportados.has(mensagem) || errosReportados >= 10) return;
    jaReportados.add(mensagem);
    errosReportados++;
    const detalhe = [erro.stack, extra].filter(Boolean).join('\n').slice(0, 8000) || undefined;
    void obterCsrf()
      .then((token) =>
        fetch('/api/erros-tela', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': token },
          body: JSON.stringify({ mensagem, detalhe, rota: window.location.pathname }),
        }),
      )
      .catch(() => undefined);
  } catch {
    /* registrar o erro nunca pode quebrar a tela */
  }
}

/** Monta query string ignorando valores vazios. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
