import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams, type Location } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { EVENTO_SESSAO_EXPIRADA } from './lib/api';
import { destinoAposLogin, rotaLoginPara, type PerfilInterno } from '@shared/dominio';
import { PaginaErro, TelaCarregamento } from './components/TelasSistema';
import { SemAcesso } from './components/SemAcesso';
import { Layout } from './components/layout/Layout';
import { Login } from './pages/auth/Login';
import { Cadastro } from './pages/auth/Cadastro';
import { EsqueciSenha, RedefinirSenha } from './pages/auth/Senha';
import { ConfirmarEmail } from './pages/auth/ConfirmarEmail';
import { MfaObrigatorio, VerificarMfa } from './pages/auth/Mfa';
import { Termos } from './pages/auth/Termos';
import { TrocarSenhaObrigatoria } from './pages/auth/TrocarSenha';
import { SeletorEmpresas } from './pages/cliente/SeletorEmpresas';
import { SolicitarAcesso } from './pages/cliente/SolicitarAcesso';
import { InicioCliente } from './pages/cliente/InicioCliente';
import { RotinasCliente } from './pages/cliente/RotinasCliente';
import { RotinaDetalhe } from './pages/cliente/RotinaDetalhe';
import { CentralDocumentos } from './pages/cliente/CentralDocumentos';
import { MeusEnviosCliente } from './pages/cliente/MeusEnvios';
import { CalendarioCliente } from './pages/cliente/CalendarioCliente';
import { Notificacoes } from './pages/comum/Notificacoes';
import { Perfil } from './pages/comum/Perfil';
import { classeBotao } from './components/ui';

// Telas internas carregadas sob demanda (o cliente não baixa esse código)
const Empresas = lazy(() => import('./pages/interno/Empresas').then((m) => ({ default: m.Empresas })));
const EmpresaFicha = lazy(() => import('./pages/interno/EmpresaFicha').then((m) => ({ default: m.EmpresaFicha })));
const Vinculos = lazy(() => import('./pages/interno/Vinculos').then((m) => ({ default: m.Vinculos })));
const Usuarios = lazy(() => import('./pages/interno/Usuarios').then((m) => ({ default: m.Usuarios })));
const Auditoria = lazy(() => import('./pages/interno/Auditoria').then((m) => ({ default: m.Auditoria })));
const Configuracoes = lazy(() => import('./pages/interno/Configuracoes').then((m) => ({ default: m.Configuracoes })));
const Feriados = lazy(() => import('./pages/interno/Feriados').then((m) => ({ default: m.Feriados })));
const Painel = lazy(() => import('./pages/interno/Painel').then((m) => ({ default: m.Painel })));
const VisaoGeral = lazy(() => import('./pages/interno/VisaoGeral').then((m) => ({ default: m.VisaoGeral })));
const RotinaNaJanela = lazy(() => import('./pages/interno/RotinaNaJanela').then((m) => ({ default: m.RotinaNaJanela })));
const TiposDocumento = lazy(() => import('./pages/interno/TiposDocumento').then((m) => ({ default: m.TiposDocumento })));
const Distribuicao = lazy(() => import('./pages/interno/Distribuicao').then((m) => ({ default: m.Distribuicao })));
const TiposEntrega = lazy(() => import('./pages/interno/TiposEntrega').then((m) => ({ default: m.TiposEntrega })));
const ConfigRotinas = lazy(() => import('./pages/interno/rotinas/ConfigRotinas').then((m) => ({ default: m.ConfigRotinas })));
const Competencias = lazy(() => import('./pages/interno/rotinas/Competencias').then((m) => ({ default: m.Competencias })));
const ConferenciaTela = lazy(() => import('./pages/interno/ConferenciaTela').then((m) => ({ default: m.ConferenciaTela })));
const Saude = lazy(() => import('./pages/interno/Saude').then((m) => ({ default: m.Saude })));
const Importar = lazy(() => import('./pages/interno/Importar').then((m) => ({ default: m.Importar })));
const MinhaCarteira = lazy(() => import('./pages/interno/MinhaCarteira').then((m) => ({ default: m.MinhaCarteira })));
const PadroesDocumento = lazy(() => import('./pages/interno/PadroesDocumento').then((m) => ({ default: m.PadroesDocumento })));
const Grupos = lazy(() => import('./pages/interno/Grupos').then((m) => ({ default: m.Grupos })));
const GrupoFicha = lazy(() => import('./pages/interno/GrupoFicha').then((m) => ({ default: m.GrupoFicha })));
const FilaDocumentos = lazy(() => import('./pages/interno/documentos/FilaDocumentos').then((m) => ({ default: m.FilaDocumentos })));
const CalendarioInterno = lazy(() => import('./pages/interno/CalendarioInterno').then((m) => ({ default: m.CalendarioInterno })));
const Indicadores = lazy(() => import('./pages/interno/Indicadores').then((m) => ({ default: m.Indicadores })));
const ParcelamentosEmBreve = lazy(() => import('./pages/interno/EmBreve').then((m) => ({ default: m.ParcelamentosEmBreve })));
const MonitorConsistenciaEmBreve = lazy(() => import('./pages/interno/EmBreve').then((m) => ({ default: m.MonitorConsistenciaEmBreve })));

