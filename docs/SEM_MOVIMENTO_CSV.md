# Arquivo `sem_movimento.csv` (automação → portal)

Especificação do arquivo que a automação de coleta gera e que a equipe importa em
**Importar sem movimento** (`/interno/movimento/importar`). O portal valida exatamente este formato.

## Formato

| Item | Regra |
|---|---|
| Nome sugerido | `sem_movimento.csv` (a extensão `.csv` é obrigatória) |
| Codificação | **UTF-8 com BOM** (`EF BB BF` no início) |
| Separador | `;` (ponto e vírgula) |
| Quebra de linha | `\r\n` ou `\n` |
| Cabeçalho (1ª linha) | `cnpj;razao_social;competencia;situacao` (exatamente estas quatro colunas) |
| `cnpj` | **14 dígitos, sem máscara** (ex.: `12345678000195`), com dígito verificador válido |
| `razao_social` | Texto livre (só aparece no relatório quando a empresa não existe no portal) |
| `competencia` | `AAAA-MM` (ex.: `2026-11`); não pode ser futura |
| `situacao` | `SEM_MOVIMENTO` (único valor aceito) |
| Linhas | Uma por empresa × competência sem movimento; no máximo 20.000 por arquivo |

Exemplo (dados fictícios):

```
cnpj;razao_social;competencia;situacao
12345678000195;EMPRESA EXEMPLO LTDA;2026-11;SEM_MOVIMENTO
```

## Como o portal interpreta

- **Quem está no arquivo** ficou sem movimento naquela competência.
- **Quem não está no arquivo de uma competência que o arquivo traz** teve movimento nela (a sequência da empresa zera).
  Por isso a automação deve gerar, para cada competência, **todas** as empresas sem movimento — um arquivo parcial zeraria as sequências de quem ficou de fora.
- Reimportar o mesmo arquivo não duplica nada ("Já importado").
- CNPJ que não existe no portal vai para o **relatório da importação**; nenhuma empresa é cadastrada sozinha.
- A marcação feita pela equipe na rotina (com motivo) prevalece sobre o arquivo.
- Linha com erro (CNPJ com máscara ou inválido, competência fora do formato ou futura, situação diferente, linha repetida) não é gravada e aparece na prévia.

## Regra do alerta (interno)

**N competências seguidas sem movimento** (configuração `alertas.semMovimento.meses`, padrão **3**) geram o alerta:
Visão geral (Gestão do escritório), painel (filtro "Sem movimento há N+ meses"), ficha da empresa e aviso ao
responsável fiscal — **uma vez por sequência**. Com `alertas.semMovimento.notificarGestor` ligada (padrão: desligada),
os gestores também são avisados. **O cliente nunca vê nada disto.**
