param([string]$Output = "$PSScriptRoot/../build/dev-endpoint/PulseSync-Setup.msi")
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$stage = (New-Item -ItemType Directory -Force "$repo/build/dev-endpoint").FullName
$fx = "$env:windir/Microsoft.NET/Framework64/v4.0.30319"
function Restore-Package($url, $file, $hash) {
    if (!(Test-Path -LiteralPath $file)) { Invoke-WebRequest $url -OutFile $file }
    if ((Get-FileHash -LiteralPath $file).Hash -ne $hash) { throw "Package checksum mismatch for $file" }
}
Restore-Package 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip' "$stage/wix.zip" '6AC824E1642D6F7277D0ED7EA09411A508F6116BA6FAE0AA5F2C7DAA2FF43D31'
Restore-Package 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip' "$stage/VB-CABLE.zip" 'BC44E8974191A5A2427D6C979E2DAB08DBB09925F3F435DFA2F0BA3E45B6EB90'
Expand-Archive "$stage/wix.zip" "$stage/wix3" -Force
& "$repo/build.ps1" -Output "$stage/PulseSync.exe"
Copy-Item "$repo/build/audio-sdk/package/lib/net35/NAudio.dll" "$stage/NAudio.dll" -Force
Copy-Item "$repo/ui/NAudio-LICENSE.txt" "$stage/NAudio-LICENSE.txt" -Force
& "$fx/csc.exe" /nologo /target:winexe /platform:x64 "/r:$fx/System.IO.Compression.FileSystem.dll" "/r:$stage/NAudio.dll" "/out:$stage/PulseSyncEndpoint.exe" (Get-Item "$PSScriptRoot/EndpointSetup.cs").FullName (Get-Item "$repo/src/InstalledEndpoint.cs").FullName
if ($LASTEXITCODE) { throw 'Endpoint helper build failed.' }
& "$stage/wix3/candle.exe" -nologo "-dPayload=$stage" "-dNotice=$PSScriptRoot/SetupNotice.rtf" -out "$stage/PulseSync.wixobj" "$PSScriptRoot/PulseSync.wxs"
if ($LASTEXITCODE) { throw 'Installer compilation failed.' }
& "$stage/wix3/light.exe" -nologo -ext "$stage/wix3/WixUIExtension.dll" -out $Output "$stage/PulseSync.wixobj"
if ($LASTEXITCODE) { throw 'Installer linking failed.' }
