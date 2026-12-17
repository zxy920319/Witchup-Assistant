param([Parameter(Mandatory)][string]$Vault,[Parameter(Mandatory)][string]$Output)
$ErrorActionPreference='Stop'
$env:PYTHONPATH=(Resolve-Path $Vault).Path
python -B -m PyInstaller --clean --noconfirm --onefile --console --name observer --paths $env:PYTHONPATH --distpath "$Output\dist" --workpath "$Output\work" --specpath $Output "$PSScriptRoot\desktop_observer.py"
if($LASTEXITCODE){throw 'Observer build failed'}
