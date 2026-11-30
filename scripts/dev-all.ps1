# Windows PowerShell shortcut: .\scripts\dev-all.ps1 [--offline] runs the cross-platform stack runner.
$ErrorActionPreference = "Stop"
python (Join-Path $PSScriptRoot "dev_all.py") @args; exit $LASTEXITCODE
