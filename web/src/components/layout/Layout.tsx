import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  FileSpreadsheet,
  FileStack,
  FolderInput,
  FolderUp,
  Gauge,
  Inbox,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LineChart,
  ListChecks,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  TriangleAlert,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { api } from '../../lib/api';
import { formatarCnpj } from '../../lib/formato';
import { cx } from '../ui';
import { lerEmpresaAtual, salvarEmpresaAtual } from '../../lib/empresaAtual';
import type { EmpresaAcesso } from '../../lib/tipos';
import { podeVerEmBreve } from '../../pages/interno/EmBreve';
import { NOME_SISTEMA, ROTA_LOGIN } from '@shared/dominio';

interface ItemMenu {
  para: string;
  rotulo: string;
  icone: ReactNode;
  fim?: boolean;
  emBreve?: boolean;
  /** Outros endereços em que o item também fica marcado (ex.: a rotina aberta marca o Painel de apuração). */
  ativoEm?: RegExp;
}

function useEmpresaDaRota(empresas: EmpresaAcesso[]): EmpresaAcesso | null {
  const m = useMatch('/empresas/:empresaId/*');
  const idRota = m?.params.empresaId;
  const id = idRota ?? lerEmpresaAtual();
  return empresas.find((e) => e.id === id) ?? (empresas.length === 1 ? empresas[0] : null);
}

