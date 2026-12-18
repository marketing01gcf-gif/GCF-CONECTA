import { z } from 'zod';
import { erro } from './erros';
import { cnpjValido, normalizarCnpj } from '../../../shared/cnpj';
import { parseCompetencia } from '../../../shared/dominio';
import { TODAS_COMPETENCIAS } from '../../../shared/competencia';
import { parseDataDia } from './datas';

// Mensagens de validação do zod em português do Brasil
z.config(z.locales.ptBR());

export { z };

/** Valida `dados` contra `schema`; lança 400 com a lista de problemas. */
export function validar<T extends z.ZodType>(schema: T, dados: unknown): z.infer<T> {
  const r = schema.safeParse(dados);
  if (!r.success) {
    const problemas = r.error.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message }));
    const primeira = problemas[0];
    throw erro.requisicao(
      primeira ? `${primeira.campo ? primeira.campo + ': ' : ''}${primeira.mensagem}` : 'Dados inválidos.',
      problemas,
    );
  }
  return r.data;
}

// ─────────── Esquemas reutilizáveis ───────────

export const zId = z.string().min(1).max(64);

export const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'E-mail inválido' }));

export const zCnpj = z
  .string()
  .transform((v) => normalizarCnpj(v))
  .refine((v) => cnpjValido(v), { message: 'CNPJ inválido' });

export const zCompetencia = z
  .string()
  .transform((v, ctx) => {
    const c = parseCompetencia(v);
    if (!c) {
      ctx.addIssue({ code: 'custom', message: 'Competência inválida (use AAAA-MM)' });
      return z.NEVER;
    }
    return c;
  });

/** D355 — uma competência ("AAAA-MM") ou "todas" (Painel aberto pelos números de atalho). */
export const zCompetenciaOuTodas = z.string().transform((v, ctx) => {
  if (v === TODAS_COMPETENCIAS) return TODAS_COMPETENCIAS;
  const c = parseCompetencia(v);
  if (!c) {
    ctx.addIssue({ code: 'custom', message: `Competência inválida (use AAAA-MM ou "${TODAS_COMPETENCIAS}")` });
    return z.NEVER;
  }
  return c;
});

export const zDataDia = z.string().transform((v, ctx) => {
  const d = parseDataDia(v);
  if (!d) {
    ctx.addIssue({ code: 'custom', message: 'Data inválida (use AAAA-MM-DD)' });
    return z.NEVER;
  }
  return d;
});

export const zBoolQuery = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');

export const zPaginacao = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});

export const zTextoOpcional = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
