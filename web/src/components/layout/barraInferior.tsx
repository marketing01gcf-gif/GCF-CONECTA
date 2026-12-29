import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarCheck, CalendarDays, ClipboardCheck, FileStack, FolderUp, House, KeyRound, LayoutDashboard, LineChart, Menu, Users } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { api, qs } from '../../lib/api';
import { abasImportarPermitidas } from '../../pages/interno/abasImportar';
import { cx } from '../ui';
import type { PendenciasDoMenu } from '@shared/dominio';

/** D534 — sino e lista de notificações: novidades a cada 30 s e, na hora, quando o portal volta a ficar visível. */
export const ATUALIZACAO_DOS_AVISOS = { refetchInterval: 30_000, refetchIntervalInBackground: false, refetchOnWindowFocus: 'always' } as const;

/** Avisos não lidos (cliente: só os da empresa aberta e os gerais da conta) — o mesmo cache do sino. */
export function useNaoLidas(empresaId: string | null) {
  const { data } = useQuery({
    queryKey: ['notificacoes', 'contagem', empresaId],
    queryFn: () => api.get<{ naoLidas: number }>(`/notificacoes/contagem${qs({ empresaId })}`, { passiva: true }),
    ...ATUALIZACAO_DOS_AVISOS,
  });
  return data?.naoLidas ?? 0;
}

