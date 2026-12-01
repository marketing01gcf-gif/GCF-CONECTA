import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FileUp, Plus, Search, Users2 } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { cnpjValido, formatarCnpj, mascararCnpj } from '../../lib/formato';
import { REGIMES, ROTULO_REGIME, UFS, type Regime } from '@shared/dominio';
import type { Paginado } from '../../lib/tipos';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, Checkbox, EstadoErro, EstadoVazio, Modal, Paginacao, TabelaResponsiva, useToast } from '../../components/ui';

export interface EmpresaInterna {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string;
  regime: Regime;
  uf: string;
  municipio: string;
  inscricaoEstadual: string | null;
  inscricaoMunicipal: string | null;
  ativa: boolean;
  grupoId: string | null;
  responsavelFiscalId: string | null;
  grupo: { id: string; nome: string } | null;
  responsavelFiscal: { id: string; nome: string } | null;
  _count?: { vinculos: number };
}

export interface MembroEquipe {
  id: string;
  nome: string;
  email: string;
  perfilInterno: string;
}

export function useEquipe() {
  return useQuery({ queryKey: ['interno', 'equipe'], queryFn: () => api.get<MembroEquipe[]>('/interno/equipe'), staleTime: 300_000 });
}

export function useGrupos() {
  return useQuery({ queryKey: ['interno', 'grupos'], queryFn: () => api.get<{ id: string; nome: string; _count: { empresas: number } }[]>('/interno/grupos'), staleTime: 60_000 });
}

