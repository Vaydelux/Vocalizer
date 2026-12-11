$ErrorActionPreference = "Stop"
$root = "release/win-unpacked"
function Get-TreeBytes($folder) {
    if (!(Test-Path -LiteralPath $folder)) { return 0 }
    return [long]((Get-ChildItem -LiteralPath $folder -File -Recurse | Measure-Object Length -Sum).Sum)
}
function Get-SignatureRecord($file) {
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    return @{ status = $sig.Status.ToString(); signer = $sig.SignerCertificate.Subject; thumbprint = $sig.SignerCertificate.Thumbprint; timestamped = [bool]$sig.TimeStamperCertificate }
}
$setup = "release/Vocalizer-$env:BUILD_DATE-Windows-x64-Setup.exe"
$portable = "release/Vocalizer-$env:BUILD_DATE-Windows-x64-Debug.zip"
$report = @{
    commit = $env:GITHUB_SHA
    signingRequested = ($env:VOCALIZER_SIGN_WINDOWS -eq "true")
    appSignature = Get-SignatureRecord "$root/Vocalizer.exe"
    appAsarBytes = (Get-Item -LiteralPath "$root/resources/app.asar").Length
    rendererBytes = Get-TreeBytes "desktop-stage/out"
    preloadBytes = (Get-Item -LiteralPath "desktop-stage/electron/dist/preload/index.js").Length
    stagedNodeModulesBytes = Get-TreeBytes "desktop-stage/node_modules"
    inferenceBytes = Get-TreeBytes "$root/resources/inference"
    ffmpegBytes = Get-TreeBytes "$root/resources/binaries"
    unpackedBytes = Get-TreeBytes $root
    portableBytes = (Get-Item -LiteralPath $portable).Length
    previousQualifiedSetupBytes = 476063955
}
if (Test-Path -LiteralPath $setup) {
    $report.setupBytes = (Get-Item -LiteralPath $setup).Length
    $report.setupSignature = Get-SignatureRecord $setup
    $report.setupDeltaBytes = $report.setupBytes - $report.previousQualifiedSetupBytes
}
$report | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 "release/windows-package.json"
Get-Content "release/windows-package.json"
