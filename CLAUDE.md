# GCF Conecta

Portal em que o cliente do GCF acompanha as rotinas fiscais, envia documentos e recebe guias; a equipe do GCF usa o mesmo sistema por dentro.

Leia antes de começar:
- @docs/DIVISAO.md (quem faz o quê e como evitar conflito)
- @docs/MEMORIA.md (contexto, perfis, regras e decisões)
- `docs/CONTINUAR.md` (ponto de parada) e `DECISOES.md`

Em caso de conflito, mandam o código, o git log, `DECISOES.md` e `docs/CONTINUAR.md`.

## Antes de mexer

1. Pergunte à pessoa qual é a área dela em `docs/DIVISAO.md`, se ainda não souber.
2. Trabalhe só nessa área. Se precisar mudar algo de outra área ou da parte comum, avise e combine antes.
3. Nunca trabalhe direto na `main`: um ramo por item.

## Regras que nunca podem ser quebradas

- **Isolamento:** cada empresa só vê e altera o que é dela. Recurso de outra empresa, ou de outra carteira de fiscal, responde 404. Toda rota nova de `/api/cliente` entra na varredura de isolamento.
- **Dados:** nenhum dado real de cliente em código, testes, seed, prints, docs ou git. Só dados sintéticos.
- **Este repositório é público:** tudo que entra em commit, pull request, issue ou print fica visível para qualquer pessoa, e o histórico guarda mesmo depois de apagar. Confira o `git diff` antes de cada envio.
- **Nunca commitar:** `.env`, `*.db`, `storage*`, `backups-*`, `pacote/`, `amostras-das/`, `referencia-layout/`, prints, `.vscode/`, senhas e chaves.
- **Banco:** migrations só aditivas. Sem `prisma migrate reset` / `db:reset` sem autorização do T.I.
- **Processos:** reiniciar só com `npm run dev:reiniciar`, nunca com teste rodando. Nunca matar todos os `node.exe`.
- **Dependências:** sem `npm audit fix --force`; não atualizar Prisma nem npm.
- **E-mails:** não mudar o texto dos modelos (`templates.ts`).
- **PWA, manifest e `theme-color`:** só quem cuida do app do cliente mexe.

## Antes de dar por pronto

- Cada correção leva um teste que falhava antes e passa depois.
- `npm run typecheck`, `npm test`, `npm run contraste` e o e2e dos roteiros afetados. No fim de um lote, `npm run e2e` completo.
- Um commit por item. Trabalho pela metade leva `WIP:` no início da mensagem.
- Atualize a sua parte em `docs/CONTINUAR.md`.

## Como responder

Sempre em português do Brasil, com texto simples e curto. O resumo final diz o que mudou para o cliente, para o fiscal e para a gestora.
