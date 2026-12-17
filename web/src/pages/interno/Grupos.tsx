import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Users2 } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, TabelaResponsiva, useToast } from '../../components/ui';
import { SiglaGrupo } from '../../components/grupo';
import { useGrupos } from './Empresas';
import { siglaGrupo } from '@shared/grupo';
import { useCelularDaGestao } from '../../lib/celularDaGestao';

/** Lista de grupos empresariais com o resumo de responsabilidade (grupos divididos em destaque). */
export function Grupos() {
  const { tem } = useAuth();
  const grupos = useGrupos();
  const [somenteDivididos, setSomenteDivididos] = useState(false);
  const celular = useCelularDaGestao();
  const [novo, setNovo] = useState('');
  const [numero, setNumero] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const criar = useMutation({
    mutationFn: () => api.post('/interno/grupos', { nome: novo.trim(), ...(numero ? { numero: Number(numero) } : {}) }),
    onSuccess: () => {
      setNovo('');
      setNumero('');
      toast('sucesso', 'Grupo criado.');
      qc.invalidateQueries({ queryKey: ['interno', 'grupos'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  // D314 — na ordem do número (G12, G54…); os que ainda não têm número vêm depois, pelo nome
  const lista = (grupos.data ?? []).filter((g) => !somenteDivididos || g.dividido).sort((a, b) => (a.numero ?? Infinity) - (b.numero ?? Infinity) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const semNumero = (grupos.data ?? []).filter((g) => !g.numero).length;
  const divididos = (grupos.data ?? []).filter((g) => g.dividido).length;

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/interno/empresas" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Empresas
          </Link>
        }
        titulo="Grupos empresariais"
        subtitulo="O responsável do grupo atende todas as empresas do grupo. Responsável diferente numa empresa só como exceção autorizada pelo Administrador."
      />
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Checkbox rotulo={`Somente grupos divididos (${divididos})`} checked={somenteDivididos} onChange={(e) => setSomenteDivididos(e.target.checked)} />
        {tem('grupo.gerenciar') && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
            <input className="campo-input w-24" aria-label="Número do novo grupo" placeholder="Nº (54)" inputMode="numeric" maxLength={5} value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} />
            <input className="campo-input min-w-0 flex-1 sm:w-64 sm:flex-none" aria-label="Nome do novo grupo" placeholder="Nome do novo grupo" value={novo} onChange={(e) => setNovo(e.target.value)} />
            <Botao className="w-full sm:w-auto" icone={<Plus className="h-4 w-4" />} carregando={criar.isPending} disabled={novo.trim().length < 2} onClick={() => criar.mutate()}>
              Criar grupo
            </Botao>
          </div>
        )}
      </div>
      {semNumero > 0 && (
        <p className="mb-3 text-sm text-texto-secundario" data-testid="grupos-sem-numero">
          {semNumero === 1 ? '1 grupo ainda não tem número e aparece pelo nome.' : `${semNumero} grupos ainda não têm número e aparecem pelo nome.`}
          {tem('grupo.gerenciar') && ' Abra o grupo e use "Editar" para informar.'}
        </p>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {grupos.isLoading ? (
          <Carregando />
        ) : grupos.error ? (
          <EstadoErro erro={grupos.error} tentarNovamente={grupos.refetch} />
        ) : lista.length === 0 ? (
          <EstadoVazio icone={<Users2 className="h-10 w-10" />} titulo={somenteDivididos ? 'Nenhum grupo dividido' : 'Nenhum grupo cadastrado'} />
        ) : (
          <TabelaResponsiva>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Grupo</th>
                  <th>Responsável do grupo</th>
                  <th>Empresas</th>
                  <th>Responsáveis nas empresas</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((g) => (
                  <tr key={g.id}>
                    <td>
                      {/* D338 — no celular não há o "passar o mouse": o cartão mostra o número e o nome, e abre a ficha */}
                      {celular ? (
                        <Link to={`/interno/grupos/${g.id}`} className="link link-do-cartao" data-testid="sigla-grupo">
                          {siglaGrupo(g)}
                          {g.numero ? ` · ${g.nome}` : ''}
                        </Link>
                      ) : (
                        <SiglaGrupo grupo={g} para={`/interno/grupos/${g.id}`} className="font-semibold" />
                      )}
                    </td>
                    <td>{g.responsavelFiscal?.nome ?? <span className="text-texto-terciario">Não definido</span>}</td>
                    <td className="text-center">{g.empresas}</td>
                    <td className="text-xs">
                      <div>
                        {g.responsaveis.map((r) => (
                          <span key={r.id ?? 'sem'} className="mr-2 inline-block">
                            {r.nome} ({r.empresas})
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      {g.dividido ? (
                        <Badge cor="ambar">Dividido{g.excecoes ? ` · ${g.excecoes} exceção(ões)` : ''}</Badge>
                      ) : (
                        <Badge cor="verde">Responsável único</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabelaResponsiva>
        )}
      </div>
    </>
  );
}
