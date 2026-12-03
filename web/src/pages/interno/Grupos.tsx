import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Users2 } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, TabelaResponsiva, useToast } from '../../components/ui';
import { useGrupos } from './Empresas';

/** Lista de grupos empresariais com o resumo de responsabilidade (grupos divididos em destaque). */
export function Grupos() {
  const { tem } = useAuth();
  const grupos = useGrupos();
  const [somenteDivididos, setSomenteDivididos] = useState(false);
  const [novo, setNovo] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const criar = useMutation({
    mutationFn: () => api.post('/interno/grupos', { nome: novo.trim() }),
    onSuccess: () => {
      setNovo('');
      toast('sucesso', 'Grupo criado.');
      qc.invalidateQueries({ queryKey: ['interno', 'grupos'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  const lista = (grupos.data ?? []).filter((g) => !somenteDivididos || g.dividido);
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
          <div className="flex w-full gap-2 sm:w-auto">
            <input className="campo-input min-w-0 flex-1 sm:w-64 sm:flex-none" aria-label="Nome do novo grupo" placeholder="Nome do novo grupo" value={novo} onChange={(e) => setNovo(e.target.value)} />
            <Botao icone={<Plus className="h-4 w-4" />} carregando={criar.isPending} disabled={novo.trim().length < 2} onClick={() => criar.mutate()}>
              Criar grupo
            </Botao>
          </div>
        )}
      </div>
      <div className="rounded-xl border border-borda bg-superficie">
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
                      <Link to={`/interno/grupos/${g.id}`} className="link font-medium">
                        {g.nome}
                      </Link>
                    </td>
                    <td>{g.responsavelFiscal?.nome ?? <span className="text-texto-terciario">Não definido</span>}</td>
                    <td className="text-center">{g.empresas}</td>
                    <td className="text-xs">
                      {g.responsaveis.map((r) => (
                        <span key={r.id ?? 'sem'} className="mr-2 inline-block">
                          {r.nome} ({r.empresas})
                        </span>
                      ))}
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
