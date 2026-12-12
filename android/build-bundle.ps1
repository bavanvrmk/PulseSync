param(
    [Parameter(Mandatory)][string]$BundleTool,
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Output = "$PSScriptRoot/build/PulseSync.aab",
    [string]$SigningKeyStore,
    [string]$SigningAlias
)
$ErrorActionPreference = 'Stop'
if (!$Sdk) { $Sdk = "$env:LOCALAPPDATA/Android/Sdk" }
if ((Get-FileHash -LiteralPath $BundleTool).Hash -ne '378B5434CD1378BEF6B2BC527B8C7F0FF2584B273830335BCE54D6D0813C8584') {
    throw 'Use the official bundletool-all-1.18.2.jar from google/bundletool.'
}
$bundleJar = (Resolve-Path -LiteralPath $BundleTool).Path
$final = [IO.Path]::GetFullPath($Output)
$stage = (New-Item -ItemType Directory -Force "$PSScriptRoot/build/bundle-$([guid]::NewGuid().ToString('N'))").FullName
& "$PSScriptRoot/build.ps1" -Sdk $Sdk -Output "$stage/test.apk"
function Invoke-Checked($program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE) { throw "$program exited with $LASTEXITCODE" }
}
Invoke-Checked "$Sdk/build-tools/36.0.0/aapt2.exe" @('link','--proto-format','-o',"$stage/resources.zip",'-I',"$Sdk/platforms/android-36/android.jar",'--manifest',"$PSScriptRoot/AndroidManifest.xml",'-A',"$PSScriptRoot/../ui","$PSScriptRoot/build/res.zip")
$module = "$stage/module"
Expand-Archive "$stage/resources.zip" $module
$null = New-Item -ItemType Directory "$module/manifest","$module/dex"
Move-Item -LiteralPath "$module/AndroidManifest.xml" -Destination "$module/manifest/AndroidManifest.xml"
Copy-Item -LiteralPath "$PSScriptRoot/build/dex/classes.dex" -Destination "$module/dex/classes.dex"
Invoke-Checked jar @('cMf',"$stage/base.zip",'-C',$module,'.')
Invoke-Checked java @('-jar',$bundleJar,'build-bundle',"--modules=$stage/base.zip","--output=$stage/app.aab")
if ($SigningKeyStore) {
    if (!$SigningAlias -or !$env:PULSESYNC_STORE_PASSWORD -or !$env:PULSESYNC_KEY_PASSWORD) { throw 'An upload alias and both signing password environment variables are required.' }
    Invoke-Checked jarsigner @('-keystore',(Resolve-Path $SigningKeyStore).Path,'-storepass:env','PULSESYNC_STORE_PASSWORD','-keypass:env','PULSESYNC_KEY_PASSWORD',"$stage/app.aab",$SigningAlias)
    Invoke-Checked jarsigner @('-verify',"$stage/app.aab")
}
Invoke-Checked java @('-jar',$bundleJar,'validate',"--bundle=$stage/app.aab")
Copy-Item "$stage/app.aab" $final -Force
if (!$SigningKeyStore) { Write-Host "Validated unsigned review bundle at $final" }
