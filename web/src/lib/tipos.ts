import type { PerfilExterno, PerfilInterno } from '@shared/dominio';

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  tipo: 'INTERNO' | 'EXTERNO';
  perfilInterno: PerfilInterno | null;
  status: string;
  mfaAtivo: boolean;
  ultimoAcesso: string | null;
  termoVersao: string | null;
  criadoEm: string;
  /** 8.4 — e-mail confirmado por link (clientes) */
  emailConfirmado?: boolean;
}

export interface EmpresaAcesso {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string;
  regime?: string;
  grupo: { id: string; nome: string } | null;
  perfis: PerfilExterno[];
  capacidades: string[];
}

export interface Sessao {
  usuario: Usuario;
  capacidades: string[];
  mfaPendente: boolean;
  mfaConfiguracaoObrigatoria: boolean;
  /** Senha temporária definida por Gestor/Administrador: troca obrigatória antes de usar o sistema (depois do MFA) */
  trocaSenhaObrigatoria: boolean;
  termoAtualizado: boolean;
  empresas: EmpresaAcesso[];
}

export interface Paginado<T> {
  itens: T[];
  total: number;
  pagina: number;
  porPagina: number;
}

export interface Notificacao {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  link: string | null;
  lidaEm: string | null;
  criadoEm: string;
  /** Empresa a que o aviso pertence (null = aviso geral da conta) */
  empresa?: { id: string; razaoSocial: string } | null;
}
