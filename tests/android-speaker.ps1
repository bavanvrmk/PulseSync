param(
    [Parameter(Mandatory)][ValidatePattern('^emulator-[0-9]+$')][string]$Serial,
    [string]$Sdk = $env:ANDROID_HOME
)
$ErrorActionPreference = 'Stop'
if (!$Sdk) { $Sdk = "$env:LOCALAPPDATA/Android/Sdk" }
$adb = "$Sdk/platform-tools/adb.exe"
$lib = "$Sdk/platforms/android-36/android.jar"
$src = "$PSScriptRoot/../android/src/app/pulsesync/studio"
$id = [guid]::NewGuid().ToString('N')
$out = (New-Item -ItemType Directory -Force "$PSScriptRoot/../build/speaker-tests/$id").FullName
$files = (Get-Item "$PSScriptRoot/../src/Room.cs","$PSScriptRoot/../src/SpeakerHub.cs","$PSScriptRoot/StreamHost.cs").FullName
& "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo "/out:$out/host.exe" @files
if ($LASTEXITCODE) { throw 'Host compilation failed' }
New-Item -ItemType Directory "$out/classes" | Out-Null
& javac --release 8 -encoding UTF-8 -classpath $lib -d "$out/classes" "$src/Room.java" "$src/SpeakerPlayout.java" "$src/SurroundSpeaker.java" "$PSScriptRoot/SpeakerProbe.java"
if ($LASTEXITCODE) { throw 'Receiver compilation failed' }
& jar cf "$out/probe.jar" -C "$out/classes" .
if ($LASTEXITCODE) { throw 'JAR packaging failed' }
& "$Sdk/build-tools/36.0.0/d8.bat" --min-api 26 --lib $lib --output "$out/test.jar" "$out/probe.jar"
if ($LASTEXITCODE) { throw 'Dex compilation failed' }
$remote = "/data/local/tmp/reeved-$id.jar"
& $adb -s $Serial push "$out/test.jar" $remote
if ($LASTEXITCODE) { throw 'Start the selected Android emulator first' }
try {
    & $adb -s $Serial shell chmod 444 $remote
    if ($LASTEXITCODE) { throw 'Could not make test dex read-only' }
    $proc = Start-Process "$out/host.exe" -ArgumentList invite -WorkingDirectory $out -WindowStyle Hidden -PassThru
    for ($i=0; $i -lt 60 -and !(Test-Path "$out/invite"); $i++) { Start-Sleep -Milliseconds 100 }
    $parts = (Get-Content "$out/invite") -split '[:/]'
    & $adb -s $Serial shell "CLASSPATH=$remote app_process / app.pulsesync.studio.SpeakerProbe $($parts[1]) $($parts[2])"
    if ($LASTEXITCODE) { throw 'Speaker test failed' }
    if (!$proc.WaitForExit(6000) -or $proc.ExitCode) { throw 'Sender failed' }
} finally {
    & $adb -s $Serial shell rm -f $remote
}
