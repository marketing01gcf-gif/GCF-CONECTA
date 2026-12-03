# Teste de volume (Bloco 9)

Gerado por `npm run volume` em 03/12/2026, 19:40:06. **Dados 100% sintéticos** (banco próprio `prisma/volume.db`, fora do git).

## Volume

| Item | Quantidade |
|---|---|
| empresas | 60 |
| usuarios | 186 |
| competencias | 24 |
| rotinas | 4.320 |
| solicitacoes | 4.320 |
| entregas | 4.140 |
| arquivos | 4.140 |
| notificacoes | 6.692 |
| auditoria | 30.032 |

60 empresas × 24 competências × 3 usuários por empresa (Responsável, Financeiro, Administrativo), 3 rotinas por empresa, guias disponibilizadas em todas as competências passadas, 20 notificações por usuário e 30.000 registros de auditoria.

## Tempo das telas principais (meta: abaixo de 2 s)

Medido no navegador (Chromium), com o build de produção servido pelo próprio Node na mesma máquina: do pedido da tela até ela estar pronta (título desenhado e nenhum "Carregando..."). Três medições por tela; a primeira inclui carregar o código da tela.

| Tela | Perfil | Medições (ms) | Mediana (ms) | Situação |
|---|---|---|---|---|
| Painel (todas as carteiras, 11/2026) | gestor@volume.local | 545 / 447 / 446 | **447** | OK |
| Painel com filtro "sem movimento" | gestor@volume.local | 430 / 419 / 425 | **425** | OK |
| Visão geral | gestor@volume.local | 639 / 616 / 600 | **616** | OK |
| Empresas (lista) | gestor@volume.local | 421 / 415 / 406 | **415** | OK |
| Ficha da empresa | gestor@volume.local | 415 / 418 / 402 | **415** | OK |
| Rotina (execução) | gestor@volume.local | 407 / 433 / 417 | **417** | OK |
| Documentos (fila) | gestor@volume.local | 395 / 400 / 401 | **400** | OK |
| Conferir guias | gestor@volume.local | 410 / 382 / 401 | **401** | OK |
| Indicadores | gestor@volume.local | 716 / 599 / 605 | **605** | OK |
| Auditoria | gestor@volume.local | 404 / 403 / 402 | **403** | OK |
| Notificações | gestor@volume.local | 82 / 111 / 88 | **88** | OK |
| Painel (carteira do fiscal) | fiscal1@volume.local | 497 / 443 / 448 | **448** | OK |
| Saúde do sistema | admin@volume.local | 468 / 385 / 403 | **403** | OK |
| Cliente: painel da empresa | responsavel@volume07.local | 213 / 149 / 151 | **151** | OK |
| Cliente: central de documentos | responsavel@volume07.local | 124 / 115 / 100 | **115** | OK |
| Cliente: calendário | responsavel@volume07.local | 98 / 81 / 84 | **84** | OK |

**Todas as telas abaixo da meta.**

Como repetir: `npm run build && npm run volume` (recria o banco) ou `npm run volume -- --so-medir`.
