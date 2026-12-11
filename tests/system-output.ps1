param([string]$EndpointName)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$work = New-Item -ItemType Directory -Force "$root/build/system-output-tests"
$dll = "$root/build/audio-sdk/package/lib/net35/NAudio.dll"
if (!(Test-Path $dll)) { throw 'Build the Windows app first to restore the pinned NAudio dependency.' }
Copy-Item $dll $work -Force
$files = 'Room.cs','SpeakerHub.cs','SystemSurround.cs' | ForEach-Object { (Get-Item "$root/src/$_").FullName }
& "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo "/r:$dll" "/out:$work/SystemOutputTest.exe" @files (Get-Item "$PSScriptRoot/SystemOutputTest.cs").FullName
if ($LASTEXITCODE) { throw 'Test compilation failed.' }
if ($EndpointName) { & "$work/SystemOutputTest.exe" $EndpointName } else { & "$work/SystemOutputTest.exe" }
if ($LASTEXITCODE) { throw 'System output test failed.' }
