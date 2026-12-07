$ErrorActionPreference='Stop'
$repo=Split-Path $PSScriptRoot
$work=New-Item -Type Directory -Force "$repo/build/surround-tests"
$fx=Join-Path $env:windir 'Microsoft.NET/Framework64/v4.0.30319'
$refs=(Get-Item "$fx/WPF/WindowsBase.dll","$fx/WPF/PresentationCore.dll","$fx/WPF/PresentationFramework.dll","$fx/System.Xaml.dll").FullName | ForEach-Object {"/r:$_"}
$files=(Get-Item "$repo/src/Room.cs","$repo/src/SpeakerHub.cs","$repo/src/VlcSurround.cs","$PSScriptRoot/VlcSurroundTest.cs").FullName
& "$fx/csc.exe" /nologo /target:exe /platform:x64 "/out:$work/VlcSurroundTest.exe" @refs @files
if($LASTEXITCODE){throw 'Surround test compilation failed'}
& "$work/VlcSurroundTest.exe" "$PSScriptRoot/fixtures/surround-pulse.mkv"
if($LASTEXITCODE){throw 'Surround integration test failed'}

