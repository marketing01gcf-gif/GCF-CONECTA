import { Link } from 'react-router-dom';
import { PaginaErro } from './TelasSistema';

/**
 * D321 — o Gestor abriu pela URL (ou por um aviso antigo) uma tela de operação ou de configuração do sistema: explica
 * de quem ela é e oferece o caminho para a Gestão. O servidor também bloqueia (403), então nada é consultado aqui.
 */
export function SemAcesso() {
  return (
    <div data-testid="sem-acesso">
      <PaginaErro
        titulo="Você não tem acesso a esta tela"
        descricao="Ela é usada por quem trabalha nas rotinas (Fiscal) ou cuida do sistema (Administrador). Na Gestão você acompanha as quantidades e o responsável por cada carteira."
        acoes={
          <Link to="/interno/gestao" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-destaque px-4 py-2 text-sm font-medium text-sobre-destaque hover:bg-destaque-hover">
            Ir para a Gestão
          </Link>
        }
      />
    </div>
  );
}
