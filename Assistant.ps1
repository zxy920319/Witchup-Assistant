param([switch]$Stop,[switch]$Pair,[switch]$Check)
$ErrorActionPreference='Stop'
$env:WITCHUP_ASSISTANT_HOME=$PSScriptRoot
Remove-Item Env:NODE_USE_ENV_PROXY,Env:NODE_TLS_REJECT_UNAUTHORIZED,Env:NODE_OPTIONS -ErrorAction SilentlyContinue
$config=Get-Content -Raw -Encoding UTF8 "$PSScriptRoot\installation.json"|ConvertFrom-Json
if($config.app -notmatch '^app-[a-f0-9]+$'){throw 'Invalid installation'}
Set-Location -LiteralPath (Join-Path $PSScriptRoot $config.app)
$env:WITCHUP_REVIEW_CODEX_HOME=$config.codexHome
$env:WITCHUP_CODEX=$config.codex
if($config.development){
 if($config.development.project -ne $config.projectId -or $config.development.device -ne $config.observerDevice -or $config.development.repo -ne $config.checkout){throw 'Development binding does not match installation'}
 $env:WITCHUP_DEVELOPMENT=$config.development|ConvertTo-Json -Compress -Depth 6
}
$node=$config.node
if($Stop){& $node assistant.ts disconnect;exit $LASTEXITCODE}
if($Pair -or $Check){
 $b=& $node assistant.ts pair $config.origin $config.projectId|ConvertFrom-Json
 if($LASTEXITCODE -or !$b.fingerprint){throw 'Pairing unavailable'}
 $bytes=[Text.Encoding]::UTF8.GetBytes((@($b.origin,$b.projectId,$b.deviceId,$b.fingerprint) -join '|'))
 $hash=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-','')
 $code=$hash.Substring(0,12) -replace '(.{4})(.{4})(.{4})','$1 $2 $3'
 if($Check){Write-Output $code;exit}
 Add-Type -AssemblyName System.Windows.Forms
 Start-Process "$($b.origin)/app/#board?project=$($b.projectId)&assistant=$($b.deviceId).$($b.fingerprint)"
 [void][Windows.Forms.MessageBox]::Show("请核对 Hub 页面上的短码，一致后在网页确认连接。  $code","Witchup Assistant - $code")
 exit
}
& $node assistant.ts connect
exit $LASTEXITCODE
