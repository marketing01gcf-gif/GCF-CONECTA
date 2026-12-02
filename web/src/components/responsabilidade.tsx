import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { Alerta, Badge, Botao, CampoTexto, EstadoVazio, Modal, TabelaResponsiva } from './ui';

export interface ConflitoResponsabilidade {
  empresaId: string | null;
  razaoSocial: string;
  mensagem: string;
  grupo: { id: string; nome: string };
  responsavelGrupo: { id: string; nome: string };
  novoResponsavel: { id: string; nome: string } | null;
}

export interface DadosConflito {
  mensagem: string;
  conflitos: ConflitoResponsabilidade[];
  podeConfirmar: boolean;
}

/** Reconhece a resposta 409 CONFLITO_RESPONSABILIDADE da API. */
export function extrairConflito(e: unknown): DadosConflito | null {
  if (!(e instanceof ErroApi) || e.codigo !== 'CONFLITO_RESPONSABILIDADE') return null;
  const d = (e.detalhes ?? {}) as { conflitos?: ConflitoResponsabilidade[]; podeConfirmar?: boolean };
  return { mensagem: e.message, conflitos: d.conflitos ?? [], podeConfirmar: !!d.podeConfirmar };
}

/**
 * Alerta forte de divisão de grupo entre responsáveis.
 * Somente o Administrador confirma (motivo obrigatório); os demais veem o bloqueio.
 */
export function ModalConflitoResponsabilidade({
  conflito,
  carregando,
  erro,
  aoCancelar,
  aoConfirmar,
}: {
  conflito: DadosConflito;
  carregando?: boolean;
  erro?: string | null;
  aoCancelar: () => void;
  aoConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const motivoOk = motivo.trim().length >= 10;
  return (
    <Modal
      aberto
      aoFechar={aoCancelar}
      titulo={
        <span className="inline-flex items-center gap-2 text-perigo">
          <ShieldAlert className="h-5 w-5" /> Possível conflito de responsabilidade
        </span>
      }
      largura="lg"
      rodape={
        conflito.podeConfirmar ? (
          <>
            <Botao variante="secundario" onClick={aoCancelar}>
              Cancelar
            </Botao>
            <Botao variante="perigo" carregando={carregando} disabled={!motivoOk} onClick={() => aoConfirmar(motivo.trim())}>
              Confirmar divisão do grupo
            </Botao>
          </>
        ) : (
          <Botao onClick={aoCancelar}>Entendi</Botao>
        )
      }
    >
      <div className="space-y-3">
        <Alerta tipo="erro">{conflito.mensagem}</Alerta>
        {conflito.conflitos.length > 1 && (
          <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-texto">
            {conflito.conflitos.map((c, i) => (
              <li key={c.empresaId ?? i}>
                <strong>{c.razaoSocial}</strong> — grupo {c.grupo.nome} (responsável: {c.responsavelGrupo.nome}) → {c.novoResponsavel?.nome ?? 'sem responsável'}
              </li>
            ))}
          </ul>
        )}
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        {conflito.podeConfirmar ? (
          <>
            <p className="text-sm text-texto-secundario">
              Como Administrador, você pode autorizar a divisão. A empresa passará a ser uma <strong>exceção autorizada</strong>, registrada no histórico de responsabilidade e na auditoria.
            </p>
            <CampoTexto rotulo="Motivo da divisão" obrigatorio value={motivo} onChange={(e) => setMotivo(e.target.value)} ajuda="Mínimo de 10 caracteres." maxLength={500} />
          </>
        ) : (
          <p className="text-sm text-texto-secundario">Peça ao Administrador para autorizar a divisão, ou atribua o responsável do grupo.</p>
        )}
      </div>
    </Modal>
  );
}

export interface ItemHistoricoResponsabilidade {
  id: string;
  alvo: 'EMPRESA' | 'GRUPO';
  origem: string;
  motivo: string | null;
  divisaoAutorizada: boolean;
  criadoEm: string;
  anterior: { id: string; nome: string } | null;
  novo: { id: string; nome: string } | null;
  alteradoPor: { id: string; nome: string } | null;
  empresa: { id: string; razaoSocial: string } | null;
}

const ROTULO_ORIGEM: Record<string, string> = {
  CADASTRO: 'Cadastro',
  FICHA: 'Ficha da empresa',
  REDISTRIBUICAO: 'Redistribuição',
  IMPORTACAO: 'Importação',
  GRUPO: 'Responsável do grupo',
};

export function TabelaHistoricoResponsabilidade({ itens, mostrarEmpresa }: { itens: ItemHistoricoResponsabilidade[]; mostrarEmpresa?: boolean }) {
  if (itens.length === 0) return <EstadoVazio titulo="Nenhuma alteração de responsabilidade registrada" />;
  return (
    <TabelaResponsiva>
      <table className="tabela">
        <thead>
          <tr>
            <th>Data</th>
            {mostrarEmpresa && <th>Empresa / grupo</th>}
            <th>Anterior</th>
            <th>Novo</th>
            <th>Origem</th>
            <th>Alterado por</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {itens.map((h) => (
            <tr key={h.id}>
              <td className="text-xs whitespace-nowrap">{formatarDataHora(h.criadoEm)}</td>
              {mostrarEmpresa && <td>{h.alvo === 'GRUPO' ? <Badge cor="marca">Grupo</Badge> : h.empresa?.razaoSocial}</td>}
              <td>{h.anterior?.nome ?? <span className="text-texto-terciario">—</span>}</td>
              <td>{h.novo?.nome ?? <span className="text-texto-terciario">—</span>}</td>
              <td className="text-xs">{ROTULO_ORIGEM[h.origem] ?? h.origem}</td>
              <td className="text-xs">{h.alteradoPor?.nome ?? 'Sistema'}</td>
              <td className="text-xs">
                {h.divisaoAutorizada && (
                  <Badge cor="ambar" className="mb-1">
                    Divisão autorizada
                  </Badge>
                )}
                <p>{h.motivo ?? ''}</p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
}
