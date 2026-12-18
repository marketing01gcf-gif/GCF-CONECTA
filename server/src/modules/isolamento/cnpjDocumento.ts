import type { Request } from 'express';
import { AppError, erro } from '../../lib/erros';
import { ocultarCnpj } from '../../../../shared/cnpj';
import { auditar } from '../auditoria/auditoria.service';
import { lerDocumento } from '../lotes/leituraDocumento';

/**
 * Proteção na entrada de documentos: confere o CNPJ escrito no PDF com o CNPJ da empresa a
 * que o documento vai pertencer. Usa a mesma leitura da importação em lote e da conferência
 * (`lerDocumento`; ver também `npm run das:diagnostico`).
 *
 * Só CNPJs COMPLETOS e com dígito verificador válido contam. Raiz solta ("12.345.678") é
 * ignorada: valores em reais ("12.345.678,90") têm o mesmo formato e dariam falso alarme.
 * Arquivo que não é PDF, PDF escaneado (sem texto) ou PDF sem CNPJ: "não dá para conferir",
 * e o envio segue normalmente.
 */
export type SituacaoCnpj = 'CONFERE' | 'OUTRO_CNPJ' | 'SEM_CNPJ' | 'NAO_LIDO';

export interface VerificacaoCnpj {
  situacao: SituacaoCnpj;
  /** CNPJs encontrados no arquivo, já OCULTOS (12.***.***\/****-95) — nunca o número inteiro. */
  encontrados: string[];
}

export async function verificarCnpjDoArquivo(arquivo: { conteudo: Buffer; extensao: string }, cnpjEmpresa: string): Promise<VerificacaoCnpj> {
  const leitura = await lerDocumento(arquivo.conteudo, arquivo.extensao);
  if (!leitura.textoDisponivel) return { situacao: 'NAO_LIDO', encontrados: [] };
  if (leitura.cnpjs.length === 0) return { situacao: 'SEM_CNPJ', encontrados: [] };
  // O documento pode citar mais de um CNPJ (ex.: recibo do escritório para o cliente): basta trazer o da empresa.
  if (leitura.cnpjs.includes(cnpjEmpresa)) return { situacao: 'CONFERE', encontrados: [ocultarCnpj(cnpjEmpresa)] };
  return { situacao: 'OUTRO_CNPJ', encontrados: [...new Set(leitura.cnpjs.map(ocultarCnpj))] };
}

export interface EmpresaDoDocumento {
  id: string;
  razaoSocial: string;
  cnpj: string;
}

/**
 * Equipe publicando guia/entrega para a empresa X: se algum PDF trouxer CNPJ e nenhum deles for o
 * da X, a publicação é BLOQUEADA (422 CNPJ_DE_OUTRA_EMPRESA) e a tentativa fica na auditoria.
 */
export async function exigirCnpjDaEmpresa(
  req: Request,
  empresa: EmpresaDoDocumento,
  arquivos: { nome: string; conteudo: Buffer; extensao: string }[],
  contexto: { acao: string; rotinaId: string },
) {
  for (const a of arquivos) {
    const v = await verificarCnpjDoArquivo(a, empresa.cnpj);
    if (v.situacao !== 'OUTRO_CNPJ') continue;
    await auditar({
      req,
      acao: 'documento.cnpj_bloqueado',
      entidade: 'RotinaCompetencia',
      entidadeId: contexto.rotinaId,
      empresaId: empresa.id,
      depois: { operacao: contexto.acao, arquivo: a.nome, cnpjEmpresa: ocultarCnpj(empresa.cnpj), cnpjsEncontrados: v.encontrados },
    });
    throw erro.regra(
      `Publicação bloqueada: o arquivo "${a.nome}" é de outra empresa. ` +
        `Empresa no sistema: ${empresa.razaoSocial} (CNPJ ${ocultarCnpj(empresa.cnpj)}) × CNPJ encontrado no documento: ${v.encontrados.join(', ')}. ` +
        'Confira se escolheu a empresa certa ou se anexou o arquivo certo.',
      'CNPJ_DE_OUTRA_EMPRESA',
    );
  }
}

/**
 * Cliente enviando documento: NÃO bloqueia (pode ser documento de fornecedor), mas exige
 * confirmação explícita quando o PDF traz o CNPJ de outra empresa. Sem a confirmação, responde
 * 422 CNPJ_DE_OUTRA_EMPRESA (nada é gravado) e a tela pergunta; com ela, o envio segue e o
 * aviso confirmado vai para a auditoria do envio (ver `resumoCnpjParaAuditoria`).
 */
export async function conferirCnpjDoEnvioCliente(
  req: Request,
  empresa: EmpresaDoDocumento,
  arquivo: { nomeOriginal: string; conteudo: Buffer; extensao: string },
  confirmado: boolean,
): Promise<VerificacaoCnpj> {
  const v = await verificarCnpjDoArquivo(arquivo, empresa.cnpj);
  if (v.situacao === 'OUTRO_CNPJ' && !confirmado) {
    await auditar({
      req,
      acao: 'documento.cnpj_divergente_avisado',
      entidade: 'Empresa',
      entidadeId: empresa.id,
      empresaId: empresa.id,
      depois: { arquivo: arquivo.nomeOriginal, cnpjEmpresa: ocultarCnpj(empresa.cnpj), cnpjsEncontrados: v.encontrados },
    });
    throw new AppError(
      422,
      `Este arquivo traz o CNPJ ${v.encontrados.join(', ')}, que não é o de ${empresa.razaoSocial} (CNPJ ${ocultarCnpj(empresa.cnpj)}). ` +
        'Se for um documento de fornecedor ou de terceiro, confirme o envio.',
      'CNPJ_DE_OUTRA_EMPRESA',
      { cnpjsEncontrados: v.encontrados, empresa: { razaoSocial: empresa.razaoSocial, cnpj: ocultarCnpj(empresa.cnpj) } },
    );
  }
  return v;
}

/** O que vai para a auditoria do envio do cliente sobre o CNPJ do arquivo. */
export function resumoCnpjParaAuditoria(empresa: EmpresaDoDocumento, v: VerificacaoCnpj) {
  return {
    enviadoPara: { razaoSocial: empresa.razaoSocial, cnpj: ocultarCnpj(empresa.cnpj) },
    cnpjDoArquivo: v.situacao,
    ...(v.situacao === 'OUTRO_CNPJ' ? { cnpjsEncontrados: v.encontrados, envioConfirmadoPeloCliente: true } : {}),
  };
}
