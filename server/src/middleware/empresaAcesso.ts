import type { NextFunction, Request, Response } from 'express';
import { erro } from '../lib/erros';
import { acessosDaRequisicao } from '../modules/acesso/acesso.service';
import type { CapacidadeExterna } from '../modules/acesso/capacidades';
import { auditar } from '../modules/auditoria/auditoria.service';

/**
 * Isolamento multiempresa: valida o `empresaId` da rota contra os vínculos
 * APROVADOS do usuário logado, calculados no servidor a cada requisição.
 * Empresa sem vínculo → 404 (não revelamos a existência de dados de terceiros).
 * Vínculo sem a capability → 403.
 */
export function requireEmpresaAccess(cap: CapacidadeExterna) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const usuario = req.auth?.usuario;
    if (!usuario || usuario.tipo !== 'EXTERNO') throw erro.proibido('Área exclusiva para clientes.');
    const empresaId = String(req.params.empresaId ?? '');
    const acessos = await acessosDaRequisicao(req);
    const acesso = acessos.get(empresaId);
    if (!acesso) {
      await auditar({
        req,
        acao: 'acesso.negado',
        entidade: 'Empresa',
        entidadeId: empresaId.slice(0, 64),
        depois: { rota: req.originalUrl.slice(0, 200), metodo: req.method, capacidade: cap },
      });
      throw erro.naoEncontrado('Empresa não encontrada.');
    }
    if (!acesso.capacidades.has(cap)) {
      await auditar({
        req,
        acao: 'acesso.negado',
        entidade: 'Empresa',
        entidadeId: empresaId,
        empresaId,
        depois: { rota: req.originalUrl.slice(0, 200), metodo: req.method, capacidade: cap },
      });
      throw erro.proibido('Seu perfil nesta empresa não permite esta ação.');
    }
    req.empresaAcesso = { empresaId, perfis: acesso.perfis, capacidades: acesso.capacidades };
    next();
  };
}
