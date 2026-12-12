param([string]$Output = "$PSScriptRoot/Reeved.exe")
$ErrorActionPreference = 'Stop'
$fx = Join-Path $env:windir 'Microsoft.NET/Framework64/v4.0.30319'
$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/UnionMetadata'
$metadata = Get-ChildItem -LiteralPath $kits -Directory | Where-Object Name -match '^10\.' | Sort-Object { [version]$_.Name } -Descending | ForEach-Object { Join-Path $_.FullName Windows.winmd } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (!$metadata) { throw 'Install the Windows 10 or 11 SDK to build Reeved.' }
$version='1.0.4370.26'
$sdk="$PSScriptRoot/build/webview/sdk"
if(!(Test-Path "$sdk/lib/net462/Microsoft.Web.WebView2.Wpf.dll")){
    $cache=New-Item -ItemType Directory -Force "$PSScriptRoot/build/webview"
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile "$cache/sdk.zip"
    Expand-Archive "$cache/sdk.zip" $sdk -Force
}
$audioCache = "$PSScriptRoot/build/audio-sdk"
$audioZip = "$audioCache/naudio.zip"
$null = New-Item -ItemType Directory -Force $audioCache
if (!(Test-Path $audioZip)) {
    Invoke-WebRequest 'https://api.nuget.org/v3-flatcontainer/naudio/1.10.0/naudio.1.10.0.nupkg' -OutFile $audioZip
}
if ((Get-FileHash $audioZip).Hash -ne 'E4A80EED41DAD794695F9C114432DE4667D20BDFA80825AA94D159708CF29217') { throw 'Unexpected NAudio package hash.' }
Expand-Archive $audioZip "$audioCache/package" -Force
$managed=Get-Item "$sdk/lib/net462/Microsoft.Web.WebView2.Core.dll","$sdk/lib/net462/Microsoft.Web.WebView2.Wpf.dll","$audioCache/package/lib/net35/NAudio.dll"
$refs = @($metadata, "$fx/System.Runtime.dll", "$fx/System.Runtime.WindowsRuntime.dll", "$fx/System.ObjectModel.dll", "$fx/System.dll", "$fx/System.Core.dll", "$fx/System.Web.Extensions.dll", "$fx/System.IO.Compression.dll", "$fx/System.IO.Compression.FileSystem.dll", "$fx/System.Xaml.dll", "$fx/WPF/WindowsBase.dll", "$fx/WPF/PresentationCore.dll", "$fx/WPF/PresentationFramework.dll") + $managed.FullName
$refs = $refs | ForEach-Object { "/r:$_" }
$files = Get-ChildItem "$PSScriptRoot/src/*.cs" | ForEach-Object FullName
$worker=Join-Path $PSScriptRoot 'build/ReevedUpdate.exe'
& "$fx/csc.exe" /nologo /target:winexe "/r:$fx/System.Windows.Forms.dll" "/out:$worker" (Get-Item "$PSScriptRoot/windows/UpdateWorker.cs").FullName
if ($LASTEXITCODE) { throw 'Updater compilation failed.' }
$resources=@(Get-Item $worker) + @(Get-ChildItem "$PSScriptRoot/ui" -File) + $managed + @(Get-Item "$sdk/runtimes/win-x64/native/WebView2Loader.dll","$sdk/LICENSE.txt","$sdk/NOTICE.txt")
$embed=$resources | ForEach-Object { "/resource:$($_.FullName),$($_.Name)" }
& "$fx/csc.exe" /nologo "/win32icon:$PSScriptRoot/src/Reeved.ico" /target:winexe /platform:x64 /optimize+ "/out:$Output" @refs @embed @files
if ($LASTEXITCODE) { throw 'Compilation failed.' }
