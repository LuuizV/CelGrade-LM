param([string]$Python = 'python')
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
& $Python -m PyInstaller --noconfirm --onedir --name celgrade-solver --distpath solver/dist --workpath solver/build --specpath solver/build --collect-binaries ortools solver/schedule.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
