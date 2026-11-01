# F3 - Genera el icono de la aplicacion (build/icon.ico).
#
# Dibuja un circulo verde clinico con una cruz blanca de 256x256 y lo envuelve en un
# ICO valido (formato ICONDIR + ICONDIRENTRY + PNG, soportado desde Windows Vista).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts/make-icon.ps1
#
# No necesita dependencias externas: usa System.Drawing (GDI+) y .NET.

Add-Type -AssemblyName System.Drawing

$size = 256
$outDir = Join-Path $PSScriptRoot '..\build'
$outPath = Join-Path $outDir 'icon.ico'

New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# 1. Lienzo transparente con un circulo verde clinico.
$bitmap = New-Object System.Drawing.Bitmap($size, $size)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)

$green = [System.Drawing.Color]::FromArgb(255, 16, 122, 87)
$greenBrush = New-Object System.Drawing.SolidBrush($green)
$graphics.FillEllipse($greenBrush, 8, 8, $size - 16, $size - 16)

# 2. Cruz blanca centrada.
$whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$barThickness = 42
$barLength = 148
$verticalX = [math]::Round(($size - $barThickness) / 2)
$verticalY = [math]::Round(($size - $barLength) / 2)
$graphics.FillRectangle($whiteBrush, $verticalX, $verticalY, $barThickness, $barLength)
$horizontalX = [math]::Round(($size - $barLength) / 2)
$horizontalY = [math]::Round(($size - $barThickness) / 2)
$graphics.FillRectangle($whiteBrush, $horizontalX, $horizontalY, $barLength, $barThickness)

$graphics.Dispose()
$greenBrush.Dispose()
$whiteBrush.Dispose()

# 3. Serializa el dibujo a PNG en memoria.
$memory = New-Object System.IO.MemoryStream
$bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $memory.ToArray()
$memory.Dispose()
$bitmap.Dispose()

# 4. Envuelve el PNG en un ICO de una sola imagen 256x256.
#    ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes) + PNG.
$stream = [System.IO.File]::Create($outPath)
$writer = New-Object System.IO.BinaryWriter($stream)
$writer.Write([UInt16]0)                 # reserved
$writer.Write([UInt16]1)                 # type: 1 = icono
$writer.Write([UInt16]1)                 # numero de imagenes
$writer.Write([Byte]0)                   # ancho 0 = 256
$writer.Write([Byte]0)                   # alto 0 = 256
$writer.Write([Byte]0)                   # colores de paleta
$writer.Write([Byte]0)                   # reservado
$writer.Write([UInt16]1)                 # planos
$writer.Write([UInt16]32)                # bits por pixel
$writer.Write([UInt32]$pngBytes.Length)  # tamano de la imagen
$writer.Write([UInt32]22)                # offset de la imagen (6 + 16)
$writer.Write($pngBytes)
$writer.Flush()
$writer.Close()
$stream.Close()

Write-Host "Icono generado: $outPath ($((Get-Item $outPath).Length) bytes)"
