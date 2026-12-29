import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, CircleAlert, CircleX, ListChecks, Paperclip, Undo2 } from 'lucide-react';
import type { ArquivoConferido } from '@shared/apuracao';
import { locaisDoMes, ROTULO_LOCAL_APURACAO, pedeLocal, type ChecklistDaEmpresa, type ConferenciaDoPasso, type LinhaDoTempoDaEmpresa, type LocalApuracao } from '@shared/checklistEmpresa';
import { MOTIVOS } from '@shared/motivos';
import { useAuth } from '../auth/AuthContext';
import { api, mensagemErro, qs } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { CampoMotivo } from './motivo';
import { Alerta, Badge, Botao, cx, Modal, useToast } from './ui';

/**
 * D510 e D544 — a linha do tempo de cada empresa no mês, na janela dela (D519). Os passos vêm da tributação (D514) e são marcados por
 * quem trabalha na carteira; o último é do sistema. O cliente não vê nada disto.
 */

/** "2026-11" → "11/2026" */
export const rotuloMes = (chave: string) => chave.split('-').reverse().join('/');
/** "11/2026" → "2026-11" */
export const mesDoRotulo = (rotulo: string) => rotulo.split('/').reverse().join('-');

/** Na linha da empresa, junto das outras etiquetas da situação. */
export function SeloChecklist({ empresa: e }: { empresa: ChecklistDaEmpresa }) {
  return (
    <Badge cor={e.finalizada ? 'verde' : 'contorno'} titulo="Checklist da apuração">
      {e.finalizada ? <CheckCircle2 aria-hidden /> : <ListChecks aria-hidden />}
      <span data-testid="checklist-progresso">
        {e.finalizada ? 'Finalizada · ' : 'Checklist '}
        {e.feitas} de {e.total}
      </span>
    </Badge>
  );
}

export function useLinhaDoTempo(empresaId: string, competencia: string, ligada = true) {
  return useQuery({
    queryKey: ['interno', 'checklist-empresas', 'empresa', empresaId, competencia],
    queryFn: () => api.get<LinhaDoTempoDaEmpresa>(`/interno/checklist-empresas/${empresaId}${qs({ competencia })}`),
    enabled: ligada,
  });
}

/** O que vem da lista de Minhas atividades aparece na hora; os botões esperam a consulta da empresa, que traz o resto. */
type Empresa = ChecklistDaEmpresa & Partial<Pick<LinhaDoTempoDaEmpresa, 'arquivos' | 'esperaCliente'>>;

/** D519 — um botão em cada passo. Os passos podem ser feitos em qualquer ordem; desfazer, só o último (D544). */
export function ChecklistDaEmpresaAberta({ empresa, competencia, irParaDocumentos }: { empresa: Empresa; competencia: string; irParaDocumentos?: () => void }) {
  const proximo = empresa.etapas.find((p) => p.situacao === 'A_FAZER')?.etapa;
  const ultimoFeito = empresa.etapas.filter((p) => p.situacao === 'FEITA').at(-1)?.etapa;
  return (
    <section aria-label={`Linha do tempo da apuração de ${empresa.razaoSocial}`} data-testid="checklist-empresa" data-finalizada={empresa.finalizada}>
      <p className="mb-2 text-sm text-texto-secundario" data-testid="progresso-da-janela">
        {empresa.feitas} de {empresa.total} passos feitos
      </p>
      <ol>
        {empresa.etapas.map((p, i) => (
          <Passo key={p.etapa} numero={i + 1} empresa={empresa} passo={p} competencia={competencia} proximo={p.etapa === proximo} ultimoFeito={p.etapa === ultimoFeito} />
        ))}
        <PassoFinalizado empresa={empresa} irParaDocumentos={irParaDocumentos} />
      </ol>
    </section>
  );
}

