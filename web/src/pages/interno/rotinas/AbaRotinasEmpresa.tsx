import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { api, mensagemErro } from '../../../lib/api';
import { useAuth } from '../../../auth/AuthContext';
import type { TipoRotina } from '../../../lib/tiposRotinas';
import { Alerta, Badge, Botao, Campo, CampoSelect, Cartao, Carregando, Checkbox, EstadoVazio, Modal, TabelaResponsiva } from '../../../components/ui';
import { OpcoesEquipe } from '../../../components/opcoesEquipe';
import { useEquipe } from '../Empresas';
import { useTiposRotina } from './ConfigRotinas';
import { DocumentosExigidos } from '../documentos/DocumentosExigidos';

export interface RotinaEmpresa {
  id: string;
  tipoRotinaId: string;
  descricao: string | null;
  responsavelId: string | null;
  diaInicio: number | null;
  diaPrazoInterno: number | null;
  diaVencimento: number | null;
  ativa: boolean;
  tipoRotina: TipoRotina;
  responsavel: { id: string; nome: string } | null;
}

export function AbaRotinasEmpresa({ empresaId }: { empresaId: string; regime: string }) {
  const { tem } = useAuth();
  const [editando, setEditando] = useState<RotinaEmpresa | 'nova' | null>(null);
  const [docs, setDocs] = useState<RotinaEmpresa | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['interno', 'empresa', empresaId, 'rotinas'], queryFn: () => api.get<RotinaEmpresa[]>(`/interno/empresas/${empresaId}/rotinas`) });
  // D353 e D602 — o Administrador e o Supervisor criam, removem ou alteram as rotinas da empresa; o Gestor e o Fiscal só consultam
  const pode = tem('empresa.configurarRotinas');

  if (isLoading) return <Carregando />;
  return (
    <>
      <Cartao titulo="Rotinas aplicáveis a esta empresa" semPadding acoes={pode && <Botao tamanho="sm" icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('nova')}>Adicionar rotina</Botao>}>
        {!pode && (
          <p className="border-b border-borda px-4 py-2 text-xs text-texto-secundario" data-testid="rotinas-so-consulta">
            Só consulta: quem cria, remove ou altera as rotinas e os documentos exigidos desta empresa é o Supervisor ou o Administrador.
          </p>
        )}
        {(data ?? []).length === 0 ? (
          <EstadoVazio titulo="Nenhuma rotina configurada" descricao="O cliente só vê as rotinas que se aplicam à empresa dele." />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Rotina</th>
                  <th>Responsável</th>
                  <th>Início / prazo / vencimento</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {data!.map((r) => (
                  <tr key={r.id}>
                    <td className="font-medium">
                      {r.tipoRotina.nome}
                      {r.descricao && <span className="text-texto-secundario"> — {r.descricao}</span>}
                    </td>
                    <td>{r.responsavel?.nome ?? <span className="text-texto-terciario">Responsável da empresa</span>}</td>
                    <td className="whitespace-nowrap">
                      dia {r.diaInicio ?? r.tipoRotina.diaInicio} / {r.diaPrazoInterno ?? r.tipoRotina.diaPrazoInterno} / {r.diaVencimento ?? r.tipoRotina.diaVencimento}
                      {(r.diaInicio || r.diaPrazoInterno || r.diaVencimento) && <Badge cor="marca" className="ml-1">personalizado</Badge>}
                    </td>
                    <td>{r.ativa ? <Badge cor="verde">Ativa</Badge> : <Badge>Inativa</Badge>}</td>
                    <td className="text-right whitespace-nowrap">
                      <Botao tamanho="sm" variante="fantasma" onClick={() => setDocs(r)}>
                        Documentos exigidos
                      </Botao>
                      {pode && (
                        <Botao tamanho="sm" variante="fantasma" icone={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditando(r)}>
                          Editar
                        </Botao>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </Cartao>
      {editando && <FormRotinaEmpresa empresaId={empresaId} rotina={editando === 'nova' ? undefined : editando} aoFechar={() => setEditando(null)} />}
      {docs && <DocumentosExigidos rotina={docs} podeEditar={pode} aoFechar={() => setDocs(null)} />}
    </>
  );
}

function FormRotinaEmpresa({ empresaId, rotina, aoFechar }: { empresaId: string; rotina?: RotinaEmpresa; aoFechar: () => void }) {
  const tipos = useTiposRotina();
  const equipe = useEquipe();
  const qc = useQueryClient();
  const [f, setF] = useState({
    tipoRotinaId: rotina?.tipoRotinaId ?? '',
    descricao: rotina?.descricao ?? '',
    responsavelId: rotina?.responsavelId ?? '',
    diaInicio: rotina?.diaInicio?.toString() ?? '',
    diaPrazoInterno: rotina?.diaPrazoInterno?.toString() ?? '',
    diaVencimento: rotina?.diaVencimento?.toString() ?? '',
    ativa: rotina?.ativa ?? true,
  });
  const n = (v: string) => (v ? Number(v) : null);
  const m = useMutation({
    mutationFn: () => {
      const corpo = {
        descricao: f.descricao || null,
        responsavelId: f.responsavelId || null,
        diaInicio: n(f.diaInicio),
        diaPrazoInterno: n(f.diaPrazoInterno),
        diaVencimento: n(f.diaVencimento),
        ativa: f.ativa,
      };
      return rotina ? api.patch(`/interno/rotinas-empresa/${rotina.id}`, corpo) : api.post(`/interno/empresas/${empresaId}/rotinas`, { ...corpo, tipoRotinaId: f.tipoRotinaId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['interno', 'empresa', empresaId] });
      aoFechar();
    },
  });
  const tipo = tipos.data?.find((t) => t.id === f.tipoRotinaId);
  return (
    <Modal aberto aoFechar={aoFechar} titulo={rotina ? 'Editar rotina da empresa' : 'Adicionar rotina'} largura="lg" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} disabled={!f.tipoRotinaId} onClick={() => m.mutate()}>Salvar</Botao></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        <CampoSelect rotulo="Rotina" value={f.tipoRotinaId} onChange={(e) => setF({ ...f, tipoRotinaId: e.target.value })} disabled={!!rotina}>
          <option value="">Selecione...</option>
          {(tipos.data ?? []).filter((t) => t.ativo || t.id === f.tipoRotinaId).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Complemento do nome (opcional)" placeholder="ex.: PGFN, Estadual" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} ajuda="Use para cadastrar mais de uma rotina do mesmo tipo." />
        <CampoSelect rotulo="Responsável interno" value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })} className="sm:col-span-2">
          <option value="">— Responsável fiscal da empresa —</option>
          <OpcoesEquipe equipe={equipe.data} atual={rotina?.responsavel} />
        </CampoSelect>
        <Campo rotulo="Dia de início" type="number" min={1} max={31} placeholder={tipo ? `padrão ${tipo.diaInicio}` : ''} value={f.diaInicio} onChange={(e) => setF({ ...f, diaInicio: e.target.value })} />
        <Campo rotulo="Dia do prazo interno" type="number" min={1} max={31} placeholder={tipo ? `padrão ${tipo.diaPrazoInterno}` : ''} value={f.diaPrazoInterno} onChange={(e) => setF({ ...f, diaPrazoInterno: e.target.value })} />
        <Campo rotulo="Dia do vencimento" type="number" min={1} max={31} placeholder={tipo ? `padrão ${tipo.diaVencimento}` : ''} value={f.diaVencimento} onChange={(e) => setF({ ...f, diaVencimento: e.target.value })} />
        <Checkbox rotulo="Rotina ativa" checked={f.ativa} onChange={(e) => setF({ ...f, ativa: e.target.checked })} className="self-end pb-2" />
        <p className="text-xs text-texto-secundario sm:col-span-2">Deixe os dias em branco para usar o padrão do catálogo. As alterações valem para as próximas competências abertas.</p>
      </div>
    </Modal>
  );
}
