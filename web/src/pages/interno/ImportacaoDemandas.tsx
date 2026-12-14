import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { Alerta, Badge, Botao, CabecalhoPagina, Cartao, TabelaResponsiva, type CorBadge } from '../../components/ui';
import { SecaoRecolhida } from '../../components/verMais';
import { CartaoResumo } from '../cliente/Dashboard';

type Acao = 'ATUALIZAR' | 'SEM_MUDANCA' | 'CONFERENCIA' | 'DESCARTADA' | 'ERRO';

interface Linha {
  linha: number;
  cnpj: string;
  competencia: string;
  rotina: string;
  statusGestor: string;
  acao: Acao;
  erros: string[];
  avisos: string[];
  conferencia: string | null;
  empresa: { id: string; razaoSocial: string } | null;
  rotinaCompetencia: { id: string; nome: string } | null;
}
interface Resumo {
  total: number;
  atualizar: number;
  semMudanca: number;
  conferencia: number;
  descartadas: number;
  erros: number;
}
interface Resultado {
  resultado: Resumo & { atualizadas: number; novasNaConferencia: number };
  divergencias: { abertas: number; resolvidas: number; atualizadas: number; criticasNotificadas: number };
}

const ROTULO_ACAO: Record<Acao, [string, CorBadge]> = {
  ATUALIZAR: ['Atualizar', 'azul'],
  SEM_MUDANCA: ['Sem mudança', 'cinza'],
  CONFERENCIA: ['Conferência', 'ambar'],
  DESCARTADA: ['Descartada antes', 'cinza'],
  ERRO: ['Erro', 'vermelho'],
};

