import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, UserCog } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData } from '../../lib/formato';
import { nomeComNumero } from '@shared/dominio';
import { MENSAGEM_NUMERO_GRUPO, grupoPorExtenso } from '@shared/grupo';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, Checkbox, EstadoErro, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import {
  corpoResolucao,
  extrairConflito,
  ModalConflitoResponsabilidade,
  TabelaHistoricoResponsabilidade,
  type DadosConflito,
  type ItemHistoricoResponsabilidade,
  type ResolucaoConflito,
} from '../../components/responsabilidade';
import { OpcoesEquipe, useEquipe } from '../../components/opcoesEquipe';

interface FichaGrupo {
  id: string;
  nome: string;
  numero: number | null;
  responsavelFiscalId: string | null;
  responsavelFiscal: { id: string; nome: string } | null;
  dividido: boolean;
  responsaveis: { id: string | null; nome: string; empresas: number }[];
  empresas: {
    id: string;
    numero: string | null;
    razaoSocial: string;
    cnpj: string;
    ativa: boolean;
    responsavelExcecao: boolean;
    responsavelExcecaoMotivo: string | null;
    responsavelExcecaoEm: string | null;
    responsavelFiscal: { id: string; nome: string } | null;
  }[];
  historico: ItemHistoricoResponsabilidade[];
}