function Privada({ children }: { children: ReactNode }) {
  const { sessao, carregando, destinoSaida, sessaoExpirada } = useAuth();
  const local = useLocation();
  if (carregando) return <TelaCarregamento texto="Verificando sessão..." />;
  // Área interna → login da equipe; o resto → login do cliente (8.2)
  // Saída voluntária: direto à tela de login de quem saiu, sem "voltar" (o próximo a entrar não cai na tela do anterior)
  if (!sessao && destinoSaida) return <Navigate to={destinoSaida} replace />;
  if (!sessao) return <Navigate to={`${rotaLoginPara(local.pathname)}?${sessaoExpirada ? 'expirada=1&' : ''}voltar=${encodeURIComponent(local.pathname + local.search)}`} replace />;
  if (sessao.mfaPendente) return <Navigate to="/mfa" replace />;
  // Senha temporária (Redefinir senha): troca obrigatória antes de tudo, depois do código do MFA
  if (sessao.trocaSenhaObrigatoria) return <Navigate to={`/trocar-senha?voltar=${encodeURIComponent(local.pathname + local.search)}`} replace />;
  if (sessao.mfaConfiguracaoObrigatoria) return <Navigate to="/configurar-mfa" replace />;
  if (!sessao.termoAtualizado) return <Navigate to="/termos" replace />;
  return <>{children}</>;
}

/**
 * Só a equipe; com `cap`, só quem tem a capacidade (o servidor também bloqueia). Sem ela, a página "sem acesso": nasceu
 * para o Gestor (D321) e, desde a D604, vale para todos os perfis.
 */
function SomenteInterno({ children, cap }: { children: ReactNode; cap?: string }) {
  const { sessao, tem } = useAuth();
  if (sessao?.usuario.tipo !== 'INTERNO') return <Navigate to="/" replace />;
  if (cap && !tem(cap)) return <SemAcesso />;
  return <>{children}</>;
}

function SomenteCliente({ children }: { children: ReactNode }) {
  const { sessao } = useAuth();
  return sessao?.usuario.tipo === 'EXTERNO' ? <>{children}</> : <Navigate to="/interno" replace />;
}

/**
 * Tela inicial da equipe: o Fiscal começa por "Minhas atividades"; Gestor, Supervisor e Administrador, por "Gestão do escritório".
 * Endereço antigo do painel com filtros (/interno?competencia=…, inclusive em notificações já enviadas) → /interno/painel.
 */
/** Por onde cada perfil da equipe começa. O Administrador cuida do cadastro e do sistema: começa por Empresas (D607). */
const TELA_INICIAL: Record<PerfilInterno, string> = {
  ADMIN: '/interno/empresas',
  GESTOR: '/interno/gestao',
  SUPERVISOR: '/interno/gestao',
  FISCAL: '/interno/minha-carteira',
};
const telaInicialDe = (perfil: string | null | undefined) => TELA_INICIAL[perfil as PerfilInterno] ?? '/interno/gestao';

