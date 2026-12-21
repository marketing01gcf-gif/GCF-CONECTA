import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Briefcase,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  FileStack,
  FileText,
  FolderInput,
  FolderUp,
  Gauge,
  House,
  Inbox,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LineChart,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Send,
  Settings,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { api, mensagemErro } from '../../lib/api';
import { formatarCnpj, iniciais } from '../../lib/formato';
import { Alerta, Botao, Carregando, cx, Gaveta } from '../ui';
import { LogoGCF } from '../LogoGCF';
import { AvisosAoEntrar } from '../avisosAoEntrar';
import { AvisosObrigatoriosCliente } from '../avisosCliente';
import { CelularDaEquipe, TopoDaTela } from '../../lib/celularDaEquipe';
import { useCelular } from '../../lib/useCelular';
import { BarraInferior, TELAS_DA_GESTAO, useNaoLidas } from './barraInferior';
import { OpcoesTema, SeletorTema } from '../seletorTema';
import { useGestao } from '../verMais';
import { consultaDeOutraEmpresa, escolherEmpresaAtual, salvarEmpresaAtual } from '../../lib/empresaAtual';
import type { EmpresaAcesso } from '../../lib/tipos';
import { podeVerEmBreve } from '../../pages/interno/EmBreve';
import { abasImportarPermitidas } from '../../pages/interno/abasImportar';
import { NOME_SISTEMA, ROTA_LOGIN, ROTULO_PERFIL_EXTERNO, type PerfilExterno, type PerfilInterno } from '@shared/dominio';

interface ItemMenu {
  para: string;
  rotulo: string;
  icone: ReactNode;
  fim?: boolean;
  emBreve?: boolean;
  /** Outros endereços em que o item também fica marcado (ex.: a rotina aberta marca o Painel de apuração). */
  ativoEm?: RegExp;
}

/** Seção do menu lateral, com título curto (as seções vazias para o perfil não aparecem). */
interface SecaoMenu {
  titulo?: string;
  itens: ItemMenu[];
}