export function Layout() {
  const { sessao, sair, tem } = useAuth();
  const local = useLocation();
  const [menuAberto, setMenuAberto] = useState(false);
  const interno = sessao?.usuario.tipo === 'INTERNO';
  const empresas = sessao?.empresas ?? [];
  const empresaAtual = useEmpresaDaRota(empresas);

  useEffect(() => setMenuAberto(false), [local.pathname]);
  useEffect(() => {
    if (empresaAtual) salvarEmpresaAtual(empresaAtual.id);
  }, [empresaAtual]);

  const i = 'h-4 w-4';
  const itens: ItemMenu[] = [];
  if (interno) {
    if (tem('painel.visualizar')) itens.push({ para: '/interno/visao-geral', rotulo: 'Visão geral', icone: <LayoutDashboard className={i} /> });
    if (tem('painel.visualizar')) itens.push({ para: '/interno', rotulo: 'Painel de apuração', icone: <Gauge className={i} />, fim: true, ativoEm: /^\/interno\/rotinas\/[^/]+/ });
    if (tem('painel.visualizar')) itens.push({ para: '/interno/divergencias', rotulo: 'Divergências', icone: <TriangleAlert className={i} /> });
    if (tem('conferencia.operar')) itens.push({ para: '/interno/conferencia', rotulo: 'Conferência', icone: <Inbox className={i} /> });
    if (tem('documento.analisar')) itens.push({ para: '/interno/documentos', rotulo: 'Análise de documentos', icone: <ClipboardCheck className={i} />, fim: true });
    if (tem('empresa.visualizar')) itens.push({ para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} /> });
    if (tem('rotina.configurar')) itens.push({ para: '/interno/rotinas', rotulo: 'Configuração de rotinas', icone: <ListChecks className={i} />, fim: true });
    if (tem('competencia.abrir')) itens.push({ para: '/interno/competencias', rotulo: 'Competências', icone: <FolderInput className={i} /> });
    if (tem('lote.importar')) itens.push({ para: '/interno/documentos/importar', rotulo: 'Importar documentos', icone: <FolderUp className={i} /> });
    if (tem('demanda.importar')) itens.push({ para: '/interno/demandas/importar', rotulo: 'Importar demandas', icone: <FileSpreadsheet className={i} /> });
    if (tem('calendario.visualizar')) itens.push({ para: '/interno/calendario', rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    if (tem('vinculo.visualizar')) itens.push({ para: '/interno/vinculos', rotulo: 'Acessos de clientes', icone: <KeyRound className={i} /> });
    if (tem('usuario.visualizar')) itens.push({ para: '/interno/usuarios', rotulo: 'Usuários', icone: <Users className={i} /> });
    if (tem('indicadores.visualizar')) itens.push({ para: '/interno/indicadores', rotulo: 'Indicadores', icone: <LineChart className={i} /> });
    // Módulos "Em breve" (8.9): só Administrador e Gestor
    if (podeVerEmBreve(sessao?.usuario.perfilInterno)) {
      itens.push({ para: '/interno/parcelamentos', rotulo: 'Parcelamentos', icone: <Landmark className={i} />, emBreve: true });
      itens.push({ para: '/interno/monitor-consistencia', rotulo: 'Monitor de consistência', icone: <Activity className={i} />, emBreve: true });
    }
    if (tem('auditoria.visualizar')) itens.push({ para: '/interno/auditoria', rotulo: 'Auditoria', icone: <ShieldCheck className={i} /> });
    if (tem('config.gerenciar')) itens.push({ para: '/interno/configuracoes', rotulo: 'Configurações', icone: <Settings className={i} /> });
  } else {
    if (empresas.length > 1) itens.push({ para: '/empresas', rotulo: 'Minhas empresas', icone: <Building2 className={i} />, fim: true });
    if (empresaAtual) {
      itens.push({ para: `/empresas/${empresaAtual.id}`, rotulo: 'Meu acompanhamento', icone: <LayoutDashboard className={i} />, fim: true });
      if (empresaAtual.capacidades.includes('documento.visualizar'))
        itens.push({ para: `/empresas/${empresaAtual.id}/documentos`, rotulo: 'Central de documentos', icone: <FileStack className={i} /> });
      itens.push({ para: `/empresas/${empresaAtual.id}/calendario`, rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    }
    itens.push({ para: '/solicitar-acesso', rotulo: 'Solicitar acesso', icone: <KeyRound className={i} /> });
  }
  itens.push({ para: '/notificacoes', rotulo: 'Notificações', icone: <Bell className={i} /> });
  itens.push({ para: '/perfil', rotulo: 'Meu perfil', icone: <UserCircle className={i} /> });

  const menu = (
    <nav className="flex flex-1 flex-col gap-0.5 p-3" aria-label="Menu principal">
      {itens.map((item) => (
        <NavLink
          key={item.para}
          to={item.para}
          end={item.fim}
          className={({ isActive }) =>
            cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive || item.ativoEm?.test(local.pathname) ? 'bg-destaque-suave text-destaque ring-1 ring-destaque/30 ring-inset' : 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto')
          }
        >
          {item.icone}
          {item.rotulo}
          {item.emBreve && <span className="ml-auto shrink-0 rounded-full bg-superficie-elevada px-1.5 py-0.5 whitespace-nowrap text-[10px] font-semibold tracking-wide text-texto-secundario uppercase ring-1 ring-borda-forte ring-inset">Em breve</span>}
        </NavLink>
      ))}
      <button
        type="button"
        onClick={() => sair(interno ? ROTA_LOGIN.EQUIPE : ROTA_LOGIN.CLIENTE)}
        className="mt-auto flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-texto-secundario hover:bg-superficie-elevada"
      >
        <LogOut className={i} /> Sair
      </button>
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Menu lateral — desktop */}
      {/* A coluna ocupa a altura toda da página; o menu fica fixo dentro dela */}
      <div className="hidden w-64 shrink-0 border-r border-borda bg-superficie lg:block">
        <aside className="sticky top-0 flex h-screen flex-col">
          <Marca interno={interno} />
          {menu}
        </aside>
      </div>

      {/* Menu lateral — mobile */}
      {menuAberto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMenuAberto(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col overflow-y-auto bg-superficie shadow-xl">
            <div className="flex items-center justify-between pr-3">
              <Marca interno={interno} />
              <button type="button" onClick={() => setMenuAberto(false)} className="rounded-md p-2 text-texto-secundario hover:bg-superficie-elevada" aria-label="Fechar menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {menu}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-borda bg-superficie/95 px-3 backdrop-blur sm:px-5">
          <button type="button" onClick={() => setMenuAberto(true)} className="rounded-md p-2 text-texto-secundario hover:bg-superficie-elevada lg:hidden" aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          {!interno && empresas.length > 0 && <SeletorEmpresa empresas={empresas} atual={empresaAtual} />}
          {interno && <span className="hidden text-sm font-medium text-texto-secundario sm:inline">Área da equipe GCF</span>}
          <div className="ml-auto flex items-center gap-1">
            <SinoNotificacoes />
            <Link to="/perfil" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-texto hover:bg-superficie-elevada">
              <UserCircle className="h-5 w-5 text-texto-terciario" />
              <span className="hidden max-w-40 truncate sm:inline">{sessao?.usuario.nome}</span>
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6">
          <Outlet />
        </main>
        <footer className="px-6 py-4 text-center text-xs text-texto-terciario">
          {NOME_SISTEMA} · Grupo Conceito Fiscal ·{' '}
          <Link to="/termos" className="hover:underline">
            Termo de uso e privacidade
          </Link>
        </footer>
      </div>
    </div>
  );
}

function Marca({ interno }: { interno: boolean }) {
  return (
    <Link to={interno ? '/interno' : '/'} className="flex items-center gap-3 px-5 py-4">
      <img src="/logo.svg" alt="" className="h-9 w-9" />
      <div className="leading-tight">
        <p className="text-sm font-bold tracking-wide text-destaque uppercase">{NOME_SISTEMA}</p>
        <p className="text-xs text-texto-secundario">Grupo Conceito Fiscal</p>
      </div>
    </Link>
  );
}

function SeletorEmpresa({ empresas, atual }: { empresas: EmpresaAcesso[]; atual: EmpresaAcesso | null }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const fora = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setAberto(false);
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="flex max-w-[60vw] items-center gap-2 rounded-lg border border-borda px-3 py-1.5 text-left text-sm hover:bg-superficie-elevada sm:max-w-md"
        aria-haspopup="listbox"
        aria-expanded={aberto}
      >
        <Building2 className="h-4 w-4 shrink-0 text-destaque" />
        <span className="min-w-0">
          <span className="block truncate font-medium text-texto">{atual ? atual.nomeFantasia || atual.razaoSocial : 'Selecione a empresa'}</span>
          {atual && <span className="block text-xs text-texto-secundario">{formatarCnpj(atual.cnpj)}</span>}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-texto-terciario" />
      </button>
      {aberto && (
        <div className="absolute left-0 z-40 mt-1 max-h-96 w-80 max-w-[90vw] overflow-y-auto rounded-xl border border-borda bg-superficie p-1 shadow-lg" role="listbox">
          {empresas.length > 1 && (
            <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-destaque hover:bg-destaque-suave" onClick={() => { setAberto(false); navigate('/empresas'); }}>
              Ver todas as empresas ({empresas.length})
            </button>
          )}
          {empresas.map((e) => (
            <button
              key={e.id}
              type="button"
              role="option"
              aria-selected={e.id === atual?.id}
              onClick={() => {
                setAberto(false);
                navigate(`/empresas/${e.id}`);
              }}
              className={cx('w-full rounded-lg px-3 py-2 text-left hover:bg-superficie-elevada', e.id === atual?.id && 'bg-superficie-elevada')}
            >
              <span className="block truncate text-sm font-medium text-texto">{e.razaoSocial}</span>
              <span className="block text-xs text-texto-secundario">{formatarCnpj(e.cnpj)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SinoNotificacoes() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notificacoes', 'contagem'],
    queryFn: () => api.get<{ naoLidas: number }>('/notificacoes/contagem', { passiva: true }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const n = data?.naoLidas ?? 0;
  useEffect(() => {
    document.title = n > 0 ? `(${n}) ${NOME_SISTEMA}` : NOME_SISTEMA;
  }, [n]);
  return (
    <Link
      to="/notificacoes"
      onClick={() => qc.invalidateQueries({ queryKey: ['notificacoes'] })}
      className="relative rounded-lg p-2 text-texto-secundario hover:bg-superficie-elevada"
      aria-label={n > 0 ? `${n} notificações não lidas` : 'Notificações'}
    >
      <Bell className="h-5 w-5" />
      {n > 0 && (
        <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-perigo-solido px-1 text-[10px] font-bold text-sobre-destaque">
          {n > 99 ? '99+' : n}
        </span>
      )}
    </Link>
  );
}
