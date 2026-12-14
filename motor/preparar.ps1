# Prepara el editor la primera vez: descarga Python portatil y ffmpeg DENTRO del disco.
# No instala nada en Windows ni necesita administrador.
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$motor = Split-Path -Parent $MyInvocation.MyCommand.Path
$py = Join-Path $motor 'python'
$ff = Join-Path $motor 'ffmpeg'
$tmp = Join-Path $motor '_descargas'
New-Item -ItemType Directory -Force $tmp | Out-Null

# Quitar la marca de "descargado de internet" a los archivos del editor (evita avisos de Windows)
try { Get-ChildItem -Path (Split-Path -Parent $motor) -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue } catch {}

Write-Host ""
Write-Host "============================================================"
Write-Host "  Preparando el Editor de Gameplays (solo la primera vez)"
Write-Host "  Descarga unos 120 MB. No cierres esta ventana."
Write-Host "============================================================"

function Bajar($urls, $destino) {
  foreach ($u in $urls) {
    Write-Host ""
    Write-Host "Descargando $u"
    try {
      & curl.exe -L --fail --retry 3 -o $destino $u
      if ($LASTEXITCODE -eq 0 -and (Test-Path $destino) -and ((Get-Item $destino).Length -gt 1000000)) { return }
    } catch {}
    try {
      $ProgressPreference = 'SilentlyContinue'
      Invoke-WebRequest -Uri $u -OutFile $destino -UseBasicParsing
      if ((Get-Item $destino).Length -gt 1000000) { return }
    } catch { Write-Host "  fallo: $($_.Exception.Message)" }
  }
  throw "No he podido descargar $destino. Comprueba la conexion a internet."
}

function Descomprimir($zip, $destino) {
  # Expand-Archive solo acepta .zip
  if (-not $zip.EndsWith('.zip')) { Copy-Item $zip "$zip.zip" -Force; $zip = "$zip.zip" }
  Expand-Archive -Path $zip -DestinationPath $destino -Force
}

# 1) Python portatil
if (-not (Test-Path (Join-Path $py 'python.exe'))) {
  Write-Host "[1/3] Python portatil (unos 11 MB)"
  Bajar @('https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip') (Join-Path $tmp 'python.zip')
  Descomprimir (Join-Path $tmp 'python.zip') $py
  $pth = Get-ChildItem $py -Filter 'python*._pth' | Select-Object -First 1
  Add-Content -Path $pth.FullName -Value "Lib\site-packages"
} else { Write-Host "[1/3] Python ya esta" }

# 2) numpy (viene dentro de la carpeta paquetes, no se descarga)
$sp = Join-Path $py 'Lib\site-packages'
if (-not (Test-Path (Join-Path $sp 'numpy'))) {
  Write-Host "[2/3] numpy (calculos de audio)"
  New-Item -ItemType Directory -Force $sp | Out-Null
  $whl = Get-ChildItem (Join-Path $motor 'paquetes') -Filter 'numpy-*.whl' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($whl) { Copy-Item $whl.FullName (Join-Path $tmp 'numpy.zip') -Force }
  else {
    Bajar @('https://files.pythonhosted.org/packages/36/fa/8c9210162ca1b88529ab76b41ba02d433fd54fecaf6feb70ef9f124683f1/numpy-2.2.6-cp312-cp312-win_amd64.whl') (Join-Path $tmp 'numpy.zip')
    $h = (Get-FileHash (Join-Path $tmp 'numpy.zip') -Algorithm SHA256).Hash.ToLower()
    if ($h -ne 'c1f9540be57940698ed329904db803cf7a402f3fc200bfe599334c9bd84a40b2') { throw "La descarga de numpy no es correcta. Vuelve a intentarlo." }
  }
  Expand-Archive -Path (Join-Path $tmp 'numpy.zip') -DestinationPath $sp -Force
} else { Write-Host "[2/3] numpy ya esta" }

# 3) ffmpeg
if (-not (Test-Path (Join-Path $ff 'ffmpeg.exe'))) {
  Write-Host "[3/3] ffmpeg (unos 100 MB, puede tardar)"
  Bajar @('https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
          'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip') (Join-Path $tmp 'ffmpeg.zip')
  $ext = Join-Path $tmp 'ffmpeg_x'
  Descomprimir (Join-Path $tmp 'ffmpeg.zip') $ext
  New-Item -ItemType Directory -Force $ff | Out-Null
  foreach ($n in @('ffmpeg.exe', 'ffprobe.exe')) {
    $f = Get-ChildItem $ext -Recurse -Filter $n | Select-Object -First 1
    Copy-Item $f.FullName (Join-Path $ff $n) -Force
  }
} else { Write-Host "[3/3] ffmpeg ya esta" }

Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

# comprobacion final
& (Join-Path $py 'python.exe') -c "import numpy; print('numpy', numpy.__version__, 'OK')"
& (Join-Path $ff 'ffmpeg.exe') -hide_banner -version | Select-Object -First 1
Write-Host ""
Write-Host "LISTO. A partir de ahora se abre directamente."