/** O ponto do passo no trilho e a linha até o próximo. */
function Ponto({ numero, feito, proximo, ultimo }: { numero: number; feito: boolean; proximo?: boolean; ultimo?: boolean }) {
  return (
    <span className="relative flex w-7 shrink-0 justify-center" aria-hidden>
      <span
        className={cx(
          'mt-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          feito ? 'bg-sucesso-solido text-white' : proximo ? 'bg-destaque text-sobre-destaque' : 'border border-borda-forte text-texto-secundario',
        )}
      >
        {feito ? <Check className="h-4 w-4" /> : numero}
      </span>
      {!ultimo && <span className={cx('absolute top-9 -bottom-2 w-px', feito ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />}
    </span>
  );
}

const ITEM = 'flex min-h-11 gap-3 rounded-lg px-2';

type Marca = { apuradoEm?: LocalApuracao; justificativa?: string };

function Passo({ numero, empresa, passo, competencia, proximo, ultimoFeito }: { numero: number; empresa: Empresa; passo: ChecklistDaEmpresa['etapas'][number]; competencia: string; proximo: boolean; ultimoFeito: boolean }) {
  const toast = useToast();
  const cache = useQueryClient();
  const { tem } = useAuth();
  const podeMarcar = tem('apuracao.marcar');
  // O que a pessoa acabou de marcar, até a lista nova chegar: o passo muda no próprio clique, sem piscar
  const [pedido, setPedido] = useState<Marca | null>(null);
  // A janela que pede o texto: por que marcar assim mesmo, ou por que desfazer
  const [porque, setPorque] = useState<{ tipo: 'cliente' | 'arquivos'; marca: Marca } | { tipo: 'desfazer' } | null>(null);
  // D513 — o lugar escolhido antes do "Feito"; sem ele, o botão leva à lista em vez de marcar
  const [escolhido, setEscolhido] = useState<LocalApuracao | ''>('');
  const [pedirLocal, setPedirLocal] = useState(false);
  const lista = useRef<HTMLSelectElement>(null);
  const url = `/interno/checklist-empresas/${empresa.id}/${passo.etapa}`;
  // O passo também marca a etapa nas rotinas (D512) e pode iniciar a apuração: o resto da tela muda junto
  const atualizar = () => Promise.all(['checklist-empresas', 'painel', 'minha-carteira', 'rotina'].map((chave) => cache.invalidateQueries({ queryKey: ['interno', chave] })));
  const m = useMutation({
    mutationFn: (p: Marca) => api.put(url, { competencia, ...p }),
    onError: (erro) => toast('erro', mensagemErro(erro)),
    onSettled: async () => {
      await atualizar();
      setPedido(null);
    },
  });
  const desfazer = useMutation({
    mutationFn: (motivo: string) => api.post(`${url}/desfazer`, { competencia, motivo }),
    onSuccess: async () => {
      setPorque(null);
      toast('sucesso', `Passo desfeito: ${passo.rotulo}.`);
      await atualizar();
    },
    onError: atualizar,
  });
  const naoSeAplica = passo.situacao === 'NAO_SE_APLICA';
  const feito = pedido !== null || passo.situacao === 'FEITA';
  const arquivos = passo.etapa === 'ENVIAR_ARQUIVOS' && !naoSeAplica ? empresa.arquivos : undefined;
  const faltaConferir = passo.etapa === 'ENVIAR_ARQUIVOS' && !arquivos?.ok;
  const comLocal = pedeLocal(passo.etapa) && !naoSeAplica;
  const local = pedido ? (pedido.apuradoEm ?? '') : (passo.apuradoEm ?? escolhido);
  const marcar = (p: Marca) => {
    setPedirLocal(false);
    setEscolhido('');
    setPedido(p);
    m.mutate(p);
  };
  const concluir = () => {
    if (comLocal && !local) {
      setPedirLocal(true);
      return lista.current?.focus();
    }
    const marca: Marca = local ? { apuradoEm: local } : {};
    // D540 — com documento do cliente pendente, só com justificativa
    if (empresa.esperaCliente) setPorque({ tipo: 'cliente', marca });
    else marcar(marca);
  };
  const idLocal = `apurado-em-${empresa.id}-${passo.etapa}`;
  return (
    <li className={cx(ITEM, proximo && !feito && 'bg-destaque-suave')} data-testid={`passo-${passo.etapa}`} data-situacao={passo.situacao} aria-current={proximo && !feito ? 'step' : undefined}>
      <Ponto numero={numero} feito={feito} proximo={proximo} />
      <div className="min-w-0 flex-1 py-2">
        <div className="flex min-h-7 items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            <p className={naoSeAplica ? 'text-texto-secundario' : 'font-medium text-texto'}>{passo.rotulo}</p>
            {passo.motivo && <p className="text-xs text-texto-secundario">{passo.motivo}</p>}
            {passo.situacao === 'FEITA' && feito && (
              <p className="text-xs text-texto-secundario">
                {passo.feitoEm ? formatarDataHora(passo.feitoEm) : 'Marcado dentro das rotinas'}
                {passo.feitoPor ? ` · ${passo.feitoPor}` : ''}
              </p>
            )}
          </div>
          {/* D544 — desfazer é do Supervisor e do Administrador, e só o último passo feito */}
          {feito && ultimoFeito && pedido === null && tem('apuracao.desfazer') && (
            <Botao variante="fantasma" tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" icone={<Undo2 className="h-4 w-4" />} onClick={() => setPorque({ tipo: 'desfazer' })} aria-label={`Desfazer: ${passo.rotulo}`} data-testid="desfazer-passo">
              Desfazer
            </Botao>
          )}
          {!naoSeAplica && !feito && podeMarcar && (
            <Botao variante={proximo ? 'primario' : 'secundario'} tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" icone={<Check className="h-4 w-4" />} disabled={!empresa.arquivos || faltaConferir} onClick={concluir} aria-label={`Feito: ${passo.rotulo}`} data-testid="feito-passo">
              Feito
            </Botao>
          )}
        </div>
        {passo.justificativa && feito && (
          <p className="text-xs break-words text-texto-secundario" data-testid="passo-justificado">
            Concluído com justificativa, sem a conferência do sistema: “{passo.justificativa}”
          </p>
        )}
        {arquivos && <VerificacaoDosArquivos conferencia={arquivos} feito={feito} justificada={!!passo.justificativa} />}
        {arquivos?.justificavel && !feito && podeMarcar &&
          (tem('apuracao.justificar') ? (
            <Botao variante="secundario" tamanho="sm" className="mt-2 min-h-11 sm:min-h-8" onClick={() => setPorque({ tipo: 'arquivos', marca: {} })} data-testid="concluir-com-justificativa">
              Concluir com justificativa
            </Botao>
          ) : (
            <p className="mt-1 text-xs text-texto-secundario">Se o arquivo estiver certo, o Supervisor ou o Administrador conclui com justificativa.</p>
          ))}
        {comLocal && !podeMarcar && local && <p className="text-xs text-texto-secundario">Apurado em: {ROTULO_LOCAL_APURACAO[local]}</p>}
        {comLocal && podeMarcar && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <label htmlFor={idLocal} className="text-sm text-texto">
              Apurado em:
            </label>
            <select
              id={idLocal}
              ref={lista}
              className="campo-input min-h-11 w-60 max-w-full"
              data-testid="apurado-em"
              value={local}
              disabled={pedido !== null || !empresa.arquivos}
              aria-describedby={pedirLocal ? `${idLocal}-aviso` : undefined}
              // Passo já feito: trocar o lugar grava na hora, e continua quem marcou e quando
              onChange={(ev) => {
                const novo = ev.target.value as LocalApuracao;
                setPedirLocal(false);
                if (feito) marcar({ apuradoEm: novo });
                else setEscolhido(novo);
              }}
            >
              <option value="" disabled>
                Escolha onde
              </option>
              {locaisDoMes(competencia).map((l) => (
                <option key={l} value={l}>
                  {ROTULO_LOCAL_APURACAO[l]}
                </option>
              ))}
            </select>
            {pedirLocal && (
              <p id={`${idLocal}-aviso`} role="alert" className="w-full text-xs text-atencao">
                Escolha onde foi apurado para marcar este passo.
              </p>
            )}
          </div>
        )}
      </div>
      {porque?.tipo === 'desfazer' ? (
        <JanelaDoTexto
          titulo="Desfazer o último passo"
          texto={`“${passo.rotulo}” volta a ficar por fazer. Quem desfez, quando e o motivo ficam na auditoria.`}
          rotulo="Motivo"
          opcoes={MOTIVOS.DESFAZER_PASSO}
          botao="Desfazer o passo"
          enviando={desfazer.isPending}
          erro={desfazer.error}
          aoEnviar={desfazer.mutate}
          aoFechar={() => {
            setPorque(null);
            desfazer.reset();
          }}
        />
      ) : (
        porque && (
          <JanelaDoTexto
            titulo={passo.rotulo}
            texto={
              porque.tipo === 'cliente'
                ? 'Ainda falta documento do cliente. Para marcar o passo assim mesmo, escolha o motivo.'
                : 'O sistema não conseguiu confirmar o CNPJ ou o mês nos arquivos. Abra e confira cada um antes de concluir.'
            }
            rotulo="Justificativa"
            opcoes={porque.tipo === 'cliente' ? MOTIVOS.FALTA_DO_CLIENTE : MOTIVOS.ARQUIVO_NAO_LIDO}
            botao="Marcar como feito"
            aoEnviar={(justificativa) => {
              setPorque(null);
              marcar({ ...porque.marca, justificativa });
            }}
            aoFechar={() => setPorque(null)}
          />
        )
      )}
    </li>
  );
}

function JanelaDoTexto({ titulo, texto, rotulo, opcoes, botao, enviando, erro, aoEnviar, aoFechar }: { titulo: string; texto: string; rotulo: string; opcoes: readonly string[]; botao: string; enviando?: boolean; erro?: unknown; aoEnviar: (texto: string) => void; aoFechar: () => void }) {
  const [valor, setValor] = useState('');
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={titulo}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao carregando={enviando} disabled={valor.trim().length < 5} onClick={() => aoEnviar(valor.trim())}>
            {botao}
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {!!erro && <Alerta tipo="erro">{mensagemErro(erro)}</Alerta>}
        <p className="text-sm text-texto-secundario">{texto}</p>
        <CampoMotivo rotulo={rotulo} opcoes={opcoes} valor={valor} aoMudar={setValor} ajuda="Fica na auditoria, e o cliente não vê." />
      </div>
    </Modal>
  );
}

