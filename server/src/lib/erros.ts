/** Erro de negócio com status HTTP e mensagem segura para o usuário. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly codigo?: string,
    public readonly detalhes?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const erro = {
  requisicao: (msg: string, detalhes?: unknown) => new AppError(400, msg, 'REQUISICAO_INVALIDA', detalhes),
  naoAutenticado: (msg = 'Sua sessão expirou. Entre novamente.', codigo = 'NAO_AUTENTICADO') =>
    new AppError(401, msg, codigo),
  proibido: (msg = 'Você não tem permissão para esta ação.') => new AppError(403, msg, 'PROIBIDO'),
  // 404 também é usado quando o recurso existe mas pertence a outra empresa
  // (não revelamos a existência de dados de terceiros).
  naoEncontrado: (msg = 'Registro não encontrado.') => new AppError(404, msg, 'NAO_ENCONTRADO'),
  conflito: (msg: string, codigo = 'CONFLITO') => new AppError(409, msg, codigo),
  regra: (msg: string, codigo = 'REGRA_DE_NEGOCIO') => new AppError(422, msg, codigo),
  muitasTentativas: (msg = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.') =>
    new AppError(429, msg, 'MUITAS_TENTATIVAS'),
};
