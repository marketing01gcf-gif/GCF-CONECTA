import { hash, verify } from '@node-rs/argon2';
import { erro } from '../../lib/erros';
import { problemasSenha } from '../../../../shared/dominio';

// argon2id com parâmetros recomendados pela OWASP (m=19 MiB, t=2, p=1)
const OPCOES = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function gerarHashSenha(senha: string): Promise<string> {
  return hash(senha, OPCOES);
}

export async function verificarSenha(hashSalvo: string, senha: string): Promise<boolean> {
  try {
    return await verify(hashSalvo, senha);
  } catch {
    return false;
  }
}

let hashFicticio: string | null = null;
/** Hash usado para igualar o tempo de resposta quando o e-mail não existe. */
export async function obterHashFicticio(): Promise<string> {
  if (!hashFicticio) hashFicticio = await gerarHashSenha('senha-ficticia-para-tempo-constante');
  return hashFicticio;
}

export function exigirSenhaForte(senha: string, email?: string) {
  const problemas = problemasSenha(senha);
  if (email && senha.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length >= 4) {
    problemas.push('não conter seu e-mail');
  }
  if (problemas.length > 0) throw erro.requisicao(`A senha deve ${problemas.join(', ')}.`);
}
