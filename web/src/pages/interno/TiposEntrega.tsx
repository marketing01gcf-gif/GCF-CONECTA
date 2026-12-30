import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { REGIMES } from '@shared/dominio';
import { ROTULO_TRIBUTACAO_ENTREGA, TRIBUTACOES_ENTREGA_ATENDIDAS, ehTipoGeral, rotuloVigencia, tipoDeTributacaoAtendida, tributacaoEntregaAtendida, type TipoDocumentoEntrega, type TributacaoEntrega } from '@shared/tiposEntrega';
import { api, mensagemErro } from '../../lib/api';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, Checkbox, EstadoErro, EstadoVazio, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import { useTiposEntrega } from '../../components/tiposEntrega';

const rotuloTributacoes = (t: TipoDocumentoEntrega) =>
  ehTipoGeral(t)
    ? ['Todas as tributações', ...t.tributacoes.filter((x) => !(REGIMES as readonly string[]).includes(x)).map((x) => ROTULO_TRIBUTACAO_ENTREGA[x])].join(' · ')
    : t.tributacoes.filter(tributacaoEntregaAtendida).map((x) => ROTULO_TRIBUTACAO_ENTREGA[x]).join(' · ');

/**
 * Tipos de entrega (D506): o que a equipe envia ao cliente, por tributação. Só o Administrador (D533).
 * D560 — o GCF não atende MEI: a tela não mostra a tributação nem o tipo que é só dela ("DAS-MEI"). Nada é apagado.
 */
export function TiposEntrega() {
  const { data, isLoading, error, refetch } = useTiposEntrega();
  const [tributacao, setTributacao] = useState<TributacaoEntrega | ''>('');
  const [editando, setEditando] = useState<TipoDocumentoEntrega | 'novo' | null>(null);
  const visiveis = (data ?? []).filter((t) => tipoDeTributacaoAtendida(t) && (!tributacao || t.tributacoes.includes(tributacao)));
  return (
    <>
      <CabecalhoPagina
        titulo="Tipos de entrega"
        subtitulo="O que a equipe envia ao cliente, por tributação. Inative o que não usa: as entregas já feitas continuam com o nome delas."
        acoes={
          <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setEditando('novo')} data-testid="novo-tipo-entrega">
            Novo tipo
          </Botao>
        }
      />
      <div className="max-w-3xl space-y-3">
        <CampoSelect rotulo="Tributação" className="sm:max-w-xs" value={tributacao} onChange={(e) => setTributacao(e.target.value as TributacaoEntrega | '')}>
          <option value="">Todas</option>
          {TRIBUTACOES_ENTREGA_ATENDIDAS.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TRIBUTACAO_ENTREGA[t]}
            </option>
          ))}
        </CampoSelect>
        <Cartao semPadding>
          {isLoading ? (
            <Carregando />
          ) : error ? (
            <EstadoErro erro={error} tentarNovamente={refetch} />
          ) : visiveis.length === 0 ? (
            <EstadoVazio titulo="Nenhum tipo cadastrado" descricao="Cadastre o que a equipe envia para esta tributação." />
          ) : (
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Aparece para</th>
                    <th>
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {visiveis.map((t) => (
                    <tr key={t.id} data-testid="tipo-entrega">
                      <td className="align-middle">
                        <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-texto">
                          {t.nome}
                          {/* Quase todos são guias: a etiqueta marca só a exceção */}
                          {t.natureza !== 'GUIA' && <Badge cor="contorno">Sem pagamento</Badge>}
                          {rotuloVigencia(t) && <Badge cor="contorno">Vale {rotuloVigencia(t)}</Badge>}
                          {!t.ativo && <Badge>Inativo</Badge>}
                        </span>
                      </td>
                      <td className="align-middle text-sm text-texto-secundario">{rotuloTributacoes(t)}</td>
                      <td className="text-right align-middle">
                        <Botao tamanho="sm" variante="fantasma" icone={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditando(t)} aria-label={`Editar ${t.nome}`}>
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
      </div>
      {editando && <FormTipoEntrega tipo={editando === 'novo' ? null : editando} tributacaoInicial={tributacao} aoFechar={() => setEditando(null)} />}
    </>
  );
}

function FormTipoEntrega({ tipo, tributacaoInicial, aoFechar }: { tipo: TipoDocumentoEntrega | null; tributacaoInicial: TributacaoEntrega | ''; aoFechar: () => void }) {
  const [nome, setNome] = useState(tipo?.nome ?? '');
  const [guia, setGuia] = useState(tipo ? tipo.natureza === 'GUIA' : true);
  // D560 — a lista guarda também o que a tela não mostra (o MEI de "Guia" e de "Outro documento"): salvar não tira o que já estava gravado
  const [tributacoes, setTributacoes] = useState<TributacaoEntrega[]>(tipo?.tributacoes ?? (tributacaoInicial ? [tributacaoInicial] : []));
  const [ativo, setAtivo] = useState(tipo?.ativo ?? true);
  const [de, setDe] = useState(tipo?.competenciaDe ?? '');
  const [ate, setAte] = useState(tipo?.competenciaAte ?? '');
  const qc = useQueryClient();
  const toast = useToast();
  // Recibo, relatório etc. seguem com a natureza que tinham; um tipo novo que não é guia entra como "Outro"
  const natureza = guia ? 'GUIA' : tipo && tipo.natureza !== 'GUIA' ? tipo.natureza : 'OUTRO';
  const m = useMutation({
    mutationFn: () => {
      const corpo = { nome: nome.trim(), natureza, tributacoes, ativo, competenciaDe: de || null, competenciaAte: ate || null };
      return tipo ? api.patch(`/interno/tipos-entrega/${tipo.id}`, corpo) : api.post('/interno/tipos-entrega', corpo);
    },
    onSuccess: () => {
      toast('sucesso', 'Tipo de entrega salvo.');
      qc.invalidateQueries({ queryKey: ['interno', 'tipos-entrega'] });
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={tipo ? 'Editar tipo de entrega' : 'Novo tipo de entrega'}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={nome.trim().length < 2 || !tributacoes.some(tributacaoEntregaAtendida)} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="space-y-4">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} obrigatorio ajuda="É o nome que o cliente lê na guia." />
        <Checkbox rotulo="É uma guia de pagamento (tem vencimento e comprovante)" checked={guia} onChange={(e) => setGuia(e.target.checked)} />
        <fieldset>
          <legend className="rotulo">Aparece ao publicar para</legend>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {TRIBUTACOES_ENTREGA_ATENDIDAS.map((t) => (
              <Checkbox
                key={t}
                className="py-1.5"
                rotulo={ROTULO_TRIBUTACAO_ENTREGA[t]}
                checked={tributacoes.includes(t)}
                onChange={(e) => setTributacoes((a) => (e.target.checked ? [...a, t] : a.filter((x) => x !== t)))}
              />
            ))}
          </div>
        </fieldset>
        <div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Primeira competência (opcional)" type="month" value={de} onChange={(e) => setDe(e.target.value)} />
            <Campo rotulo="Última competência (opcional)" type="month" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <p className="mt-1 text-xs text-texto-secundario">Preencha só quando o tipo começa ou acaba numa competência. Vale o mês de apuração da rotina, não o vencimento da guia.</p>
        </div>
        <Checkbox rotulo="Ativo (aparece ao publicar uma entrega)" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
        {tipo && <p className="text-xs text-texto-secundario">As mudanças valem para as próximas entregas. As já feitas não mudam.</p>}
      </div>
    </Modal>
  );
}
