import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { EVENTO_SESSAO_EXPIRADA } from './lib/api';
import { destinoAposLogin, rotaLoginPara } from '@shared/dominio';
import { PaginaErro, TelaCarregamento } from './components/TelasSistema';
import { Layout } from './components/layout/Layout';
import { Login } from './pages/auth/Login';
import { Cadastro } from './pages/auth/Cadastro';
import { EsqueciSenha, RedefinirSenha } from './pages/auth/Senha';
import { ConfirmarEmail } from './pages/auth/ConfirmarEmail';
import { MfaObrigatorio, VerificarMfa } from './pages/auth/Mfa';
import { Termos } from './pages/auth/Termos';
import { SeletorEmpresas } from './pages/cliente/SeletorEmpresas';
import { SolicitarAcesso } from './pages/cliente/SolicitarAcesso';
import { Dashboard } from './pages/cliente/Dashboard';
import { RotinaDetalhe } from './pages/cliente/RotinaDetalhe';
import { CentralDocumentos } from './pages/cliente/CentralDocumentos';
import { CalendarioCliente } from './pages/cliente/CalendarioCliente';
import { Notificacoes } from './pages/comum/Notificacoes';
import { Perfil } from './pages/comum/Perfil';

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
const RotinaExecucao = lazy(() => import('./pages/interno/RotinaExecucao').then((m) => ({ default: m.RotinaExecucao })));
const ConfigRotinas = lazy(() => import('./pages/interno/rotinas/ConfigRotinas').then((m) => ({ default: m.ConfigRotinas })));
const Competencias = lazy(() => import('./pages/interno/rotinas/Competencias').then((m) => ({ default: m.Competencias })));
const Divergencias = lazy(() => import('./pages/interno/Divergencias').then((m) => ({ default: m.Divergencias })));
const Conferencia = lazy(() => import('./pages/interno/Conferencia').then((m) => ({ default: m.Conferencia })));
const ConferirGuias = lazy(() => import('./pages/interno/ConferirGuias').then((m) => ({ default: m.ConferirGuias })));
const Saude = lazy(() => import('./pages/interno/Saude').then((m) => ({ default: m.Saude })));
const ImportacaoSemMovimento = lazy(() => import('./pages/interno/ImportacaoSemMovimento').then((m) => ({ default: m.ImportacaoSemMovimento })));
const ImportacaoDemandas = lazy(() => import('./pages/interno/ImportacaoDemandas').then((m) => ({ default: m.ImportacaoDemandas })));
const ImportacaoDocumentos = lazy(() => import('./pages/interno/ImportacaoDocumentos').then((m) => ({ default: m.ImportacaoDocumentos })));
const PadroesDocumento = lazy(() => import('./pages/interno/PadroesDocumento').then((m) => ({ default: m.PadroesDocumento })));
const Grupos = lazy(() => import('./pages/interno/Grupos').then((m) => ({ default: m.Grupos })));
const GrupoFicha = lazy(() => import('./pages/interno/GrupoFicha').then((m) => ({ default: m.GrupoFicha })));
const ImportacaoEmpresas = lazy(() => import('./pages/interno/ImportacaoEmpresas').then((m) => ({ default: m.ImportacaoEmpresas })));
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
  if (sessao.mfaConfiguracaoObrigatoria) return <Navigate to="/configurar-mfa" replace />;
  if (!sessao.termoAtualizado) return <Navigate to="/termos" replace />;
  return <>{children}</>;
}

function SomenteInterno({ children }: { children: ReactNode }) {
  const { sessao } = useAuth();
  return sessao?.usuario.tipo === 'INTERNO' ? <>{children}</> : <Navigate to="/" replace />;
}