const ICONE_ARQUIVO: Record<ArquivoConferido['situacao'], { Icone: typeof CheckCircle2; cor: string }> = {
  CONFERE: { Icone: CheckCircle2, cor: 'text-sucesso' },
  NAO_CONFERE: { Icone: CircleX, cor: 'text-perigo' },
  INCOMPLETO: { Icone: CircleAlert, cor: 'text-atencao' },
  NAO_LIDO: { Icone: CircleAlert, cor: 'text-atencao' },
};

/** D544 — o que o sistema leu nos arquivos. Conferido, uma linha basta; senão, o que falta em cada rotina. */
function VerificacaoDosArquivos({ conferencia: c, feito, justificada }: { conferencia: ConferenciaDoPasso; feito: boolean; justificada: boolean }) {
  if (feito && justificada && c.justificavel) return null;
  if (c.ok)
    return (
      <p className="mt-0.5 flex items-center gap-1 text-xs text-texto-secundario" data-testid="verificacao-arquivos" data-ok="true">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sucesso" aria-hidden />
        {c.rotinas.length === 0 ? 'Nenhum arquivo a enviar neste mês' : 'O CNPJ e o mês dos arquivos conferem'}
      </p>
    );
  return (
    <div className="mt-1 space-y-2" data-testid="verificacao-arquivos" data-ok="false">
      {feito && <Alerta tipo="aviso" titulo="Os arquivos mudaram depois desta verificação" />}
      {c.rotinas
        .filter((r) => !r.ok)
        .map((r) => (
          <div key={r.nome} className="text-xs text-texto-secundario">
            {c.rotinas.length > 1 && <p className="font-medium text-texto">{r.nome}</p>}
            {r.arquivos.length === 0 && <p>{r.motivo}</p>}
            <ul className="space-y-1">
              {r.arquivos.map((a) => {
                const { Icone, cor } = ICONE_ARQUIVO[a.situacao];
                return (
                  <li key={a.id} className="flex items-start gap-1.5" data-testid="arquivo-conferido" data-situacao={a.situacao}>
                    <Icone className={cx('mt-px h-3.5 w-3.5 shrink-0', cor)} aria-hidden />
                    <span className="min-w-0">
                      <span className="break-all text-texto">{a.nome}</span>: {a.situacao === 'CONFERE' ? 'CNPJ e mês conferem' : a.motivos.join('; ')}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </div>
  );
}

/** O último passo não tem "Feito": o sistema conclui quando os outros estão feitos e os documentos do mês, disponíveis ao cliente (D544). */
function PassoFinalizado({ empresa: { etapas, finalizada, documentos: d }, irParaDocumentos }: { empresa: ChecklistDaEmpresa; irParaDocumentos?: () => void }) {
  const passos = etapas.filter((e) => e.situacao === 'A_FAZER').length;
  const faltam = [
    ...(passos > 0 ? [`Falta${passos === 1 ? '' : 'm'} ${passos} passo${passos === 1 ? '' : 's'}`] : []),
    d.total === 0 ? 'nenhum documento a enviar neste mês' : `${d.anexados} de ${d.total} documentos disponíveis ao cliente`,
  ];
  return (
    <li className={ITEM} data-testid="passo-FINALIZADO" data-situacao={finalizada ? 'FEITA' : 'A_FAZER'}>
      <Ponto numero={etapas.length + 1} feito={finalizada} ultimo />
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-texto">
            Finalizado <span className="text-xs font-normal text-texto-secundario">(automático)</span>
          </p>
          <p className="text-xs text-texto-secundario">
            {finalizada ? 'Todos os passos feitos e todos os documentos disponíveis ao cliente' : faltam.join(' · ')}
          </p>
        </div>
        {irParaDocumentos && d.anexados < d.total && (
          <Botao variante="secundario" tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" icone={<Paperclip className="h-4 w-4" />} onClick={irParaDocumentos}>
            Documentos
          </Botao>
        )}
      </div>
    </li>
  );
}
