import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Building2, CalendarCheck, CalendarDays, FileStack, FolderUp, Gauge, House, LayoutDashboard, LineChart, Menu } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { api, qs } from '../../lib/api';
import { cx } from '../ui';
import { abasImportarPermitidas } from '../../pages/interno/abasImportar';

/** Avisos não lidos (cliente: só os da empresa aberta e os gerais da conta) — o mesmo cache do sino. */
export function useNaoLidas(empresaId: string | null) {
  const { data } = useQuery({
    queryKey: ['notificacoes', 'contagem', empresaId],
    queryFn: () => api.get<{ naoLidas: number }>(`/notificacoes/contagem${qs({ empresaId })}`, { passiva: true }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  return data?.naoLidas ?? 0;
}

/** D335 — telas que o Gestor abre por dentro da Gestão: o Painel e a rotina deixam a Gestão marcada no menu e na barra. */
export const TELAS_DA_GESTAO = /^\/interno\/(gestao|painel|rotinas)(\/|$)/;

interface ItemBarra {
  id: string;
  para: string;
  rotulo: string;
  icone: ReactNode;
  ativo: boolean;
  /** Ação principal do perfil: botão do meio, destacado */
  destaque?: boolean;
  contador?: number;
}

/**
 * Ajustes do supervisor, item 8 — no celular (até 767 px) o menu lateral vira uma barra fixa no rodapé, no estilo
 * de app: 4 ou 5 itens com ícone e texto curto, o item atual destacado, a ação principal do Fiscal no meio e "Menu" por último
 * (abre todas as opções numa folha que sobe de baixo). Cada item só aparece para quem tem a permissão da tela.
 * Do tablet em diante (768 px ou mais) a barra não aparece e nada muda.
 *
 * Cliente: Início · Documentos · Calendário · Menu, um destino por item e todos da mesma largura (Documentos é uma tela
 * só, com abas; a folha do "Menu" traz só o que não está aqui). O "Enviar" saiu da barra (D295): levava à mesma tela de
 * "Documentos", que agora tem o botão "Enviar documento" no topo.
 *
 * Gestor (D335): os itens do menu dele, Gestão · Empresas · Calendário · Indicadores · Menu. As notificações ficam no sino,
 * e o Painel abre por dentro da Gestão. O Administrador continua com Gestão · Painel · Empresas · Notificações · Menu.
 */
export function BarraInferior({
  interno,
  perfilInterno,
  empresaId,
  menuAberto,
  abrirMenu,
}: {
  interno: boolean;
  perfilInterno: string | null;
  empresaId: string | null;
  menuAberto: boolean;
  abrirMenu: () => void;
}) {
  const { tem, temNaEmpresa } = useAuth();
  const { pathname } = useLocation();
  const naoLidas = useNaoLidas(empresaId);
  const i = 'h-5 w-5';
  const em = (re: RegExp) => re.test(pathname);
  const notificacoes: ItemBarra = { id: 'notificacoes', para: '/notificacoes', rotulo: 'Notificações', icone: <Bell className={i} />, ativo: em(/^\/notificacoes/), contador: naoLidas };
  // Cliente: as telas que só se abrem pela folha do "Menu" deixam o "Menu" destacado (Minhas empresas, com uma empresa aberta)
  // Gestor: a Administração e "Meu perfil" também só abrem pela folha
  const naFolhaDoMenu = perfilInterno === 'GESTOR' ? em(/^\/(perfil|interno\/(usuarios|vinculos|auditoria))(\/|$)/) : !interno && (pathname === '/perfil' || pathname === '/solicitar-acesso' || (!!empresaId && pathname === '/empresas'));

  const itens: ItemBarra[] = [];
  if (!interno) {
    const base = empresaId ? `/empresas/${empresaId}` : null;
    itens.push({ id: 'inicio', para: base ?? '/empresas', rotulo: 'Início', icone: <House className={i} />, ativo: base ? pathname === base || pathname.startsWith(`${base}/rotinas`) : pathname === '/empresas' });
    if (base && empresaId) {
      // Documentos: uma tela só, com as abas Pedidos, Meus envios e Guias do escritório — destacado em qualquer aba
      if (temNaEmpresa(empresaId, 'documento.visualizar') || temNaEmpresa(empresaId, 'entrega.visualizar')) {
        itens.push({ id: 'documentos', para: `${base}/documentos`, rotulo: 'Documentos', icone: <FileStack className={i} />, ativo: pathname.startsWith(`${base}/documentos`) });
      }
      if (temNaEmpresa(empresaId, 'calendario.visualizar')) {
        itens.push({ id: 'calendario', para: `${base}/calendario`, rotulo: 'Calendário', icone: <CalendarDays className={i} />, ativo: pathname.startsWith(`${base}/calendario`) });
      }
    }
  } else if (perfilInterno === 'FISCAL') {
    itens.push({ id: 'hoje', para: '/interno/minha-carteira', rotulo: 'Hoje', icone: <CalendarCheck className={i} />, ativo: em(/^\/interno\/minha-carteira/) });
    if (tem('painel.visualizar')) itens.push({ id: 'carteira', para: '/interno/painel', rotulo: 'Carteira', icone: <Gauge className={i} />, ativo: em(/^\/interno\/(painel|rotinas\/[^/]+)/) });
    if (abasImportarPermitidas(tem).length > 0) itens.push({ id: 'importar', para: '/interno/importar', rotulo: 'Importar', icone: <FolderUp className={i} />, ativo: em(/^\/interno\/importar/), destaque: true });
    itens.push(notificacoes);
  } else if (perfilInterno === 'GESTOR') {
    if (tem('painel.visualizar')) itens.push({ id: 'gestao', para: '/interno/gestao', rotulo: 'Gestão', icone: <LayoutDashboard className={i} />, ativo: em(TELAS_DA_GESTAO) });
    if (tem('empresa.visualizar')) itens.push({ id: 'empresas', para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} />, ativo: em(/^\/interno\/(empresas|grupos)(\/|$)/) });
    if (tem('calendario.visualizar')) itens.push({ id: 'calendario', para: '/interno/calendario', rotulo: 'Calendário', icone: <CalendarDays className={i} />, ativo: em(/^\/interno\/calendario/) });
    if (tem('indicadores.visualizar')) itens.push({ id: 'indicadores', para: '/interno/indicadores', rotulo: 'Indicadores', icone: <LineChart className={i} />, ativo: em(/^\/interno\/indicadores/) });
  } else if (perfilInterno === 'SUPERVISOR') {
    // D602 — como a do Fiscal, com a Gestão no lugar do Importar (que fica na folha do "Menu")
    itens.push({ id: 'hoje', para: '/interno/minha-carteira', rotulo: 'Hoje', icone: <CalendarCheck className={i} />, ativo: em(/^\/interno\/minha-carteira/) });
    if (tem('painel.visualizar')) itens.push({ id: 'painel', para: '/interno/painel', rotulo: 'Painel', icone: <Gauge className={i} />, ativo: em(/^\/interno\/(painel|rotinas\/[^/]+)/) });
    if (tem('painel.visualizar')) itens.push({ id: 'gestao', para: '/interno/gestao', rotulo: 'Gestão', icone: <LayoutDashboard className={i} />, ativo: em(/^\/interno\/gestao/) });
    itens.push(notificacoes);
  } else {
    if (tem('painel.visualizar')) itens.push({ id: 'gestao', para: '/interno/gestao', rotulo: 'Gestão', icone: <LayoutDashboard className={i} />, ativo: em(/^\/interno\/gestao/) });
    if (tem('painel.visualizar')) itens.push({ id: 'painel', para: '/interno/painel', rotulo: 'Painel', icone: <Gauge className={i} />, ativo: em(/^\/interno\/(painel|rotinas\/[^/]+)/) });
    if (tem('empresa.visualizar')) itens.push({ id: 'empresas', para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} />, ativo: em(/^\/interno\/(empresas|grupos)(\/|$)/) });
    itens.push(notificacoes);
  }

  return (
    <nav className="barra-inferior fixed inset-x-0 bottom-0 z-30 border-t border-borda bg-barra/95 backdrop-blur md:hidden" aria-label="Navegação principal" data-testid="barra-inferior">
      <ul className="mx-auto flex h-[calc(var(--altura-barra-inferior)_-_1px)] max-w-lg items-stretch justify-around px-1">
        {itens.map((item) => (
          <li key={item.id} className="flex min-w-0 flex-1">
            <Link
              to={item.para}
              aria-current={item.ativo ? 'page' : undefined}
              aria-label={item.contador ? `${item.rotulo} (${item.contador} não lidas)` : undefined}
              className={cx(
                'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[11px] font-medium',
                item.ativo ? 'text-destaque' : 'text-texto-secundario hover:text-texto',
              )}
              data-testid={`barra-${item.id}`}
            >
              {item.destaque ? (
                <span className={cx('-mt-5 flex h-12 w-12 items-center justify-center rounded-full shadow-lg ring-4 ring-fundo', 'bg-destaque text-sobre-destaque')}>{item.icone}</span>
              ) : (
                <span className="relative">
                  {item.icone}
                  {!!item.contador && (
                    <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-perigo-solido px-1 text-[10px] font-bold text-sobre-destaque" aria-hidden>
                      {item.contador > 99 ? '99+' : item.contador}
                    </span>
                  )}
                </span>
              )}
              <span className="max-w-full truncate">{item.rotulo}</span>
              {item.ativo && !item.destaque && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-destaque-texto" aria-hidden />}
            </Link>
          </li>
        ))}
        <li className="flex min-w-0 flex-1">
          <button
            type="button"
            onClick={abrirMenu}
            aria-haspopup="dialog"
            aria-expanded={menuAberto}
            aria-current={naFolhaDoMenu ? 'page' : undefined}
            className={cx('relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[11px] font-medium', menuAberto || naFolhaDoMenu ? 'text-destaque' : 'text-texto-secundario hover:text-texto')}
            data-testid="barra-menu"
          >
            <Menu className={i} />
            <span>Menu</span>
            {naFolhaDoMenu && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-destaque-texto" aria-hidden />}
          </button>
        </li>
      </ul>
    </nav>
  );
}
