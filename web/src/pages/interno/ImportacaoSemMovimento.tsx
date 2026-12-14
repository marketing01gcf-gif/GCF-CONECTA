import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { Alerta, Badge, Botao, CabecalhoPagina, Cartao, TabelaResponsiva, type CorBadge } from '../../components/ui';
import { SecaoRecolhida } from '../../components/verMais';
import { CartaoResumo } from '../cliente/Dashboard';
import { rotuloAAAAMM } from '../../components/movimento';

/** 8.11 — Importação do sem_movimento.csv gerado pela automação (prévia → confirmar; idempotente; CNPJ mascarado). */

type Acao = 'MARCAR' | 'JA_IMPORTADO' | 'MANUAL_MANTIDA' | 'SEM_EMPRESA' | 'ERRO';

interface Linha {
  linha: number;
  cnpj: string;
  razaoSocial: string;
  competencia: string;
  acao: Acao;
  erros: string[];
  observacao: string | null;
  empresa: { id: string; razaoSocial: string } | null;
}
interface Resumo {
  total: number;
  marcar: number;
  jaImportadas: number;
  manuaisMantidas: number;
  semEmpresa: number;
  erros: number;
}
interface Resultado {
  resultado: Resumo & { marcadas: number };
  competencias: string[];
  alertas: { emAlerta: number; notificadas: number };
}

const ROTULO_ACAO: Record<Acao, [string, CorBadge]> = {
  MARCAR: ['Marcar sem movimento', 'azul'],
  JA_IMPORTADO: ['Já importado', 'cinza'],
  MANUAL_MANTIDA: ['Marcação da equipe mantida', 'cinza'],
  SEM_EMPRESA: ['Empresa não cadastrada', 'ambar'],
  ERRO: ['Erro', 'vermelho'],
};

