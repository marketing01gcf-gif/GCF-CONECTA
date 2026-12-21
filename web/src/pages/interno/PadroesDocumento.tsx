import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import type { TipoEntrega } from '@shared/dominio';
import { nomeTipoEntrega } from '@shared/tiposEntrega';
import { useTiposEntrega } from '../../components/tiposEntrega';
import type { TipoRotina } from '../../lib/tiposRotinas';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, Checkbox, EstadoErro, Modal, TabelaResponsiva, useToast } from '../../components/ui';

interface Padrao {
  id: string;
  prefixo: string;
  tipoRotinaId: string;
  tipoEntrega: TipoEntrega;
  /** D509 — tipo do cadastro "Tipos de entrega"; vazio nos padrões antigos */
  tipoEntregaId: string | null;
  tipoCadastrado: { id: string; nome: string; ativo: boolean } | null;
  titulo: string | null;
  ativo: boolean;
  tipoRotina: { id: string; nome: string; codigo: string };
}

const tipoDoPadrao = (p: Padrao) => nomeTipoEntrega({ tipo: p.tipoEntrega, tipoNome: p.tipoCadastrado?.ativo ? p.tipoCadastrado.nome : null });

/** Padrões de nome da importação em lote (prefixo → rotina + tipo de documento). Editável pelo Administrador. */
export function PadroesDocumento() {
  const { tem } = useAuth();
  const [editando, setEditando] = useState<Padrao | 'novo' | null>(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'padroes-documento'], queryFn: () => api.get<Padrao[]>('/interno/padroes-documento') });
  const podeEditar = tem('config.gerenciar');
  return (
    <>
      <CabecalhoPagina
        titulo="Padrões de nome de documentos"
        subtitulo="A importação em lote identifica o documento pelo nome: PREFIXO_CNPJ_AAAA-MM.pdf (ex.: SN_DAS_12345678000199_2026-10.pdf). A pasta (…/2026/10/<CNPJ>/) também é conferida."
        acoes={
          podeEditar && (
            <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('novo')}>
              Novo padrão
            </Botao>
          )
        }
      />
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Prefixo</th>
                  <th>Rotina</th>
                  <th>Tipo de documento</th>
                  <th>Título da entrega</th>
                  <th>Situação</th>
                  {podeEditar && <th />}
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {data!.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono text-sm">{p.prefixo}_…</td>
                    <td>{p.tipoRotina.nome}</td>
                    <td>{tipoDoPadrao(p)}</td>
                    <td className="text-sm">{p.titulo ?? '—'}</td>
                    <td>{p.ativo ? <Badge cor="verde">Ativo</Badge> : <Badge>Inativo</Badge>}</td>
                    {podeEditar && (
                      <td className="text-right">
                        <Botao tamanho="sm" variante="fantasma" onClick={() => setEditando(p)}>
                          Editar
                        </Botao>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </div>
      {editando && <FormPadrao padrao={editando === 'novo' ? null : editando} aoFechar={() => setEditando(null)} />}
    </>
  );
}

function FormPadrao({ padrao, aoFechar }: { padrao: Padrao | null; aoFechar: () => void }) {
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });
  const [f, setF] = useState({ prefixo: padrao?.prefixo ?? '', tipoRotinaId: padrao?.tipoRotinaId ?? '', tipoEntregaId: padrao?.tipoCadastrado?.ativo ? padrao.tipoCadastrado.id : '', titulo: padrao?.titulo ?? '', ativo: padrao?.ativo ?? true });
  const ativos = (useTiposEntrega().data ?? []).filter((t) => t.ativo);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => {
      // Sem tipo escolhido (padrão antigo), a edição não mexe no tipo
      const { tipoEntregaId, ...resto } = f;
      const corpo = { ...resto, titulo: f.titulo || null, ...(tipoEntregaId ? { tipoEntregaId } : {}) };
      return padrao ? api.patch(`/interno/padroes-documento/${padrao.id}`, corpo) : api.post('/interno/padroes-documento', corpo);
    },
    onSuccess: () => {
      toast('sucesso', 'Padrão salvo.');
      qc.invalidateQueries({ queryKey: ['interno', 'padroes-documento'] });
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={padrao ? `Editar padrão ${padrao.prefixo}` : 'Novo padrão de nome'}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={f.prefixo.trim().length < 2 || !f.tipoRotinaId || (!padrao && !f.tipoEntregaId)} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Prefixo" value={f.prefixo} onChange={(e) => setF({ ...f, prefixo: e.target.value.toUpperCase() })} obrigatorio ajuda="Letras, números e _ (ex.: SN_DAS)" />
        <CampoSelect rotulo="Rotina" value={f.tipoRotinaId} onChange={(e) => setF({ ...f, tipoRotinaId: e.target.value })} obrigatorio>
          <option value="">— Selecione —</option>
          {(tipos.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect rotulo="Tipo de documento" value={f.tipoEntregaId} onChange={(e) => setF({ ...f, tipoEntregaId: e.target.value })} obrigatorio>
          {!f.tipoEntregaId && <option value="">{padrao ? tipoDoPadrao(padrao) : '— Selecione —'}</option>}
          {ativos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Título da entrega" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} ajuda="Aceita {rotina} e {competencia}. Ex.: DAS {competencia}" />
        <Checkbox rotulo="Padrão ativo" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} />
      </div>
    </Modal>
  );
}
