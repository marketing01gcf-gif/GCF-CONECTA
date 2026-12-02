import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, mensagemErro } from '../../../lib/api';
import { Alerta, Badge, Botao, CampoSelect, Carregando, Checkbox, EstadoVazio, Modal, useToast } from '../../../components/ui';
import type { RotinaEmpresa } from '../rotinas/AbaRotinasEmpresa';
import { useTiposDocumento } from './SolicitacoesRotina';

interface Exigido {
  id: string;
  tipoDocumentoId: string;
  obrigatorio: boolean;
  instrucoes: string | null;
  ativo: boolean;
  tipoDocumento: { nome: string };
}

/** Documentos exigidos de uma rotina da empresa (valem para as próximas competências). */
export function DocumentosExigidos({ rotina, podeEditar, aoFechar }: { rotina: RotinaEmpresa; podeEditar: boolean; aoFechar: () => void }) {
  const chave = ['interno', 'exigidos', rotina.id];
  const { data, isLoading } = useQuery({ queryKey: chave, queryFn: () => api.get<Exigido[]>(`/interno/rotinas-empresa/${rotina.id}/documentos`) });
  const tipos = useTiposDocumento();
  const [novo, setNovo] = useState({ tipoDocumentoId: '', obrigatorio: true });
  const qc = useQueryClient();
  const toast = useToast();
  const recarregar = () => qc.invalidateQueries({ queryKey: chave });
  const adicionar = useMutation({
    mutationFn: () => api.post(`/interno/rotinas-empresa/${rotina.id}/documentos`, novo),
    onSuccess: () => {
      setNovo({ tipoDocumentoId: '', obrigatorio: true });
      recarregar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const atualizar = useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: Partial<Exigido> }) => api.patch(`/interno/documentos-exigidos/${id}`, dados),
    onSuccess: recarregar,
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const usados = new Set((data ?? []).filter((d) => d.ativo).map((d) => d.tipoDocumentoId));

  return (
    <Modal aberto aoFechar={aoFechar} titulo={`Documentos exigidos — ${rotina.tipoRotina.nome}${rotina.descricao ? ` (${rotina.descricao})` : ''}`} largura="lg" rodape={<Botao onClick={aoFechar}>Fechar</Botao>}>
      {isLoading ? (
        <Carregando />
      ) : (
        <div className="space-y-4">
          <Alerta tipo="info">As alterações valem a partir da próxima competência aberta. Para a competência atual, use “Solicitar documento” na tela da rotina.</Alerta>
          {(data ?? []).length === 0 ? (
            <EstadoVazio titulo="Nenhum documento exigido" descricao="Sem documentos obrigatórios, a rotina começa como “Programado”." />
          ) : (
            <ul className="divide-y divide-borda rounded-lg border border-borda">
              {data!.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className={d.ativo ? 'font-medium' : 'text-texto-terciario line-through'}>
                    {d.tipoDocumento.nome} {d.instrucoes && <span className="block text-xs font-normal text-texto-secundario">{d.instrucoes}</span>}
                  </span>
                  {podeEditar ? (
                    <span className="flex items-center gap-3">
                      <Checkbox rotulo="Obrigatório" checked={d.obrigatorio} disabled={!d.ativo} onChange={(e) => atualizar.mutate({ id: d.id, dados: { obrigatorio: e.target.checked } })} />
                      <Botao tamanho="sm" variante="fantasma" onClick={() => atualizar.mutate({ id: d.id, dados: { ativo: !d.ativo } })}>
                        {d.ativo ? 'Remover' : 'Reativar'}
                      </Botao>
                    </span>
                  ) : (
                    <Badge cor={d.obrigatorio ? 'ambar' : 'cinza'}>{d.obrigatorio ? 'Obrigatório' : 'Opcional'}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {podeEditar && (
            <div className="flex flex-wrap items-end gap-2">
              <CampoSelect rotulo="Adicionar documento" className="min-w-60 flex-1" value={novo.tipoDocumentoId} onChange={(e) => setNovo({ ...novo, tipoDocumentoId: e.target.value })}>
                <option value="">Selecione...</option>
                {(tipos.data ?? []).filter((t) => t.ativo && !usados.has(t.id)).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </CampoSelect>
              <Checkbox rotulo="Obrigatório" checked={novo.obrigatorio} onChange={(e) => setNovo({ ...novo, obrigatorio: e.target.checked })} className="pb-2" />
              <Botao icone={<Plus className="h-4 w-4" />} disabled={!novo.tipoDocumentoId} carregando={adicionar.isPending} onClick={() => adicionar.mutate()}>
                Adicionar
              </Botao>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
