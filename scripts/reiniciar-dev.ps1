<#
  Reinicia o ambiente de desenvolvimento do Portal  ->  npm run dev:reiniciar

  1. Encerra SOMENTE os processos node.exe que executam arquivos deste projeto
     (linha de comando contendo "<projeto>\node_modules\" ou "<projeto>\dist\") e os
     processos "npm run ..." que os iniciaram. Nunca encerra os demais node.exe
     (o Claude Code, por exemplo, também roda em Node).
  2. Apaga os temporários do engine do Prisma (node_modules\.prisma\client\*.tmp*).
  3. Roda "npx prisma generate".
  4. Sobe "npm run dev" neste terminal.

  Opções (depois de "--"):
    npm run dev:reiniciar -- -NovaJanela   sobe o "npm run dev" em outra janela do PowerShell
    npm run dev:reiniciar -- -SemIniciar   só encerra, limpa e gera o Prisma Client
    npm run dev:reiniciar -- -Simular      só lista os processos que seriam encerrados
#>
param(
  [switch]$Simular,
  [switch]$SemIniciar,
  [switch]$NovaJanela
)

$ErrorActionPreference = 'Continue'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path.TrimEnd('\')
Set-Location -LiteralPath $raiz
Write-Host "[reiniciar-dev] Projeto: $raiz"

$marcadores = @(
  "$raiz\node_modules\",
  "$raiz\dist\",
  $raiz.Replace('\', '/') + '/node_modules/',
  $raiz.Replace('\', '/') + '/dist/'
)

function Test-DoProjeto([string]$linha) {
  if (-not $linha) { return $false }
  foreach ($m in $marcadores) {
    if ($linha.IndexOf($m, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  }
  return $false
}

function Get-PaiReal($porId, $filho) {
  # O Windows reutiliza PIDs: só é "pai" quem foi criado ANTES do filho.
  $pai = $porId[[int]$filho.ParentProcessId]
  if (-not $pai) { return $null }
  if ($pai.CreationDate -and $filho.CreationDate -and $pai.CreationDate -gt $filho.CreationDate) { return $null }
  return $pai
}

function Get-ProcessosDoProjeto {
  $todos = @(Get-CimInstance Win32_Process)
  $porId = @{}
  foreach ($p in $todos) { $porId[[int]$p.ProcessId] = $p }

  # Nunca encerrar este script nem quem o chamou (ex.: o "npm run dev:reiniciar" do terminal)
  $protegidos = @{ [int]$PID = $true }
  $atual = $porId[[int]$PID]
  for ($nivel = 0; $nivel -lt 12 -and $atual; $nivel++) {
    $atual = Get-PaiReal $porId $atual
    if ($atual) { $protegidos[[int]$atual.ProcessId] = $true }
  }

  $alvos = @{}
  foreach ($p in $todos) {
    if ($p.Name -ne 'node.exe' -or $protegidos.ContainsKey([int]$p.ProcessId)) { continue }
    if (-not (Test-DoProjeto $p.CommandLine)) { continue }
    $alvos[[int]$p.ProcessId] = $p
    # Sobe pela árvore (atravessando o cmd.exe usado pelo npm): os "npm run ..." (npm-cli.js)
    # que iniciaram este processo também são encerrados. Para em qualquer outro programa.
    $filho = $p
    $pai = Get-PaiReal $porId $filho
    for ($nivel = 0; $nivel -lt 8 -and $pai; $nivel++) {
      if ($protegidos.ContainsKey([int]$pai.ProcessId)) { break }
      if ($pai.Name -eq 'cmd.exe') {
        # apenas atravessa
      } elseif ($pai.Name -eq 'node.exe' -and $pai.CommandLine -and ($pai.CommandLine -match 'npm-cli\.js"?\s+run\s+(dev|e2e|seed|test)')) {
        $alvos[[int]$pai.ProcessId] = $pai
      } else {
        break
      }
      $filho = $pai
      $pai = Get-PaiReal $porId $filho
    }
  }
  return @($alvos.Values)
}

# 1. Encerrar processos do projeto
$processos = Get-ProcessosDoProjeto
if ($Simular) {
  Write-Host ('[reiniciar-dev] Simulação: {0} processo(s) seriam encerrados.' -f $processos.Count)
  foreach ($p in $processos) { Write-Host ('  PID {0} (pai {1}): {2}' -f $p.ProcessId, $p.ParentProcessId, $p.CommandLine) }
  exit 0
}
if ($processos.Count -eq 0) {
  Write-Host '[reiniciar-dev] Nenhum processo Node deste projeto em execução.'
} else {
  foreach ($p in $processos) {
    $linha = $p.CommandLine
    if ($linha.Length -gt 110) { $linha = $linha.Substring(0, 110) + '...' }
    Write-Host ("[reiniciar-dev] Encerrando PID {0}: {1}" -f $p.ProcessId, $linha)
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch { }
  }
  for ($i = 0; $i -lt 30; $i++) {
    if ((Get-ProcessosDoProjeto).Count -eq 0) { break }
    Start-Sleep -Milliseconds 500
  }
  $restantes = Get-ProcessosDoProjeto
  if ($restantes.Count -gt 0) {
    Write-Host ("[reiniciar-dev] Atenção: ainda há {0} processo(s) do projeto em execução." -f $restantes.Count) -ForegroundColor Yellow
  }
}

# 2. Temporários do engine do Prisma
$tmp = @(Get-ChildItem -LiteralPath (Join-Path $raiz 'node_modules\.prisma\client') -Filter '*.tmp*' -ErrorAction SilentlyContinue)
foreach ($t in $tmp) { Remove-Item -LiteralPath $t.FullName -Force -ErrorAction SilentlyContinue }
if ($tmp.Count -gt 0) { Write-Host ("[reiniciar-dev] {0} arquivo(s) temporário(s) do Prisma removido(s)." -f $tmp.Count) }

# 3. Prisma Client (com novas tentativas, caso algum arquivo ainda esteja sendo liberado)
$ok = $false
for ($tentativa = 1; $tentativa -le 3; $tentativa++) {
  Write-Host "[reiniciar-dev] npx prisma generate (tentativa $tentativa)..."
  & npx prisma generate
  if ($LASTEXITCODE -eq 0) { $ok = $true; break }
  Get-ChildItem -LiteralPath (Join-Path $raiz 'node_modules\.prisma\client') -Filter '*.tmp*' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
if (-not $ok) {
  Write-Host '[reiniciar-dev] Falha ao gerar o Prisma Client. Verifique se outro programa está usando a pasta node_modules\.prisma.' -ForegroundColor Red
  exit 1
}

# 4. Servidor de desenvolvimento
if ($SemIniciar) {
  Write-Host '[reiniciar-dev] Concluído (servidor não iniciado: -SemIniciar).'
  exit 0
}
if ($NovaJanela) {
  Start-Process -FilePath 'powershell.exe' -WorkingDirectory $raiz -ArgumentList @('-NoExit', '-NoProfile', '-Command', 'npm run dev')
  Write-Host '[reiniciar-dev] "npm run dev" iniciado em outra janela.'
  exit 0
}
Write-Host '[reiniciar-dev] Subindo "npm run dev"...'
& npm run dev
exit $LASTEXITCODE
