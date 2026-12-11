<#
.SYNOPSIS
  Publishes the OQuery API as a self-contained single-file sidecar for the Tauri shell.

.DESCRIPTION
  Builds OQuery.UI.Api with the embedded React UI (BuildOQueryUI=true) and copies the
  executable to src-tauri/binaries/oquery-api-<target-triple>[.exe], the name Tauri expects for externalBin.

.PARAMETER Runtime
  .NET runtime identifier to publish for: win-x64, win-arm64, osx-x64, osx-arm64, or linux-x64.
  Each target must be built on its own OS, because the native dependencies are platform-specific.
#>
param(
    [ValidateSet("win-x64", "win-arm64", "osx-x64", "osx-arm64", "linux-x64")]
    [string]$Runtime = "win-x64"
)

$ErrorActionPreference = "Stop"

$targets = @{
    "win-x64"     = "x86_64-pc-windows-msvc"
    "win-arm64"   = "aarch64-pc-windows-msvc"
    "osx-x64"     = "x86_64-apple-darwin"
    "osx-arm64"   = "aarch64-apple-darwin"
    "linux-x64"   = "x86_64-unknown-linux-gnu"
}

$desktopRoot = Split-Path -Parent $PSScriptRoot
$apiProject = Join-Path $desktopRoot "..\OQuery.UI.Api\OQuery.UI.Api.csproj"
$publishDir = Join-Path $desktopRoot "publish\$Runtime"
$binariesDir = Join-Path $desktopRoot "src-tauri\binaries"

dotnet publish $apiProject -c Release -r $Runtime --self-contained true `
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:BuildOQueryUI=true `
    -o $publishDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE." }

$extension = if ($Runtime.StartsWith("win-")) { ".exe" } else { "" }
$source = Join-Path $publishDir "OQuery.UI.Api$extension"
if (-not (Test-Path $source)) { throw "Published executable not found: $source" }

New-Item -ItemType Directory -Path $binariesDir -Force | Out-Null
$destination = Join-Path $binariesDir "oquery-api-$($targets[$Runtime])$extension"
Copy-Item -Path $source -Destination $destination -Force
Write-Host "Sidecar written to $destination"

# The sidecar reads appsettings.json from the app resources folder at startup (see spawn_api in main.rs).
$resourcesDir = Join-Path $desktopRoot "src-tauri\resources"
New-Item -ItemType Directory -Path $resourcesDir -Force | Out-Null
Copy-Item -Path (Join-Path $publishDir "appsettings.json") -Destination $resourcesDir -Force
Write-Host "Config written to $resourcesDir\appsettings.json"
