import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { NOME_OUTRO_DOCUMENTO } from '@shared/dominio';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api, mensagemErro } from '../../../lib/api';
import { Alerta, Badge, Botao, Campo, CampoSelect, CampoTexto, Cartao, Carregando, Checkbox, Modal, TabelaResponsiva, useToast } from '../../../components/ui';
import { useTiposRotina } from '../rotinas/ConfigRotinas';
import { useTiposDocumento } from './SolicitacoesRotina';

type TipoDoc = { id: string; nome: string; descricao: string | null; ativo: boolean; sistema: boolean };

/** Documentos padrão de cada tipo de rotina (o catálogo de tipos fica em Cadastros → Tipos de documento). */
export function DocumentosPadrao() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-texto-secundario">
        Os tipos de documento (a lista do que a equipe pode pedir ao cliente) ficam em{' '}
        <Link to="/interno/tipos-documento" className="link">
          Cadastros → Tipos de documento
        </Link>
        .
      </p>
      <div className="max-w-3xl">
        <PadroesPorRotina />
      </div>
    </div>
  );
}

/**
 * Lista cadastrável dos tipos de documento que a equipe pode pedir ao cliente (Gestora e Admin).
 * Inativar tira o tipo dos novos pedidos; os pedidos já feitos continuam valendo.
 */
export function CatalogoTiposDocumento() {
  const tipos = useTiposDocumento();
  const [editando, setEditando] = useState<TipoDoc | 'novo' | null>(null);
  return (
    <>
      <Cartao titulo="Tipos de documento" semPadding acoes={<Botao tamanho="sm" icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('novo')} data-testid="novo-tipo-documento">Novo tipo</Botao>}>
        {tipos.isLoading ? (
          <Carregando />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <tbody className="divide-y divide-borda">
                {(tipos.data ?? []).map((t) => (
                  <tr key={t.id} data-testid="tipo-documento">
                    <td>
                      <p className="font-medium">
                        {t.nome} {!t.ativo && <Badge>Inativo</Badge>}
                      </p>
                      {t.descricao && <p className="text-xs text-texto-secundario">{t.descricao}</p>}
                    </td>
                    <td className="text-right">
                      <Botao tamanho="sm" variante="fantasma" icone={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditando(t)}>
                        Editar
                      </Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </Cartao>
      {editando && <FormTipoDocumento tipo={editando === 'novo' ? undefined : editando} aoFechar={() => setEditando(null)} />}
    </>
  );
}

function FormTipoDocumento({ tipo, aoFechar }: { tipo?: TipoDoc; aoFechar: () => void }) {
  const [f, setF] = useState({ nome: tipo?.nome ?? '', descricao: tipo?.descricao ?? '', ativo: tipo?.ativo ?? true });
  const protegido = tipo?.nome === NOME_OUTRO_DOCUMENTO;
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => (tipo ? api.patch(`/interno/tipos-documento/${tipo.id}`, { ...f, descricao: f.descricao || null }) : api.post('/interno/tipos-documento', { ...f, descricao: f.descricao || null })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['interno', 'tipos-documento'] });
      aoFechar();
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo={tipo ? 'Editar tipo de documento' : 'Novo tipo de documento'} rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} disabled={f.nome.trim().length < 2} onClick={() => m.mutate()}>Salvar</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} obrigatorio disabled={protegido} />
        <CampoTexto rotulo="Descrição / orientação padrão ao cliente" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
        <Checkbox rotulo="Ativo (aparece na lista ao pedir documento)" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} disabled={protegido} />
        {protegido && <p className="text-xs text-texto-secundario">Este tipo é usado quando o cliente envia um documento por conta própria: só a descrição pode mudar.</p>}
      </div>
    </Modal>
  );
}

type ItemPadrao = { tipoDocumentoId: string; obrigatorio: boolean; instrucoes: string };

