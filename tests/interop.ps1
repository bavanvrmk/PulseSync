$ErrorActionPreference='Stop'
$repo=Split-Path $PSScriptRoot
$work=New-Item -Type Directory -Force (Join-Path $repo ('build/interop/'+[guid]::NewGuid().ToString('N')))
$fx=Join-Path $env:windir 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$common=(Get-Item "$repo/src/Room.cs","$repo/src/Discovery.cs").FullName
foreach($name in 'RoomHost','WindowsRoomClient'){
    & $fx /nologo "/out:$work/$name.exe" @common (Get-Item "$PSScriptRoot/$name.cs").FullName
    if($LASTEXITCODE){throw "Failed to compile $name"}
}
& javac -encoding UTF-8 -d $work "$repo/android/src/app/pulsesync/studio/Room.java" "$PSScriptRoot/AndroidRoomHost.java" "$PSScriptRoot/RoomClient.java" "$repo/android/src/app/pulsesync/studio/SpeakerPlayout.java" "$PSScriptRoot/SpeakerPlayoutTest.java"
if($LASTEXITCODE){throw 'Java compilation failed'}
& java -cp $work app.pulsesync.studio.SpeakerPlayoutTest
if($LASTEXITCODE){throw 'Speaker playout test failed'}
function AwaitPort($file){
    for($i=0;$i -lt 60;$i++){
        if(Test-Path $file){$port=Get-Content $file -ErrorAction SilentlyContinue;if($port -match '^\d+$'){return $port}}
        Start-Sleep -Milliseconds 100
    }
    throw 'Host did not start'
}
$p=Start-Process "$work/RoomHost.exe" -WorkingDirectory $work -ArgumentList windows.port -WindowStyle Hidden -PassThru
& java -cp $work app.pulsesync.studio.RoomClient (AwaitPort "$work/windows.port")
if($LASTEXITCODE -or !$p.WaitForExit(5000) -or $p.ExitCode){throw 'Windows-hosted test failed'}
& keytool -genkeypair -alias host -keyalg RSA -keysize 2048 -storetype PKCS12 -keystore "$work/host.p12" -storepass interop -keypass interop -dname CN=reeved.local -validity 1
if($LASTEXITCODE){throw 'Test identity generation failed'}
$p=Start-Process java -WorkingDirectory $work -ArgumentList '-cp','.','app.pulsesync.studio.AndroidRoomHost','android.port' -WindowStyle Hidden -PassThru
& "$work/WindowsRoomClient.exe" (AwaitPort "$work/android.port")
if($LASTEXITCODE -or !$p.WaitForExit(5000) -or $p.ExitCode){throw 'Android-hosted test failed'}

