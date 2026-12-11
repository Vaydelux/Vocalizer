$ErrorActionPreference = "Stop"
$setup = (Resolve-Path "release/Vocalizer-$env:BUILD_DATE-Windows-x64-Setup.exe").Path
$installRoot = Join-Path $env:RUNNER_TEMP ("vocalizer-install-" + [guid]::NewGuid().ToString("N"))
$exe = Join-Path $installRoot "Vocalizer.exe"
$uninstaller = Join-Path $installRoot "Uninstall Vocalizer.exe"
try {
    $install = Start-Process -FilePath $setup -ArgumentList "/S /D=$installRoot" -PassThru -Wait
    if ($install.ExitCode -ne 0) { throw "Installer exited $($install.ExitCode)" }
    foreach ($relative in @("Vocalizer.exe", "resources/app.asar", "resources/inference/inference-worker.exe", "resources/binaries/ffmpeg.exe", "resources/binaries/ffprobe.exe")) {
        $actual = Join-Path $installRoot $relative
        $expected = Join-Path "release/win-unpacked" $relative
        if (!(Test-Path -LiteralPath $actual -PathType Leaf)) { throw "Missing installed file $relative" }
        if ((Get-FileHash $actual -Algorithm SHA256).Hash -ne (Get-FileHash $expected -Algorithm SHA256).Hash) { throw "Installed bytes differ: $relative" }
    }
    $env:VOCALIZER_SMOKE_AUDIO = Join-Path $env:RUNNER_TEMP "vocalizer-smoke-input.wav"
    $env:VOCALIZER_SMOKE_RECORDING = Join-Path $env:RUNNER_TEMP "vocalizer-smoke-microphone.webm"
    $env:VOCALIZER_SMOKE_EXPORT = Join-Path $env:RUNNER_TEMP "vocalizer-installed-output.wav"
    $env:VOCALIZER_SMOKE_MIX = Join-Path $env:RUNNER_TEMP "vocalizer-installed-mix.wav"
    $stdout = Join-Path $env:RUNNER_TEMP "vocalizer-installed.stdout.log"
    $stderr = Join-Path $env:RUNNER_TEMP "vocalizer-installed.stderr.log"
    $app = Start-Process -FilePath $exe -ArgumentList "--vocalizer-smoke-test" -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    if (!$app.WaitForExit(90000)) { Stop-Process -Id $app.Id -Force; throw "Installed app smoke timeout" }
    Get-Content $stdout -Tail 40
    Get-Content $stderr -Tail 40
    if ($app.ExitCode -ne 0) { throw "Installed app smoke failed: $($app.ExitCode)" }
    if (!(Select-String -LiteralPath $stdout -Pattern "^SMOKE_PASS " -Quiet)) { throw "Missing installed smoke completion sentinel" }
    if (!(Test-Path -LiteralPath $uninstaller -PathType Leaf)) { throw "Missing uninstaller" }
    if ($env:VOCALIZER_SIGN_WINDOWS -eq "true") {
        $appSig = Get-AuthenticodeSignature -LiteralPath $exe
        $uninstallSig = Get-AuthenticodeSignature -LiteralPath $uninstaller
        if ($appSig.Status -ne "Valid" -or $uninstallSig.Status -ne "Valid" -or !$uninstallSig.TimeStamperCertificate -or $appSig.SignerCertificate.Thumbprint -ne $uninstallSig.SignerCertificate.Thumbprint) { throw "Installed app/uninstaller signature verification failed" }
    }
    $remove = Start-Process -FilePath $uninstaller -ArgumentList "/S" -PassThru -Wait
    if ($remove.ExitCode -ne 0) { throw "Uninstaller exited $($remove.ExitCode)" }
    if (Test-Path -LiteralPath $exe) { throw "Uninstaller left application executable" }
    Write-Host "Installed runtime identity, launch and uninstall PASSED"
} finally {
    if (Test-Path -LiteralPath $uninstaller -PathType Leaf) {
        Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait -ErrorAction SilentlyContinue
    }
}
