# Local opt-in runtime. Use only a trusted, matching Vocalizer checkout.
param([Parameter(Mandatory=$true)][string]$VocalizerExe, [switch]$Install, [switch]$ProvisionOnly)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$exe = (Resolve-Path -LiteralPath $VocalizerExe).Path
if ((Split-Path -Leaf $exe) -ne "Vocalizer.exe") { throw "Select installed Vocalizer.exe, not Setup.exe." }
$venv = Join-Path $root ".venv-directml"
$python = Join-Path $venv "Scripts/python.exe"
$entry = Join-Path $root "inference/worker/main.py"
if ($Install) {
    py -3.12 -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw "Python 3.12 x64 is required." }
    & $python -m pip install torch==2.10.0 --index-url https://download.pytorch.org/whl/cpu
    if ($LASTEXITCODE -ne 0) { throw "CPU Torch installation failed." }
    & $python -m pip install -r (Join-Path $root "inference/requirements/directml.txt") --extra-index-url https://download.pytorch.org/whl/cpu
    if ($LASTEXITCODE -ne 0) { throw "Optional dependencies failed." }
    & $python -m pip check
    if ($LASTEXITCODE -ne 0) { throw "DirectML dependency check failed." }
}
if ($ProvisionOnly) { return }
if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw "Run once with -Install first." }
& $python -I $entry --probe-directml
if ($LASTEXITCODE -ne 0) { throw "DirectML probe failed; use normal CPU Vocalizer. A compatible DirectX 12 device and driver are required." }
if (Get-Process -Name Vocalizer -ErrorAction SilentlyContinue) { throw "Close Vocalizer normally before launching the DirectML session." }
$oldPython = $env:LAS_DML_PYTHON
$oldScript = $env:LAS_DML_WORKER_SCRIPT
try {
    $env:LAS_DML_PYTHON = $python
    $env:LAS_DML_WORKER_SCRIPT = $entry
    Start-Process -FilePath $exe
} finally {
    $env:LAS_DML_PYTHON = $oldPython
    $env:LAS_DML_WORKER_SCRIPT = $oldScript
}
