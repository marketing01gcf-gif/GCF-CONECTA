# Documentos da apuração por tributação

Levantamento de 18/12/2026, com base no pedido do Dev 1 e em fontes oficiais. Os números entre colchetes levam às fontes no fim do arquivo.

**Já está no sistema** (D408 a D412), em cima do cadastro "Tipos de entrega" do Dev 2 (D506 a D509). As seções 1 e 2 são a base da regra; a 3 e a 4 mostram como era e o que foi feito; a 5 continua em aberto.

## 1. O que o cliente recebe

### Simples Nacional

Todo mês, tudo sai do PGDAS-D. Vence no dia 20 do mês seguinte; sem banco no dia, passa para o próximo dia útil [1].

| Pedido | Nome oficial | Quando existe |
|---|---|---|
| Guia DAS | DAS | depois de transmitir a declaração |
| Recibo | Recibo de entrega da declaração | depois de transmitir |
| Comprovante de declaração | Declaração transmitida (PDF) | depois de transmitir |
| Extrato | Extrato da declaração, com os dados do DAS | depois de transmitir |

### Lucro Presumido e Lucro Real

| Guia | Quem recebe | Vencimento | Fonte |
|---|---|---|---|
| PIS/Cofins (DARF) | todas, **só até a competência 12/2026** | dia 25 do mês seguinte; se não for dia útil, antecipa (em 12/2026 foi para o dia 24) | [2] |
| IRPJ (DARF) | todas | trimestral: último dia útil do mês seguinte ao trimestre, em cota única ou até 3 cotas | [3] |
| CSLL (DARF) | todas | igual ao IRPJ | [4] |
| IRPJ e CSLL por estimativa | Lucro Real anual | todo mês: último dia útil do mês seguinte | [3] |
| ICMS (DARE-MA) | quem é contribuinte do ICMS | dia 20 do mês seguinte; se não for dia útil, passa para o próximo | [5] |
| ISS (DAM) | quem presta serviço | pela lei de cada município; São Luís: dia 12 do mês seguinte | [6] |

### Parcelamentos

O pedido é guia da parcela, extrato e termo em todas as modalidades.

| Modalidade | Guia da parcela | Termo (nome oficial) | Extrato | Vencimento |
|---|---|---|---|---|
| Simples Nacional (Receita) | DAS, liberado a partir do dia 10 | Recibo de Adesão | Extrato do DAS pago, **só depois do pagamento** | último dia útil do mês [7] |
| RELP-SN (Receita) | DAS | Recibo de Adesão | Extrato do DAS pago, **só depois do pagamento** | último dia útil do mês [8] |
| Simplificado (Receita) | DARF na 1ª parcela; **da 2ª em diante, débito em conta** | não confirmado | consulta no e-CAC; nome não confirmado | último dia útil do mês [9] |
| PGFN | DARF, no Regularize | Recibo do parcelamento | não confirmado | último dia útil do mês [10] |
| SEFAZ-MA | DARE | Contrato / Termo de Acordo de Parcelamento | não confirmado | 1ª em até 5 dias; demais, último dia útil do mês [5] [11] |
| ISS São Luís | DAM | não confirmado | não confirmado | não confirmado [12] |

O RELP não aceita adesão nova desde 03/06/2022: só vale para quem já tem [8].

## 2. O que a pesquisa muda na lista

1. **PIS e Cofins acabam.** A partir da competência 01/2027 entram a CBS e o IBS [13]. A última guia de PIS/Cofins vence em janeiro de 2027.
   - De janeiro a outubro de 2027: valor estimado até o último dia útil do mês seguinte. Saldo final da CBS de janeiro a maio, e do IBS de abril e maio, até o último dia útil do segundo mês seguinte; de junho a outubro, até o dia 15 do segundo mês [14].
   - O saldo do IBS de janeiro a março de 2027 pode ser pago até o último dia útil de abril [14].
   - Quem paga o valor inteiro até o último dia útil do mês seguinte não precisa do estimado. O ato vale só até outubro de 2027: a regra de novembro em diante precisa ser conferida [14].
   - A EFD-Contribuições não apura mais PIS e Cofins de operações novas; fica para saldos credores e estoque de abertura (nota técnica 013/2026, lida em site de notícias, não no original).
   - No Simples, CBS e IBS ficam dentro do DAS, menos para quem optou pelo regime regular [15].
2. **ICMS e ISS dependem da atividade,** e não só da tributação. Uma prestadora de serviço do Lucro Presumido pode não ter guia de ICMS. O ISS não estava na lista do regime normal.
3. **IRPJ e CSLL não são mensais** no Presumido. Sem guia no mês, o portal não pode mostrar "faltando".
4. **O termo é um só por parcelamento,** não um por mês. Precisa de um lugar fixo no portal.
5. **O extrato da parcela sai depois do pagamento** no Simples e no RELP: não chega junto com a guia.
6. **No simplificado não há guia todo mês:** o cliente precisa ver "débito em conta em DD/MM".

## 3. Como o sistema estava antes

Datas do catálogo (`server/src/modules/rotinas/catalogo.ts`) comparadas com a regra:

| Rotina | No sistema | Na regra |
|---|---|---|
| Simples / DAS | dia 20, posterga | igual |
| ICMS | **dia 15, antecipa** | dia 20, posterga [5] |
| ISS | **dia 10, posterga** | São Luís: dia 12, posterga [6] |
| Parcelamento | **dia 28, antecipa** | último dia útil do mês |
| PIS/Cofins, CBS, IBS, IRPJ, CSLL | não existem | ver a seção 1 |

