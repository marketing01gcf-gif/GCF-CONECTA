import type { Sessao, Usuario } from '@prisma/client';
import type { Capacidade, CapacidadeExterna } from '../modules/acesso/capacidades';
import type { PerfilExterno } from '../../../shared/dominio';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        sessao: Sessao;
        usuario: Usuario;
        /** Capabilities globais (somente usuários internos) */
        capacidades: Set<Capacidade>;
      };
      /** Preenchido por requireEmpresaAccess (rotas de cliente) */
      empresaAcesso?: {
        empresaId: string;
        perfis: PerfilExterno[];
        capacidades: Set<CapacidadeExterna>;
      };
      sessaoExpirada?: boolean;
    }
  }
}

export {};