function InicioInterno() {
  const { sessao } = useAuth();
  const local = useLocation();
  if (local.search) return <Navigate to={`/interno/painel${local.search}`} replace />;
  return <Navigate to={telaInicialDe(sessao?.usuario.perfilInterno)} replace />;
}

/** D515 — o Fiscal e o Supervisor têm o Painel dentro de Minhas atividades: o endereço abre lá, com os mesmos filtros. */
function PainelOuAtividades() {
  const perfil = useAuth().sessao?.usuario.perfilInterno;
  return perfil === 'FISCAL' || perfil === 'SUPERVISOR' ? <Redirecionar para="/interno/minha-carteira" /> : <Painel />;
}

const ENDERECO_DA_ROTINA = /^\/interno\/rotinas\/([^/]+)\/?$/;
const TELA_QUE_FICA_ATRAS = /^\/(interno\/|notificacoes)/;

/**
 * D549 — a rotina abre na janela da empresa, por cima da tela de onde a pessoa veio, que continua como estava. Pelo e-mail ou com a
 * página atualizada não há tela anterior: fica atrás a inicial do perfil.
 */
function useJanelaDaRotina() {
  const local = useLocation();
  const { sessao } = useAuth();
  const anterior = useRef<Location | null>(null);
  const [, id] = ENDERECO_DA_ROTINA.exec(local.pathname) ?? [];
  // Com senha a trocar, código ou termo pendente, primeiro a pessoa passa por essas telas
  const liberada = !!sessao && !sessao.mfaPendente && !sessao.trocaSenhaObrigatoria && !sessao.mfaConfiguracaoObrigatoria && sessao.termoAtualizado;
  if (!sessao) anterior.current = null;
  else if (!id && TELA_QUE_FICA_ATRAS.test(local.pathname)) anterior.current = local;
  if (!id || !liberada || sessao.usuario.tipo !== 'INTERNO') return { atras: local, janela: null };
  const perfil = sessao.usuario.perfilInterno;
  // A rotina é trabalho do dia: atrás da janela do Supervisor ficam as atividades, e não a Gestão
  const telaInicial = perfil === 'SUPERVISOR' ? '/interno/minha-carteira' : telaInicialDe(perfil);
  return {
    atras: anterior.current ?? { ...local, pathname: telaInicial, search: '' },
    janela: <RotinaNaJanela key={local.key} id={id} aba={new URLSearchParams(local.search).get('aba')} telaInicial={telaInicial} />,
  };
}

/** Endereço antigo → novo, mantendo os filtros da URL (e acrescentando, ex.: a aba certa). */
function Redirecionar({ para, extra }: { para: string; extra?: Record<string, string> }) {
  const local = useLocation();
  const sp = new URLSearchParams(local.search);
  for (const [k, v] of Object.entries(extra ?? {})) sp.set(k, v);
  const q = sp.toString();
  return <Navigate to={`${para}${q ? `?${q}` : ''}`} replace />;
}

function Inicio() {
  const { sessao } = useAuth();
  if (!sessao) return <Navigate to="/login" replace />;
  if (sessao.usuario.tipo === 'INTERNO') return <Navigate to="/interno" replace />;
  // Uma única empresa → direto para o dashboard; várias → visão do grupo.
  if (sessao.empresas.length === 1) return <Navigate to={`/empresas/${sessao.empresas[0].id}`} replace />;
  if (sessao.empresas.length === 0) return <Navigate to="/solicitar-acesso" replace />;
  return <Navigate to="/empresas" replace />;
}

function Publica({ children }: { children: ReactNode }) {
  const { sessao, carregando } = useAuth();
  const [params] = useSearchParams();
  if (carregando) return <TelaCarregamento />;
  // Já entrou: o próprio login leva ao endereço pedido ("voltar") quando a sessão chega à tela.
  // (Navegar logo depois de entrar corria contra a atualização da sessão e voltava ao início.)
  if (sessao && !sessao.mfaPendente) return <Navigate to={destinoAposLogin(params.get('voltar'))} replace />;
  return <>{children}</>;
}

