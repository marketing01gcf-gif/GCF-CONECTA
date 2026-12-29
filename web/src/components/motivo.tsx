import { useState } from 'react';
import { OUTRO_MOTIVO } from '@shared/motivos';
import { CampoSelect, CampoTexto } from './ui';

/**
 * D557 — o motivo escolhido numa lista curta; "Outro motivo" abre o texto. Para quem usa, o valor é sempre o texto que vai para o
 * servidor: vazio enquanto nada foi escolhido (ou escrito), para a janela manter o botão desligado.
 */
export function CampoMotivo({ rotulo = 'Motivo', opcoes, valor, aoMudar, ajuda, exemplo = 'Pelo menos 5 letras', maxLength = 500 }: { rotulo?: string; opcoes: readonly string[]; valor: string; aoMudar: (texto: string) => void; ajuda?: string; /** Aparece no texto livre, enquanto está vazio */ exemplo?: string; maxLength?: number }) {
  const [escreve, setEscreve] = useState(false);
  // A janela reaberta com um texto que não é da lista volta com ele à vista
  const outro = escreve || (valor !== '' && !opcoes.includes(valor));
  return (
    <div className="space-y-3">
      <CampoSelect
        rotulo={rotulo}
        obrigatorio
        ajuda={outro ? undefined : ajuda}
        value={outro ? OUTRO_MOTIVO : valor}
        onChange={(e) => {
          const escolhido = e.target.value;
          setEscreve(escolhido === OUTRO_MOTIVO);
          aoMudar(escolhido === OUTRO_MOTIVO ? '' : escolhido);
        }}
        data-testid="motivo-lista"
      >
        <option value="" disabled>
          Escolha o motivo
        </option>
        {opcoes.map((o) => (
          <option key={o}>{o}</option>
        ))}
        <option>{OUTRO_MOTIVO}</option>
      </CampoSelect>
      {outro && <CampoTexto rotulo="Escreva o motivo" obrigatorio autoFocus value={valor} onChange={(e) => aoMudar(e.target.value)} maxLength={maxLength} placeholder={exemplo} ajuda={ajuda} data-testid="motivo-texto" />}
    </div>
  );
}
