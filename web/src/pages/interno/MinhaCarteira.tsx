import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { CabecalhoPagina, Carregando, EstadoErro } from '../../components/ui';
import { GuiasParaResolver, type PendenciasDeGuias } from '../../components/guiasVencidas';
import { Painel } from './Painel';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';

type Contagem = { total: number };
interface RespostaCarteira extends PendenciasDeGuias {
  guiasParaConferir: Contagem;
  documentosParaAnalisar: Contagem;
  apuracoes: Contagem;
  aguardandoCliente: Contagem;
}

/**
 * Tela inicial do Fiscal ("Minhas atividades"): o resumo, as guias para resolver e a lista de empresas da carteira.
 * D602 — o Supervisor trabalha em todas as carteiras: a mesma tela junta o que há para fazer em todas.
 * D521 — as listas do fim da tela saíram: repetiam a Conferência, a Análise de documentos e o filtro "Situação".
 */
export function MinhaCarteira() {
  const { sessao, tem } = useAuth();
  const todas = sessao?.usuario.perfilInterno === 'SUPERVISOR';
  const conferem = tem('conferencia.operar'); // D529
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'minha-carteira'], queryFn: () => api.get<RespostaCarteira>(`/interno/minha-carteira${todas ? '?todas=true' : ''}`) });
  // D341 — no celular, a tela já abre com os números e a lista no lugar, enquanto o resto carrega
  const celular = useCelularDaEquipe();
  if (isLoading && !celular) return <Carregando />;
  if (!isLoading && (error || !data)) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const tudoEmDia = !!data && [...(conferem ? [data.guiasParaConferir] : []), data.documentosParaAnalisar, data.apuracoes, data.aguardandoCliente, data.guiasVencidas, data.comprovantesParaBaixa].every((l) => l.total === 0);

  return (
    <>
      <CabecalhoPagina titulo="Minhas atividades" subtitulo={todas ? 'De todas as carteiras' : undefined} />
      {tudoEmDia && (
        <p className="mb-3 flex items-center gap-2 text-sm text-texto-secundario" data-testid="carteira-em-dia">
          <CheckCircle2 className="h-4 w-4 text-sucesso" aria-hidden /> Tudo em dia.
        </p>
      )}
      <Painel atividades aposResumo={data && <GuiasParaResolver {...data} />} />
    </>
  );
}
