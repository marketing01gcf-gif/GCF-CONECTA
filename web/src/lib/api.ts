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
    if (resposta.status === 401 && ['SESSAO_EXPIRADA', 'NAO_AUTENTICADO'].includes(corpo?.codigo) && !caminho.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent(EVENTO_SESSAO_EXPIRADA, { detail: corpo?.codigo }));
    }
    throw new ErroApi(resposta.status, corpo?.erro ?? 'Ocorreu um erro inesperado.', corpo?.codigo, corpo?.detalhes);
  }
  return corpo as T;
}

export const api = {
  get: <T>(caminho: string, op: Omit<Opcoes, 'metodo' | 'corpo'> = {}) => executar<T>(caminho, { ...op, metodo: 'GET' }),
  post: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'POST', corpo: corpo ?? {} }),
  patch: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'PATCH', corpo: corpo ?? {} }),
  put: <T>(caminho: string, corpo?: unknown) => executar<T>(caminho, { metodo: 'PUT', corpo: corpo ?? {} }),
  delete: <T>(caminho: string) => executar<T>(caminho, { metodo: 'DELETE' }),
  form: <T>(caminho: string, formData: FormData) => executar<T>(caminho, { metodo: 'POST', formData }),
};

/** Upload com barra de progresso (XMLHttpRequest). */
export async function enviarArquivo<T>(
  caminho: string,
  arquivo: File,
  campos: Record<string, string | undefined>,
  aoProgredir?: (percentual: number) => void,
): Promise<T> {
  const token = await obterCsrf();
  const dados = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) dados.append(k, v);
  dados.append('arquivo', arquivo);
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${caminho}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-CSRF-Token', token);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aoProgredir) aoProgredir(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let corpo: { erro?: string; codigo?: string; detalhes?: unknown } | null = null;
      try {
        corpo = JSON.parse(xhr.responseText);
      } catch {
        /* resposta vazia */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(corpo as T);
      else reject(new ErroApi(xhr.status, corpo?.erro ?? 'Falha no envio do arquivo.', corpo?.codigo, corpo?.detalhes));
    };
    xhr.onerror = () => reject(new ErroApi(0, 'Falha de conexão durante o envio. Tente novamente.', 'SEM_CONEXAO'));
    xhr.send(dados);
  });
}

/** Envia um FormData (ex.: vários arquivos de um lote) com barra de progresso do upload. */
export async function enviarFormulario<T>(caminho: string, dados: FormData, aoProgredir?: (percentual: number) => void): Promise<T> {
  const token = await obterCsrf();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${caminho}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-CSRF-Token', token);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aoProgredir) aoProgredir(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let corpo: { erro?: string; codigo?: string } | null = null;
      try {
        corpo = JSON.parse(xhr.responseText);
      } catch {
        /* resposta vazia */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(corpo as T);
      else reject(new ErroApi(xhr.status, corpo?.erro ?? 'Falha no envio.', corpo?.codigo));
    };
    xhr.onerror = () => reject(new ErroApi(0, 'Falha de conexão durante o envio. Tente novamente.', 'SEM_CONEXAO'));
    xhr.send(dados);
  });
}

export function mensagemErro(e: unknown): string {
  if (e instanceof ErroApi) return e.message;
  if (e instanceof Error) return e.message;
  return 'Ocorreu um erro inesperado.';
}

/** Monta query string ignorando valores vazios. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