/** Perfil no cabeçalho, ao lado do nome. Sem campo de gênero no cadastro, "Gestor(a)" e "Administrador(a)". */
const ROTULO_PERFIL_CURTO: Record<PerfilInterno, string> = {
  ADMIN: 'Administrador(a)',
  GESTOR: 'Gestor(a)',
  SUPERVISOR: 'Supervisor(a)',
  FISCAL: 'Fiscal',
};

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
  // Celular (até 767 px): "Menu" da barra inferior abre o restante das opções numa folha que sobe de baixo
  const [folhaAberta, setFolhaAberta] = useState(false);
  const fecharFolha = useCallback(() => setFolhaAberta(false), []);
  // A gaveta e a folha fecham ao navegar; a gaveta também quando a tela passa a ter o menu lateral fixo (1024 px ou mais)
  useEffect(() => {
    setMenuAberto(false);
    setFolhaAberta(false);
  }, [local.pathname, local.hash]);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const f = () => mq.matches && setFolhaAberta(false);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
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
  const gestao = useGestao();
  // D336 / D341 — celular da equipe toda (Gestor, Administrador e Fiscal); o cliente não muda
  const celularDaEquipe = useCelular() && interno;
  const [topo, setTopo] = useState<HTMLElement | null>(null);
  const [emBreveAberto, setEmBreveAberto] = useState(false);
  const perfilInterno = sessao?.usuario.perfilInterno ?? null;
  const secoes: SecaoMenu[] = [];
  // Cliente com 2 ou mais empresas: visão do grupo (no menu lateral e na folha do celular)
  const minhasEmpresas: ItemMenu = { para: '/empresas', rotulo: 'Minhas empresas', icone: <Building2 className={i} />, fim: true };
  if (interno && perfilInterno === 'GESTOR') {
    // D323 e D601 — menu do Gestor: curto e na ordem de uso, só para consulta; a operação é do Fiscal, do Supervisor e do Administrador
    // D335 — sem "Painel de apuração": ele abre por dentro da Gestão, que fica marcada no Painel e na rotina aberta
    const gestor: ItemMenu[] = [{ para: '/interno/gestao', rotulo: 'Gestão do escritório', icone: <LayoutDashboard className={i} />, ativoEm: TELAS_DA_GESTAO }];
    // Os grupos abrem por Empresas
    if (tem('empresa.visualizar')) gestor.push({ para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} />, ativoEm: /^\/interno\/grupos(\/|$)/ });
    if (tem('calendario.visualizar')) gestor.push({ para: '/interno/calendario', rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    if (tem('indicadores.visualizar')) gestor.push({ para: '/interno/indicadores', rotulo: 'Indicadores', icone: <LineChart className={i} /> });
    secoes.push({ itens: gestor });
    const pessoas: ItemMenu[] = [];
    if (tem('usuario.visualizar')) pessoas.push({ para: '/interno/usuarios', rotulo: 'Usuários', icone: <Users className={i} /> });
    if (tem('vinculo.visualizar')) pessoas.push({ para: '/interno/vinculos', rotulo: 'Acessos de clientes', icone: <KeyRound className={i} /> });
    if (tem('auditoria.visualizar')) pessoas.push({ para: '/interno/auditoria', rotulo: 'Auditoria', icone: <ShieldCheck className={i} /> });
    secoes.push({ titulo: 'Administração', itens: pessoas });
  } else if (interno) {
    // Tela inicial de cada perfil: o Fiscal começa pela própria carteira; o Administrador (como o Gestor), pelo escritório todo
    const inicio: ItemMenu[] = [];
    if (perfilInterno === 'FISCAL') inicio.push({ para: '/interno/minha-carteira', rotulo: 'Minhas atividades', icone: <Briefcase className={i} /> });
    else if (tem('painel.visualizar')) inicio.push({ para: '/interno/gestao', rotulo: 'Gestão do escritório', icone: <LayoutDashboard className={i} /> });
    // D602 — o Supervisor trabalha em todas as carteiras: as atividades dele juntam as de todos os fiscais
    if (perfilInterno === 'SUPERVISOR') inicio.push({ para: '/interno/minha-carteira', rotulo: 'Minhas atividades', icone: <Briefcase className={i} /> });
    secoes.push({ itens: inicio });

    const diaADia: ItemMenu[] = [];
    if (tem('painel.visualizar')) diaADia.push({ para: '/interno/painel', rotulo: 'Painel de apuração', icone: <Gauge className={i} />, ativoEm: /^\/interno\/rotinas\/[^/]+/ });
    // Uma tela só, com as abas "Guias para publicar" e "Documentos não identificados"
    if (tem('entrega.publicar') || tem('conferencia.operar')) diaADia.push({ para: '/interno/conferencia', rotulo: 'Conferência', icone: <Inbox className={i} /> });
    if (tem('documento.analisar')) diaADia.push({ para: '/interno/documentos', rotulo: 'Análise de documentos', icone: <ClipboardCheck className={i} />, fim: true });
    if (tem('painel.visualizar')) diaADia.push({ para: '/interno/divergencias', rotulo: 'Divergências', icone: <TriangleAlert className={i} /> });
    if (tem('calendario.visualizar')) diaADia.push({ para: '/interno/calendario', rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    secoes.push({ titulo: 'Dia a dia', itens: diaADia });

    const cadastros: ItemMenu[] = [];
    if (tem('empresa.visualizar')) cadastros.push({ para: '/interno/empresas', rotulo: 'Empresas', icone: <Building2 className={i} />, ativoEm: /^\/interno\/grupos(\/|$)/ });
    if (tem('rotina.configurar')) cadastros.push({ para: '/interno/rotinas', rotulo: 'Rotinas', icone: <ListChecks className={i} />, fim: true });
    if (tem('rotina.configurar')) cadastros.push({ para: '/interno/tipos-documento', rotulo: 'Tipos de documento', icone: <FileText className={i} /> });
    // D506 — o que a equipe envia ao cliente, por tributação (Administrador e Supervisor)
    if (tem('entrega.configurarTipos')) cadastros.push({ para: '/interno/tipos-entrega', rotulo: 'Tipos de entrega', icone: <Send className={i} /> });
    if (tem('competencia.abrir')) cadastros.push({ para: '/interno/competencias', rotulo: 'Competências', icone: <FolderInput className={i} /> });
    secoes.push({ titulo: 'Cadastros', itens: cadastros });

    // Uma tela só, com uma aba por tipo de arquivo (documentos, demandas, sem movimento, empresas)
    if (abasImportarPermitidas(tem).length > 0) secoes.push({ itens: [{ para: '/interno/importar', rotulo: 'Importar', icone: <FolderUp className={i} /> }] });

    const acompanhamento: ItemMenu[] = [];
    if (tem('indicadores.visualizar')) acompanhamento.push({ para: '/interno/indicadores', rotulo: 'Indicadores', icone: <LineChart className={i} /> });
    // Módulos "Em breve" (8.9): só Administrador (D320)
    if (podeVerEmBreve(perfilInterno)) {
      acompanhamento.push({ para: '/interno/parcelamentos', rotulo: 'Parcelamentos', icone: <Landmark className={i} />, emBreve: true });
      acompanhamento.push({ para: '/interno/monitor-consistencia', rotulo: 'Monitor de consistência', icone: <Activity className={i} />, emBreve: true });
    }
    secoes.push({ titulo: 'Acompanhamento', itens: acompanhamento });

    const administracao: ItemMenu[] = [];
    if (tem('usuario.visualizar')) administracao.push({ para: '/interno/usuarios', rotulo: 'Usuários', icone: <Users className={i} /> });
    if (tem('vinculo.visualizar')) administracao.push({ para: '/interno/vinculos', rotulo: 'Acessos de clientes', icone: <KeyRound className={i} /> });
    if (tem('auditoria.visualizar')) administracao.push({ para: '/interno/auditoria', rotulo: 'Auditoria', icone: <ShieldCheck className={i} /> });
    if (tem('config.gerenciar')) administracao.push({ para: '/interno/configuracoes', rotulo: 'Configurações', icone: <Settings className={i} />, ativoEm: /^\/interno\/feriados(\/|$)/ });
    if (tem('sistema.saude')) administracao.push({ para: '/saude', rotulo: 'Saúde do sistema', icone: <Stethoscope className={i} /> });
    secoes.push({ titulo: 'Administração', itens: administracao });
  } else {
    // Cliente: os mesmos nomes da barra de baixo do celular (Início, Documentos, Calendário)
    const cliente: ItemMenu[] = [];
    if (empresas.length > 1) cliente.push(minhasEmpresas);
    if (empresaAtual) {
      const base = `/empresas/${empresaAtual.id}`;
      const caps = empresaAtual.capacidades;
      // "Início" também fica marcado na rotina aberta (como na barra do celular)
      cliente.push({ para: base, rotulo: 'Início', icone: <House className={i} />, fim: true, ativoEm: new RegExp(`^${base}/rotinas(/|$)`) });
      // Documentos: abas Pedidos e Meus envios (documento.visualizar) e/ou Guias do escritório (entrega.visualizar — Financeiro)
      if (caps.includes('documento.visualizar') || caps.includes('entrega.visualizar')) cliente.push({ para: `${base}/documentos`, rotulo: 'Documentos', icone: <FileStack className={i} /> });
      if (caps.includes('calendario.visualizar')) cliente.push({ para: `${base}/calendario`, rotulo: 'Calendário', icone: <CalendarDays className={i} /> });
    }
    secoes.push({ itens: cliente });
  }
  // "Notificações" saiu do menu: o sino do cabeçalho (sempre à mostra, com a contagem) leva à mesma tela
  const conta: ItemMenu[] = [{ para: '/perfil', rotulo: 'Meu perfil', icone: <UserCircle className={i} /> }];
  // Cliente: "Solicitar acesso" (uso raro) fica no bloco da conta, junto de "Meu perfil" e "Sair"
  if (!interno) conta.push({ para: '/solicitar-acesso', rotulo: 'Solicitar acesso', icone: <KeyRound className={i} /> });

  const link = (item: ItemMenu) => (
    <NavLink
      key={item.para}
      to={item.para}
      end={item.fim}
      className={({ isActive }) =>
        cx(
          'relative flex min-w-0 items-center gap-3 rounded-md px-3 py-1.5 text-sm font-medium',
          isActive || item.ativoEm?.test(local.pathname)
            ? 'bg-menu-ativo text-sobre-menu-ativo before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-menu-marca'
            : 'text-sobre-menu hover:bg-menu-hover',
        )
      }
    >
      <span className="shrink-0">{item.icone}</span>
      <span className="min-w-0">{item.rotulo}</span>
      {item.emBreve && <span className="ml-auto shrink-0 rounded-sm px-1.5 py-0.5 whitespace-nowrap text-xs font-medium ring-1 ring-current ring-inset">Em breve</span>}
    </NavLink>
  );

  const botaoSair = (
    <button
      type="button"
      onClick={() => sair(interno ? ROTA_LOGIN.EQUIPE : ROTA_LOGIN.CLIENTE)}
      className="flex items-center gap-3 rounded-md px-3 py-1.5 text-sm font-medium text-sobre-menu hover:bg-menu-hover"
      data-testid="menu-sair"
    >
      <LogOut className={i} /> Sair
    </button>
  );

  // D299 — os módulos "Em breve" ficam recolhidos no fim da seção (abertos quando a tela deles está aberta)
  const itensDaSecao = (s: SecaoMenu) => {
    const emBreve = s.itens.filter((x) => x.emBreve);
    if (emBreve.length === 0) return s.itens.map(link);
    const aberto = emBreveAberto || emBreve.some((x) => local.pathname.startsWith(x.para));
    return (
      <>
        {s.itens.filter((x) => !x.emBreve).map(link)}
        <button
          type="button"
          onClick={() => setEmBreveAberto(!aberto)}
          aria-expanded={aberto}
          className="flex items-center gap-3 rounded-md px-3 py-1.5 text-left text-sm font-medium text-sobre-menu hover:bg-menu-hover"
          data-testid="menu-em-breve"
        >
          <ChevronDown className={cx(i, 'shrink-0 transition-transform', !aberto && '-rotate-90')} aria-hidden />
          Em breve ({emBreve.length})
        </button>
        {aberto && emBreve.map(link)}
      </>
    );
  };

  // Rolagem própria do menu (altura da tela): rola até o último item e não "empurra" a página quando chega ao fim
  const montarMenu = (lista: SecaoMenu[], antesDeSair?: ReactNode) => (
    <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-3" aria-label="Menu principal" data-testid="menu-principal">
      {lista
        .filter((s) => s.itens.length > 0)
        .map((s, n) => (
          <div key={s.titulo ?? `secao-${n}`} className={cx('flex flex-col gap-0.5', n > 0 && 'mt-3 border-t border-menu-borda pt-3')} data-testid="menu-secao">
            {s.titulo && <p className="px-3 pb-1 text-xs font-semibold text-menu-marca">{s.titulo}</p>}
            {itensDaSecao(s)}
          </div>
        ))}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-menu-borda pt-3" data-testid="menu-conta">
        {conta.map(link)}
        {antesDeSair}
        {botaoSair}
      </div>
    </nav>
  );
  const menu = montarMenu(secoes);
  // D299 — folha do "Menu" da equipe no celular: sem o que já está na barra de baixo (D335: a do Gestor tem outros itens;
  // D341: a do Fiscal também)
  const NA_BARRA =
    perfilInterno === 'GESTOR'
      ? ['/interno/gestao', '/interno/empresas', '/interno/calendario', '/interno/indicadores']
      : perfilInterno === 'FISCAL'
        ? ['/interno/minha-carteira', '/interno/painel', '/interno/importar']
        : perfilInterno === 'SUPERVISOR'
          ? ['/interno/minha-carteira', '/interno/painel', '/interno/gestao']
          : ['/interno/gestao', '/interno/painel', '/interno/empresas'];
  const menuDaFolha = interno
    ? montarMenu(
        secoes.map((s) => ({ ...s, itens: s.itens.filter((x) => !NA_BARRA.includes(x.para)) })),
        // D336 — Administração, Meu perfil, tema e, por último, "Sair"
        <div className="-mx-3 my-2 border-y border-menu-borda">
          <OpcoesTema />
        </div>,
      )
    : menu;

  // Folha do "Menu" do CLIENTE no celular: só o que não está na barra de baixo (Início, Documentos e Calendário
  // já estão lá; sem empresa aberta, o "Início" da barra já é "Minhas empresas"). A gaveta do tablet e o menu lateral
  // continuam com o menu inteiro.
  const folhaCliente = (
    <>
      <nav className="flex flex-col gap-0.5 p-3" aria-label="Menu principal" data-testid="menu-principal">
        {(empresas.length > 1 && empresaAtual ? [minhasEmpresas, ...conta] : conta).map(link)}
      </nav>
      <div className="border-t border-menu-borda">
        <OpcoesTema />
      </div>
      <div className="border-t border-menu-borda p-3" data-testid="menu-conta">
        {botaoSair}
      </div>
    </>
  );

  const perfilEmpresa = !interno && empresaAtual ? empresaAtual.perfis.map((p) => ROTULO_PERFIL_EXTERNO[p as PerfilExterno] ?? p).join(', ') : '';
  const perfilVisivel = interno ? (perfilInterno ? ROTULO_PERFIL_CURTO[perfilInterno as PerfilInterno] : '') : perfilEmpresa;
  const primeiroNome = (sessao?.usuario.nome ?? '').trim().split(/\s+/)[0] ?? '';

  return (
    // data-area: ajustes visuais só da área de gestão (index.css, D300); data-equipe: o celular da equipe toda (D341)
    <div className="com-barra-inferior min-h-screen lg:flex" data-area={gestao ? 'gestao' : undefined} data-equipe={interno ? '' : undefined}>
      {/* Menu lateral — desktop: coluna fixa da altura da tela; o menu rola sozinho e a página rola sozinha */}
      <div className="area-menu hidden w-60 shrink-0 lg:block">
        <aside className="sticky top-0 flex h-dvh flex-col" data-testid="menu-lateral">
          <Marca interno={interno} />
          {menu}
        </aside>
      </div>

      {/* Menu em gaveta — abaixo de 1024 px (fecha com Esc, clique fora e ao navegar; foco preso enquanto aberta) */}
      <Gaveta aberto={menuAberto} aoFechar={fecharMenu} rotulo="Menu" className="gaveta-menu lg:hidden">
        <div className="flex items-center justify-between pr-3">
          <Marca interno={interno} />
          <button type="button" onClick={fecharMenu} className="inline-flex items-center justify-center rounded-md p-2 text-sobre-menu hover:bg-menu-hover" aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        {menu}
      </Gaveta>

      {/* Celular: o "Menu" da barra inferior abre as outras opções numa folha que sobe de baixo */}
      <Gaveta aberto={folhaAberta} aoFechar={fecharFolha} rotulo="Menu" lado="baixo" className="gaveta-menu md:hidden" testid="folha-menu">
        <div className="flex items-center justify-between border-b border-menu-borda py-1 pr-3 pl-5">
          <p className="text-sm font-semibold text-sobre-menu">Menu</p>
          <button type="button" onClick={fecharFolha} className="inline-flex items-center justify-center rounded-md p-2 text-sobre-menu hover:bg-menu-hover" aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        {interno ? (
          menuDaFolha
        ) : (
          folhaCliente
        )}
      </Gaveta>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cx('sticky top-0 z-30 flex items-center gap-2 border-b border-borda bg-barra px-3 sm:px-5', celularDaEquipe ? 'topo-celular' : 'h-14')}>
          <button type="button" onClick={() => setMenuAberto(true)} className="hidden shrink-0 items-center justify-center rounded-md p-2 text-texto-secundario hover:bg-superficie-elevada md:inline-flex lg:hidden" aria-label="Abrir menu" aria-expanded={menuAberto} aria-haspopup="dialog" data-testid="abrir-menu">
            <Menu className="h-5 w-5" />
          </button>
          {/* Logo no cabeçalho quando o menu lateral está recolhido */}
          {/* D336 / D341 — celular da equipe: o CabecalhoPagina põe aqui o "voltar" e o título; a logo só aparece se não houver título */}
          {celularDaEquipe && <div ref={setTopo} className="titulo-do-topo flex min-w-0 flex-1 items-center gap-1" data-testid="titulo-do-topo" />}
          <Link to={interno ? '/interno' : '/'} className="logo-do-topo inline-flex shrink-0 items-center lg:hidden">
            <LogoGCF tamanho="pequeno" className="p-0.5" />
          </Link>
          {!interno && empresas.length > 0 && <SeletorEmpresa empresas={empresas} atual={empresaAtual} />}
          <div className="ml-auto flex min-w-0 items-center gap-1">
            {/* Tema claro/escuro: no celular fica no "Menu" da barra inferior */}
            <SeletorTema className="hidden md:block" />
            <SinoNotificacoes empresaId={interno ? null : (empresaAtual?.id ?? null)} destacarNaTela={!interno} />
            {/* Quem está usando e com qual perfil (ex.: "Gabriela · Gestor(a)", "Bruno · Fiscal") */}
            <Link
              to="/perfil"
              className={cx('min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-texto hover:bg-superficie-elevada', interno ? 'flex' : 'hidden sm:flex')}
              aria-label={`Meu perfil — ${sessao?.usuario.nome ?? ''}${perfilVisivel ? `, ${perfilVisivel}` : ''}`}
              data-testid="cabecalho-usuario"
            >
              {celularDaEquipe ? (
                <span className="iniciais" aria-hidden>
                  {iniciais(sessao?.usuario.nome ?? '')}
                </span>
              ) : (
                <>
                  <UserCircle className="h-5 w-5 shrink-0 text-detalhe" />
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{primeiroNome}</span>
                    {perfilVisivel && <span className="text-texto-secundario"> · {perfilVisivel}</span>}
                  </span>
                </>
              )}
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-3 py-5 sm:px-6">
          {/* Telas carregadas sob demanda: o menu e o cabeçalho continuam à mostra */}
          {!interno && sessao?.usuario.emailConfirmado === false && <AvisoConfirmarEmail />}
          {interno && tem('sistema.saude') && <AvisoEnvioEmails />}
          <Suspense fallback={<Carregando />}>
            <CelularDaEquipe.Provider value={celularDaEquipe}>
              <TopoDaTela.Provider value={celularDaEquipe ? topo : null}>
                <Outlet />
              </TopoDaTela.Provider>
            </CelularDaEquipe.Provider>
          </Suspense>
        </main>
        {/* Notificações não lidas ao entrar. Equipe: uma vez por sessão. Cliente (D257): só as da empresa aberta, e a
            janela não fecha — cada uma precisa ser aberta (o "Sair" fica dentro dela) */}
        {interno ? <AvisosAoEntrar cliente={false} empresaId={null} /> : <AvisosObrigatoriosCliente empresaId={empresaAtual?.id ?? null} />}
        <BarraInferior interno={interno} perfilInterno={perfilInterno} empresaId={interno ? null : (empresaAtual?.id ?? null)} menuAberto={folhaAberta} abrirMenu={() => setFolhaAberta(true)} />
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
    <Link to={interno ? '/interno' : '/'} className="flex min-h-14 items-center gap-3 px-4 py-2">
      <LogoGCF tamanho="pequeno" className="p-0.5" />
      <div className="leading-tight">
        <p className="text-sm font-semibold text-sobre-menu">{NOME_SISTEMA}</p>
        <p className="text-xs text-sobre-menu">Grupo Conceito Fiscal</p>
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

  // Uma empresa só: não há o que escolher — só o nome e o CNPJ, sem seta e sem lista
  if (empresas.length === 1 && atual) {
    return (
      <div className="flex max-w-md min-w-0 flex-1 items-center gap-2 px-1 py-1.5 text-left text-sm sm:flex-initial" data-testid="empresa-aberta">
        <Building2 className="h-4 w-4 shrink-0 text-destaque" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate font-medium text-texto">{atual.nomeFantasia || atual.razaoSocial}</span>
          <span className="block truncate text-xs text-texto-secundario">{formatarCnpj(atual.cnpj)}</span>
        </span>
      </div>
    );
  }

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

/**
 * Cliente: conta só os avisos da empresa aberta (e os gerais da conta) — nunca soma empresas.
 * Para o cliente (`destacarNaTela`), é o único caminho para Notificações: com a tela aberta, fica destacado como o
 * item atual do menu. A equipe continua como antes (no celular, o "Notificações" da barra dela já fica destacado).
 */
function SinoNotificacoes({ empresaId, destacarNaTela }: { empresaId: string | null; destacarNaTela: boolean }) {
  const qc = useQueryClient();
  const n = useNaoLidas(empresaId);
  const { pathname } = useLocation();
  const aberto = destacarNaTela && pathname.startsWith('/notificacoes');
  useEffect(() => {
    document.title = n > 0 ? `(${n}) ${NOME_SISTEMA}` : NOME_SISTEMA;
  }, [n]);
  return (
    <Link
      to="/notificacoes"
      onClick={() => qc.invalidateQueries({ queryKey: ['notificacoes'] })}
      aria-current={aberto ? 'page' : undefined}
      className={cx(
        'relative inline-flex items-center justify-center rounded-lg p-2',
        aberto ? 'bg-destaque-suave text-destaque ring-1 ring-destaque/30 ring-inset' : 'text-texto-secundario hover:bg-superficie-elevada',
      )}
      aria-label={n > 0 ? `${n} notificações não lidas` : 'Notificações'}
      data-testid="sino-notificacoes"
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
