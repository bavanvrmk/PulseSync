param([string]$Sdk=$env:ANDROID_HOME,[string]$Output="$PSScriptRoot/../Reeved-Android.apk",
      [string]$SigningKeyStore,[string]$SigningAlias)
$ErrorActionPreference='Stop'
if(!$Sdk){$Sdk="$env:LOCALAPPDATA/Android/Sdk"}
$androidJar=Join-Path $Sdk 'platforms/android-36/android.jar'
$tools=Join-Path $Sdk 'build-tools/36.0.0'
$work=New-Item -Type Directory -Force "$PSScriptRoot/build"
$class=New-Item -Type Directory -Force "$work/classes"
$dex=New-Item -Type Directory -Force "$work/dex"
function Run($exe,[string[]]$arguments){
    & $exe @arguments
    if($LASTEXITCODE){throw "$exe exited with $LASTEXITCODE"}
}
Run "$tools/aapt2.exe" @('compile','--dir',"$PSScriptRoot/res",'-o',"$work/res.zip")
# Only the directly distributed APK requests permission to launch package installation.
$manifest = Join-Path $work 'AndroidManifest.xml'
$xml = [IO.File]::ReadAllText("$PSScriptRoot/AndroidManifest.xml").Replace('<application ', '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/><application ')
[IO.File]::WriteAllText($manifest,$xml)
Run "$tools/aapt2.exe" @('link','-o',"$work/unsigned.apk",'-I',$androidJar,'--manifest',$manifest,'-A',"$PSScriptRoot/../ui","$work/res.zip")
$sources=(Get-ChildItem "$PSScriptRoot/src" -Recurse -Filter '*.java').FullName
Run javac (@('-encoding','UTF-8','--release','8','-classpath',$androidJar,'-d',"$class")+$sources)
Run jar @('cf',"$work/app.jar",'-C',"$class",'.')
Run "$tools/d8.bat" @('--min-api','26','--lib',$androidJar,'--output',"$dex","$work/app.jar")
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::Open("$work/unsigned.apk",[IO.Compression.ZipArchiveMode]::Update)
try{[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$dex/classes.dex",'classes.dex') | Out-Null}finally{$zip.Dispose()}
Run "$tools/zipalign.exe" @('-f','4',"$work/unsigned.apk","$work/aligned.apk")
if ($SigningKeyStore) {
    if (!$SigningAlias -or !$env:PULSESYNC_STORE_PASSWORD -or !$env:PULSESYNC_KEY_PASSWORD) {
        throw 'Supply SigningAlias and set PULSESYNC_STORE_PASSWORD and PULSESYNC_KEY_PASSWORD.'
    }
    $signing = @('--ks', (Resolve-Path -LiteralPath $SigningKeyStore).Path, '--ks-key-alias', $SigningAlias,
                 '--ks-pass', 'env:PULSESYNC_STORE_PASSWORD', '--key-pass', 'env:PULSESYNC_KEY_PASSWORD')
} else {
    $key="$env:USERPROFILE/.android/debug.keystore"
    if(!(Test-Path $key)){
        New-Item -Type Directory -Force (Split-Path $key) | Out-Null
        Run keytool @('-genkeypair','-keystore',$key,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US')
    }
    $signing = @('--ks',$key,'--ks-pass','pass:android','--key-pass','pass:android')
}
Run "$tools/apksigner.bat" (@('sign') + $signing + @('--v4-signing-enabled','false','--out',$Output,"$work/aligned.apk"))
Run "$tools/apksigner.bat" @('verify','--verbose',$Output)