function baixarRelatorio(linhas: Linha[]) {
  const csv = [
    'linha;cnpj;competencia;rotina;resultado;detalhe',
    ...linhas
      .filter((l) => l.acao === 'ERRO' || l.acao === 'CONFERENCIA')
      .map((l) => [l.linha, l.cnpj, l.competencia, l.rotina, ROTULO_ACAO[l.acao][0], l.acao === 'ERRO' ? l.erros.join(' | ') : l.conferencia].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')),
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'relatorio-importacao-demandas.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportacaoDemandas() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<{ resumo: Resumo; linhas: Linha[] } | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<Acao | ''>('');
  const qc = useQueryClient();

  async function enviar(etapa: 'previa' | 'confirmar') {
    if (!arquivo) return;
    setErro(null);
    setCarregando(true);
    try {
      const fd = new FormData();
      fd.append('arquivo', arquivo);
      if (etapa === 'previa') {
        setResultado(null);
        setPrevia(await api.form('/interno/demandas/importacao/previa', fd));
      } else {
        setResultado(await api.form<Resultado>('/interno/demandas/importacao/confirmar', fd));
        qc.invalidateQueries({ queryKey: ['interno'] });
      }
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregando(false);
    }
  }

  const linhas = (previa?.linhas ?? []).filter((l) => !filtro || l.acao === filtro);
  const r = previa?.resumo;
  const alternar = (a: Acao) => setFiltro(filtro === a ? '' : a);

  return (
    <>
      <CabecalhoPagina
        titulo="Importar demandas do gestor atual"
        subtitulo="Compara a situação informada pelo sistema de tarefas com a evidência do portal."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="1. Planilha">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <a href="/api/interno/demandas/importacao/modelo?formato=xlsx">
                <Botao variante="secundario" tamanho="sm" icone={<Download className="h-4 w-4" />}>
                  Modelo XLSX
                </Botao>
              </a>
              <a href="/api/interno/demandas/importacao/modelo?formato=csv">
                <Botao variante="secundario" tamanho="sm" icone={<Download className="h-4 w-4" />}>
                  Modelo CSV
                </Botao>
              </a>
            </div>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-borda-forte bg-superficie-elevada px-4 py-6 text-center hover:border-destaque/60">
              <FileSpreadsheet className="h-8 w-8 text-destaque" />
              <span className="text-sm font-medium text-texto">{arquivo ? arquivo.name : 'Selecionar planilha (.xlsx ou .csv)'}</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                aria-label="Planilha de demandas"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] ?? null);
                  setPrevia(null);
                  setResultado(null);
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
              {resultado.resultado.atualizadas} rotina(s) atualizada(s), {resultado.resultado.semMudanca} sem mudança, {resultado.resultado.conferencia} linha(s) na conferência ({resultado.resultado.novasNaConferencia} nova(s)), {resultado.resultado.erros} com erro.
              <br />
              Divergências: {resultado.divergencias.abertas} aberta(s), {resultado.divergencias.resolvidas} resolvida(s) automaticamente{resultado.divergencias.criticasNotificadas ? `, ${resultado.divergencias.criticasNotificadas} crítica(s) avisada(s) aos fiscais` : ''}.
              <span className="mt-1 flex gap-3">
                <Link to="/interno/divergencias" className="link">
                  Ver divergências
                </Link>
                <Link to="/interno/conferencia?aba=documentos&origem=DEMANDA" className="link">
                  Ver conferência
                </Link>
              </span>
            </Alerta>
          )}
          {previa && r && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <CartaoResumo rotulo="Atualizar" valor={r.atualizar} icone={<FileSpreadsheet />} cor="azul" ativo={filtro === 'ATUALIZAR'} aoClicar={() => alternar('ATUALIZAR')} />
                <CartaoResumo rotulo="Sem mudança" valor={r.semMudanca} icone={<FileSpreadsheet />} cor="cinza" ativo={filtro === 'SEM_MUDANCA'} aoClicar={() => alternar('SEM_MUDANCA')} />
                <CartaoResumo rotulo="Para conferência" valor={r.conferencia} icone={<FileSpreadsheet />} cor="ambar" ativo={filtro === 'CONFERENCIA'} aoClicar={() => alternar('CONFERENCIA')} />
                <CartaoResumo rotulo="Descartadas antes" valor={r.descartadas} icone={<FileSpreadsheet />} cor="cinza" ativo={filtro === 'DESCARTADA'} aoClicar={() => alternar('DESCARTADA')} />
                <CartaoResumo rotulo="Com erro" valor={r.erros} icone={<FileSpreadsheet />} cor="vermelho" ativo={filtro === 'ERRO'} aoClicar={() => alternar('ERRO')} />
              </div>
              <Cartao
                titulo={`Pré-visualização (${r.total} linhas)`}
                semPadding
                acoes={
                  <>
                    {r.erros + r.conferencia > 0 && (
                      <Botao tamanho="sm" variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => baixarRelatorio(previa.linhas)}>
                        Relatório de erros e conferência
                      </Botao>
                    )}
                    <Botao tamanho="sm" variante="sucesso" disabled={r.atualizar + r.conferencia === 0 || !!resultado} carregando={carregando} onClick={() => enviar('confirmar')}>
                      3. Confirmar importação
                    </Botao>
                  </>
                }
              >
                <TabelaResponsiva>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Linha</th>
                        <th>Empresa</th>
                        <th>Competência / rotina</th>
                        <th>Gestor atual</th>
                        <th>Resultado</th>
                        <th>Observações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {linhas.slice(0, 500).map((l) => (
                        <tr key={l.linha} className={l.acao === 'ERRO' ? 'bg-perigo-fundo/50' : l.acao === 'CONFERENCIA' ? 'bg-atencao-fundo/45' : ''}>
                          <td>{l.linha}</td>
                          <td>
                            {l.empresa?.razaoSocial ?? <span className="text-texto-terciario">—</span>}
                            <p className="font-mono text-xs text-texto-secundario">{l.cnpj || '—'}</p>
                          </td>
                          <td className="text-sm">
                            {l.rotinaCompetencia?.nome ?? `${l.rotina} · ${l.competencia}`}
                          </td>
                          <td className="text-sm">{l.statusGestor}</td>
                          <td>
                            <Badge cor={ROTULO_ACAO[l.acao][1]}>{ROTULO_ACAO[l.acao][0]}</Badge>
                          </td>
                          <td className="text-xs">
                            {l.erros.map((e) => (
                              <p key={e} className="text-perigo">{e}</p>
                            ))}
                            {l.conferencia && <p className="text-atencao">{l.conferencia}</p>}
                            {l.avisos.map((a) => (
                              <p key={a} className="text-texto-secundario">{a}</p>
                            ))}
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
          <SecaoRecolhida id="formato-demandas" titulo="Colunas e regras da planilha">
            <div className="space-y-1.5 p-4 text-sm text-texto-secundario">
              <p>Obrigatórias: cnpj, competencia (AAAA-MM), rotina (código ou nome) e status_gestor (pendente ou concluído).</p>
              <p>Opcionais: responsavel_email, data_conclusao e id_externo.</p>
              <p>As diferenças viram divergências; linhas sem correspondência vão para a Conferência. Reimportar o mesmo arquivo não duplica nada.</p>
            </div>
          </SecaoRecolhida>
        </div>
      </div>
    </>
  );
}
