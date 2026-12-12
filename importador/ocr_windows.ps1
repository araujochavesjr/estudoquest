param(
    [Parameter(Mandatory = $true)]
    [string]$InputDirectory,

    [string]$Language = "pt-BR"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation``1"
})[0]

if ($null -eq $asTaskGeneric) {
    throw "Nao foi possivel preparar o OCR nativo do Windows."
}

function Await-WinRt($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

$engine = $null

foreach ($tag in @($Language, "pt", "pt-PT")) {
    if ($null -ne $engine) {
        break
    }

    $idioma = [Windows.Globalization.Language]::new($tag)
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($idioma)
}

if ($null -eq $engine) {
    throw "O OCR em portugues nao esta instalado no Windows. Instale o pacote de idioma Portugues (Brasil) em Configuracoes > Hora e idioma > Idioma."
}

$paginas = @()
$arquivos = Get-ChildItem -LiteralPath $InputDirectory -Filter "*.png" | Sort-Object Name

foreach ($arquivo in $arquivos) {
    $storageFile = Await-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($arquivo.FullName)) ([Windows.Storage.StorageFile])
    $stream = Await-WinRt ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $resultado = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

    $linhas = @()

    foreach ($linha in $resultado.Lines) {
        $palavras = @()

        foreach ($palavra in $linha.Words) {
            $retangulo = $palavra.BoundingRect

            $palavras += [pscustomobject]@{
                texto = $palavra.Text
                x0 = [double]$retangulo.X
                y0 = [double]$retangulo.Y
                x1 = [double]($retangulo.X + $retangulo.Width)
                y1 = [double]($retangulo.Y + $retangulo.Height)
            }
        }

        $linhas += [pscustomobject]@{
            texto = $linha.Text
            palavras = $palavras
        }
    }

    $paginas += [pscustomobject]@{
        pagina = $paginas.Count + 1
        largura = [double]$decoder.PixelWidth
        altura = [double]$decoder.PixelHeight
        linhas = $linhas
    }

    $bitmap.Dispose()
    $stream.Dispose()
}

[pscustomobject]@{ paginas = $paginas } | ConvertTo-Json -Depth 8 -Compress
