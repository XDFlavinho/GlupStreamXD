param(
  [string]$OutDir = (Join-Path $PSScriptRoot '..\native\out')
)
$ErrorActionPreference = 'Stop'
$vcvars = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat'
if (!(Test-Path -LiteralPath $vcvars)) { throw "vcvars64.bat nao encontrado em $vcvars" }
$src = Join-Path $PSScriptRoot 'audio-helper.cpp'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$out = Join-Path (Resolve-Path $OutDir) 'audio-helper.exe'
$cmd = 'call "' + $vcvars + '" >nul && cl /nologo /std:c++17 /O2 /EHsc /W3 /DUNICODE /D_UNICODE "' + $src + '" /Fo:"' + (Join-Path $OutDir 'audio-helper.obj') + '" /Fe:"' + $out + '" /link ole32.lib mmdevapi.lib version.lib advapi32.lib user32.lib'
$proc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -Wait -PassThru -NoNewWindow
if ($proc.ExitCode -ne 0) { throw "Falha ao compilar (codigo $($proc.ExitCode))" }
Write-Output "Compilado: $out"
