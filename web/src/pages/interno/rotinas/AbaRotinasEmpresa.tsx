import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Pencil, Plus } from 'lucide-react';
import { CODIGO_PARCELAMENTO, foraDaTributacao, MODALIDADES_PARCELAMENTO, opcoesPelasRotinas, regimeNormal, ROTULO_MODALIDADE, rotinasDaTributacao, textoVigencia, type OpcoesDaTributacao } from '@shared/documentosApuracao';
import { ROTULO_REGIME, type Regime } from '@shared/dominio';
import { api, mensagemErro } from '../../../lib/api';
import { useAuth } from '../../../auth/AuthContext';
import type { TipoRotina } from '../../../lib/tiposRotinas';
import { Alerta, Badge, Botao, Campo, CampoSelect, Cartao, Carregando, Checkbox, EstadoVazio, Modal, TabelaResponsiva, useToast } from '../../../components/ui';
import { EscolhaDaTributacao, useNomesDasRotinas } from '../../../components/rotinasDaTributacao';
import { OpcoesEquipe } from '../../../components/opcoesEquipe';
import { useEquipe } from '../Empresas';
import { useTiposRotina } from './ConfigRotinas';
import { DocumentosExigidos } from '../documentos/DocumentosExigidos';

export interface RotinaEmpresa {
  id: string;
  tipoRotinaId: string;
  descricao: string | null;
  /** D411 — só no parcelamento */
  modalidade: string | null;
  responsavelId: string | null;
  diaInicio: number | null;
  diaPrazoInterno: number | null;
  diaVencimento: number | null;
  ativa: boolean;
  tipoRotina: TipoRotina;
  responsavel: { id: string; nome: string } | null;
}

const nomeCompleto = (r: RotinaEmpresa) => (r.descricao ? `${r.tipoRotina.nome} — ${r.descricao}` : r.tipoRotina.nome);

export function AbaRotinasEmpresa({ empresaId, regime }: { empresaId: string; regime: Regime }) {
  const { tem } = useAuth();
  const [editando, setEditando] = useState<RotinaEmpresa | 'nova' | null>(null);
  const [docs, setDocs] = useState<RotinaEmpresa | null>(null);
  const [tributacao, setTributacao] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['interno', 'empresa', empresaId, 'rotinas'], queryFn: () => api.get<RotinaEmpresa[]>(`/interno/empresas/${empresaId}/rotinas`) });
  // D353 e D602 — o Administrador e o Supervisor criam, removem ou alteram as rotinas da empresa; o Gestor e o Fiscal só consultam
  const pode = tem('empresa.configurarRotinas');

  if (isLoading) return <Carregando />;
  return (
    <>
      {pode && data && <AvisoDaTributacao regime={regime} rotinas={data} aoResolver={() => setTributacao(true)} />}
      <Cartao
        titulo="Rotinas aplicáveis a esta empresa"
        semPadding
        acoes={
          pode && (
            <span className="flex flex-wrap gap-2">
              <Botao tamanho="sm" variante="secundario" icone={<ListChecks className="h-4 w-4" />} onClick={() => setTributacao(true)}>
                Rotinas da tributação
              </Botao>
              <Botao tamanho="sm" icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('nova')}>
                Adicionar rotina
              </Botao>
            </span>
          )
        }
      >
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
                      {textoVigencia(r.tipoRotina.codigo) && <span className="block text-xs font-normal text-texto-secundario">Competências {textoVigencia(r.tipoRotina.codigo)}</span>}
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
      {tributacao && data && <ModalTributacao empresaId={empresaId} regime={regime} rotinas={data} aoFechar={() => setTributacao(false)} />}
      {docs && <DocumentosExigidos rotina={docs} podeEditar={pode} aoFechar={() => setDocs(null)} />}
    </>
  );
}

/** O que a tributação pede e a empresa não tem, e o que ficou de outra tributação. */
function conferirTributacao(regime: Regime, rotinas: RotinaEmpresa[], escolha: OpcoesDaTributacao = {}) {
  const ativas = rotinas.filter((r) => r.ativa);
  const jaTem = opcoesPelasRotinas(
    regime,
    ativas.map((r) => ({ codigo: r.tipoRotina.codigo, modalidade: r.modalidade })),
  );
  const faltam = rotinasDaTributacao(regime, jaTem).filter((p) => p.codigo !== CODIGO_PARCELAMENTO && !ativas.some((r) => r.tipoRotina.codigo === p.codigo));
  return { jaTem, faltam: faltam.map((p) => p.codigo), deOutra: ativas.filter((r) => foraDaTributacao(r.tipoRotina.codigo, regime, { cbsIbsForaDoDas: jaTem.cbsIbsForaDoDas || escolha.cbsIbsForaDoDas })) };
}

/** D409 — a empresa mudou de tributação, veio da planilha ou foi cadastrada antes da regra. */
function AvisoDaTributacao({ regime, rotinas, aoResolver }: { regime: Regime; rotinas: RotinaEmpresa[]; aoResolver: () => void }) {
  const nome = useNomesDasRotinas();
  const { faltam, deOutra } = conferirTributacao(regime, rotinas);
  if (faltam.length === 0 && deOutra.length === 0) return null;
  return (
    <div className="mb-4" data-testid="aviso-tributacao">
      <Alerta tipo="aviso" titulo={`Confira as rotinas do ${ROTULO_REGIME[regime]}`}>
        {faltam.length > 0 && <p>Faltam: {faltam.map(nome).join(', ')}.</p>}
        {deOutra.length > 0 && <p>De outra tributação: {deOutra.map(nomeCompleto).join(', ')}.</p>}
        <button type="button" className="mt-1 inline-flex min-h-11 items-center link" onClick={aoResolver}>
          Conferir agora
        </button>
      </Alerta>
    </div>
  );
}