export function GrupoFicha() {
  const { id } = useParams();
  const { tem } = useAuth();
  const { data: g, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'grupo', id], queryFn: () => api.get<FichaGrupo>(`/interno/grupos/${id}`) });
  const [editando, setEditando] = useState(false);
  const [dados, setDados] = useState(false);

  if (isLoading) return <Carregando />;
  if (error || !g) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/interno/grupos" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Grupos empresariais
          </Link>
        }
        titulo={grupoPorExtenso(g)}
        subtitulo={
          <span className="flex flex-wrap items-center gap-2">
            {g.empresas.length} empresa(s) · Responsável do grupo: {g.responsavelFiscal?.nome ?? 'não definido'}
            {g.dividido ? <Badge cor="ambar">Grupo dividido entre {g.responsaveis.length} responsáveis</Badge> : <Badge cor="verde">Responsável único</Badge>}
          </span>
        }
        acoes={
          tem('grupo.gerenciar') && (
            <>
              <Botao variante="secundario" icone={<Pencil className="h-4 w-4" />} onClick={() => setDados(true)}>
                Editar
              </Botao>
              <Botao variante="secundario" icone={<UserCog className="h-4 w-4" />} onClick={() => setEditando(!editando)}>
                Definir responsável do grupo
              </Botao>
            </>
          )
        }
      />
      {dados && <ModalDadosGrupo grupo={g} aoFechar={() => setDados(false)} />}
      <div className="space-y-5">
        {editando && <FormResponsavelGrupo grupo={g} aoConcluir={() => setEditando(false)} />}
        <Cartao titulo="Empresas do grupo" semPadding>
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th>CNPJ</th>
                  <th>Responsável</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {g.empresas.map((e) => {
                  const diverge = !!g.responsavelFiscalId && e.responsavelFiscal?.id !== g.responsavelFiscalId;
                  return (
                    <tr key={e.id}>
                      <td>
                        <Link to={`/interno/empresas/${e.id}`} className="link link-do-cartao">
                          {nomeComNumero(e)}
                        </Link>
                        {!e.ativa && <Badge className="ml-1">Inativa</Badge>}
                      </td>
                      <td className="dado-empresa whitespace-nowrap">{formatarCnpj(e.cnpj)}</td>
                      <td>{e.responsavelFiscal?.nome ?? <span className="text-texto-terciario">—</span>}</td>
                      <td className="text-xs">
                        {e.responsavelExcecao ? (
                          <>
                            <Badge cor="ambar">Exceção autorizada</Badge>
                            <p className="mt-1 text-texto-secundario">
                              {e.responsavelExcecaoMotivo} {e.responsavelExcecaoEm && `(${formatarData(e.responsavelExcecaoEm)})`}
                            </p>
                          </>
                        ) : diverge ? (
                          <Badge cor="vermelho">Diferente do grupo</Badge>
                        ) : (
                          <Badge cor="verde">Segue o grupo</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TabelaResponsiva>
        </Cartao>
        <Cartao titulo="Histórico de responsabilidade" semPadding>
          <TabelaHistoricoResponsabilidade itens={g.historico} mostrarEmpresa />
        </Cartao>
      </div>
    </>
  );
}

/** D314 — nome e número do grupo. O número é opcional e não pode repetir. */
function ModalDadosGrupo({ grupo, aoFechar }: { grupo: FichaGrupo; aoFechar: () => void }) {
  const [nome, setNome] = useState(grupo.nome);
  const [numero, setNumero] = useState(grupo.numero ? String(grupo.numero) : '');
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.patch(`/interno/grupos/${grupo.id}`, { nome: nome.trim(), numero: numero ? Number(numero) : null }),
    onSuccess: () => {
      toast('sucesso', 'Grupo atualizado.');
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  const numeroOk = !numero || Number(numero) >= 1;
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Editar grupo"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={nome.trim().length < 2 || !numeroOk} onClick={() => m.mutate()}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo
          rotulo="Número do grupo"
          value={numero}
          onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
          inputMode="numeric"
          maxLength={5}
          ajuda={numero && numeroOk ? `Nas listas, o grupo aparece como G${Number(numero)}.` : 'Opcional. Com o número 54, o grupo aparece como G54 nas listas.'}
          erro={numeroOk ? null : MENSAGEM_NUMERO_GRUPO}
          data-testid="campo-numero-grupo"
        />
        <Campo rotulo="Nome do grupo" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} obrigatorio />
      </div>
    </Modal>
  );
}

function FormResponsavelGrupo({ grupo, aoConcluir }: { grupo: FichaGrupo; aoConcluir: () => void }) {
  const equipe = useEquipe();
  const [responsavelId, setResponsavelId] = useState(grupo.responsavelFiscalId ?? '');
  const [aplicar, setAplicar] = useState(true);
  const [conflito, setConflito] = useState<DadosConflito | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (resolucao?: ResolucaoConflito) =>
      api.put<{ empresasAtualizadas: number; divisaoAutorizada: boolean; mantido: boolean; reorganizado: boolean }>(`/interno/grupos/${grupo.id}/responsavel`, {
        responsavelFiscalId: responsavelId || null,
        aplicarEmpresas: aplicar,
        ...corpoResolucao(resolucao),
      }),
    onSuccess: (r) => {
      toast(
        'sucesso',
        r.mantido
          ? 'Troca cancelada: o grupo continua com o fiscal atual.'
          : r.reorganizado
            ? `Grupo reorganizado: ${r.empresasAtualizadas} empresa(s) transferida(s) para o novo fiscal.`
            : r.empresasAtualizadas
              ? `Responsável definido e aplicado a ${r.empresasAtualizadas} empresa(s).`
              : 'Responsável do grupo atualizado.',
      );
      qc.invalidateQueries({ queryKey: ['interno'] });
      setConflito(null);
      aoConcluir();
    },
    onError: (e) => setConflito((atual) => extrairConflito(e) ?? atual),
  });
  return (
    <Cartao titulo="Responsável do grupo">
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoSelect rotulo="Fiscal responsável pelo grupo" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)}>
          <option value="">— Sem responsável definido —</option>
          <OpcoesEquipe equipe={equipe.data} atual={grupo.responsavelFiscal} />
        </CampoSelect>
        <div className="flex items-end pb-2">
          <Checkbox rotulo="Aplicar a todas as empresas do grupo (recomendado)" checked={aplicar} onChange={(e) => setAplicar(e.target.checked)} disabled={!responsavelId} />
        </div>
        {!aplicar && responsavelId && (
          <Alerta tipo="aviso" className="sm:col-span-2">
            Empresas com outro responsável dividem o grupo. Ao salvar, você escolhe: manter o fiscal atual, reorganizar o grupo inteiro para o novo fiscal ou continuar mesmo assim (exceção, só o Administrador).
          </Alerta>
        )}
        {m.error && !extrairConflito(m.error) && (
          <Alerta tipo="erro" className="sm:col-span-2">
            {mensagemErro(m.error)}
          </Alerta>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Botao variante="secundario" onClick={aoConcluir}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} onClick={() => m.mutate(undefined)}>
            Salvar
          </Botao>
        </div>
      </div>
      {conflito && (
        <ModalConflitoResponsabilidade
          conflito={conflito}
          carregando={m.isPending}
          erro={m.error && !extrairConflito(m.error) ? mensagemErro(m.error) : null}
          aoVoltar={() => setConflito(null)}
          aoResolver={(r) => m.mutate(r)}
        />
      )}
    </Cartao>
  );
}
