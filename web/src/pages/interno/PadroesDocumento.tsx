import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { ROTULO_TIPO_ENTREGA, TIPOS_ENTREGA, type TipoEntrega } from '@shared/dominio';
import type { TipoRotina } from '../../lib/tiposRotinas';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, Checkbox, EstadoErro, Modal, TabelaResponsiva, useToast } from '../../components/ui';

interface Padrao {
  id: string;
  prefixo: string;
  tipoRotinaId: string;
  tipoEntrega: TipoEntrega;
  titulo: string | null;
  ativo: boolean;
  tipoRotina: { id: string; nome: string; codigo: string };
}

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
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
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
                    <td>{ROTULO_TIPO_ENTREGA[p.tipoEntrega] ?? p.tipoEntrega}</td>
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
  const [f, setF] = useState({ prefixo: padrao?.prefixo ?? '', tipoRotinaId: padrao?.tipoRotinaId ?? '', tipoEntrega: padrao?.tipoEntrega ?? ('GUIA' as TipoEntrega), titulo: padrao?.titulo ?? '', ativo: padrao?.ativo ?? true });
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => {
      const corpo = { ...f, titulo: f.titulo || null };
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
          <Botao carregando={m.isPending} disabled={f.prefixo.trim().length < 2 || !f.tipoRotinaId} onClick={() => m.mutate()}>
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
        <CampoSelect rotulo="Tipo de documento" value={f.tipoEntrega} onChange={(e) => setF({ ...f, tipoEntrega: e.target.value as TipoEntrega })}>
          {TIPOS_ENTREGA.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_ENTREGA[t]}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Título da entrega" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} ajuda="Aceita {rotina} e {competencia}. Ex.: DAS {competencia}" />
        <Checkbox rotulo="Padrão ativo" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} />
      </div>
    </Modal>
  );
}
