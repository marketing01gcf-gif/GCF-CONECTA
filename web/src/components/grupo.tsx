import { Link } from 'react-router-dom';
import { siglaGrupo, type GrupoComNumero } from '@shared/grupo';
import { cx } from './ui';

/**
 * D314 — grupo empresarial nas telas da equipe: "G54", com o nome completo ao passar o mouse (e no leitor de tela).
 * Grupo ainda sem número aparece pelo nome. Com `para`, vira link para a ficha do grupo.
 */
export function SiglaGrupo({ grupo, para, className, testid = 'sigla-grupo' }: { grupo: GrupoComNumero; para?: string; className?: string; testid?: string }) {
  const sigla = siglaGrupo(grupo);
  const semNumero = sigla === grupo.nome;
  const conteudo = semNumero ? (
    sigla
  ) : (
    <>
      <span aria-hidden>{sigla}</span>
      <span className="sr-only">
        {sigla}, {grupo.nome}
      </span>
    </>
  );
  const props = { title: semNumero ? undefined : grupo.nome, 'data-testid': testid };
  if (para)
    return (
      <Link to={para} className={cx('link', className)} {...props}>
        {conteudo}
      </Link>
    );
  return (
    <span className={cx(!semNumero && 'cursor-help', className)} {...props}>
      {conteudo}
    </span>
  );
}

/** "G54" ao lado do nome da empresa (listas e cartões). Nada quando a empresa não tem grupo ou o grupo não tem número. */
export function MarcaGrupo({ grupo, className }: { grupo?: GrupoComNumero | null; className?: string }) {
  if (!grupo?.numero) return null;
  return <SiglaGrupo grupo={grupo} className={cx('rounded-sm border border-apoio-borda bg-apoio-fundo px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap text-apoio-texto', className)} testid="marca-grupo" />;
}
