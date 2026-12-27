# SPDX-License-Identifier: MIT
# Install or update AGEZT for the current user on Windows. Needs no administrator
# and no Go. Downloads the package, checks its SHA-256, puts agezt.exe and agt.exe
# in %LOCALAPPDATA%\Programs\agezt and adds that folder to your PATH.
#
#   irm https://raw.githubusercontent.com/agezt/agezt/main/get.ps1 | iex
#
# $env:AGEZT_VERSION = 'v1.2.0'   install that release instead of the newest
# $env:AGEZT_BIN_DIR = '<dir>'    install there and leave PATH alone
# $env:AGEZT_DOWNLOAD_URL         take the package and SHA256SUMS from this address (mirrors)
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  # Windows PowerShell 5.1 may still start with TLS 1.0 only.
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $name = 'agezt-windows-amd64.zip'
  $releases = 'https://github.com/agezt/agezt/releases'
  $url = if ($env:AGEZT_DOWNLOAD_URL) { $env:AGEZT_DOWNLOAD_URL }
    elseif ($env:AGEZT_VERSION) { "$releases/download/$env:AGEZT_VERSION" }
    else { "$releases/latest/download" }
  $binDir = if ($env:AGEZT_BIN_DIR) { $env:AGEZT_BIN_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\agezt' }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("agezt-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "Downloading $name"
    Invoke-WebRequest -UseBasicParsing "$url/$name" -OutFile (Join-Path $tmp $name)
    Invoke-WebRequest -UseBasicParsing "$url/SHA256SUMS" -OutFile (Join-Path $tmp 'SHA256SUMS')

    $want = Get-Content (Join-Path $tmp 'SHA256SUMS') | ForEach-Object { , ($_ -split '\s+') } |
      Where-Object { $_[1] -eq $name -or $_[1] -eq "*$name" } | ForEach-Object { $_[0] }
    $have = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $name)).Hash
    if (-not $want -or $want -ne $have) { throw "The checksum of $name does not match; nothing was installed." }

    Expand-Archive -Path (Join-Path $tmp $name) -DestinationPath (Join-Path $tmp 'x')
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    foreach ($exe in 'agezt.exe', 'agt.exe') {
      $target = Join-Path $binDir $exe
      # Windows does not overwrite a running program, but it does rename one.
      # The copy of the last update goes first; if that one still runs, it stays.
      Get-ChildItem -Path $binDir -Filter "$exe.old-*" | Remove-Item -Force -ErrorAction SilentlyContinue
      if (Test-Path $target) { Rename-Item $target "$exe.old-$([guid]::NewGuid().ToString('N'))" }
      Copy-Item (Join-Path $tmp "x\$exe") $target
    }
    Write-Host "Installed $(& (Join-Path $binDir 'agt.exe') version) in $binDir"
  } finally {
    Remove-Item -Recurse -Force $tmp
  }

  if (-not $env:AGEZT_BIN_DIR) {
    # Through the registry, because SetEnvironmentVariable would expand the
    # %VARIABLES% other programs keep in PATH.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $path = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($path -split ';') -notcontains $binDir) {
      $key.SetValue('Path', ($path.TrimEnd(';') + ";$binDir").TrimStart(';'), 'ExpandString')
      # A throwaway variable makes Windows tell running programs that PATH changed.
      [Environment]::SetEnvironmentVariable('AGEZT_PATH_REFRESH', '1', 'User')
      [Environment]::SetEnvironmentVariable('AGEZT_PATH_REFRESH', $null, 'User')
    }
    $key.Close()
    if (($env:Path -split ';') -notcontains $binDir) { $env:Path += ";$binDir" }
  }
  Write-Host 'New here? Run:  agt quickstart'
  Write-Host 'Updating? Restart agezt to use the new version. Next time: agt update'
}
