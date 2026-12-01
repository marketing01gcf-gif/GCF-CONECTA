import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { cnpjValido, formatarCnpj, formatarDataHora, mascararCnpj } from '../../lib/formato';
import { ROTULO_PERFIL_EXTERNO, type PerfilExterno } from '@shared/dominio';
import { Alerta, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, EstadoVazio, TabelaResponsiva } from '../../components/ui';
import { BadgeStatusVinculo } from '../../components/status';

interface MeuVinculo {
  id: string;
  cnpj: string;
  perfil: PerfilExterno;
  status: string;
  motivo: string | null;
  empresa: { id: string; razaoSocial: string } | null;
  criadoEm: string;
}

export function SolicitarAcesso() {
  const [cnpj, setCnpj] = useState('');
  const [codigo, setCodigo] = useState('');
  const [perfil, setPerfil] = useState<PerfilExterno>('RESPONSAVEL');
  const [resultado, setResultado] = useState<{ tipo: 'sucesso' | 'info'; texto: string; aviso?: string | null; empresaId?: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { recarregar } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const vinculos = useQuery({ queryKey: ['cliente', 'vinculos'], queryFn: () => api.get<MeuVinculo[]>('/cliente/vinculos') });
  const cnpjOk = cnpjValido(cnpj);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setResultado(null);
    setEnviando(true);
    try {
      const r = await api.post<{ resultado: 'APROVADO' | 'SOLICITADO'; mensagem: string; avisoCodigo?: string | null; empresaId?: string }>(
        '/cliente/vinculos/solicitar',
        { cnpj, codigo: codigo || null, perfilSolicitado: perfil },
      );
      setResultado({ tipo: r.resultado === 'APROVADO' ? 'sucesso' : 'info', texto: r.mensagem, aviso: r.avisoCodigo, empresaId: r.empresaId });
      setCnpj('');
      setCodigo('');
      await Promise.all([recarregar(), qc.invalidateQueries({ queryKey: ['cliente'] })]);
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <CabecalhoPagina titulo="Solicitar acesso a uma empresa" subtitulo="Informe o CNPJ da empresa que você deseja acompanhar." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Cartao className="lg:col-span-2" titulo="Nova solicitação">
          <form onSubmit={enviar} className="space-y-4">
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
            {resultado && (
              <Alerta tipo={resultado.tipo}>
                {resultado.texto}
                {resultado.aviso && <p className="mt-1 text-amber-800">{resultado.aviso}</p>}
                {resultado.empresaId && (
                  <Botao tamanho="sm" className="mt-2" onClick={() => navigate(`/empresas/${resultado.empresaId}`)}>
                    Abrir empresa
                  </Botao>
                )}
              </Alerta>
            )}
            <Campo
              rotulo="CNPJ"
              inputMode="text"
              placeholder="00.000.000/0000-00"
              value={cnpj}
              onChange={(e) => setCnpj(mascararCnpj(e.target.value))}
              erro={cnpj.length >= 18 && !cnpjOk ? 'CNPJ inválido. Confira os dígitos.' : null}
              obrigatorio
            />
            <CampoSelect rotulo="Qual é a sua função na empresa?" value={perfil} onChange={(e) => setPerfil(e.target.value as PerfilExterno)}>
              <option value="RESPONSAVEL">{ROTULO_PERFIL_EXTERNO.RESPONSAVEL} (acesso completo)</option>
              <option value="FINANCEIRO">{ROTULO_PERFIL_EXTERNO.FINANCEIRO} (guias e vencimentos)</option>
              <option value="ADMINISTRATIVO">{ROTULO_PERFIL_EXTERNO.ADMINISTRATIVO} (envio de documentos)</option>
              <option value="ADMIN_GRUPO">{ROTULO_PERFIL_EXTERNO.ADMIN_GRUPO} (todas as empresas do grupo)</option>
            </CampoSelect>
            <Campo
              rotulo="Código de convite (opcional)"
              placeholder="GCF-XXXX-XXXX"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              ajuda="Se o escritório enviou um código, o acesso é liberado na hora. Sem código, o pedido passa pela aprovação do escritório."
            />
            <Botao type="submit" className="w-full" carregando={enviando} disabled={!cnpjOk}>
              Solicitar acesso
            </Botao>
          </form>
        </Cartao>

        <Cartao className="lg:col-span-3" titulo="Minhas solicitações e acessos" semPadding>
          {vinculos.isLoading ? (
            <Carregando />
          ) : (vinculos.data ?? []).length === 0 ? (
            <EstadoVazio titulo="Nenhuma solicitação ainda" />
          ) : (
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>CNPJ / Empresa</th>
                    <th>Perfil</th>
                    <th>Situação</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vinculos.data!.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <p className="font-mono text-xs">{formatarCnpj(v.cnpj)}</p>
                        {v.empresa && <p className="font-medium text-slate-800">{v.empresa.razaoSocial}</p>}
                        {v.motivo && <p className="text-xs text-red-700">Motivo: {v.motivo}</p>}
                      </td>
                      <td>{ROTULO_PERFIL_EXTERNO[v.perfil]}</td>
                      <td>
                        <BadgeStatusVinculo status={v.status} />
                      </td>
                      <td className="whitespace-nowrap">{formatarDataHora(v.criadoEm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
          )}
        </Cartao>
      </div>
    </>
  );
}
