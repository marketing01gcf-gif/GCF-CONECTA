import { useQuery } from '@tanstack/react-query';
import { MODALIDADES_PARCELAMENTO, regimeNormal, ROTULO_MODALIDADE, rotinasDaTributacao, textoVigencia, type OpcoesDaTributacao } from '@shared/documentosApuracao';
import type { Regime } from '@shared/dominio';
import { api } from '../lib/api';
import type { TipoRotina } from '../lib/tiposRotinas';
import { Checkbox } from './ui';

const SEM_ESCOLHA: Required<OpcoesDaTributacao> = { icms: false, iss: false, estimativaMensal: false, cbsIbsForaDoDas: false, parcelamentos: [] };

/** Nome de cada rotina, como está no catálogo (o Administrador pode ter mudado). */
export function useNomesDasRotinas() {
  const { data } = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina') });
  return (codigo: string) => data?.find((t) => t.codigo === codigo)?.nome ?? codigo;
}

/**
 * D409 — o que a tributação não diz sozinha: ICMS e ISS (atividade da empresa), o jeito de apurar e os parcelamentos.
 * `jaTem`: o que as rotinas ativas já mostram — aparece marcado e travado (para tirar, desativa-se a rotina na lista).
 */
export function EscolhaDaTributacao({
  regime,
  valor,
  jaTem = SEM_ESCOLHA,
  aoMudar,
}: {
  regime: Regime;
  valor: OpcoesDaTributacao;
  jaTem?: Required<OpcoesDaTributacao>;
  aoMudar: (v: OpcoesDaTributacao) => void;
}) {
  const nome = useNomesDasRotinas();
  const opcao = (k: 'icms' | 'iss' | 'estimativaMensal' | 'cbsIbsForaDoDas', rotulo: string) => (
    <Checkbox key={k} rotulo={rotulo} checked={jaTem[k] || !!valor[k]} disabled={jaTem[k]} onChange={(e) => aoMudar({ ...valor, [k]: e.target.checked })} className="min-h-11 items-center!" />
  );
  const marcados = valor.parcelamentos ?? [];
  const sempre = rotinasDaTributacao(regime, { estimativaMensal: jaTem.estimativaMensal || valor.estimativaMensal });
  return (
    <div className="space-y-2" data-testid="escolha-tributacao">
      <p className="text-sm text-texto">
        Entram sozinhas:{' '}
        <strong>
          {sempre
            .map(({ codigo }) => {
              const vigencia = textoVigencia(codigo);
              return vigencia ? `${nome(codigo)} (${vigencia})` : nome(codigo);
            })
            .join(', ')}
        </strong>
        .
      </p>
      {regime !== 'MEI' && (
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:gap-x-5">
          {regimeNormal(regime) && opcao('icms', 'Paga ICMS')}
          {regimeNormal(regime) && opcao('iss', 'Paga ISS')}
          {regime === 'LUCRO_REAL' && opcao('estimativaMensal', 'IRPJ e CSLL todo mês (estimativa)')}
          {regime === 'SIMPLES_NACIONAL' && opcao('cbsIbsForaDoDas', 'Paga CBS e IBS fora do DAS')}
        </div>
      )}
      <fieldset>
        <legend className="text-sm text-texto-secundario">Parcelamentos que a empresa tem</legend>
        <div className="grid grid-cols-2 sm:grid-cols-3">
          {MODALIDADES_PARCELAMENTO.map((m) => (
            <Checkbox
              key={m}
              rotulo={ROTULO_MODALIDADE[m]}
              checked={jaTem.parcelamentos.includes(m) || marcados.includes(m)}
              disabled={jaTem.parcelamentos.includes(m)}
              onChange={(e) => aoMudar({ ...valor, parcelamentos: e.target.checked ? [...marcados, m] : marcados.filter((x) => x !== m) })}
              className="min-h-11 items-center!"
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}