function PadroesPorRotina() {
  const tiposRotina = useTiposRotina();
  const tiposDoc = useTiposDocumento();
  const [tipoRotinaId, setTipoRotinaId] = useState('');
  const [itens, setItens] = useState<ItemPadrao[]>([]);
  const toast = useToast();
  const qc = useQueryClient();
  const padroes = useQuery({
    queryKey: ['interno', 'padroes', tipoRotinaId],
    queryFn: () => api.get<{ tipoDocumentoId: string; obrigatorio: boolean; instrucoes: string | null }[]>(`/interno/tipos-rotina/${tipoRotinaId}/documentos`),
    enabled: !!tipoRotinaId,
  });
  useEffect(() => {
    if (padroes.data) setItens(padroes.data.map((p) => ({ tipoDocumentoId: p.tipoDocumentoId, obrigatorio: p.obrigatorio, instrucoes: p.instrucoes ?? '' })));
  }, [padroes.data]);
  useEffect(() => {
    if (!tipoRotinaId && tiposRotina.data?.length) setTipoRotinaId(tiposRotina.data[0].id);
  }, [tiposRotina.data, tipoRotinaId]);
  const salvar = useMutation({
    mutationFn: () => api.put(`/interno/tipos-rotina/${tipoRotinaId}/documentos`, { itens: itens.filter((i) => i.tipoDocumentoId).map((i) => ({ ...i, instrucoes: i.instrucoes || null })) }),
    onSuccess: () => {
      toast('sucesso', 'Documentos padrão salvos. Valem para as próximas atribuições desta rotina.');
      qc.invalidateQueries({ queryKey: ['interno', 'padroes', tipoRotinaId] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const nomeDoc = (id: string) => tiposDoc.data?.find((t) => t.id === id)?.nome ?? '';

  return (
    <Cartao titulo="Documentos padrão por rotina" acoes={<Botao tamanho="sm" carregando={salvar.isPending} disabled={!tipoRotinaId} onClick={() => salvar.mutate()}>Salvar</Botao>}>
      <div className="space-y-3">
        <CampoSelect rotulo="Rotina" value={tipoRotinaId} onChange={(e) => setTipoRotinaId(e.target.value)}>
          {(tiposRotina.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </CampoSelect>
        <p className="text-xs text-texto-secundario">Ao atribuir esta rotina a uma empresa, estes documentos são copiados como “documentos exigidos” (e podem ser ajustados por empresa).</p>
        {itens.map((i, idx) => (
          <div key={idx} className="rounded-lg border border-borda p-3">
            <div className="flex items-center gap-2">
              <select className="campo-input" value={i.tipoDocumentoId} onChange={(e) => setItens(itens.map((x, j) => (j === idx ? { ...x, tipoDocumentoId: e.target.value } : x)))} aria-label="Documento">
                <option value="">Selecione...</option>
                {(tiposDoc.data ?? []).filter((t) => t.ativo || t.id === i.tipoDocumentoId).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </select>
              <button type="button" className="rounded p-2 text-texto-terciario hover:bg-perigo-fundo hover:text-perigo" aria-label={`Remover ${nomeDoc(i.tipoDocumentoId)}`} onClick={() => setItens(itens.filter((_, j) => j !== idx))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <Checkbox rotulo="Obrigatório" checked={i.obrigatorio} onChange={(e) => setItens(itens.map((x, j) => (j === idx ? { ...x, obrigatorio: e.target.checked } : x)))} />
              <input className="campo-input sm:col-span-2" placeholder="Instruções ao cliente (opcional)" value={i.instrucoes} onChange={(e) => setItens(itens.map((x, j) => (j === idx ? { ...x, instrucoes: e.target.value } : x)))} />
            </div>
          </div>
        ))}
        <Botao tamanho="sm" variante="secundario" icone={<Plus className="h-4 w-4" />} onClick={() => setItens([...itens, { tipoDocumentoId: '', obrigatorio: true, instrucoes: '' }])}>
          Adicionar documento
        </Botao>
      </div>
    </Cartao>
  );
}
