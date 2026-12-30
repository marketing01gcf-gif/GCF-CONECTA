import { useState, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { MOTIVOS } from '@shared/motivos';
import { ErroApi } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { CampoMotivo } from './motivo';
import { Alerta, Badge, Botao, cx, EstadoVazio, Modal, TabelaResponsiva } from './ui';

type Pessoa = { id: string; nome: string };

export interface ConflitoResponsabilidade {
  empresaId: string | null;
  razaoSocial: string;
  mensagem: string;
  grupo: { id: string; nome: string };
  responsavelGrupo: Pessoa;
  novoResponsavel: Pessoa | null;
}

/** Grupo atingido: quem responde hoje e para quem a operação o levaria (8.5). */
export interface GrupoEmConflito {
  grupo: { id: string; nome: string };
  atual: Pessoa | null;
  proposto: Pessoa | null;
  empresas: number;
  excecoes: number;
  semReorganizar?: string;
}

export interface DadosConflito {
  mensagem: string;
  conflitos: ConflitoResponsabilidade[];
  grupos: GrupoEmConflito[];
  /** "Continuar mesmo assim" (exceção): Supervisor ou Administrador (D612) */
  podeConfirmar: boolean;
  /** "Reorganizar o grupo": Supervisor ou Administrador, com um único fiscal proposto por grupo */
  podeReorganizar: boolean;
  motivoSemReorganizar?: string;
}

/** Saída escolhida no alerta (8.5). */
export type ResolucaoConflito = { tipo: 'MANTER' } | { tipo: 'REORGANIZAR' | 'EXCECAO'; motivo: string };

/** Campos que a API espera para a saída escolhida. */
export function corpoResolucao(r?: ResolucaoConflito) {
  if (!r) return {};
  return r.tipo === 'MANTER' ? { resolucaoConflito: 'MANTER' } : { resolucaoConflito: r.tipo, motivoResolucao: r.motivo };
}

/** Reconhece a resposta 409 CONFLITO_RESPONSABILIDADE da API. */
export function extrairConflito(e: unknown): DadosConflito | null {
  if (!(e instanceof ErroApi) || e.codigo !== 'CONFLITO_RESPONSABILIDADE') return null;
  const d = (e.detalhes ?? {}) as Partial<Omit<DadosConflito, 'mensagem'>>;
  return {
    mensagem: e.message,
    conflitos: d.conflitos ?? [],
    grupos: d.grupos ?? [],
    podeConfirmar: !!d.podeConfirmar,
    podeReorganizar: !!d.podeReorganizar,
    motivoSemReorganizar: d.motivoSemReorganizar,
  };
}

/** "Grupo ABC" → "o Grupo ABC"; "ABC Participações" → "o grupo ABC Participações" */
const oGrupo = (nome: string) => (/^grupo\b/i.test(nome.trim()) ? `o ${nome.trim()}` : `o grupo ${nome.trim()}`);
const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

function textoManter(grupos: GrupoEmConflito[]) {
  return grupos
    .map((g) => {
      const segue = g.atual ? `continua com ${g.atual.nome}` : 'continua sem responsável definido';
      return `${oGrupo(g.grupo.nome).replace(/^o/, 'O')} ${segue}.`;
    })
    .join(' ');
}

function textoReorganizar(grupos: GrupoEmConflito[]) {
  return grupos
    .map((g) => {
      if (!g.proposto) return '';
      const excecoes = g.excecoes > 0 ? ` ${plural(g.excecoes, 'A exceção autorizada deixa', `As ${g.excecoes} exceções autorizadas deixam`)} de existir.` : '';
      return `Todo ${oGrupo(g.grupo.nome)} passa para ${g.proposto.nome}: o responsável do grupo e ${plural(g.empresas, 'a empresa', `as ${g.empresas} empresas`)}.${excecoes}`;
    })
    .join(' ');
}

function textoExcecao(conflitos: ConflitoResponsabilidade[]) {
  const quem = conflitos.length === 1 ? conflitos[0].razaoSocial : `As ${conflitos.length} empresas`;
  return `${quem} ${plural(conflitos.length, 'fica', 'ficam')} como exceção autorizada e o grupo fica dividido entre responsáveis.`;
}

function OpcaoConflito({
  valor,
  numero,
  titulo,
  descricao,
  escolha,
  aoEscolher,
  bloqueio,
}: {
  valor: ResolucaoConflito['tipo'];
  numero: number;
  titulo: string;
  descricao: ReactNode;
  escolha: ResolucaoConflito['tipo'] | null;
  aoEscolher: (v: ResolucaoConflito['tipo']) => void;
  /** Quando preenchido, a opção fica indisponível e mostra o porquê */
  bloqueio?: string | null;
}) {
  const marcada = escolha === valor;
  return (
    <label
      data-testid={`saida-${valor.toLowerCase()}`}
      className={cx(
        'flex gap-3 rounded-lg border p-3',
        bloqueio ? 'cursor-not-allowed border-borda bg-superficie' : 'cursor-pointer',
        !bloqueio && (marcada ? 'border-destaque-texto bg-destaque-suave' : 'border-borda-forte hover:bg-superficie-elevada'),
      )}
    >
      <input
        type="radio"
        name="saida-conflito"
        value={valor}
        checked={marcada}
        disabled={!!bloqueio}
        onChange={() => aoEscolher(valor)}
        className="mt-1"
      />
      <span className="min-w-0 space-y-1">
        <span className={cx('block text-sm font-semibold', bloqueio ? 'text-texto-secundario' : 'text-texto')}>
          {numero}. {titulo}
        </span>
        <span className="block text-sm text-texto-secundario">{descricao}</span>
        {bloqueio && <span className="block text-xs font-medium text-atencao">{bloqueio}</span>}
      </span>
    </label>
  );
}

const ROTULO_BOTAO: Record<ResolucaoConflito['tipo'], string> = {
  MANTER: 'Manter e cancelar a troca',
  REORGANIZAR: 'Reorganizar o grupo',
  EXCECAO: 'Continuar mesmo assim',
};

/**
 * Alerta forte de conflito de responsabilidade, com as três saídas (8.5):
 * 1. manter o grupo com o fiscal atual (cancela a troca) — qualquer um que possa fazer a operação;
 * 2. reorganizar o grupo (o grupo inteiro passa para o novo fiscal, com motivo) — Supervisor ou Administrador;
 * 3. continuar mesmo assim (exceção) — Supervisor ou Administrador, com motivo (D612).
 * `complementoManter`: o que acontece com o restante da operação quando a troca é cancelada.
 */
export function ModalConflitoResponsabilidade({
  conflito,
  carregando,
  erro,
  complementoManter,
  aoVoltar,
  aoResolver,
}: {
  conflito: DadosConflito;
  carregando?: boolean;
  erro?: string | null;
  complementoManter?: string;
  aoVoltar: () => void;
  aoResolver: (r: ResolucaoConflito) => void;
}) {
  const [escolha, setEscolha] = useState<ResolucaoConflito['tipo'] | null>(null);
  const [motivo, setMotivo] = useState('');
  const precisaMotivo = escolha === 'REORGANIZAR' || escolha === 'EXCECAO';
  const pronto = !!escolha && (!precisaMotivo || motivo.trim().length >= 10);
  const confirmar = () => {
    if (!escolha || !pronto) return;
    aoResolver(escolha === 'MANTER' ? { tipo: 'MANTER' } : { tipo: escolha, motivo: motivo.trim() });
  };
  const grupos = conflito.grupos;
  return (
    <Modal
      aberto
      aoFechar={aoVoltar}
      titulo={
        <span className="inline-flex items-center gap-2 text-perigo">
          <ShieldAlert className="h-5 w-5" /> Possível conflito de responsabilidade
        </span>
      }
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoVoltar}>
            Voltar
          </Botao>
          <Botao variante={escolha === 'EXCECAO' ? 'perigo' : 'primario'} carregando={carregando} disabled={!pronto} onClick={confirmar}>
            {escolha ? ROTULO_BOTAO[escolha] : 'Escolha uma opção'}
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        <Alerta tipo="erro">{conflito.mensagem}</Alerta>
        {conflito.conflitos.length > 1 && (
          <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-texto">
            {conflito.conflitos.map((c, i) => (
              <li key={c.empresaId ?? i}>
                <strong>{c.razaoSocial}</strong> — grupo {c.grupo.nome} (responsável: {c.responsavelGrupo.nome}) → {c.novoResponsavel?.nome ?? 'sem responsável'}
              </li>
            ))}
          </ul>
        )}
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-texto">O que deseja fazer?</legend>
          <OpcaoConflito
            valor="MANTER"
            numero={1}
            titulo="Manter o grupo com o fiscal atual"
            descricao={
              <>
                A troca é cancelada. {textoManter(grupos)}
                {complementoManter ? ` ${complementoManter}` : ''}
              </>
            }
            escolha={escolha}
            aoEscolher={setEscolha}
          />
          <OpcaoConflito
            valor="REORGANIZAR"
            numero={2}
            titulo="Reorganizar o grupo"
            descricao={<>{textoReorganizar(grupos) || 'O grupo inteiro passa para o novo fiscal.'} O grupo volta a ter um responsável único. Exige motivo.</>}
            escolha={escolha}
            aoEscolher={setEscolha}
            bloqueio={conflito.podeReorganizar ? null : (conflito.motivoSemReorganizar ?? 'Reorganização indisponível.')}
          />
          <OpcaoConflito
            valor="EXCECAO"
            numero={3}
            titulo="Continuar mesmo assim"
            descricao={<>{textoExcecao(conflito.conflitos)} Exige um motivo.</>}
            escolha={escolha}
            aoEscolher={setEscolha}
            bloqueio={conflito.podeConfirmar ? null : 'Somente o Supervisor ou o Administrador pode autorizar a divisão do grupo.'}
          />
        </fieldset>
        {precisaMotivo && (
          <CampoMotivo
            rotulo={escolha === 'REORGANIZAR' ? 'Motivo da reorganização' : 'Motivo da divisão'}
            opcoes={MOTIVOS.TROCAR_FISCAL_DO_GRUPO}
            valor={motivo}
            aoMudar={setMotivo}
            ajuda="Fica no histórico de responsabilidade e na auditoria."
            exemplo="Pelo menos 10 letras"
          />
        )}
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
      </div>
    </Modal>
  );
}

