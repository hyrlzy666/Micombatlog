$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $app = & .\runtime\node.exe tools/stage-windows.mjs --release
    if ($LASTEXITCODE -ne 0) { throw 'Staging failed' }
    $stage = Split-Path -Parent $app
    $build = Split-Path -Parent $stage
    $dist = Join-Path $root 'dist'
    [void][IO.Directory]::CreateDirectory($dist)
    $zipName = 'RaidLedger-Portable-x64.zip'
    $exeName = 'RaidLedger-Setup-x64.exe'
    $zip = Join-Path $build $zipName
    $installer = Join-Path $build $exeName
    $launcher = Join-Path $stage 'RaidLedger.exe'
    $ico = Join-Path $build 'crest.ico'

    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # Produce a multi-size Windows icon from the shield geometry in public/crest.svg.
    $images = @()
    $sizes = @(16,24,32,48,64,128,256)
    foreach ($size in $sizes) {
        $bitmap = [Drawing.Bitmap]::new($size,$size)
        $g = [Drawing.Graphics]::FromImage($bitmap)
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.ScaleTransform($size/54.0,$size/54.0)
        $g.TranslateTransform(3,0)
        $shield = [Drawing.Point[]]@('24,3','44,10','41,34','24,50','7,34','4,10')
        $gold = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(243,206,141))
        $brown = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(50,42,37))
        $border = [Drawing.Pen]::new($gold,2.6)
        $g.FillPolygon($brown,$shield)
        $g.DrawPolygon($border,$shield)
        $g.FillPolygon($gold,[Drawing.Point[]]@('24,8','27,21','24,32','21,21'))
        $g.FillPolygon($gold,[Drawing.Point[]]@('9,15','19,19','22,32','14,24','19,35','11,26'))
        $g.FillPolygon($gold,[Drawing.Point[]]@('39,15','29,19','26,32','34,24','29,35','37,26'))
        $g.FillPolygon($gold,[Drawing.Point[]]@('24,33','28,38','24,43','20,38'))
        $buf = [IO.MemoryStream]::new()
        $bitmap.Save($buf,[Drawing.Imaging.ImageFormat]::Png)
        $images += ,$buf.ToArray()
        $buf.Dispose(); $g.Dispose(); $border.Dispose(); $brown.Dispose(); $gold.Dispose(); $bitmap.Dispose()
    }
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($ico))
    try {
        $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$sizes.Count)
        $offset = 6 + $sizes.Count * 16
        for ($i=0; $i -lt $sizes.Count; $i++) {
            $w = [byte]($sizes[$i] % 256)
            $writer.Write($w); $writer.Write($w); $writer.Write([uint16]0)
            $writer.Write([uint16]1); $writer.Write([uint16]32)
            $writer.Write([int]$images[$i].Length); $writer.Write([int]$offset)
            $offset += $images[$i].Length
        }
        foreach ($bytes in $images) { $writer.Write([byte[]]$bytes) }
    } finally { $writer.Dispose() }

    $common = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',"/win32icon:$ico",'/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
    & $compiler @common "/out:$launcher" tools\windows\Launcher.cs
    if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed' }
    # Ship only authored addon sources, never a user's SavedVariables.
    $addons = Join-Path $stage 'AddOns'
    $addon = Join-Path $addons 'RaidLedger'
    [void][IO.Directory]::CreateDirectory($addon)
    foreach ($file in @('RaidLedger.toc','RaidLedger.lua')) {
        Copy-Item -LiteralPath (Join-Path $root "AddOns\RaidLedger\$file") -Destination $addon
    }
    $addonZip = Join-Path $build 'RaidLedger-AddOn-Forever.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($addons,$addonZip,[IO.Compression.CompressionLevel]::Optimal,$false)
    Get-ChildItem -LiteralPath 'tools\windows' -Filter '*.txt' | Copy-Item -Destination $stage
    $hashes = foreach ($f in Get-ChildItem -File -Recurse -Force -LiteralPath $stage | Sort-Object FullName) {
        $name = $f.FullName.Substring($stage.Length+1).Replace('\','/')
        if ($name -cne 'AddOns/RaidLedger/RaidLedger.lua' -and $name -match '(^|/)(data|\.git|\.test[^/]*|\.env|\.codex)(/|$)|\.(sqlite|log|bak|lua|webm|zip)$|WoW(Chat|Combat)Log') { throw "Private file: $name" }
        (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $name
    }
    [IO.File]::WriteAllLines((Join-Path $stage 'SHA256SUMS.txt'),[string[]]$hashes,[Text.UTF8Encoding]::new($false))
    [IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip,[IO.Compression.CompressionLevel]::Optimal,$true)
    & $compiler @common "/out:$installer" "/resource:$zip,RaidLedger.zip" /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll tools\windows\Setup.cs
    if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed' }
    $sums = foreach ($file in @($installer,$zip,$addonZip)) {
        Copy-Item -LiteralPath $file -Destination $dist -Force
        (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($file)
    }
    [IO.File]::WriteAllLines((Join-Path $dist 'SHA256SUMS.txt'),[string[]]$sums)
    Get-ChildItem -LiteralPath $dist | Select-Object Name,Length
} finally { Pop-Location }
