import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react';
import { MOTIVOS } from '@shared/motivos';
import { api, mensagemErro } from '../../lib/api';
import { CampoMotivo } from '../../components/motivo';
import { Alerta, Badge, Botao, CabecalhoPagina, Cartao, Checkbox, TabelaResponsiva } from '../../components/ui';
import { SecaoRecolhida } from '../../components/verMais';
import { CartaoIndicador } from '../../components/indicador';

interface Linha {
  linha: number;
  cnpj: string;
  razaoSocial: string;
  acao: 'CRIAR' | 'ATUALIZAR' | 'ERRO';
  erros: string[];
  avisos: string[];
  conflito: string | null;
  /** D354 — quem passará a ver a empresa se a linha entrar no grupo */
  acessoGrupo: string | null;
}
interface Previa {
  resumo: { total: number; criar: number; atualizar: number; erros: number };
  conflitos: number;
  podeConfirmarDivisao: boolean;
  acessos: number;
  linhas: Linha[];
}

function baixarRelatorioErros(linhas: Linha[]) {
  const csv = ['linha;cnpj;razao_social;erros', ...linhas.filter((l) => l.acao === 'ERRO').map((l) => [l.linha, l.cnpj, l.razaoSocial, l.erros.join(' | ')].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'erros-importacao.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportacaoEmpresas() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [resultado, setResultado] = useState<{ criadas: number; atualizadas: number; ignoradas: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<'TODAS' | 'ERRO'>('TODAS');
  const [confirmarDivisao, setConfirmarDivisao] = useState(false);
  const [motivoDivisao, setMotivoDivisao] = useState('');
  const [confirmarAcesso, setConfirmarAcesso] = useState(false);
  const qc = useQueryClient();

  async function enviar(etapa: 'previa' | 'confirmar') {
    if (!arquivo) return;
    setErro(null);
    setCarregando(true);
    try {
      const fd = new FormData();
      if (etapa === 'confirmar' && confirmarDivisao) {
        fd.append('confirmarDivisao', 'true');
        fd.append('motivoDivisao', motivoDivisao.trim());
      }
      if (etapa === 'confirmar' && confirmarAcesso) fd.append('confirmarAcessoGrupo', 'true');
      fd.append('arquivo', arquivo);
      if (etapa === 'previa') {
        setResultado(null);
        setPrevia(await api.form<Previa>('/interno/empresas/importacao/previa', fd));
      } else {
        const r = await api.form<{ resultado: { criadas: number; atualizadas: number; ignoradas: number } }>('/interno/empresas/importacao/confirmar', fd);
        setResultado(r.resultado);
        qc.invalidateQueries({ queryKey: ['interno'] });
      }
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregando(false);
    }
  }

  const linhas = (previa?.linhas ?? []).filter((l) => filtro === 'TODAS' || l.acao === 'ERRO');

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/interno/empresas" className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> Empresas
          </Link>
        }
        titulo="Importar empresas"
        subtitulo="Cadastra as empresas novas e atualiza as que já existem (pelo CNPJ)."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="1. Planilha">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <a href="/api/interno/empresas/importacao/modelo?formato=xlsx">
                <Botao variante="secundario" tamanho="sm" icone={<Download className="h-4 w-4" />}>
                  Modelo XLSX
                </Botao>
              </a>
              <a href="/api/interno/empresas/importacao/modelo?formato=csv">
                <Botao variante="secundario" tamanho="sm" icone={<Download className="h-4 w-4" />}>
                  Modelo CSV
                </Botao>
              </a>
            </div>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-borda-controle bg-superficie-elevada px-4 py-6 text-center hover:border-destaque/60">
              <FileSpreadsheet className="h-8 w-8 text-destaque" />
              <span className="text-sm font-medium text-texto">{arquivo ? arquivo.name : 'Selecionar planilha (.xlsx ou .csv)'}</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] ?? null);
                  setPrevia(null);
                  setResultado(null);
                  setConfirmarDivisao(false);
                  setMotivoDivisao('');
                  setConfirmarAcesso(false);
                }}
              />
            </label>
            <Botao className="w-full" disabled={!arquivo} carregando={carregando && !previa} onClick={() => enviar('previa')}>
              2. Validar e pré-visualizar
            </Botao>
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
          </div>
        </Cartao>

        <div className="space-y-4 lg:col-span-2">
          {resultado && (
            <Alerta tipo="sucesso" titulo="Importação concluída">
              {resultado.criadas} empresa(s) criada(s), {resultado.atualizadas} atualizada(s), {resultado.ignoradas} linha(s) com erro ignorada(s).
            </Alerta>
          )}
          {previa && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <CartaoIndicador rotulo="Linhas" valor={previa.resumo.total} cor="cinza" />
                <CartaoIndicador rotulo="Novas" valor={previa.resumo.criar} cor="verde" />
                <CartaoIndicador rotulo="Atualizações" valor={previa.resumo.atualizar} cor="azul" />
                <CartaoIndicador rotulo="Com erro" valor={previa.resumo.erros} cor="vermelho" ativo={filtro === 'ERRO'} aoClicar={() => setFiltro(filtro === 'ERRO' ? 'TODAS' : 'ERRO')} />
              </div>
              {previa.conflitos > 0 && (
                <Alerta tipo={previa.podeConfirmarDivisao ? 'aviso' : 'erro'} titulo={`${previa.conflitos} linha(s) com possível conflito de responsabilidade`}>
                  {previa.podeConfirmarDivisao ? (
                    <div className="mt-1 space-y-2">
                      <p>Essas empresas pertencem a grupos com responsável definido e a planilha atribui outro fiscal. Sem confirmação, essas linhas são ignoradas.</p>
                      <Checkbox rotulo="Confirmo a divisão desses grupos entre responsáveis (exceções autorizadas)" checked={confirmarDivisao} onChange={(e) => setConfirmarDivisao(e.target.checked)} />
                      {confirmarDivisao && <CampoMotivo rotulo="Motivo da divisão" opcoes={MOTIVOS.TROCAR_FISCAL_DO_GRUPO} valor={motivoDivisao} aoMudar={setMotivoDivisao} exemplo="Pelo menos 10 letras" />}
                    </div>
                  ) : (
                    <p>Essas linhas não serão importadas: somente o Administrador pode confirmar a divisão de um grupo entre responsáveis.</p>
                  )}
                </Alerta>
              )}
              {previa.acessos > 0 && (
                <Alerta tipo="aviso" titulo={`${previa.acessos} linha(s) dão a um cliente o acesso a uma empresa pelo grupo`}>
                  <div className="mt-1 space-y-2" data-testid="acesso-grupo-importacao">
                    <p>O Administrador do grupo vê tudo das empresas do grupo. Veja na tabela quem passará a ver cada empresa. Sem confirmação, essas linhas são ignoradas.</p>
                    <Checkbox rotulo="Confirmo: estas pessoas podem ver estas empresas" checked={confirmarAcesso} onChange={(e) => setConfirmarAcesso(e.target.checked)} />
                  </div>
                </Alerta>
              )}
              <Cartao
                titulo="Pré-visualização"
                semPadding
                acoes={
                  <>
                    {previa.resumo.erros > 0 && (
                      <Botao tamanho="sm" variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => baixarRelatorioErros(previa.linhas)}>
                        Relatório de erros
                      </Botao>
                    )}
                    <Botao tamanho="sm" variante="sucesso" disabled={previa.resumo.criar + previa.resumo.atualizar === 0 || !!resultado || (confirmarDivisao && motivoDivisao.trim().length < 10)} carregando={carregando} onClick={() => enviar('confirmar')}>
                      3. Importar {previa.resumo.criar + previa.resumo.atualizar} empresa(s)
                    </Botao>
                  </>
                }
              >
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Linha</th>
                        <th>CNPJ</th>
                        <th>Razão social</th>
                        <th>Ação</th>
                        <th>Observações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {linhas.slice(0, 500).map((l) => (
                        <tr key={l.linha} className={l.acao === 'ERRO' ? 'bg-perigo-fundo/50' : ''}>
                          <td>{l.linha}</td>
                          <td className="text-xs whitespace-nowrap">{l.cnpj || '—'}</td>
                          <td>{l.razaoSocial || '—'}</td>
                          <td>{l.acao === 'CRIAR' ? <Badge cor="verde">Criar</Badge> : l.acao === 'ATUALIZAR' ? <Badge cor="azul">Atualizar</Badge> : <Badge cor="vermelho">Erro</Badge>}</td>
                          <td className="text-xs">
                            {l.erros.map((e) => (
                              <p key={e} className="text-perigo">{e}</p>
                            ))}
                            {l.avisos.map((a) => (
                              <p key={a} className="text-atencao">{a}</p>
                            ))}
                            {l.conflito && l.acao !== 'ERRO' && <p className="font-medium text-atencao">{l.conflito} Requer confirmação do Administrador.</p>}
                            {l.acessoGrupo && l.acao !== 'ERRO' && <p className="font-medium text-atencao">{l.acessoGrupo} Requer confirmação.</p>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabelaResponsiva>
                {linhas.length > 500 && <p className="px-4 py-2 text-xs text-texto-secundario">Exibindo as primeiras 500 linhas.</p>}
              </Cartao>
            </>
          )}
          <SecaoRecolhida id="formato-empresas" titulo="Colunas da planilha">
            <div className="space-y-1.5 p-4 text-sm break-words text-texto-secundario">
              <p>Obrigatórias: cnpj, razao_social, regime, uf e municipio.</p>
              {/* D560 */}
              <p>Regime: Simples Nacional, Lucro Presumido ou Lucro Real. O GCF não atende MEI: a linha com MEI fica de fora, e as outras seguem.</p>
              <p>Opcionais: numero (o número interno da empresa no escritório, ex.: 474), nome_fantasia, inscrições, responsavel_email, grupo e ativa.</p>
              <p>Preferência de recebimento: receber_ate_dia, receber_dias_antes_vencimento ou receber_primeiro_dia_util, e preferencia_observacao.</p>
              <p>Número e preferência em branco não alteram o que já está cadastrado.</p>
            </div>
          </SecaoRecolhida>
        </div>
      </div>
    </>
  );
}
