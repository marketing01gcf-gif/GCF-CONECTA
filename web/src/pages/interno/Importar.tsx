import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Abas, CabecalhoPagina, ConteudoDeAba } from '../../components/ui';
import { SemAcesso } from '../../components/SemAcesso';
import { useGestao, usePerfilGestor } from '../../components/verMais';
import { ABAS_IMPORTAR, abasImportarPermitidas, ROTULO_ABA_IMPORTAR, type AbaImportar } from './abasImportar';
import { ImportacaoDocumentos } from './ImportacaoDocumentos';
import { ImportacaoDemandas } from './ImportacaoDemandas';
import { ImportacaoSemMovimento } from './ImportacaoSemMovimento';
import { ImportacaoEmpresas } from './ImportacaoEmpresas';

/**
 * Tela única de importação: uma aba por tipo de arquivo. Cada perfil vê só as abas que pode usar
 * (o Fiscal, só "Documentos"). Os endereços antigos (/interno/documentos/importar etc.) levam à aba certa.
 * D323 — o Gestor só cadastra empresas por planilha: a tela abre direto nisso (vem de Empresas), sem as outras abas.
 */
export function Importar() {
  const { tem } = useAuth();
  const gestao = useGestao();
  const gestor = usePerfilGestor();
  const [sp, setSp] = useSearchParams();
  const abas = abasImportarPermitidas(tem);
  const pedida = sp.get('aba') as AbaImportar | null;
  const ativa = pedida && abas.includes(pedida) ? pedida : abas[0];
  if (gestor && pedida && ABAS_IMPORTAR.includes(pedida) && !abas.includes(pedida)) return <SemAcesso />;
  if (!ativa) return <Navigate to="/interno" replace />;
  if (gestor) return <ImportacaoEmpresas />;

  return (
    <>
      <CabecalhoPagina titulo="Importar" subtitulo={gestao ? 'Nada importado aparece ao cliente antes da conferência.' : 'Arquivos da automação e planilhas. Nada importado aparece ao cliente antes da conferência da equipe.'} />
      <Abas
        rotulo="O que importar"
        abas={abas.map((id) => ({ id, rotulo: ROTULO_ABA_IMPORTAR[id], testid: `aba-importar-${id}` }))}
        ativa={ativa}
        aoMudar={(id) => setSp({ aba: id }, { replace: true })}
      />
      <ConteudoDeAba>
        {ativa === 'documentos' && <ImportacaoDocumentos />}
        {ativa === 'demandas' && <ImportacaoDemandas />}
        {ativa === 'sem-movimento' && <ImportacaoSemMovimento />}
        {ativa === 'empresas' && <ImportacaoEmpresas />}
      </ConteudoDeAba>
    </>
  );
}
