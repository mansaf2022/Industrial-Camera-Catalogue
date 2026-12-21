# Renders scripts/og-image.html to public/og-image.png (1200 x 630) with headless Microsoft Edge.
# Run from the project folder:  powershell -File scripts/og-image.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found." }
# Inline the logo with its OS dark-mode rule removed, so the preview always uses the light colours.
$logo = [IO.File]::ReadAllText("$root\public\img\logo.svg")
$logo = [regex]::Replace($logo, '@media \(prefers-color-scheme:dark\)\{.*?\}\}', '')
$logo = [regex]::Replace($logo, '<metadata>.*?</metadata>', '', 'Singleline')
$logo = $logo.Replace('<svg ', '<svg class="logo" ')
$html = [IO.File]::ReadAllText("$root\scripts\og-image.html")
$html = [regex]::Replace($html, '<img class="logo"[^>]*>', $logo)
$src = Join-Path $env:TEMP ("og-image-" + [guid]::NewGuid() + ".html")
[IO.File]::WriteAllText($src, $html, (New-Object System.Text.UTF8Encoding($false)))
$out = "$root\public\og-image.png"
$profile = Join-Path $env:TEMP ("og-edge-" + [guid]::NewGuid())
Start-Process -FilePath $edge -Wait -WindowStyle Hidden -ArgumentList @(
  "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
  "--user-data-dir=$profile", "--window-size=1200,630", "--screenshot=$out", "file:///$($src -replace '\\','/')")
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
Remove-Item -Force $src -ErrorAction SilentlyContinue
Get-Item $out | Select-Object Name, Length