function baixarRelatorio(linhas: Linha[]) {
  const csv = [
    'linha;cnpj;razao_social;competencia;resultado;detalhe',
    ...linhas
      .filter((l) => l.acao === 'ERRO' || l.acao === 'SEM_EMPRESA')
      .map((l) => [l.linha, l.cnpj, l.razaoSocial, l.competencia, ROTULO_ACAO[l.acao][0], l.acao === 'ERRO' ? l.erros.join(' | ') : l.observacao].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')),
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'relatorio-sem-movimento.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportacaoSemMovimento() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<{ resumo: Resumo; competencias: string[]; linhas: Linha[] } | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<Acao | ''>('');
  const qc = useQueryClient();

  async function enviar(etapa: 'previa' | 'confirmar') {
    if (!arquivo || carregando) return;
    setErro(null);
    setCarregando(true);
    try {
      const fd = new FormData();
      fd.append('arquivo', arquivo);
      if (etapa === 'previa') {
        setResultado(null);
        setPrevia(await api.form('/interno/movimento/importacao/previa', fd));
      } else {
        setResultado(await api.form<Resultado>('/interno/movimento/importacao/confirmar', fd));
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
        titulo="Importar empresas sem movimento"
        subtitulo="Marca as competências sem movimento de cada empresa. O cliente não vê o alerta."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="1. Arquivo">
          <div className="space-y-3">
            <a href="/api/interno/movimento/importacao/modelo">
              <Botao variante="secundario" tamanho="sm" icone={<Download className="h-4 w-4" />}>
                Modelo sem_movimento.csv
              </Botao>
            </a>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-borda-forte bg-superficie-elevada px-4 py-6 text-center hover:border-destaque/60">
              <FileSpreadsheet className="h-8 w-8 text-destaque" />
              <span className="text-sm font-medium break-all text-texto">{arquivo ? arquivo.name : 'Selecionar sem_movimento.csv'}</span>
              <input
                type="file"
                accept=".csv"
                className="hidden"
                aria-label="Arquivo sem_movimento.csv"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] ?? null);
                  setPrevia(null);
                  setResultado(null);
                }}
              />
            </label>
            <Botao className="w-full" disabled={!arquivo || carregando} carregando={carregando && !previa} onClick={() => enviar('previa')}>
              2. Validar e pré-visualizar
            </Botao>
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
          </div>
        </Cartao>

        <div className="space-y-4 lg:col-span-2">
          {resultado && (
            <Alerta tipo="sucesso" titulo="Importação concluída">
              <span data-testid="resultado-sem-movimento">
                {resultado.resultado.marcadas} competência(s) marcada(s) sem movimento, {resultado.resultado.jaImportadas} já importada(s), {resultado.resultado.manuaisMantidas} marcação(ões) da equipe mantida(s), {resultado.resultado.semEmpresa} empresa(s) não cadastrada(s), {resultado.resultado.erros} com erro.
                {resultado.competencias.length > 0 && ` Competências do arquivo: ${resultado.competencias.map(rotuloAAAAMM).join(', ')}.`}
                <br />
                Empresas em alerta: {resultado.alertas.emAlerta} ({resultado.alertas.notificadas} aviso(s) novo(s) aos responsáveis).
              </span>
              <span className="mt-1 flex gap-3">
                <Link to="/interno/painel?semMovimento=true&minhaCarteira=false" className="link">
                  Ver no painel
                </Link>
                <Link to="/interno/gestao" className="link">
                  Visão geral
                </Link>
              </span>
            </Alerta>
          )}
          {previa && r && (
            <>
              {r.semEmpresa > 0 && (
                <Alerta tipo="aviso" titulo="Relatório da importação">
                  {r.semEmpresa} linha(s) de empresa não cadastrada no portal. Nada é cadastrado sozinho: baixe o relatório, cadastre a empresa (se for o caso) e importe de novo.
                </Alerta>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <CartaoResumo rotulo="Marcar" valor={r.marcar} icone={<FileSpreadsheet />} cor="azul" ativo={filtro === 'MARCAR'} aoClicar={() => alternar('MARCAR')} />
                <CartaoResumo rotulo="Já importadas" valor={r.jaImportadas} icone={<FileSpreadsheet />} cor="cinza" ativo={filtro === 'JA_IMPORTADO'} aoClicar={() => alternar('JA_IMPORTADO')} />
                <CartaoResumo rotulo="Mantidas (equipe)" valor={r.manuaisMantidas} icone={<FileSpreadsheet />} cor="cinza" ativo={filtro === 'MANUAL_MANTIDA'} aoClicar={() => alternar('MANUAL_MANTIDA')} />
                <CartaoResumo rotulo="Sem empresa" valor={r.semEmpresa} icone={<FileSpreadsheet />} cor="ambar" ativo={filtro === 'SEM_EMPRESA'} aoClicar={() => alternar('SEM_EMPRESA')} />
                <CartaoResumo rotulo="Com erro" valor={r.erros} icone={<FileSpreadsheet />} cor="vermelho" ativo={filtro === 'ERRO'} aoClicar={() => alternar('ERRO')} />
              </div>
              <Cartao
                titulo={`Pré-visualização (${r.total} linhas${previa.competencias.length ? ` · ${previa.competencias.map(rotuloAAAAMM).join(', ')}` : ''})`}
                semPadding
                acoes={
                  <>
                    {r.erros + r.semEmpresa > 0 && (
                      <Botao tamanho="sm" variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => baixarRelatorio(previa.linhas)}>
                        Relatório
                      </Botao>
                    )}
                    <Botao tamanho="sm" variante="sucesso" disabled={r.marcar === 0 || !!resultado || carregando} carregando={carregando} onClick={() => enviar('confirmar')} data-testid="confirmar-sem-movimento">
                      3. Confirmar importação
                    </Botao>
                  </>
                }
              >
                <TabelaResponsiva>
                  <table className="tabela" data-testid="previa-sem-movimento">
                    <thead>
                      <tr>
                        <th>Linha</th>
                        <th>Empresa</th>
                        <th>Competência</th>
                        <th>Resultado</th>
                        <th>Observações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {linhas.slice(0, 500).map((l) => (
                        <tr key={l.linha} className={l.acao === 'ERRO' ? 'bg-perigo-fundo/50' : l.acao === 'SEM_EMPRESA' ? 'bg-atencao-fundo/45' : ''}>
                          <td>{l.linha}</td>
                          <td>
                            {l.empresa ? (
                              <Link to={`/interno/empresas/${l.empresa.id}`} className="link">
                                {l.empresa.razaoSocial}
                              </Link>
                            ) : (
                              <span>{l.razaoSocial || '—'}</span>
                            )}
                            <p className="font-mono text-xs text-texto-secundario">{l.cnpj}</p>
                          </td>
                          <td className="text-sm">{/^\d{4}-\d{2}$/.test(l.competencia) ? rotuloAAAAMM(l.competencia) : l.competencia || '—'}</td>
                          <td>
                            <Badge cor={ROTULO_ACAO[l.acao][1]}>{ROTULO_ACAO[l.acao][0]}</Badge>
                          </td>
                          <td className="text-xs">
                            {l.erros.map((e) => (
                              <p key={e} className="text-perigo">
                                {e}
                              </p>
                            ))}
                            {l.observacao && <p className="text-texto-secundario">{l.observacao}</p>}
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
          <SecaoRecolhida id="formato-sem-movimento" titulo="Formato e regras do arquivo">
            <div className="space-y-1.5 p-4 text-sm break-words text-texto-secundario">
              <p>
                O mesmo que a automação gera: UTF-8 com BOM, separador <code>;</code>, cabeçalho <code>cnpj;razao_social;competencia;situacao</code>.
              </p>
              <p>
                <code>cnpj</code> com 14 dígitos sem máscara · <code>competencia</code> AAAA-MM · <code>situacao</code> = SEM_MOVIMENTO.
              </p>
              <p>Quem não está no arquivo de uma competência teve movimento nela. 3 ou mais competências seguidas sem movimento geram um alerta para a equipe.</p>
              <p>Reimportar o mesmo arquivo não duplica nada. Empresa que não existe no portal vai para o relatório (nada é cadastrado).</p>
            </div>
          </SecaoRecolhida>
        </div>
      </div>
    </>
  );
}
