import { Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Abas, CabecalhoPagina, ConteudoDeAba } from '../../components/ui';
import { FiltroResponsavel } from '../../components/filtroResponsavel';
import { useGestao } from '../../components/verMais';
import { ConferirGuias } from './ConferirGuias';
import { Conferencia } from './Conferencia';

type AbaConferencia = 'guias' | 'documentos';

/**
 * Tela única de conferência (antes eram duas no menu: "Conferir guias" e "Conferência"):
 * - "Guias para publicar": guias da automação/lote que o cliente ainda não vê (entrega.publicar);
 * - "Documentos não identificados": o que a identificação automática não resolveu (conferencia.operar).
 * O endereço antigo /interno/conferencia/guias leva à primeira aba, com os mesmos filtros.
 */
export function ConferenciaTela() {
  const { tem } = useAuth();
  const gestao = useGestao();
  const [sp, setSp] = useSearchParams();
  const abas: { id: AbaConferencia; rotulo: string; testid: string }[] = [];
  // D252: a contagem do Fiscal já vem só da carteira dele (o servidor garante).
  // D317 — quem vê tudo pode escolher o responsável: vale para as duas abas e para as contagens
  const veTudo = tem('carteira.visualizarTudo');
  const responsavelId = veTudo ? (sp.get('responsavelId') ?? '') : '';

  // Contagens das abas (a de guias usa a mesma consulta da aba, sem filtro de lote/rotina)
  const guias = useQuery({
    queryKey: ['interno', 'guias-importadas', { rotina: '', lote: '', responsavelId }],
    queryFn: () => api.get<{ total: number }>(`/interno/guias-importadas${qs({ rotina: '', lote: '', responsavelId })}`),
    enabled: tem('entrega.publicar'),
  });
  const naoIdentificados = useQuery({
    queryKey: ['interno', 'conferencia', 'contagem', responsavelId],
    queryFn: () => api.get<{ total: number }>(`/interno/conferencia${qs({ status: 'PENDENTE', responsavelId, pagina: 1, porPagina: 1 })}`),
    enabled: tem('conferencia.operar'),
  });
  const contagem = (n?: number) => (n === undefined ? '' : ` (${n})`);

  if (tem('entrega.publicar')) abas.push({ id: 'guias', rotulo: `Guias para publicar${contagem(guias.data?.total)}`, testid: 'aba-conferencia-guias' });
  if (tem('conferencia.operar')) abas.push({ id: 'documentos', rotulo: `Documentos não identificados${contagem(naoIdentificados.data?.total)}`, testid: 'aba-conferencia-documentos' });
  // Sem "aba" na URL: links antigos com filtros da conferência de documentos (origem, status, busca…) abrem
  // "Documentos não identificados"; com rotina/lote ou sem filtro nenhum, a primeira aba
  const filtrosDeDocumentos = [...sp.keys()].some((k) => k !== 'aba' && k !== 'rotina' && k !== 'lote' && k !== 'responsavelId');
  const pedida = (sp.get('aba') ?? (filtrosDeDocumentos ? 'documentos' : null)) as AbaConferencia | null;
  const ativa = abas.find((a) => a.id === pedida)?.id ?? abas[0]?.id;
  if (!ativa) return <Navigate to="/interno" replace />;

  return (
    <>
      <CabecalhoPagina
        titulo="Conferência"
        subtitulo={gestao ? 'Nada aqui aparece ao cliente antes de a equipe conferir e publicar.' : 'O que precisa do olho da equipe antes de chegar ao cliente.'}
        acoes={
          veTudo && (
            <FiltroResponsavel
              valor={responsavelId}
              aoMudar={(id) => {
                const novo = new URLSearchParams(sp);
                if (id) novo.set('responsavelId', id);
                else novo.delete('responsavelId');
                setSp(novo, { replace: true });
              }}
              className="campo-input w-full sm:w-64"
            />
          )
        }
      />
      <Abas rotulo="O que conferir" abas={abas} ativa={ativa} aoMudar={(id) => setSp(responsavelId ? { aba: id, responsavelId } : { aba: id }, { replace: true })} />
      <ConteudoDeAba>{ativa === 'guias' ? <ConferirGuias /> : <Conferencia />}</ConteudoDeAba>
    </>
  );
}