São datas sugeridas, que o Administrador pode mudar por empresa. O ajuste de dia útil do vencimento olha só o fim de semana: não vê feriado (`server/src/lib/datas.ts`).

Também faltam:
- os tipos "extrato", "termo" e "declaração" (hoje: guia, cálculo, recibo, relatório e outro);
- a modalidade do parcelamento, que hoje é texto livre na descrição;
- a ligação entre tributação e documentos.

## 4. O que foi feito

1. **Regra no código** (`shared/documentosApuracao.ts`), e não no banco: a lista de documentos por rotina, com o nome que o cliente vê e o momento: junto da guia, depois do pagamento ou uma vez só.
2. **Rotinas novas:** PIS/Cofins (até 12/2026), CBS e IBS (a partir de 01/2027), IRPJ e CSLL (trimestrais, com opção mensal).
3. **Automático no cadastro:** ao escolher a tributação, o sistema já traz as rotinas. Administrador ou Supervisor marca se tem ICMS, ISS e parcelamento e confirma. Mudança de tributação não apaga o histórico.
4. **Parcelamento:** campo de modalidade com as 6 opções, termo guardado uma vez e guia e extrato por mês.
5. **Datas corrigidas** no catálogo. No feriado, só o vencimento que se antecipa anda sozinho; o que se prorroga fica com o ⚠ para conferir.
6. **Tela do cliente:** em cada apuração, a lista dos documentos, cada um com "Disponível" ou "O escritório ainda vai enviar".
7. **Tela do fiscal:** na rotina, o que falta enviar, com "Enviar" e "Não há neste mês".

## 5. A confirmar com a equipe fiscal

- "Comprovante de declaração" é a **declaração transmitida** do PGDAS-D?
- As empresas do Lucro Real apuram por trimestre ou por estimativa mensal?
- Quais clientes do Simples pagam ICMS antecipado ou DIFAL por fora do DAS? O regulamento prevê dia 20 para credenciado na antecipação parcial [5]; a aplicação ao Simples não foi confirmada.
- Como se chamam o extrato e o termo na PGFN, no simplificado, na SEFAZ-MA e na SEMFAZ, e em que tela são emitidos?
- Há clientes com ISS fora de São Luís? Cada município tem a própria data.
- Alguma empresa do Simples optou por pagar CBS e IBS por fora do DAS? O cancelamento dessa opção vai até **20/12/2026** [15].

## Fontes

1. Receita Federal, Manual do PGDAS-D, versão de 13/11/2026, itens 1.4, 6.7 e 6.9: https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/manual_pgdas-d_2018_v4.pdf
2. Receita Federal, Agenda Tributária: https://www.gov.br/receitafederal/pt-br/assuntos/agenda-tributaria/2026/marco/dia-25-03-2026 e https://www.gov.br/receitafederal/pt-br/assuntos/agenda-tributaria/2026/Dezembro/dia-24-12-2026
3. Lei 9.430/1996, arts. 1º, 2º, 5º e 6º: https://www.planalto.gov.br/ccivil_03/leis/l9430.htm ; conferido na agenda de 30/12/2026: https://www.gov.br/receitafederal/pt-br/assuntos/agenda-tributaria/2026/Dezembro/dia-30-12-2026
4. Lei 8.981/1995, art. 57: https://www.planalto.gov.br/ccivil_03/leis/l8981.htm
5. RICMS/MA, Decreto 19.714/2003, arts. 69, 71, 76 a 83, 378 e 380, texto da SEFAZ-MA com alterações de 2026: https://portal.sefaz.ma.gov.br/sgc/api/portal/arquivos/public/identificador?identificador=99eaa3a0-b9c2-44ee-968f-d241aa074ff4
6. São Luís, Decreto 62.046/2025, art. 23: https://diariooficial.saoluis.ma.gov.br/documento/view/47574/decreto-n-62046-de-03-de-dezembro-de-2025 ; o dia 12 também está citado no Decreto 62.200/2026: https://diariooficial.saoluis.ma.gov.br/documento/view/49361
7. Receita Federal, Manual do Parcelamento do Simples Nacional: https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/pagamentos-e-parcelamentos/parcelamento-simples-nacional/manual-do-parcelamento-do-simples-nacional.pdf
8. Receita Federal, Manual do Relp: https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/manual_relp.pdf
9. Receita Federal, Parcelamento Simplificado: https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/pagamentos-e-parcelamentos/parcelamentos-ordinario-e-simplificado/manual-do-parcelamento-rfb-contribuinte-siefpar.pdf
10. PGFN, perguntas sobre parcelamentos (página de 2022): https://www.gov.br/pgfn/pt-br/servicos/perguntas-frequentes/parcelamentos
11. Portaria SEFAZ-MA 311/2019, em site de terceiros: https://www.normasbrasil.com.br/norma/portaria-311-2019-ma_378211.html
12. SEMFAZ São Luís, manual de parcelamento (só o passo a passo): https://www.semfaz.saoluis.ma.gov.br/fckeditor/userfiles/manual_parcelamento_contribuinte_pj_pf.PDF
13. PGFN, CBS: https://www.gov.br/pgfn/pt-br/cidadania-tributaria/por-assunto/cbs/cbs-contribuicao-sobre-bens-e-servicos ; Lei Complementar 214/2025: https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm
14. Ato Conjunto RFB/CGIBS 15/2026: https://cgibs.gov.br/upload/arquivos/202612/16081724-ato-conjunto-rfb-cgibs-15-14-12-dou.pdf
15. Receita Federal, Simples Nacional 2027 (29/09/2026): https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/setembro/simples-nacional-2027-entenda-os-novos-prazos-e-faca-sua-escolha-com-consciencia-e-tranquilidade
