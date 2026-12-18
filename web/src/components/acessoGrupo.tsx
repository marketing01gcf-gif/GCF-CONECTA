import { Eye } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { Alerta, Botao, Modal } from './ui';

/** D354 — uma empresa e as pessoas (do lado do cliente) que passarão a vê-la pelo grupo. */
export interface AcessoPorGrupo {
  empresa: { id: string | null; razaoSocial: string };
  pessoas: { id: string; nome: string }[];
}

/** Reconhece a resposta 409 GRUPO_COM_ACESSO da API. */
export function extrairAcessoGrupo(e: unknown): AcessoPorGrupo[] | null {
  if (!(e instanceof ErroApi) || e.codigo !== 'GRUPO_COM_ACESSO') return null;
  return (e.detalhes as { acessos?: AcessoPorGrupo[] } | undefined)?.acessos ?? [];
}

/** Confirmação antes de pôr a empresa no grupo: quem passará a ver os dados de qual empresa. */
export function ModalAcessoGrupo({ acessos, carregando, erro, aoVoltar, aoConfirmar }: { acessos: AcessoPorGrupo[]; carregando?: boolean; erro?: string | null; aoVoltar: () => void; aoConfirmar: () => void }) {
  const uma = acessos.length === 1;
  return (
    <Modal
      aberto
      aoFechar={aoVoltar}
      titulo={
        <span className="inline-flex items-center gap-2">
          <Eye className="h-5 w-5" /> Quem passará a ver os dados
        </span>
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={aoVoltar}>
            Voltar
          </Botao>
          <Botao carregando={carregando} onClick={aoConfirmar}>
            Confirmar e salvar
          </Botao>
        </>
      }
    >
      <div className="space-y-3" data-testid="acesso-grupo">
        <p className="text-sm text-texto">{uma ? 'Estas pessoas passarão a ver esta empresa:' : 'Estas pessoas passarão a ver estas empresas:'}</p>
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {acessos.map((a) => (
            <li key={a.empresa.id ?? a.empresa.razaoSocial} className="rounded-lg border border-borda p-3" data-testid="acesso-grupo-empresa">
              <p className="text-sm font-semibold text-texto">{a.empresa.razaoSocial}</p>
              <p className="text-sm text-texto-secundario">{a.pessoas.map((p) => p.nome).join(', ')}</p>
            </li>
          ))}
        </ul>
        <Alerta tipo="aviso">O Administrador do grupo vê tudo das empresas do grupo: rotinas, documentos e guias. Se as empresas não são do mesmo cliente, volte e deixe a empresa fora do grupo.</Alerta>
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
      </div>
    </Modal>
  );
}