function NaoEncontrada() {
  return (
    <PaginaErro
      titulo="Página não encontrada"
      descricao="O endereço acessado não existe ou você não tem permissão para vê-lo."
      acoes={
        <Link to="/" className={classeBotao('primario', 'lg')}>
          Voltar ao início
        </Link>
      }
    />
  );
}

/** Ao expirar a sessão (401), leva ao login preservando o destino. */
function ObservadorSessao() {
  const navigate = useNavigate();
  const local = useLocation();
  useEffect(() => {
    const f = () => navigate(`${rotaLoginPara(local.pathname)}?expirada=1&voltar=${encodeURIComponent(local.pathname)}`, { replace: true });
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, f);
    return () => window.removeEventListener(EVENTO_SESSAO_EXPIRADA, f);
  }, [navigate, local.pathname]);
  return null;
}

export function App() {
  const { atras, janela } = useJanelaDaRotina();
  return (
    <>
      <ObservadorSessao />
      <Suspense fallback={<TelaCarregamento />}>
        <Routes location={atras}>
          <Route path="/login" element={<Publica><Login key="cliente" contexto="CLIENTE" /></Publica>} />
          <Route path="/equipe/login" element={<Publica><Login key="equipe" contexto="EQUIPE" /></Publica>} />
          <Route path="/cadastro" element={<Publica><Cadastro /></Publica>} />
          <Route path="/esqueci-senha" element={<EsqueciSenha />} />
          <Route path="/redefinir-senha" element={<RedefinirSenha />} />
          <Route path="/confirmar-email" element={<ConfirmarEmail />} />
          <Route path="/mfa" element={<VerificarMfa />} />
          <Route path="/configurar-mfa" element={<MfaObrigatorio />} />
          <Route path="/termos" element={<Termos />} />
          <Route path="/trocar-senha" element={<TrocarSenhaObrigatoria />} />

          <Route element={<Privada><Layout janela={janela} /></Privada>}>
            <Route index element={<Inicio />} />
            <Route path="/notificacoes" element={<Notificacoes />} />
            <Route path="/perfil" element={<Perfil />} />

            {/* Cliente */}
            <Route path="/empresas" element={<SomenteCliente><SeletorEmpresas /></SomenteCliente>} />
            <Route path="/solicitar-acesso" element={<SomenteCliente><SolicitarAcesso /></SomenteCliente>} />
            <Route path="/empresas/:empresaId" element={<SomenteCliente><InicioCliente /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/rotinas" element={<SomenteCliente><RotinasCliente /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/rotinas/:rotinaId" element={<SomenteCliente><RotinaDetalhe /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/documentos" element={<SomenteCliente><CentralDocumentos /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/envios" element={<SomenteCliente><MeusEnviosCliente /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/calendario" element={<SomenteCliente><CalendarioCliente /></SomenteCliente>} />

            {/* Equipe interna */}
            <Route path="/interno" element={<SomenteInterno><InicioInterno /></SomenteInterno>} />
            <Route path="/interno/painel" element={<SomenteInterno><PainelOuAtividades /></SomenteInterno>} />
            <Route path="/interno/gestao" element={<SomenteInterno><VisaoGeral /></SomenteInterno>} />
            <Route path="/interno/minha-carteira" element={<SomenteInterno cap="rotina.alterarStatus"><MinhaCarteira /></SomenteInterno>} />
            <Route path="/interno/visao-geral" element={<SomenteInterno><Redirecionar para="/interno/gestao" /></SomenteInterno>} />
            <Route path="/interno/rotinas/:id" element={<SomenteInterno>{null}</SomenteInterno>} />
            <Route path="/interno/documentos" element={<SomenteInterno cap="documento.analisar"><FilaDocumentos /></SomenteInterno>} />
            <Route path="/interno/divergencias" element={<SomenteInterno><Redirecionar para="/" /></SomenteInterno>} />
            <Route path="/interno/conferencia" element={<SomenteInterno cap="conferencia.operar"><ConferenciaTela /></SomenteInterno>} />
            <Route path="/interno/conferencia/guias" element={<SomenteInterno cap="conferencia.operar"><Redirecionar para="/interno/conferencia" extra={{ aba: 'guias' }} /></SomenteInterno>} />
            <Route path="/interno/importar" element={<SomenteInterno><Importar /></SomenteInterno>} />
            <Route path="/interno/documentos/importar" element={<SomenteInterno cap="lote.importar"><Redirecionar para="/interno/importar" extra={{ aba: 'documentos' }} /></SomenteInterno>} />
            <Route path="/interno/demandas/importar" element={<SomenteInterno cap="demanda.importar"><Redirecionar para="/interno/importar" extra={{ aba: 'demandas' }} /></SomenteInterno>} />
            <Route path="/interno/movimento/importar" element={<SomenteInterno cap="demanda.importar"><Redirecionar para="/interno/importar" extra={{ aba: 'sem-movimento' }} /></SomenteInterno>} />
            <Route path="/interno/empresas/importar" element={<SomenteInterno cap="empresa.importar"><Redirecionar para="/interno/importar" extra={{ aba: 'empresas' }} /></SomenteInterno>} />
            <Route path="/interno/padroes-documento" element={<SomenteInterno cap="lote.importar"><PadroesDocumento /></SomenteInterno>} />
            <Route path="/interno/calendario" element={<SomenteInterno><CalendarioInterno /></SomenteInterno>} />
            <Route path="/interno/indicadores" element={<SomenteInterno cap="indicadores.visualizar"><Indicadores /></SomenteInterno>} />
            <Route path="/interno/parcelamentos" element={<SomenteInterno cap="config.gerenciar"><ParcelamentosEmBreve /></SomenteInterno>} />
            <Route path="/interno/monitor-consistencia" element={<SomenteInterno cap="config.gerenciar"><MonitorConsistenciaEmBreve /></SomenteInterno>} />
            <Route path="/interno/rotinas" element={<SomenteInterno cap="rotina.configurar"><ConfigRotinas /></SomenteInterno>} />
            <Route path="/interno/tipos-documento" element={<SomenteInterno cap="rotina.configurar"><TiposDocumento /></SomenteInterno>} />
            <Route path="/interno/distribuicao" element={<SomenteInterno cap="carteira.redistribuir"><Distribuicao /></SomenteInterno>} />
            <Route path="/interno/tipos-entrega" element={<SomenteInterno cap="entrega.configurarTipos"><TiposEntrega /></SomenteInterno>} />
            <Route path="/interno/competencias" element={<SomenteInterno cap="competencia.abrir"><Competencias /></SomenteInterno>} />
            <Route path="/interno/empresas" element={<SomenteInterno><Empresas /></SomenteInterno>} />
            <Route path="/interno/empresas/:id" element={<SomenteInterno><EmpresaFicha /></SomenteInterno>} />
            <Route path="/interno/grupos" element={<SomenteInterno><Grupos /></SomenteInterno>} />
            <Route path="/interno/grupos/:id" element={<SomenteInterno><GrupoFicha /></SomenteInterno>} />
            <Route path="/interno/vinculos" element={<SomenteInterno cap="vinculo.visualizar"><Vinculos /></SomenteInterno>} />
            <Route path="/interno/usuarios" element={<SomenteInterno cap="usuario.visualizar"><Usuarios /></SomenteInterno>} />
            <Route path="/interno/auditoria" element={<SomenteInterno cap="auditoria.visualizar"><Auditoria /></SomenteInterno>} />
            <Route path="/interno/configuracoes" element={<SomenteInterno cap="config.gerenciar"><Configuracoes /></SomenteInterno>} />
            <Route path="/saude" element={<SomenteInterno cap="sistema.saude"><Saude /></SomenteInterno>} />
            <Route path="/interno/feriados" element={<SomenteInterno cap="config.gerenciar"><Feriados /></SomenteInterno>} />
            <Route path="*" element={<NaoEncontrada />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