function ModalTributacao({ empresaId, regime, rotinas, aoFechar }: { empresaId: string; regime: Regime; rotinas: RotinaEmpresa[]; aoFechar: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [escolha, setEscolha] = useState<OpcoesDaTributacao>({});
  const { jaTem, faltam, deOutra } = conferirTributacao(regime, rotinas, escolha);
  // Veio do regime normal: no Simples, o ICMS e o ISS costumam estar dentro do DAS (Lei Complementar 123/2006, art. 13)
  const conferirNaLista = !regimeNormal(regime) && deOutra.length > 0 ? [jaTem.icms && 'ICMS', jaTem.iss && 'ISS'].filter(Boolean) : [];
  const [desativarOutras, setDesativarOutras] = useState(deOutra.length > 0);
  // O que já existe continua valendo: vai junto para o servidor não criar a versão trimestral ao lado da mensal
  const opcoes: OpcoesDaTributacao = {
    icms: jaTem.icms || escolha.icms,
    iss: jaTem.iss || escolha.iss,
    estimativaMensal: jaTem.estimativaMensal || escolha.estimativaMensal,
    cbsIbsForaDoDas: jaTem.cbsIbsForaDoDas || escolha.cbsIbsForaDoDas,
    parcelamentos: escolha.parcelamentos ?? [],
  };
  const m = useMutation({
    mutationFn: () => api.post<{ criadas: string[]; reativadas: string[]; desativadas: string[] }>(`/interno/empresas/${empresaId}/rotinas/tributacao`, { ...opcoes, desativarOutras: desativarOutras && deOutra.length > 0 }),
    onSuccess: (r) => {
      const partes = [
        r.criadas.length && `Criadas: ${r.criadas.join(', ')}.`,
        r.reativadas.length && `Reativadas: ${r.reativadas.join(', ')}.`,
        r.desativadas.length && `Desativadas: ${r.desativadas.join(', ')}.`,
      ].filter(Boolean);
      toast('sucesso', partes.length ? partes.join(' ') : 'A empresa já tem todas essas rotinas.');
      void qc.invalidateQueries({ queryKey: ['interno', 'empresa', empresaId] });
      aoFechar();
    },
  });
  // Trocou o trimestral pelo mensal (ou marcou algo novo): há o que confirmar mesmo sem nada faltando
  const temMudanca = faltam.length > 0 || (desativarOutras && deOutra.length > 0) || Object.values(escolha).some((v) => (Array.isArray(v) ? v.length > 0 : v));
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Rotinas do ${ROTULO_REGIME[regime]}`}
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={!temMudanca} onClick={() => m.mutate()}>
            Confirmar rotinas
          </Botao>
        </>
      }
    >
      <div className="space-y-4">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <EscolhaDaTributacao regime={regime} valor={escolha} jaTem={jaTem} aoMudar={setEscolha} />
        {deOutra.length > 0 && (
          <Checkbox
            rotulo={`Desativar as de outra tributação: ${deOutra.map(nomeCompleto).join(', ')}. O histórico fica guardado.`}
            checked={desativarOutras}
            onChange={(e) => setDesativarOutras(e.target.checked)}
            className="min-h-11 items-center!"
          />
        )}
        {conferirNaLista.length > 0 && (
          <Alerta tipo="info">
            {conferirNaLista.join(' e ')} continua{conferirNaLista.length > 1 ? 'm' : ''} na lista. No Simples, costuma{conferirNaLista.length > 1 ? 'm' : ''} vir dentro do DAS: se for o caso, desative pelo botão Editar.
          </Alerta>
        )}
        <p className="text-xs text-texto-secundario">Só é criado o que a empresa ainda não tem. Vale para as próximas competências abertas.</p>
      </div>
    </Modal>
  );
}

function FormRotinaEmpresa({ empresaId, rotina, aoFechar }: { empresaId: string; rotina?: RotinaEmpresa; aoFechar: () => void }) {
  const tipos = useTiposRotina();
  const equipe = useEquipe();
  const qc = useQueryClient();
  const [f, setF] = useState({
    tipoRotinaId: rotina?.tipoRotinaId ?? '',
    descricao: rotina?.descricao ?? '',
    modalidade: rotina?.modalidade ?? '',
    responsavelId: rotina?.responsavelId ?? '',
    diaInicio: rotina?.diaInicio?.toString() ?? '',
    diaPrazoInterno: rotina?.diaPrazoInterno?.toString() ?? '',
    diaVencimento: rotina?.diaVencimento?.toString() ?? '',
    ativa: rotina?.ativa ?? true,
  });
  const n = (v: string) => (v ? Number(v) : null);
  const tipo = tipos.data?.find((t) => t.id === f.tipoRotinaId);
  const ehParcelamento = (tipo ?? rotina?.tipoRotina)?.codigo === CODIGO_PARCELAMENTO;
  const m = useMutation({
    mutationFn: () => {
      const corpo = {
        descricao: f.descricao || null,
        ...(ehParcelamento ? { modalidade: f.modalidade || null } : {}),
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
        {ehParcelamento && (
          <CampoSelect rotulo="Modalidade" value={f.modalidade} onChange={(e) => setF({ ...f, modalidade: e.target.value })} ajuda="O cliente recebe a guia da parcela, o extrato e o termo.">
            <option value="">Outra</option>
            {MODALIDADES_PARCELAMENTO.map((x) => (
              <option key={x} value={x}>
                {ROTULO_MODALIDADE[x]}
              </option>
            ))}
          </CampoSelect>
        )}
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
