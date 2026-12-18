import { CabecalhoPagina } from '../../components/ui';
import { CatalogoTiposDocumento } from './documentos/DocumentosPadrao';

/**
 * Cadastros → Tipos de documento (Gestora e Admin): a lista do que a equipe pode pedir ao cliente.
 * Não é fixa no código — o sistema só cria alguns tipos genéricos na primeira instalação.
 */
export function TiposDocumento() {
  return (
    <>
      <CabecalhoPagina titulo="Tipos de documento" subtitulo="O que a equipe pode pedir ao cliente. Inative o que não usa: os pedidos já feitos continuam valendo." />
      <div className="max-w-3xl">
        <CatalogoTiposDocumento />
      </div>
    </>
  );
}
