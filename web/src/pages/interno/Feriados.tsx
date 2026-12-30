import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarX2, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ABRANGENCIAS_FERIADO, ROTULO_ABRANGENCIA_FERIADO, UFS, type AbrangenciaFeriado } from '@shared/dominio';
import { api, mensagemErro, qs } from '../../lib/api';
import { formatarData } from '../../lib/formato';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Carregando, Cartao, EstadoErro, EstadoVazio, Modal, TabelaResponsiva, useToast } from '../../components/ui';

interface Feriado {
  id: string;
  data: string;
  nome: string;
  abrangencia: AbrangenciaFeriado;
  uf: string | null;
  municipio: string | null;
}

const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const COR_ABRANGENCIA = { NACIONAL: 'marca', ESTADUAL: 'azul', MUNICIPAL: 'indigo' } as const;

/** Configurações → Feriados (calendário preventivo). Os feriados geram alerta de conferência; não ajustam datas. */
export function Feriados() {
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const [novo, setNovo] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'feriados', ano], queryFn: () => api.get<Feriado[]>(`/interno/feriados${qs({ ano })}`) });
  const remover = useMutation({
    mutationFn: (id: string) => api.delete(`/interno/feriados/${id}`),
    onSuccess: () => {
      toast('sucesso', 'Feriado excluído. As datas recomendadas foram recalculadas.');
      qc.invalidateQueries({ queryKey: ['interno', 'feriados'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Feriados"
        subtitulo="Usados no calendário preventivo: dias úteis da data recomendada e alerta de conferência quando um vencimento cai em feriado."
        voltar={
          <Link to="/interno/configuracoes" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Configurações
          </Link>
        }
        acoes={
          <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNovo(true)}>
            Cadastrar feriado
          </Botao>
        }
      />
      <Alerta tipo="info" className="mb-4">
        O portal <strong>não ajusta</strong> vencimentos por feriado: quando um vencimento cai em fim de semana ou em feriado aplicável à empresa (nacional, da UF ou do município),
        a equipe vê um alerta para verificar a regra de antecipação/prorrogação aplicável. Os feriados nacionais (inclusive os móveis) são criados automaticamente;
        cadastre aqui os estaduais e municipais. Em dia de feriado cadastrado aqui, de qualquer abrangência, os <strong>alertas de prazos não são enviados</strong>: a rodada
        anterior já adianta os avisos, e a do dia útil seguinte envia o que faltar.
      </Alerta>
      <Cartao
        semPadding
        titulo={`Feriados de ${ano}`}
        acoes={
          <CampoSelect rotulo="Ano" value={ano} onChange={(e) => setAno(Number(e.target.value))} className="w-28">
            {[anoAtual - 1, anoAtual, anoAtual + 1, anoAtual + 2].map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </CampoSelect>
        }
      >
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.length === 0 ? (
          <EstadoVazio icone={<CalendarX2 className="h-8 w-8" />} titulo="Nenhum feriado cadastrado neste ano." />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Feriado</th>
                  <th>Abrangência</th>
                  <th>Local</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data!.map((f) => (
                  <tr key={f.id} data-testid="feriado">
                    <td className="whitespace-nowrap">
                      {formatarData(f.data)} <span className="text-xs text-texto-terciario">({DIAS_SEMANA[new Date(f.data).getUTCDay()]})</span>
                    </td>
                    <td className="font-medium text-texto">{f.nome}</td>
                    <td>
                      <Badge cor={COR_ABRANGENCIA[f.abrangencia]}>{ROTULO_ABRANGENCIA_FERIADO[f.abrangencia]}</Badge>
                    </td>
                    <td className="text-texto-secundario">{f.abrangencia === 'NACIONAL' ? 'Todo o país' : f.abrangencia === 'ESTADUAL' ? f.uf : `${f.municipio}/${f.uf}`}</td>
                    <td className="text-right">
                      <Botao
                        tamanho="sm"
                        variante="fantasma"
                        title={`Excluir ${f.nome}`}
                        icone={<Trash2 className="h-3.5 w-3.5" />}
                        carregando={remover.isPending && remover.variables === f.id}
                        onClick={() => {
                          if (window.confirm(`Excluir o feriado "${f.nome}" (${formatarData(f.data)})?`)) remover.mutate(f.id);
                        }}
                      >
                        Excluir
                      </Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </Cartao>
      <ModalFeriado aberto={novo} aoFechar={() => setNovo(false)} />
    </>
  );
}

function ModalFeriado({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ data: '', nome: '', abrangencia: 'MUNICIPAL' as AbrangenciaFeriado, uf: '', municipio: '' });
  const criar = useMutation({
    mutationFn: () =>
      api.post('/interno/feriados', {
        data: form.data,
        nome: form.nome,
        abrangencia: form.abrangencia,
        uf: form.abrangencia === 'NACIONAL' ? null : form.uf || null,
        municipio: form.abrangencia === 'MUNICIPAL' ? form.municipio : null,
      }),
    onSuccess: () => {
      toast('sucesso', 'Feriado cadastrado. As datas recomendadas foram recalculadas.');
      qc.invalidateQueries({ queryKey: ['interno', 'feriados'] });
      setForm({ data: '', nome: '', abrangencia: 'MUNICIPAL', uf: '', municipio: '' });
      aoFechar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    criar.mutate();
  };
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Cadastrar feriado"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-feriado" carregando={criar.isPending}>
            Cadastrar
          </Botao>
        </>
      }
    >
      <form id="form-feriado" onSubmit={enviar} className="space-y-3">
        <Campo rotulo="Data" type="date" obrigatorio required value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
        <Campo rotulo="Nome do feriado" obrigatorio required maxLength={120} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
        <CampoSelect rotulo="Abrangência" value={form.abrangencia} onChange={(e) => setForm({ ...form, abrangencia: e.target.value as AbrangenciaFeriado })}>
          {ABRANGENCIAS_FERIADO.map((a) => (
            <option key={a} value={a}>
              {ROTULO_ABRANGENCIA_FERIADO[a]}
            </option>
          ))}
        </CampoSelect>
        {form.abrangencia !== 'NACIONAL' && (
          <CampoSelect rotulo="UF" obrigatorio required value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value })}>
            <option value="">Selecione</option>
            {UFS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </CampoSelect>
        )}
        {form.abrangencia === 'MUNICIPAL' && (
          <Campo
            rotulo="Município"
            obrigatorio
            required
            maxLength={120}
            ajuda="Como no cadastro da empresa (acentos e maiúsculas não importam)."
            value={form.municipio}
            onChange={(e) => setForm({ ...form, municipio: e.target.value })}
          />
        )}
      </form>
    </Modal>
  );
}
