# Cria atalhos do Tena na area de trabalho e no menu Iniciar.
# O Tena abre numa janela propria (sem a barra do navegador), com o icone do Tena.
$ErrorActionPreference = 'Stop'
$suporte = Split-Path -Parent $MyInvocation.MyCommand.Path
$pasta = Split-Path -Parent $suporte
$html = Join-Path $pasta 'Tena.html'
$icone = Join-Path $suporte 'Tena.ico'
if (-not (Test-Path $html)) { Write-Host 'Nao encontrei o Tena.html ao lado desta pasta.'; exit 1 }

$candidatos = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$navegador = $candidatos | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$url = ([System.Uri]$html).AbsoluteUri
$ws = New-Object -ComObject WScript.Shell
$destinos = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
foreach ($d in $destinos) {
  $lnk = $ws.CreateShortcut((Join-Path $d 'Tena.lnk'))
  if ($navegador) {
    $lnk.TargetPath = $navegador
    $lnk.Arguments = "--app=`"$url`""
  } else {
    $lnk.TargetPath = $html
  }
  $lnk.WorkingDirectory = $pasta
  $lnk.IconLocation = "$icone,0"
  $lnk.Description = 'Tena - suas financas em dia'
  $lnk.Save()
}
Write-Host ''
Write-Host 'Pronto! O atalho "Tena" foi criado na area de trabalho e no menu Iniciar.'
if (-not $navegador) { Write-Host 'Nao encontrei o Edge nem o Chrome: o atalho abre no navegador padrao.' }
Write-Host 'Se mudar a pasta do Tena de lugar, rode este arquivo de novo.'
