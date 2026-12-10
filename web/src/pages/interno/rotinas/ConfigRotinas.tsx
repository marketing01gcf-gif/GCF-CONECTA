import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { api, mensagemErro, qs } from '../../../lib/api';
import { formatarCnpj } from '../../../lib/formato';
import { AJUSTES_DIA_UTIL, PERIODICIDADES, REGIMES, ROTULO_AJUSTE_DIA_UTIL, ROTULO_PERIODICIDADE, ROTULO_REGIME, nomeComNumero, type Regime } from '@shared/dominio';
import type { TipoRotina } from '../../../lib/tiposRotinas';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, CampoTexto, Cartao, Carregando, Checkbox, EstadoErro, Modal, TabelaResponsiva, useToast } from '../../../components/ui';
import { useEquipe } from '../Empresas';
import { DocumentosPadrao } from '../documentos/DocumentosPadrao';

export function useTiposRotina() {
  return useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina') });
}

export function ConfigRotinas() {
  const [aba, setAba] = useState<'catalogo' | 'lote' | 'documentos'>('catalogo');
  return (
    <>
      <CabecalhoPagina titulo="Configuração de rotinas" subtitulo="Catálogo de rotinas fiscais, atribuição às empresas e documentos exigidos." />
      <Abas
        abas={[
          { id: 'catalogo', rotulo: 'Catálogo de rotinas' },
          { id: 'lote', rotulo: 'Atribuir em lote' },
          { id: 'documentos', rotulo: 'Documentos por rotina' },
        ]}
        ativa={aba}
        aoMudar={setAba}
      />
      {aba === 'catalogo' && <Catalogo />}
      {aba === 'lote' && <AtribuicaoLote />}
      {aba === 'documentos' && <DocumentosPadrao />}
    </>
  );
}

