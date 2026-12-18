import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import { env } from '../../config/env';

/**
 * Abstração de armazenamento de arquivos. Hoje: disco local (pasta fora do
 * diretório público). Para usar S3/compatível, implemente esta interface e
 * troque a instância exportada em `storage`.
 */
export interface StorageService {
  /** Grava o conteúdo e devolve a chave (nome aleatório, sem relação com o nome original). */
  salvar(conteudo: Buffer): Promise<string>;
  abrir(chave: string): Promise<Readable>;
  remover(chave: string): Promise<void>;
  existe(chave: string): Promise<boolean>;
}

const CHAVE_VALIDA = /^\d{4}\/\d{2}\/[a-f0-9]{48}$/;

export class StorageDisco implements StorageService {
  constructor(private readonly raiz: string) {}

  private caminho(chave: string): string {
    if (!CHAVE_VALIDA.test(chave)) throw new Error('Chave de armazenamento inválida');
    const completo = path.resolve(this.raiz, chave);
    if (!completo.startsWith(path.resolve(this.raiz) + path.sep)) throw new Error('Caminho fora do armazenamento');
    return completo;
  }

  async salvar(conteudo: Buffer): Promise<string> {
    const agora = new Date();
    const chave = `${agora.getUTCFullYear()}/${String(agora.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomBytes(24).toString('hex')}`;
    const destino = this.caminho(chave);
    await fsp.mkdir(path.dirname(destino), { recursive: true });
    await fsp.writeFile(destino, conteudo, { flag: 'wx', mode: 0o600 });
    return chave;
  }

  async abrir(chave: string): Promise<Readable> {
    const c = this.caminho(chave);
    await fsp.access(c, fs.constants.R_OK);
    return fs.createReadStream(c);
  }

  async remover(chave: string): Promise<void> {
    await fsp.rm(this.caminho(chave), { force: true });
  }

  async existe(chave: string): Promise<boolean> {
    try {
      await fsp.access(this.caminho(chave));
      return true;
    } catch {
      return false;
    }
  }
}

export const storage: StorageService = new StorageDisco(env.STORAGE_DIR);
