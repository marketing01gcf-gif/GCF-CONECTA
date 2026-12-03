import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  FileMinus,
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
  Mail,
  Menu,
  Settings,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { api, mensagemErro, qs } from '../../lib/api';
import { formatarCnpj } from '../../lib/formato';
import { Alerta, Botao, Carregando, cx, Gaveta } from '../ui';
import { LogoGCF } from '../LogoGCF';
import { consultaDeOutraEmpresa, escolherEmpresaAtual, salvarEmpresaAtual } from '../../lib/empresaAtual';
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
  return escolherEmpresaAtual(empresas, m?.params.empresaId);
}

/**
 * Isolamento entre empresas: ao trocar a empresa aberta (seletor, link ou notificação), tira do cache
 * as consultas da empresa anterior — os dados da X não ficam guardados para reaparecer na tela da Y.
 */
function useIsolarCacheDaEmpresa(empresaId: string | null) {
  const qc = useQueryClient();
  const anterior = useRef(empresaId);
  useEffect(() => {
    if (anterior.current === empresaId) return;
    anterior.current = empresaId;
    qc.removeQueries({ predicate: (q) => consultaDeOutraEmpresa(q.queryKey, empresaId) });
  }, [empresaId, qc]);
}

export function Layout() {
  const { sessao, sair, tem } = useAuth();
  const local = useLocation();
  const [menuAberto, setMenuAberto] = useState(false);
  const interno = sessao?.usuario.tipo === 'INTERNO';
  const empresas = sessao?.empresas ?? [];
  const empresaAtual = useEmpresaDaRota(empresas);
  useIsolarCacheDaEmpresa(interno ? null : (empresaAtual?.id ?? null));

  const fecharMenu = useCallback(() => setMenuAberto(false), []);
  // A gaveta fecha ao navegar e quando a tela passa a ter o menu lateral fixo (1024 px ou mais)
  useEffect(() => setMenuAberto(false), [local.pathname]);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const f = () => mq.matches && setMenuAberto(false);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  useEffect(() => {
    if (empresaAtual) salvarEmpresaAtual(empresaAtual.id);
  }, [empresaAtual]);

  const i = 'h-4 w-4';
  const itens: ItemMenu[] = [];
  if (interno) {
    if (tem('painel.visualizar')) itens.push({ para: '/interno/visao-geral', rotulo: 'Visão geral', icone: <LayoutDashboard className={i} /> });
    if (tem('painel.visualizar')) itens.push({ para: '/interno', rotulo: 'Painel de apuração', icone: <Gauge className={i} />, fim: true, ativoEm: /^\/interno\/rotinas\/[^/]+/ });
    if (tem('painel.visualizar')) itens.push({ para: '/interno/divergencias', rotulo: 'Divergências', icone: <TriangleAlert className={i} /> });
    if (tem('conferencia.operar')) itens.push({ para: '/interno/conferencia', rotulo: 'Conferência', icone: <Inbox className={i} />, fim: true });
    if (tem('entrega.publicar')) itens.push({ para: '/interno/conferencia/guias', rotulo: 'Conferir guias', icone: <FileCheck2 className={i} /> });
    if (tem('documento.analisar')) itens.push({ para: '/interno/documentos', rotulo: 'Análise de documentos', icone: <ClipboardCheck className={i} />, fim: true });
    if (tem('empresa.visualizar')) itens.push({ para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} /> });
    if (tem('rotina.configurar')) itens.push({ para: '/interno/rotinas', rotulo: 'Configuração de rotinas', icone: <ListChecks className={i} />, fim: true });
    if (tem('competencia.abrir')) itens.push({ para: '/interno/competencias', rotulo: 'Competências', icone: <FolderInput className={i} /> });
    if (tem('lote.importar')) itens.push({ para: '/interno/documentos/importar', rotulo: 'Importar documentos', icone: <FolderUp className={i} /> });
    if (tem('demanda.importar')) itens.push({ para: '/interno/demandas/importar', rotulo: 'Importar demandas', icone: <FileSpreadsheet className={i} /> });
    // 8.11 — arquivo sem_movimento.csv da automação (Gestor e Administrador)
    if (tem('demanda.importar')) itens.push({ para: '/interno/movimento/importar', rotulo: 'Importar sem movimento', icone: <FileMinus className={i} /> });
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
    if (tem('sistema.saude')) itens.push({ para: '/saude', rotulo: 'Saúde do sistema', icone: <Stethoscope className={i} /> });
  } else {
    if (empresas.length > 1) itens.push({ para: '/empresas', rotulo: 'Minhas empresas', icone: <Building2 className={i} />, fim: true });
    if (empresaAtual) {
      itens.push({ para: `/empresas/${empresaAtual.id}`, rotulo: 'Meu acompanhamento', icone: <LayoutDashboard className={i} />, fim: true });
      // Central: documentos pedidos (documento.visualizar) e/ou "Disponibilizados pelo escritório" (entrega.visualizar — Financeiro)
      if (empresaAtual.capacidades.includes('documento.visualizar') || empresaAtual.capacidades.includes('entrega.visualizar'))
        itens.push({ para: `/empresas/${empresaAtual.id}/documentos`, rotulo: 'Central de documentos', icone: <FileStack className={i} /> });
      itens.push({ para: `/empresas/${empresaAtual.id}/calendario`, rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    }
    itens.push({ para: '/solicitar-acesso', rotulo: 'Solicitar acesso', icone: <KeyRound className={i} /> });
  }
  itens.push({ para: '/notificacoes', rotulo: 'Notificações', icone: <Bell className={i} /> });
  itens.push({ para: '/perfil', rotulo: 'Meu perfil', icone: <UserCircle className={i} /> });

  const menu = (
    <nav className="flex flex-1 flex-col gap-0.5 p-3" aria-label="Menu principal" data-testid="menu-principal">
      {itens.map((item) => (
        <NavLink
          key={item.para}
          to={item.para}
          end={item.fim}
          className={({ isActive }) =>
            cx('flex min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive || item.ativoEm?.test(local.pathname) ? 'bg-destaque-suave text-destaque ring-1 ring-destaque/30 ring-inset' : 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto')
          }
        >
          <span className="shrink-0">{item.icone}</span>
          <span className="min-w-0">{item.rotulo}</span>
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

      {/* Menu em gaveta — abaixo de 1024 px (fecha com Esc, clique fora e ao navegar; foco preso enquanto aberta) */}
      <Gaveta aberto={menuAberto} aoFechar={fecharMenu} rotulo="Menu" className="lg:hidden">
        <div className="flex items-center justify-between pr-3">
          <Marca interno={interno} />
          <button type="button" onClick={fecharMenu} className="inline-flex items-center justify-center rounded-md p-2 text-texto-secundario hover:bg-superficie-elevada" aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        {menu}
      </Gaveta>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-borda bg-superficie/95 px-3 backdrop-blur sm:px-5">
          <button type="button" onClick={() => setMenuAberto(true)} className="inline-flex shrink-0 items-center justify-center rounded-md p-2 text-texto-secundario hover:bg-superficie-elevada lg:hidden" aria-label="Abrir menu" aria-expanded={menuAberto} aria-haspopup="dialog" data-testid="abrir-menu">
            <Menu className="h-5 w-5" />
          </button>
          {/* Logo no cabeçalho quando o menu lateral está recolhido */}
          <Link to={interno ? '/interno' : '/'} className="inline-flex shrink-0 items-center lg:hidden">
            <LogoGCF tamanho="pequeno" className="p-0.5" />
          </Link>
          {!interno && empresas.length > 0 && <SeletorEmpresa empresas={empresas} atual={empresaAtual} />}
          {interno && <span className="hidden text-sm font-medium text-texto-secundario sm:inline">Área da equipe GCF</span>}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <SinoNotificacoes empresaId={interno ? null : (empresaAtual?.id ?? null)} />
            <Link to="/perfil" className="hidden items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-texto hover:bg-superficie-elevada sm:flex" aria-label="Meu perfil">
              <UserCircle className="h-5 w-5 text-texto-terciario" />
              <span className="hidden max-w-40 truncate sm:inline">{sessao?.usuario.nome}</span>
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-3 py-5 sm:px-6">
          {/* Telas carregadas sob demanda: o menu e o cabeçalho continuam à mostra */}
          {!interno && sessao?.usuario.emailConfirmado === false && <AvisoConfirmarEmail />}
          {interno && tem('sistema.saude') && <AvisoEnvioEmails />}
          <Suspense fallback={<Carregando />}>
            <Outlet />
          </Suspense>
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
      <LogoGCF tamanho="pequeno" />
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
    <div ref={ref} className="relative min-w-0 flex-1 sm:flex-initial">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="flex w-full max-w-md min-w-0 items-center gap-2 rounded-lg border border-borda px-3 py-1.5 text-left text-sm hover:bg-superficie-elevada"
        aria-haspopup="listbox"
        aria-expanded={aberto}
      >
        <Building2 className="h-4 w-4 shrink-0 text-destaque" />
        <span className="min-w-0">
          <span className="block truncate font-medium text-texto">{atual ? atual.nomeFantasia || atual.razaoSocial : 'Selecione a empresa'}</span>
          {atual && <span className="block truncate text-xs text-texto-secundario">{formatarCnpj(atual.cnpj)}</span>}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-texto-terciario" />
      </button>
      {aberto && (
        <div className="absolute left-0 z-40 mt-1 max-h-96 w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-borda bg-superficie p-1 shadow-lg" role="listbox">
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

/** Cliente: conta só os avisos da empresa aberta (e os gerais da conta) — nunca soma empresas. */
function SinoNotificacoes({ empresaId }: { empresaId: string | null }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notificacoes', 'contagem', empresaId],
    queryFn: () => api.get<{ naoLidas: number }>(`/notificacoes/contagem${qs({ empresaId })}`, { passiva: true }),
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
      className="relative inline-flex items-center justify-center rounded-lg p-2 text-texto-secundario hover:bg-superficie-elevada"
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

/** 8.4 — cliente com e-mail ainda não confirmado: aviso discreto com "Reenviar link". */
/** Bloco 9 — Estado da chave ENVIO_EMAILS, sempre à mostra para o Administrador (o servidor só responde a ele). */
function AvisoEnvioEmails() {
  const { data } = useQuery({
    queryKey: ['interno', 'sistema', 'envio-emails'],
    queryFn: () => api.get<{ modo: 'desligado' | 'teste' | 'ligado'; saem: boolean; descricao: string }>('/interno/sistema/envio-emails', { passiva: true }),
    staleTime: 5 * 60_000,
  });
  if (!data) return null;
  const rotulo = { desligado: 'DESLIGADO', teste: 'TESTE', ligado: 'LIGADO' }[data.modo];
  const cor = data.modo === 'ligado' ? 'border-sucesso-borda bg-sucesso-fundo' : data.modo === 'teste' ? 'border-info-borda bg-info-fundo' : 'border-borda-forte bg-superficie-elevada';
  return (
    <div className={cx('mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-xs text-texto', cor)} data-testid="aviso-envio-emails" role="status">
      <Mail className="h-4 w-4 shrink-0" aria-hidden />
      <span className="font-semibold">Envio de e-mails: {rotulo}</span>
      <span className="text-texto-secundario">{data.descricao}</span>
      <Link to="/saude" className="link ml-auto">
        Saúde do sistema
      </Link>
    </div>
  );
}

function AvisoConfirmarEmail() {
  const [estado, setEstado] = useState<{ enviando: boolean; mensagem: string | null; erro: string | null }>({ enviando: false, mensagem: null, erro: null });
  async function reenviar() {
    setEstado({ enviando: true, mensagem: null, erro: null });
    try {
      const r = await api.post<{ mensagem: string }>('/auth/email/enviar-confirmacao', {});
      setEstado({ enviando: false, mensagem: r.mensagem, erro: null });
    } catch (e) {
      setEstado({ enviando: false, mensagem: null, erro: mensagemErro(e) });
    }
  }
  return (
    <div className="mb-4" data-testid="aviso-confirmar-email">
      <Alerta tipo={estado.erro ? 'erro' : estado.mensagem ? 'sucesso' : 'info'} titulo="Confirme seu e-mail">
        <p>{estado.erro ?? estado.mensagem ?? 'Enviamos um link de confirmação para o seu e-mail. Confirmar ajuda o escritório a reconhecer seus pedidos de acesso.'}</p>
        {!estado.mensagem && (
          <Botao tamanho="sm" variante="secundario" className="mt-2" carregando={estado.enviando} disabled={estado.enviando} onClick={reenviar}>
            Reenviar link
          </Botao>
        )}
      </Alerta>
    </div>
  );
}
