import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Activity, Landmark } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Badge, CabecalhoPagina, Cartao } from '../../components/ui';

/**
 * Bloco 8.9 — módulos citados no documento do projeto e classificados como "depois" no mapa de módulos.
 * Telas honestas de "Em breve": só descrevem o que o módulo fará e em qual etapa entra.
 * Nenhuma funcionalidade, rota de API ou tabela foi criada para eles.
 */

const PERFIS_COM_ACESSO = ['ADMIN', 'GESTOR'];

/** Os itens "Em breve" aparecem só para o Administrador e o Gestor. */
export function podeVerEmBreve(perfilInterno: string | null | undefined) {
  return !!perfilInterno && PERFIS_COM_ACESSO.includes(perfilInterno);
}

function TelaEmBreve({ titulo, icone, linhas, etapa }: { titulo: string; icone: ReactNode; linhas: string[]; etapa: string }) {
  const { sessao } = useAuth();
  if (!podeVerEmBreve(sessao?.usuario.perfilInterno)) return <Navigate to="/interno" replace />;
  return (
    <>
      <CabecalhoPagina titulo={titulo} subtitulo="Módulo previsto no documento do projeto, ainda não disponível." acoes={<Badge cor="azul">Em breve</Badge>} />
      <Cartao>
        <div className="flex gap-4" data-testid="tela-em-breve">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-destaque-suave text-destaque sm:flex">{icone}</div>
          <div className="min-w-0 space-y-2 text-sm text-texto">
            <p className="font-semibold">O que este módulo vai fazer</p>
            <ul className="list-disc space-y-1 pl-5 text-texto-secundario">
              {linhas.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <p className="pt-1">
              <span className="font-semibold">Quando entra:</span> <span className="text-texto-secundario">{etapa}</span>
            </p>
          </div>
        </div>
      </Cartao>
    </>
  );
}

export function ParcelamentosEmBreve() {
  return (
    <TelaEmBreve
      titulo="Parcelamentos"
      icone={<Landmark className="h-6 w-6" />}
      linhas={[
        'Cadastro dos parcelamentos de cada empresa (PGFN, Receita Federal e estaduais), com número, quantidade de parcelas e situação.',
        'Cada guia mensal publicada no portal fica ligada à sua parcela, com o pagamento informado pelo cliente.',
        'Alerta de risco quando houver parcelas vencidas sem informação de pagamento, antes de uma possível rescisão.',
        'Até lá, as guias de parcelamento continuam sendo publicadas e acompanhadas como rotina "Parcelamento".',
      ]}
      etapa="depois do piloto, conforme o mapa de módulos do projeto."
    />
  );
}

export function MonitorConsistenciaEmBreve() {
  return (
    <TelaEmBreve
      titulo="Monitor de consistência"
      icone={<Activity className="h-6 w-6" />}
      linhas={[
        'Cruzamento automático entre o que o gestor atual informa, os documentos identificados no portal e as obrigações esperadas de cada empresa.',
        'Aponta inconsistências antes do vencimento, em um painel único para o Gestor.',
        'Complementa as divergências que o portal já registra hoje (Divergências e Conferência).',
      ]}
      etapa="depois do piloto, junto com a integração com o Domínio e com o gestor atual por API."
    />
  );
}
