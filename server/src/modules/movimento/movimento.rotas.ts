import { Router } from 'express';
import { erro } from '../../lib/erros';
import { requireCap } from '../../middleware/autenticacao';
import { validar, z } from '../../lib/validacao';
import { receberArquivo, sanitizarNome } from '../arquivos/upload';
import { exigirOperacao } from '../rotinas/execucao.service';
import * as movimento from './semMovimento.service';

/** 8.11 — Empresa sem movimento (montado em /api/interno; nada disto existe na API do cliente). */
export const rotasMovimento = Router();

rotasMovimento.get('/movimento/importacao/modelo', requireCap('demanda.importar'), (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="sem_movimento.csv"');
  res.send(movimento.gerarModeloSemMovimento());
});

function arquivo(req: Express.Request) {
  const f = req.file;
  if (!f) throw erro.requisicao('Selecione o arquivo sem_movimento.csv.');
  return { conteudo: f.buffer, nome: sanitizarNome(f.originalname) };
}

rotasMovimento.post('/movimento/importacao/previa', requireCap('demanda.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = arquivo(req);
  res.json(await movimento.previaSemMovimento(conteudo, nome));
});

rotasMovimento.post('/movimento/importacao/confirmar', requireCap('demanda.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = arquivo(req);
  res.json(await movimento.confirmarSemMovimento(req, conteudo, nome));
});

/** Marcar/desmarcar "sem movimento" na rotina da competência (carteira; motivo obrigatório; auditado). */
rotasMovimento.post('/rotinas/:id/movimento', requireCap('rotina.alterarStatus'), async (req, res) => {
  const { semMovimento, motivo } = validar(
    z.object({ semMovimento: z.boolean(), motivo: z.string().trim().min(5, 'Informe o motivo (mínimo de 5 caracteres)').max(500) }),
    req.body,
  );
  const rc = await exigirOperacao(req, String(req.params.id));
  res.json(await movimento.marcarManual(req, rc, semMovimento, motivo));
});