export function Empresas() {
  const { tem } = useAuth();
  const [f, setF] = useState({ busca: '', regime: '', ativa: 'true', minhaCarteira: false });
  const [pagina, setPagina] = useState(1);
  const [nova, setNova] = useState(false);
  const [grupos, setGrupos] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [redistribuir, setRedistribuir] = useState(false);
  const podeRedistribuir = tem('carteira.redistribuir');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'empresas', f, pagina],
    queryFn: () => api.get<Paginado<EmpresaInterna>>(`/interno/empresas${qs({ ...f, pagina, porPagina: 25 })}`),
  });
  const set = (k: keyof typeof f, v: string | boolean) => {
    setF({ ...f, [k]: v });
    setPagina(1);
  };
  const alternar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todasDaPagina = (data?.itens ?? []).every((e) => selecionadas.has(e.id)) && (data?.itens.length ?? 0) > 0;

  return (
    <>
      <CabecalhoPagina
        titulo="Empresas"
        subtitulo={data ? `${data.total} empresa(s)` : undefined}
        acoes={
          <>
            {tem('grupo.gerenciar') && (
              <Botao variante="secundario" icone={<Users2 className="h-4 w-4" />} onClick={() => setGrupos(true)}>
                Grupos empresariais
              </Botao>
            )}
            {tem('empresa.gerenciar') && (
            <>
              {tem('empresa.importar') && (
                <Link to="/interno/empresas/importar">
                  <Botao variante="secundario" icone={<FileUp className="h-4 w-4" />}>
                    Importar planilha
                  </Botao>
                </Link>
              )}
              <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNova(true)}>
                Nova empresa
              </Botao>
            </>
            )}
          </>
        }
      />
      {podeRedistribuir && selecionadas.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-marca-200 bg-marca-50 px-4 py-2 text-sm">
          <span className="font-medium text-marca-900">{selecionadas.size} empresa(s) selecionada(s)</span>
          <Botao tamanho="sm" onClick={() => setRedistribuir(true)}>
            Redistribuir responsável
          </Botao>
          <Botao tamanho="sm" variante="fantasma" onClick={() => setSelecionadas(new Set())}>
            Limpar seleção
          </Botao>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input className="campo-input pl-9" placeholder="Razão social, fantasia ou CNPJ" value={f.busca} onChange={(e) => set('busca', e.target.value)} />
        </div>
        <CampoSelect aria-label="Regime" value={f.regime} onChange={(e) => set('regime', e.target.value)} className="w-48">
          <option value="">Todos os regimes</option>
          {REGIMES.map((r) => (
            <option key={r} value={r}>
              {ROTULO_REGIME[r]}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect aria-label="Situação" value={f.ativa} onChange={(e) => set('ativa', e.target.value)} className="w-36">
          <option value="true">Ativas</option>
          <option value="false">Inativas</option>
          <option value="">Todas</option>
        </CampoSelect>
        <Checkbox rotulo="Somente minha carteira" checked={f.minhaCarteira} onChange={(e) => set('minhaCarteira', e.target.checked)} className="pb-2" />
      </div>
      <div className="rounded-xl border border-slate-200 bg-white">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Building2 className="h-10 w-10" />} titulo="Nenhuma empresa encontrada" descricao="Cadastre empresas individualmente ou importe uma planilha com a carteira." />
        ) : (
          <>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    {podeRedistribuir && (
                      <th className="w-8">
                        <input
                          type="checkbox"
                          aria-label="Selecionar todas desta página"
                          checked={todasDaPagina}
                          onChange={() =>
                            setSelecionadas((s) => {
                              const n = new Set(s);
                              for (const e of data!.itens) {
                                if (todasDaPagina) n.delete(e.id);
                                else n.add(e.id);
                              }
                              return n;
                            })
                          }
                        />
                      </th>
                    )}
                    <th>Empresa</th>
                    <th>CNPJ</th>
                    <th>Regime</th>
                    <th>Local</th>
                    <th>Responsável</th>
                    <th>Grupo</th>
                    <th>Usuários</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data!.itens.map((e) => (
                    <tr key={e.id}>
                      {podeRedistribuir && (
                        <td>
                          <input type="checkbox" aria-label={`Selecionar ${e.razaoSocial}`} checked={selecionadas.has(e.id)} onChange={() => alternar(e.id)} />
                        </td>
                      )}
                      <td>
                        <Link to={`/interno/empresas/${e.id}`} className="link">
                          {e.razaoSocial}
                        </Link>
                        {e.nomeFantasia && <p className="text-xs text-slate-500">{e.nomeFantasia}</p>}
                        {!e.ativa && <Badge cor="cinza">Inativa</Badge>}
                      </td>
                      <td className="font-mono text-xs whitespace-nowrap">{formatarCnpj(e.cnpj)}</td>
                      <td className="whitespace-nowrap">{ROTULO_REGIME[e.regime]}</td>
                      <td className="whitespace-nowrap">
                        {e.municipio}/{e.uf}
                      </td>
                      <td>{e.responsavelFiscal?.nome ?? <span className="text-slate-400">—</span>}</td>
                      <td>{e.grupo?.nome ?? <span className="text-slate-400">—</span>}</td>
                      <td className="text-center">{e._count?.vinculos ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={25} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {nova && <FormEmpresa aoFechar={() => setNova(false)} />}
      {grupos && <ModalGrupos aoFechar={() => setGrupos(false)} />}
      {redistribuir && (
        <ModalRedistribuir
          empresaIds={[...selecionadas]}
          aoFechar={() => setRedistribuir(false)}
          aoConcluir={() => {
            setSelecionadas(new Set());
            setRedistribuir(false);
          }}
        />
      )}
    </>
  );
}

function ModalRedistribuir({ empresaIds, aoFechar, aoConcluir }: { empresaIds: string[]; aoFechar: () => void; aoConcluir: () => void }) {
  const equipe = useEquipe();
  const [responsavelId, setResponsavelId] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<{ atualizadas: number }>('/interno/carteira/redistribuir', { empresaIds, responsavelId: responsavelId || null }),
    onSuccess: (r) => {
      toast('sucesso', `${r.atualizadas} empresa(s) redistribuída(s).`);
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoConcluir();
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Redistribuir responsável fiscal" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} onClick={() => m.mutate()}>Aplicar a {empresaIds.length} empresa(s)</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <CampoSelect rotulo="Novo responsável fiscal" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)}>
          <option value="">— Sem responsável —</option>
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </CampoSelect>
        <p className="text-xs text-slate-500">Altera o responsável fiscal das empresas. Rotinas com responsável próprio mantêm o responsável definido na rotina.</p>
      </div>
    </Modal>
  );
}

function ModalGrupos({ aoFechar }: { aoFechar: () => void }) {
  const grupos = useGrupos();
  const [novo, setNovo] = useState('');
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const salvar = useMutation({
    mutationFn: (g: { id?: string; nome: string }) => (g.id ? api.patch(`/interno/grupos/${g.id}`, { nome: g.nome }) : api.post('/interno/grupos', { nome: g.nome })),
    onSuccess: () => {
      setNovo('');
      setEditando(null);
      qc.invalidateQueries({ queryKey: ['interno', 'grupos'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Grupos empresariais" rodape={<Botao onClick={aoFechar}>Fechar</Botao>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Para incluir uma empresa num grupo, edite a empresa (ou use a coluna “grupo” na importação). O Administrador do grupo vê todas as empresas do grupo.</p>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {(grupos.data ?? []).map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              {editando?.id === g.id ? (
                <input className="campo-input py-1" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} autoFocus />
              ) : (
                <span>
                  <span className="font-medium">{g.nome}</span> <span className="text-xs text-slate-500">· {g._count.empresas} empresa(s)</span>
                </span>
              )}
              {editando?.id === g.id ? (
                <Botao tamanho="sm" carregando={salvar.isPending} disabled={editando.nome.trim().length < 2} onClick={() => salvar.mutate(editando)}>
                  Salvar
                </Botao>
              ) : (
                <Botao tamanho="sm" variante="fantasma" onClick={() => setEditando({ id: g.id, nome: g.nome })}>
                  Renomear
                </Botao>
              )}
            </li>
          ))}
          {grupos.data?.length === 0 && <li className="px-3 py-4 text-center text-sm text-slate-500">Nenhum grupo cadastrado.</li>}
        </ul>
        <div className="flex gap-2">
          <input className="campo-input" placeholder="Nome do novo grupo" value={novo} onChange={(e) => setNovo(e.target.value)} />
          <Botao carregando={salvar.isPending && !editando} disabled={novo.trim().length < 2} onClick={() => salvar.mutate({ nome: novo.trim() })}>
            Criar
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

export function FormEmpresa({ empresa, aoFechar }: { empresa?: EmpresaInterna; aoFechar: () => void }) {
  const [f, setF] = useState({
    razaoSocial: empresa?.razaoSocial ?? '',
    nomeFantasia: empresa?.nomeFantasia ?? '',
    cnpj: empresa ? formatarCnpj(empresa.cnpj) : '',
    regime: (empresa?.regime ?? 'SIMPLES_NACIONAL') as Regime,
    uf: empresa?.uf ?? 'MA',
    municipio: empresa?.municipio ?? 'São Luís',
    inscricaoEstadual: empresa?.inscricaoEstadual ?? '',
    inscricaoMunicipal: empresa?.inscricaoMunicipal ?? '',
    ativa: empresa?.ativa ?? true,
    responsavelFiscalId: empresa?.responsavelFiscalId ?? '',
    grupoId: empresa?.grupoId ?? '',
  });
  const equipe = useEquipe();
  const grupos = useGrupos();
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => {
      const corpo = {
        ...f,
        nomeFantasia: f.nomeFantasia || null,
        inscricaoEstadual: f.inscricaoEstadual || null,
        inscricaoMunicipal: f.inscricaoMunicipal || null,
        responsavelFiscalId: f.responsavelFiscalId || null,
        grupoId: f.grupoId || null,
      };
      return empresa ? api.patch(`/interno/empresas/${empresa.id}`, corpo) : api.post('/interno/empresas', corpo);
    },
    onSuccess: () => {
      toast('sucesso', empresa ? 'Empresa atualizada.' : 'Empresa cadastrada.');
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: k === 'cnpj' ? mascararCnpj(e.target.value) : e.target.value });
  const cnpjOk = cnpjValido(f.cnpj);

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={empresa ? 'Editar empresa' : 'Nova empresa'}
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={!cnpjOk || !f.razaoSocial || !f.municipio} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Razão social" value={f.razaoSocial} onChange={s('razaoSocial')} obrigatorio className="sm:col-span-2" />
        <Campo rotulo="Nome fantasia" value={f.nomeFantasia} onChange={s('nomeFantasia')} />
        <Campo rotulo="CNPJ" value={f.cnpj} onChange={s('cnpj')} erro={f.cnpj.length >= 18 && !cnpjOk ? 'CNPJ inválido' : null} obrigatorio />
        <CampoSelect rotulo="Regime tributário" value={f.regime} onChange={s('regime')}>
          {REGIMES.map((r) => (
            <option key={r} value={r}>
              {ROTULO_REGIME[r]}
            </option>
          ))}
        </CampoSelect>
        <div className="grid grid-cols-3 gap-3">
          <CampoSelect rotulo="UF" value={f.uf} onChange={s('uf')}>
            {UFS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </CampoSelect>
          <Campo rotulo="Município" value={f.municipio} onChange={s('municipio')} className="col-span-2" obrigatorio />
        </div>
        <Campo rotulo="Inscrição estadual" value={f.inscricaoEstadual} onChange={s('inscricaoEstadual')} />
        <Campo rotulo="Inscrição municipal" value={f.inscricaoMunicipal} onChange={s('inscricaoMunicipal')} />
        <CampoSelect rotulo="Responsável fiscal" value={f.responsavelFiscalId} onChange={s('responsavelFiscalId')}>
          <option value="">— Sem responsável —</option>
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect rotulo="Grupo empresarial" value={f.grupoId} onChange={s('grupoId')}>
          <option value="">— Nenhum —</option>
          {(grupos.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.nome}
            </option>
          ))}
        </CampoSelect>
        <Checkbox rotulo="Empresa ativa" checked={f.ativa} onChange={(e) => setF({ ...f, ativa: e.target.checked })} />
      </div>
    </Modal>
  );
}