/** D517 — o que pede atenção em cada tela do menu da equipe. Fica em ['interno', …]: o que a pessoa resolve atualiza na hora. */
export function usePendenciasDoMenu(ligado: boolean) {
  const { data } = useQuery({
    queryKey: ['interno', 'pendencias-menu'],
    queryFn: () => api.get<PendenciasDoMenu>('/interno/pendencias-menu', { passiva: true }),
    enabled: ligado,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  return data;
}

/** D517 — a bolinha vermelha, sem número, de quem abre o menu (o número fica no item). */
export const PontoDeAtencao = () => <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-perigo-solido ring-2 ring-barra" data-testid="ponto-do-menu" aria-hidden />;

/** D335 — telas que o Gestor abre por dentro da Gestão: o Painel e a rotina deixam a Gestão marcada no menu e na barra. */
export const TELAS_DA_GESTAO = /^\/interno\/(gestao|painel)(\/|$)/;

interface ItemBarra {
  id: string;
  para: string;
  rotulo: string;
  icone: ReactNode;
  ativo: boolean;
  contador?: number;
  /** O que o contador conta, para o leitor de tela */
  contando?: string;
  /** D523 — o botão azul do meio, mais alto: a tela de trabalho mais usada do perfil */
  meio?: boolean;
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
 * D523 — como no sistema de ponto, a barra da equipe tem cinco itens, com o do meio em destaque. As notificações saíram dela
 * (ficam no sino do topo, sempre à vista). Fiscal: Hoje · Empresas · Documentos · Calendário · Menu (D529); Supervisor: Hoje ·
 * Gestão · Documentos · Calendário · Menu; Administrador: Empresas · Usuários · Acessos · Importar · Menu (D607). A do cliente
 * segue com quatro itens, sem o do meio (D295).
 *
 * Gestor (D335): os itens do menu dele, Gestão · Empresas · Calendário · Indicadores · Menu. As notificações ficam no sino,
 * e o Painel abre por dentro da Gestão.
 *
 * D515 — o Fiscal e o Supervisor não têm o Painel na barra: ele fica dentro de "Hoje" (Minhas atividades).
 */
export function BarraInferior({
  interno,
  perfilInterno,
  empresaId,
  pendencias,
  menuAberto,
  atencaoNoMenu,
  abrirMenu,
}: {
  interno: boolean;
  perfilInterno: string | null;
  empresaId: string | null;
  pendencias: PendenciasDoMenu | undefined;
  menuAberto: boolean;
  /** Algum item da folha do "Menu" pede atenção (D517) */
  atencaoNoMenu: boolean;
  abrirMenu: () => void;
}) {
  const { tem, temNaEmpresa } = useAuth();
  const { pathname } = useLocation();
  const i = 'h-5 w-5';
  const em = (re: RegExp) => re.test(pathname);
  const p = pendencias;
  const hoje: ItemBarra = { id: 'hoje', para: '/interno/minha-carteira', rotulo: 'Hoje', icone: <CalendarCheck className={i} />, ativo: em(/^\/interno\/minha-carteira/), contador: p && p.atrasadas + p.guiasVencidas + p.comprovantes, contando: 'pedem atenção' };
  const analise: ItemBarra = { id: 'analise', para: '/interno/documentos', rotulo: 'Documentos', icone: <ClipboardCheck className={i} />, ativo: em(/^\/interno\/documentos/), contador: p?.documentos, contando: 'para analisar', meio: true };
  const empresas: ItemBarra = { id: 'empresas', para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} />, ativo: em(/^\/interno\/(empresas|grupos)(\/|$)/) };
  const calendario: ItemBarra = { id: 'calendario', para: '/interno/calendario', rotulo: 'Calendário', icone: <CalendarDays className={i} />, ativo: em(/^\/interno\/calendario/) };
  // Cliente: as telas que só se abrem pela folha do "Menu" deixam o "Menu" destacado (Minhas empresas, com uma empresa aberta)
  // Gestor e Administrador: o que não está na barra e "Meu perfil" também só abrem pela folha
  const naFolhaDoMenu =
    perfilInterno === 'GESTOR'
      ? em(/^\/(perfil|interno\/(usuarios|vinculos|auditoria))(\/|$)/)
      : perfilInterno === 'ADMIN'
        ? em(/^\/(perfil|saude|interno\/(rotinas|tipos-documento|tipos-entrega|competencias|auditoria|configuracoes|feriados|padroes-documento))\/?$/)
        : !interno && (pathname === '/perfil' || pathname === '/solicitar-acesso' || (!!empresaId && pathname === '/empresas'));

  const itens: ItemBarra[] = [];
  if (!interno) {
    const base = empresaId ? `/empresas/${empresaId}` : null;
    itens.push({ id: 'inicio', para: base ?? '/empresas', rotulo: 'Início', icone: <House className={i} />, ativo: base ? pathname === base || /^\/(rotinas|envios)/.test(pathname.slice(base.length)) : pathname === '/empresas' });
    if (base && empresaId) {
      // D524 — Documentos: pagar guias e ver o que a equipe enviou; quem só envia documentos faz tudo pelo Início
      if (temNaEmpresa(empresaId, 'entrega.visualizar')) {
        itens.push({ id: 'documentos', para: `${base}/documentos`, rotulo: 'Documentos', icone: <FileStack className={i} />, ativo: pathname.startsWith(`${base}/documentos`) });
      }
      if (temNaEmpresa(empresaId, 'calendario.visualizar')) {
        itens.push({ id: 'calendario', para: `${base}/calendario`, rotulo: 'Calendário', icone: <CalendarDays className={i} />, ativo: pathname.startsWith(`${base}/calendario`) });
      }
    }
  } else if (perfilInterno === 'FISCAL') {
    itens.push(hoje);
    if (tem('empresa.visualizar')) itens.push(empresas);
    if (tem('documento.analisar')) itens.push(analise);
    if (tem('calendario.visualizar')) itens.push(calendario);
  } else if (perfilInterno === 'GESTOR') {
    if (tem('painel.visualizar')) itens.push({ id: 'gestao', para: '/interno/gestao', rotulo: 'Gestão', icone: <LayoutDashboard className={i} />, ativo: em(TELAS_DA_GESTAO) });
    if (tem('empresa.visualizar')) itens.push(empresas);
    if (tem('calendario.visualizar')) itens.push({ ...calendario, meio: true });
    if (tem('indicadores.visualizar')) itens.push({ id: 'indicadores', para: '/interno/indicadores', rotulo: 'Indicadores', icone: <LineChart className={i} />, ativo: em(/^\/interno\/indicadores/) });
  } else if (perfilInterno === 'SUPERVISOR') {
    // D602 — como a do Fiscal, com a Gestão a mais (a Conferência e o Importar ficam na folha do "Menu")
    itens.push(hoje);
    if (tem('painel.visualizar')) itens.push({ id: 'gestao', para: '/interno/gestao', rotulo: 'Gestão', icone: <LayoutDashboard className={i} />, ativo: em(/^\/interno\/gestao/) });
    if (tem('documento.analisar')) itens.push(analise);
    if (tem('calendario.visualizar')) itens.push(calendario);
  } else {
    // D607 — Administrador: o cadastro e os acessos, sem as telas do dia a dia
    if (tem('empresa.visualizar')) itens.push(empresas);
    if (tem('usuario.visualizar')) itens.push({ id: 'usuarios', para: '/interno/usuarios', rotulo: 'Usuários', icone: <Users className={i} />, ativo: em(/^\/interno\/usuarios/) });
    if (tem('vinculo.visualizar')) itens.push({ id: 'acessos', para: '/interno/vinculos', rotulo: 'Acessos', icone: <KeyRound className={i} />, ativo: em(/^\/interno\/vinculos/), contador: p?.acessos, contando: 'para aprovar', meio: true });
    if (abasImportarPermitidas(tem).length > 0) itens.push({ id: 'importar', para: '/interno/importar', rotulo: 'Importar', icone: <FolderUp className={i} />, ativo: em(/^\/interno\/importar/) });
  }

  return (
    <nav className="barra-inferior fixed inset-x-0 bottom-0 z-30 border-t border-borda bg-barra/95 backdrop-blur md:hidden" aria-label="Navegação principal" data-testid="barra-inferior">
      <ul className="mx-auto flex h-[calc(var(--altura-barra-inferior)_-_1px)] max-w-lg items-stretch justify-around px-1">
        {itens.map((item) => (
          <li key={item.id} className="flex min-w-0 flex-1">
            <Link
              to={item.para}
              aria-current={item.ativo ? 'page' : undefined}
              aria-label={item.contador ? `${item.rotulo} (${item.contador} ${item.contando})` : undefined}
              className={cx(
                'relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-0.5 text-[11px] leading-4 font-medium',
                item.meio ? 'justify-end pb-2' : 'justify-center',
                item.ativo ? 'text-destaque' : 'text-texto-secundario hover:text-texto',
              )}
              data-testid={`barra-${item.id}`}
            >
              <span className={cx('icone-barra', item.meio && 'disco')}>
                {item.icone}
                {!!item.contador && (
                  <span className="absolute -top-1 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-perigo-solido px-1 text-[10px] font-semibold text-sobre-destaque" aria-hidden>
                    {item.contador > 99 ? '99+' : item.contador}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{item.rotulo}</span>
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
            className={cx('relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-[11px] leading-4 font-medium', menuAberto || naFolhaDoMenu ? 'text-destaque' : 'text-texto-secundario hover:text-texto')}
            title={atencaoNoMenu ? 'Há itens que pedem atenção' : undefined}
            data-testid="barra-menu"
          >
            <span className="icone-barra">
              <span className="relative">
                <Menu className={i} />
                {atencaoNoMenu && <PontoDeAtencao />}
              </span>
            </span>
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