export interface ItemHistoricoResponsabilidade {
  id: string;
  alvo: 'EMPRESA' | 'GRUPO';
  origem: string;
  motivo: string | null;
  divisaoAutorizada: boolean;
  /** 8.5 — saída escolhida no alerta de conflito */
  decisao?: 'MANTIDO' | 'REORGANIZADO' | 'EXCECAO' | null;
  criadoEm: string;
  anterior: { id: string; nome: string } | null;
  novo: { id: string; nome: string } | null;
  alteradoPor: { id: string; nome: string } | null;
  empresa: { id: string; razaoSocial: string } | null;
}

const ROTULO_ORIGEM: Record<string, string> = {
  CADASTRO: 'Cadastro',
  FICHA: 'Ficha da empresa',
  REDISTRIBUICAO: 'Redistribuição',
  IMPORTACAO: 'Importação',
  GRUPO: 'Responsável do grupo',
};

export function TabelaHistoricoResponsabilidade({ itens, mostrarEmpresa }: { itens: ItemHistoricoResponsabilidade[]; mostrarEmpresa?: boolean }) {
  if (itens.length === 0) return <EstadoVazio titulo="Nenhuma alteração de responsabilidade registrada" />;
  return (
    <TabelaResponsiva>
      <table className="tabela">
        <thead>
          <tr>
            <th>Data</th>
            {mostrarEmpresa && <th>Empresa / grupo</th>}
            <th>Anterior</th>
            <th>Novo</th>
            <th>Origem</th>
            <th>Alterado por</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {itens.map((h) => (
            <tr key={h.id}>
              <td className="text-xs whitespace-nowrap">{formatarDataHora(h.criadoEm)}</td>
              {mostrarEmpresa && <td>{h.alvo === 'GRUPO' ? <Badge cor="marca">Grupo</Badge> : h.empresa?.razaoSocial}</td>}
              <td>{h.anterior?.nome ?? <span className="text-texto-terciario">—</span>}</td>
              <td>{h.novo?.nome ?? <span className="text-texto-terciario">—</span>}</td>
              <td className="text-xs">{ROTULO_ORIGEM[h.origem] ?? h.origem}</td>
              <td className="text-xs">{h.alteradoPor?.nome ?? 'Sistema'}</td>
              <td className="text-xs">
                {h.divisaoAutorizada ? (
                  <Badge cor="ambar" className="mb-1">
                    Divisão autorizada
                  </Badge>
                ) : h.decisao === 'MANTIDO' ? (
                  <Badge cor="azul" className="mb-1">
                    Grupo mantido
                  </Badge>
                ) : h.decisao === 'REORGANIZADO' ? (
                  <Badge cor="indigo" className="mb-1">
                    Grupo reorganizado
                  </Badge>
                ) : null}
                <p>{h.motivo ?? ''}</p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
}
