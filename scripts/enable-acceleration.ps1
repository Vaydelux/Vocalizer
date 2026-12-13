# Local opt-in launcher for both independently installed GPU backends.
param([Parameter(Mandatory=$true)][string]$VocalizerExe, [switch]$InstallDirectML, [switch]$InstallCuda)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$exe = (Resolve-Path -LiteralPath $VocalizerExe).Path
if ((Split-Path -Leaf $exe) -ne "Vocalizer.exe") { throw "Select installed Vocalizer.exe, not Setup.exe." }
if (Get-Process -Name Vocalizer -ErrorAction SilentlyContinue) { throw "Close Vocalizer normally first." }
if ($InstallDirectML) { & (Join-Path $PSScriptRoot "enable-directml.ps1") -VocalizerExe $exe -Install -ProvisionOnly }
if ($InstallCuda) { & (Join-Path $PSScriptRoot "enable-cuda.ps1") -VocalizerExe $exe -Install -ProvisionOnly }
$entry = Join-Path $root "inference/worker/main.py"
$cuda = Join-Path $root ".venv-cuda/Scripts/python.exe"
$dml = Join-Path $root ".venv-directml/Scripts/python.exe"
$variables = @("LAS_CUDA_PYTHON","LAS_CUDA_WORKER_SCRIPT","LAS_DML_PYTHON","LAS_DML_WORKER_SCRIPT")
$old = @{}
foreach ($name in $variables) { $old[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }
try {
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $null, "Process") }
    if (Test-Path -LiteralPath $cuda -PathType Leaf) {
        $env:LAS_CUDA_PYTHON = $cuda
        $env:LAS_CUDA_WORKER_SCRIPT = $entry
    }
    if (Test-Path -LiteralPath $dml -PathType Leaf) {
        $env:LAS_DML_PYTHON = $dml
        $env:LAS_DML_WORKER_SCRIPT = $entry
    }
    # Parent probes installed runtimes. Unavailable devices stay disabled; CPU remains usable.
    Start-Process -FilePath $exe
} finally {
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $old[$name], "Process") }
}