function SomenteCliente({ children }: { children: ReactNode }) {
  const { sessao } = useAuth();
  return sessao?.usuario.tipo === 'EXTERNO' ? <>{children}</> : <Navigate to="/interno" replace />;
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
        <Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-destaque px-4 py-2 text-sm font-medium text-sobre-destaque hover:bg-destaque-hover">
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
  return (
    <>
      <ObservadorSessao />
      <Suspense fallback={<TelaCarregamento />}>
        <Routes>
          <Route path="/login" element={<Publica><Login key="cliente" contexto="CLIENTE" /></Publica>} />
          <Route path="/equipe/login" element={<Publica><Login key="equipe" contexto="EQUIPE" /></Publica>} />
          <Route path="/cadastro" element={<Publica><Cadastro /></Publica>} />
          <Route path="/esqueci-senha" element={<EsqueciSenha />} />
          <Route path="/redefinir-senha" element={<RedefinirSenha />} />
          <Route path="/confirmar-email" element={<ConfirmarEmail />} />
          <Route path="/mfa" element={<VerificarMfa />} />
          <Route path="/configurar-mfa" element={<MfaObrigatorio />} />
          <Route path="/termos" element={<Termos />} />

          <Route element={<Privada><Layout /></Privada>}>
            <Route index element={<Inicio />} />
            <Route path="/notificacoes" element={<Notificacoes />} />
            <Route path="/perfil" element={<Perfil />} />

            {/* Cliente */}
            <Route path="/empresas" element={<SomenteCliente><SeletorEmpresas /></SomenteCliente>} />
            <Route path="/solicitar-acesso" element={<SomenteCliente><SolicitarAcesso /></SomenteCliente>} />
            <Route path="/empresas/:empresaId" element={<SomenteCliente><Dashboard /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/rotinas/:rotinaId" element={<SomenteCliente><RotinaDetalhe /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/documentos" element={<SomenteCliente><CentralDocumentos /></SomenteCliente>} />
            <Route path="/empresas/:empresaId/calendario" element={<SomenteCliente><CalendarioCliente /></SomenteCliente>} />

            {/* Equipe interna */}
            <Route path="/interno" element={<SomenteInterno><Painel /></SomenteInterno>} />
            <Route path="/interno/visao-geral" element={<SomenteInterno><VisaoGeral /></SomenteInterno>} />
            <Route path="/interno/rotinas/:id" element={<SomenteInterno><RotinaExecucao /></SomenteInterno>} />
            <Route path="/interno/documentos" element={<SomenteInterno><FilaDocumentos /></SomenteInterno>} />
            <Route path="/interno/divergencias" element={<SomenteInterno><Divergencias /></SomenteInterno>} />
            <Route path="/interno/conferencia" element={<SomenteInterno><Conferencia /></SomenteInterno>} />
            <Route path="/interno/conferencia/guias" element={<SomenteInterno><ConferirGuias /></SomenteInterno>} />
            <Route path="/interno/demandas/importar" element={<SomenteInterno><ImportacaoDemandas /></SomenteInterno>} />
            <Route path="/interno/movimento/importar" element={<SomenteInterno><ImportacaoSemMovimento /></SomenteInterno>} />
            <Route path="/interno/documentos/importar" element={<SomenteInterno><ImportacaoDocumentos /></SomenteInterno>} />
            <Route path="/interno/padroes-documento" element={<SomenteInterno><PadroesDocumento /></SomenteInterno>} />
            <Route path="/interno/calendario" element={<SomenteInterno><CalendarioInterno /></SomenteInterno>} />
            <Route path="/interno/indicadores" element={<SomenteInterno><Indicadores /></SomenteInterno>} />
            <Route path="/interno/parcelamentos" element={<SomenteInterno><ParcelamentosEmBreve /></SomenteInterno>} />
            <Route path="/interno/monitor-consistencia" element={<SomenteInterno><MonitorConsistenciaEmBreve /></SomenteInterno>} />
            <Route path="/interno/rotinas" element={<SomenteInterno><ConfigRotinas /></SomenteInterno>} />
            <Route path="/interno/competencias" element={<SomenteInterno><Competencias /></SomenteInterno>} />
            <Route path="/interno/empresas/importar" element={<SomenteInterno><ImportacaoEmpresas /></SomenteInterno>} />
            <Route path="/interno/empresas" element={<SomenteInterno><Empresas /></SomenteInterno>} />
            <Route path="/interno/empresas/:id" element={<SomenteInterno><EmpresaFicha /></SomenteInterno>} />
            <Route path="/interno/grupos" element={<SomenteInterno><Grupos /></SomenteInterno>} />
            <Route path="/interno/grupos/:id" element={<SomenteInterno><GrupoFicha /></SomenteInterno>} />
            <Route path="/interno/vinculos" element={<SomenteInterno><Vinculos /></SomenteInterno>} />
            <Route path="/interno/usuarios" element={<SomenteInterno><Usuarios /></SomenteInterno>} />
            <Route path="/interno/auditoria" element={<SomenteInterno><Auditoria /></SomenteInterno>} />
            <Route path="/interno/configuracoes" element={<SomenteInterno><Configuracoes /></SomenteInterno>} />
            <Route path="/saude" element={<SomenteInterno><Saude /></SomenteInterno>} />
            <Route path="/interno/feriados" element={<SomenteInterno><Feriados /></SomenteInterno>} />
            <Route path="*" element={<NaoEncontrada />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
