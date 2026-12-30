<#
.SYNOPSIS
  Packages the Obsidian Drift wallpaper into mx330-lively-pack.zip for direct
  drag-and-drop import into Lively Wallpaper (Windows 11).

.DESCRIPTION
  Includes only the runtime assets Lively needs and excludes .git, README.md,
  helper scripts, and any previous archive output.
#>

[CmdletBinding()]
param(
  [string]$OutputName = "mx330-lively-pack.zip"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$destZip = Join-Path $root $OutputName

$includeFiles = @(
  "index.html",
  "styles.css",
  "app.js",
  "shaders.js",
  "LivelyInfo.json",
  "LivelyProperties.json",
  "preview.png"
)

$pathsToZip = @()
foreach ($file in $includeFiles) {
  $fullPath = Join-Path $root $file
  if (-not (Test-Path -LiteralPath $fullPath)) {
    throw "Required wallpaper file is missing: $file"
  }
  $pathsToZip += $fullPath
}

if (Test-Path -LiteralPath $destZip) {
  Remove-Item -LiteralPath $destZip -Force
}

Compress-Archive -Path $pathsToZip -DestinationPath $destZip -CompressionLevel Optimal

$zipInfo = Get-Item -LiteralPath $destZip
$sizeKb = [Math]::Round($zipInfo.Length / 1KB, 1)
Write-Host "Built $OutputName ($sizeKb KB) with $($pathsToZip.Count) files:" -ForegroundColor Cyan
foreach ($file in $includeFiles) {
  Write-Host "  - $file"
}
Write-Host ""
Write-Host "Drag and drop '$OutputName' directly onto the Lively Wallpaper window to import." -ForegroundColor Green
