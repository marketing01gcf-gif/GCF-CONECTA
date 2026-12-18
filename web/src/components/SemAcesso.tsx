import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { PaginaErro } from './TelasSistema';
import { classeBotao } from './ui';

/**
 * D321 e D604 — alguém da equipe abriu pela URL (ou por um aviso antigo) uma tela que não é do perfil dele: explica de
 * quem ela é e oferece o caminho de volta. O servidor também bloqueia (403), então nada é consultado aqui.
 */
export function SemAcesso() {
  const perfil = useAuth().sessao?.usuario.perfilInterno;
  const fiscal = perfil === 'FISCAL';
  return (
    <div data-testid="sem-acesso">
      <PaginaErro
        titulo="Você não tem acesso a esta tela"
        descricao={
          perfil === 'GESTOR'
            ? 'Ela é usada por quem trabalha nas rotinas (Fiscal e Supervisor) ou cuida do sistema (Administrador). Na Gestão você acompanha as quantidades e o responsável por cada carteira.'
            : 'Cadastros e configurações do sistema são com o Administrador.'
        }
        acoes={
          <Link to={fiscal ? '/interno/minha-carteira' : '/interno/gestao'} className={classeBotao('primario', 'lg')}>
            {fiscal ? 'Ir para Minhas atividades' : 'Ir para a Gestão'}
          </Link>
        }
      />
    </div>
  );
}