function Catalogo() {
  const { data, isLoading, error, refetch } = useTiposRotina();
  const [editando, setEditando] = useState<TipoRotina | 'novo' | null>(null);
  if (isLoading) return <Carregando />;
  if (error) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  return (
    <Cartao semPadding titulo="Tipos de rotina" acoes={<Botao tamanho="sm" icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('novo')}>Outra rotina fiscal</Botao>}>
      <TabelaResponsiva>
        <table className="tabela">
          <thead>
            <tr>
              <th>Rotina</th>
              <th>Periodicidade</th>
              <th>Início / prazo / vencimento</th>
              <th>Ajuste do vencimento</th>
              <th>Empresas</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {data!.map((t) => (
              <tr key={t.id}>
                <td>
                  <p className="font-medium text-texto">
                    {t.nome} {!t.ativo && <Badge>Inativa</Badge>} {t.sistema && <Badge cor="marca">Padrão</Badge>}
                  </p>
                  {t.descricao && <p className="text-xs text-texto-secundario">{t.descricao}</p>}
                </td>
                <td>{ROTULO_PERIODICIDADE[t.periodicidade as keyof typeof ROTULO_PERIODICIDADE]}</td>
                <td className="whitespace-nowrap">
                  dia {t.diaInicio} / {t.diaPrazoInterno} / {t.diaVencimento}
                  <p className="text-xs text-texto-secundario">{t.mesesDefasagem === 0 ? 'no próprio mês' : `${t.mesesDefasagem} mês(es) após a competência`}</p>
                </td>
                <td className="text-xs">{ROTULO_AJUSTE_DIA_UTIL[t.ajusteDiaUtil as keyof typeof ROTULO_AJUSTE_DIA_UTIL]}</td>
                <td className="text-center">{t._count?.rotinasEmpresa ?? 0}</td>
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
      {editando && <FormTipoRotina tipo={editando === 'novo' ? undefined : editando} aoFechar={() => setEditando(null)} />}
    </Cartao>
  );
}

function FormTipoRotina({ tipo, aoFechar }: { tipo?: TipoRotina; aoFechar: () => void }) {
  const [f, setF] = useState({
    nome: tipo?.nome ?? '',
    descricao: tipo?.descricao ?? '',
    periodicidade: tipo?.periodicidade ?? 'MENSAL',
    mesesDefasagem: tipo?.mesesDefasagem ?? 1,
    diaInicio: tipo?.diaInicio ?? 5,
    diaPrazoInterno: tipo?.diaPrazoInterno ?? 15,
    diaVencimento: tipo?.diaVencimento ?? 20,
    ajusteDiaUtil: tipo?.ajusteDiaUtil ?? 'NENHUM',
    ativo: tipo?.ativo ?? true,
    ordem: tipo?.ordem ?? 100,
  });
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => (tipo ? api.patch(`/interno/tipos-rotina/${tipo.id}`, { ...f, descricao: f.descricao || null }) : api.post('/interno/tipos-rotina', { ...f, descricao: f.descricao || null })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['interno', 'tipos-rotina'] });
      aoFechar();
    },
  });
  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <Modal aberto aoFechar={aoFechar} titulo={tipo ? `Editar: ${tipo.nome}` : 'Nova rotina fiscal'} largura="lg" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} disabled={f.nome.trim().length < 2} onClick={() => m.mutate()}>Salvar</Botao></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} obrigatorio className="sm:col-span-2" />
        <CampoTexto rotulo="Descrição" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} className="sm:col-span-2" rows={2} />
        <CampoSelect rotulo="Periodicidade" value={f.periodicidade} onChange={(e) => setF({ ...f, periodicidade: e.target.value })}>
          {PERIODICIDADES.map((p) => (
            <option key={p} value={p}>
              {ROTULO_PERIODICIDADE[p]}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Meses após a competência" type="number" min={0} max={12} value={f.mesesDefasagem} onChange={num('mesesDefasagem')} ajuda="1 = prazos no mês seguinte à competência" />
        <Campo rotulo="Dia de início (prazo do cliente)" type="number" min={1} max={31} value={f.diaInicio} onChange={num('diaInicio')} />
        <Campo rotulo="Dia do prazo interno" type="number" min={1} max={31} value={f.diaPrazoInterno} onChange={num('diaPrazoInterno')} />
        <Campo rotulo="Dia do vencimento fiscal" type="number" min={1} max={31} value={f.diaVencimento} onChange={num('diaVencimento')} />
        <CampoSelect rotulo="Vencimento em fim de semana" value={f.ajusteDiaUtil} onChange={(e) => setF({ ...f, ajusteDiaUtil: e.target.value })}>
          {AJUSTES_DIA_UTIL.map((a) => (
            <option key={a} value={a}>
              {ROTULO_AJUSTE_DIA_UTIL[a]}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Ordem de exibição" type="number" value={f.ordem} onChange={num('ordem')} />
        <Checkbox rotulo="Rotina ativa" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} className="self-end pb-2" />
        <p className="text-xs text-texto-secundario sm:col-span-2">Feriados não são considerados no ajuste automático — ajuste as datas da competência quando necessário.</p>
      </div>
    </Modal>
  );
}

function AtribuicaoLote() {
  const tipos = useTiposRotina();
  const equipe = useEquipe();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ tipoRotinaId: '', regime: 'SIMPLES_NACIONAL' as Regime | '', responsavelId: '', usarResponsavelDaEmpresa: true });
  const [modo, setModo] = useState<'regime' | 'selecao'>('regime');
  const [busca, setBusca] = useState('');
  const [selecionadas, setSelecionadas] = useState<Map<string, string>>(new Map());
  const empresas = useQuery({
    queryKey: ['interno', 'empresas', 'lote', busca],
    queryFn: () => api.get<{ itens: { id: string; numero: string | null; razaoSocial: string; cnpj: string; regime: Regime }[] }>(`/interno/empresas${qs({ busca, ativa: 'true', porPagina: 50 })}`),
    enabled: modo === 'selecao',
  });
  const m = useMutation({
    mutationFn: () =>
      api.post<{ criadas: number; jaTinham: number; total: number }>('/interno/rotinas-empresa/lote', {
        tipoRotinaId: f.tipoRotinaId,
        regime: modo === 'regime' ? f.regime || null : null,
        empresaIds: modo === 'selecao' ? [...selecionadas.keys()] : null,
        responsavelId: f.responsavelId || null,
        usarResponsavelDaEmpresa: f.usarResponsavelDaEmpresa,
      }),
    onSuccess: (r) => {
      toast('sucesso', `Rotina atribuída a ${r.criadas} empresa(s). ${r.jaTinham} já tinham a rotina.`);
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
  });
  return (
    <Cartao titulo="Atribuir uma rotina a várias empresas">
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        {m.error && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
        {m.data && <Alerta tipo="sucesso" className="sm:col-span-2">{m.data.criadas} empresa(s) receberam a rotina; {m.data.jaTinham} já tinham.</Alerta>}
        <CampoSelect rotulo="Rotina" value={f.tipoRotinaId} onChange={(e) => setF({ ...f, tipoRotinaId: e.target.value })}>
          <option value="">Selecione...</option>
          {(tipos.data ?? []).filter((t) => t.ativo).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect rotulo="Aplicar a" value={modo} onChange={(e) => setModo(e.target.value as 'regime' | 'selecao')}>
          <option value="regime">Todas as empresas de um regime</option>
          <option value="selecao">Empresas selecionadas</option>
        </CampoSelect>
        {modo === 'regime' ? (
          <CampoSelect rotulo="Regime" value={f.regime} onChange={(e) => setF({ ...f, regime: e.target.value as Regime })} className="sm:col-span-2">
            {REGIMES.map((r) => (
              <option key={r} value={r}>
                {ROTULO_REGIME[r]}
              </option>
            ))}
          </CampoSelect>
        ) : (
          <div className="sm:col-span-2">
            <input className="campo-input mb-2" placeholder="Buscar empresa por número, nome ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar empresa" />
            <ul className="max-h-64 divide-y divide-borda overflow-y-auto rounded-lg border border-borda">
              {(empresas.data?.itens ?? []).map((e) => (
                <li key={e.id} className="px-3 py-1.5">
                  <Checkbox
                    rotulo={
                      <>
                        {nomeComNumero(e)} <span className="font-mono text-xs text-texto-secundario">{formatarCnpj(e.cnpj)}</span> <span className="text-xs text-texto-terciario">· {ROTULO_REGIME[e.regime]}</span>
                      </>
                    }
                    checked={selecionadas.has(e.id)}
                    onChange={() =>
                      setSelecionadas((s) => {
                        const n = new Map(s);
                        if (n.has(e.id)) n.delete(e.id);
                        else n.set(e.id, e.razaoSocial);
                        return n;
                      })
                    }
                  />
                </li>
              ))}
              {empresas.data?.itens.length === 0 && <li className="px-3 py-3 text-center text-sm text-texto-secundario">Nenhuma empresa encontrada.</li>}
            </ul>
            <p className="mt-1 text-xs text-texto-secundario">
              {selecionadas.size} selecionada(s){selecionadas.size > 0 && `: ${[...selecionadas.values()].slice(0, 4).join(', ')}${selecionadas.size > 4 ? '…' : ''}`}
            </p>
          </div>
        )}
        <CampoSelect rotulo="Responsável pela rotina" value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })}>
          <option value="">— Definir pelo responsável da empresa —</option>
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </CampoSelect>
        <Checkbox rotulo="Usar o responsável fiscal de cada empresa" checked={f.usarResponsavelDaEmpresa} onChange={(e) => setF({ ...f, usarResponsavelDaEmpresa: e.target.checked })} className="self-end pb-2" />
        <div className="sm:col-span-2">
          <Botao carregando={m.isPending} disabled={!f.tipoRotinaId || (modo === 'regime' ? !f.regime : selecionadas.size === 0)} onClick={() => m.mutate()}>
            Atribuir
          </Botao>
          <p className="mt-2 text-xs text-texto-secundario">Somente empresas ativas. Empresas que já têm a rotina ativa são ignoradas. Os documentos padrão da rotina são copiados para cada empresa.</p>
        </div>
      </div>
    </Cartao>
  );
}
