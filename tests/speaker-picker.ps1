param([string]$Stage = "$PSScriptRoot/../build/dev-endpoint")
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop') {
    & powershell.exe -NoProfile -STA -File $PSCommandPath -Stage $Stage
    exit $LASTEXITCODE
}
$stagePath = (Resolve-Path $Stage).Path
$profilePath = (New-Item -ItemType Directory -Force "$PSScriptRoot/../build/picker-test/$([guid]::NewGuid())").FullName
$app = [Reflection.Assembly]::LoadFrom("$stagePath/Reeved.exe")
foreach ($file in $app.GetManifestResourceNames() | Where-Object {$_ -like '*.dll'}) {
    $path = Join-Path $profilePath $file
    $inputStream = $app.GetManifestResourceStream($file)
    $outputStream = [IO.File]::Create($path)
    try {$inputStream.CopyTo($outputStream)} finally {$outputStream.Dispose(); $inputStream.Dispose()}
}
foreach ($dll in 'NAudio','Microsoft.Web.WebView2.Core','Microsoft.Web.WebView2.Wpf') {
    [void][Reflection.Assembly]::LoadFrom("$profilePath/$dll.dll")
}
$helper = [Reflection.Assembly]::LoadFrom("$stagePath/ReevedEndpoint.exe")
$endpoint = $helper.GetType('EndpointSetup').GetMethod('CableId',[Reflection.BindingFlags]'Static,NonPublic').Invoke($null,@([string]''))
if (!$endpoint) {throw 'This live check needs the primary VB-CABLE output.'}
$bootstrap = $app.GetType('Reeved.Bootstrap')
foreach ($field in 'Data','Assets') {$bootstrap.GetField($field).SetValue($null,$profilePath)}
$type = $app.GetType('Reeved.Studio')
$studio = [Activator]::CreateInstance($type,$true)
function Field($name) { $type.GetField($name,[Reflection.BindingFlags]'Instance,NonPublic') }
function Selection([bool]$on) {$type.GetMethod('ApplyPickerSelection',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($studio,@($on))}
function Routed { return ($null -ne (Field 'systemOutput').GetValue($studio)) }
function Check($result,$description) { if (!$result) {throw $description}; Write-Host $description }
try {
    (Field 'defaultPrivate').SetValue($studio,$true)
    (Field 'installedOutput').SetValue($studio,$endpoint)
    Selection $true
    Check ((Field 'role').GetValue($studio) -eq 'host' -and (Routed)) 'Selecting the installed endpoint hosted a reeve and started real loopback capture.'
    Check ((Field 'code').GetValue($studio).Length -gt 0) 'Automatic hosting respected the private-reeve preference.'
    $room = (Field 'room').GetValue($studio)
    Selection $false
    Check (!(Routed) -and $room -eq (Field 'room').GetValue($studio)) 'Deselecting stopped capture and preserved the hosted reeve.'
    Selection $true
    Check ((Routed) -and $room -eq (Field 'room').GetValue($studio)) 'Reselecting resumed capture in the same reeve.'
    $type.GetMethod('StopOutput',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($studio,@())
    Start-Sleep -Milliseconds 4100
    Selection $true
    Check (Routed) 'An interrupted automatic capture restarted while the endpoint remained selected.'
    $msg = New-Object 'System.Collections.Generic.Dictionary[string,object]'
    $msg.Add('op','stopOutput')
    $type.GetMethod('Handle',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($studio,@($msg.psobject.BaseObject))
    Selection $true
    Check (!(Routed)) 'Manual stop held while the endpoint remained selected.'
    $type.GetMethod('Leave',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($studio,@())
    Selection $true
    Check ((Field 'role').GetValue($studio) -eq 'local') 'Explicit leave held until a new selection.'
} finally {
    $type.GetMethod('Leave',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($studio,@())
    (Field 'discovery').GetValue($studio).Dispose()
}
