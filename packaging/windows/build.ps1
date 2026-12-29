param(
  [Parameter(Mandatory=$true)][string]$Runtime,
  [Parameter(Mandatory=$true)][string]$OutputDirectory,
  [Parameter(Mandatory=$true)][string]$Compiler
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Require($condition, $message) { if (-not $condition) { throw $message } }
function Invoke-Checked([string]$File, [string[]]$Arguments) {
  & $File @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Failed: $File ($LASTEXITCODE)" }
}
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$Runtime = (Resolve-Path -LiteralPath $Runtime).Path
$Compiler = (Resolve-Path -LiteralPath $Compiler).Path
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
Require (!(Test-Path -LiteralPath $OutputDirectory)) 'Use a new output directory.'
Require (!$OutputDirectory.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) 'Output must be outside the checkout.'
Set-Location $root
$source = (& git rev-parse HEAD).Trim()
Require ($LASTEXITCODE -eq 0 -and $source -match '^[0-9a-f]{40}$') 'Source commit required.'
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
Require ($version -match '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') 'Invalid version.'
$stage = Join-Path ([IO.Path]::GetTempPath()) ('shopx-stage-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $stage
try {
  Invoke-Checked node @('stamp.mjs','--check')
  Invoke-Checked git @('diff','--exit-code','HEAD','--','dist','packaging/desktop','packaging/windows','LICENSE')
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Runtime).Hash.ToLowerInvariant()
  Require ($hash -eq '911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82') 'Electron v45.7.0 Windows x64 ZIP digest mismatch.'
  Expand-Archive -LiteralPath $Runtime -DestinationPath $stage
  Require ((Get-Content -Raw "$stage/version").Trim() -eq '45.7.0') 'Unexpected Electron version.'
  Move-Item -LiteralPath "$stage/electron.exe" -Destination "$stage/ShopX-TRP-Solo.exe"
  Remove-Item -LiteralPath "$stage/resources/default_app.asar"
  $app = Join-Path $stage 'resources/app'
  $null = New-Item -ItemType Directory -Path "$app/dist" -Force
  Copy-Item -LiteralPath 'packaging/desktop/main.cjs' -Destination "$app/main.cjs"
  $files = @(& git ls-files -- dist)
  Require ($LASTEXITCODE -eq 0 -and $files.Count -gt 0) 'Tracked dist files missing.'
  foreach ($path in $files) {
    $destination = Join-Path $app $path
    $null = New-Item -ItemType Directory -Path (Split-Path $destination) -Force
    Copy-Item -LiteralPath $path -Destination $destination
  }
  @{name='shopx-trp-solo';version=$version;private=$true;main='main.cjs'} | ConvertTo-Json -Compress | Set-Content -Encoding ascii "$app/package.json"
  Copy-Item -LiteralPath 'LICENSE' -Destination "$stage/ShopX-LICENSE"
  "source=$source`nruntime_sha256=$hash" | Set-Content -Encoding ascii "$stage/build-info.txt"
  $null = New-Item -ItemType Directory -Path $OutputDirectory
  Invoke-Checked $Compiler @("/DAppVersion=$version","/DStage=$stage","/DOutDir=$OutputDirectory","$PSScriptRoot/setup.iss")
  $setup = @(Get-ChildItem -LiteralPath $OutputDirectory -Filter '*.exe' -File)
  Require ($setup.Count -eq 1 -and $setup[0].Length -gt 0) 'Expected exactly one installer.'
  $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $setup[0].FullName).Hash.ToLowerInvariant()
  "$digest *$($setup[0].Name)" | Set-Content -Encoding ascii (Join-Path $OutputDirectory 'SHA256SUMS.txt')
  Write-Host "Private unsigned Windows candidate: $digest"
} finally {
  Remove-Item -LiteralPath $stage -Recurse -Force
}
