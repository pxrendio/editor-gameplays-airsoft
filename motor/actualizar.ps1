# Actualiza el editor a la ultima version publicada en GitHub (rama main).
# Solo sustituye el programa (motor\app, motor\config, scripts y textos).
# NO toca: proyectos (tus partidas), musica, motor\python, motor\ffmpeg, motor\whisper.
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$motor = Split-Path -Parent $MyInvocation.MyCommand.Path
$raiz = Split-Path -Parent $motor
$tmp = Join-Path $motor '_descargas'
$url = 'https://github.com/pxrendio/editor-gameplays-airsoft/archive/refs/heads/main.zip'

function Version($carpeta) {
  $f = Join-Path $carpeta 'motor\app\server.py'
  if (Test-Path $f) {
    $m = Select-String -Path $f -Pattern "VERSION = '([^']+)'" | Select-Object -First 1
    if ($m) { return $m.Matches[0].Groups[1].Value }
  }
  return '?'
}

Write-Host ""
Write-Host "============================================================"
Write-Host "  Actualizar el Editor de Gameplays"
Write-Host "  Tus partidas, tu musica y la instalacion NO se tocan."
Write-Host "============================================================"
Write-Host ""

# 1) el editor tiene que estar cerrado
$abierto = $false
foreach ($puerto in 8765..8770) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $puerto); $c.Close(); $abierto = $true } catch {}
}
if ($abierto) {
  Write-Host "El editor esta abierto. Cierra su ventana negra y pulsa una tecla para seguir." -ForegroundColor Yellow
  [void][Console]::ReadKey($true)
}

$antes = Version $raiz
Write-Host "Version instalada: $antes"
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp 'actualizacion.zip'
$ext = Join-Path $tmp 'actualizacion'
if (Test-Path $ext) { Remove-Item $ext -Recurse -Force }

try {
  Write-Host "Descargando la ultima version..."
  & curl.exe -L --fail --retry 3 -s -o $zip $url
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $zip)) { throw 'curl' }
} catch {
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
}
Expand-Archive -Path $zip -DestinationPath $ext -Force
$nuevo = Get-ChildItem $ext -Directory | Select-Object -First 1
if (-not $nuevo -or -not (Test-Path (Join-Path $nuevo.FullName 'motor\app\server.py'))) {
  throw "La descarga no parece el editor. Vuelve a intentarlo mas tarde."
}
$despues = Version $nuevo.FullName
Write-Host "Ultima version: $despues"

# 2) copia de seguridad del programa actual (por si hay que volver atras)
$copia = Join-Path $motor ('_version_anterior_' + $antes)
if (Test-Path (Join-Path $motor 'app')) {
  if (Test-Path $copia) { Remove-Item $copia -Recurse -Force }
  New-Item -ItemType Directory -Force $copia | Out-Null
  Copy-Item (Join-Path $motor 'app') $copia -Recurse -Force
  if (Test-Path (Join-Path $motor 'config')) { Copy-Item (Join-Path $motor 'config') $copia -Recurse -Force }
}

# 3) sustituir el programa
$appNueva = Join-Path $nuevo.FullName 'motor\app'
Remove-Item (Join-Path $motor 'app') -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item $appNueva (Join-Path $motor 'app') -Recurse -Force
New-Item -ItemType Directory -Force (Join-Path $motor 'config') | Out-Null
Copy-Item (Join-Path $nuevo.FullName 'motor\config\*') (Join-Path $motor 'config') -Recurse -Force
foreach ($f in @('motor\preparar.ps1', 'motor\REPARAR_INSTALACION.bat', 'motor\COMO_ESTA_HECHO.md', 'motor\actualizar.ps1',
                 'ABRIR_EDITOR.bat', 'LEEME.md', 'CAMBIOS.md', 'LICENSE', 'TERCEROS.md', 'README.md')) {
  $src = Join-Path $nuevo.FullName $f
  if (Test-Path $src) { Copy-Item $src (Join-Path $raiz $f) -Force }
}
foreach ($d in @('proyectos', 'musica')) { New-Item -ItemType Directory -Force (Join-Path $raiz $d) | Out-Null }
try {
  Get-ChildItem -Path (Join-Path $motor 'app') -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
  Get-ChildItem -Path $raiz, $motor -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
} catch {}
Remove-Item $ext -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item $zip -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Listo: $antes -> $despues" -ForegroundColor Green
Write-Host "Abre el editor con ABRIR_EDITOR.bat. Tus partidas siguen ahi."
Write-Host "(Copia del programa anterior en motor\_version_anterior_$antes)"
