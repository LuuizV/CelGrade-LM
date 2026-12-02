$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
function Check-Icon([string]$file,[string]$name){
  if(-not (Test-Path $file)){throw "Executável ausente: $file"}
  $icon=[System.Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path $file).Path)
  if($null -eq $icon){throw "Ícone não encontrado em $file"}
  $bmp=$icon.ToBitmap()
  $pixel=$bmp.GetPixel([int][Math]::Floor($bmp.Width/2),[int][Math]::Floor($bmp.Height/2))
  if($pixel.R -lt 150 -or $pixel.G -lt 90 -or $pixel.B -gt 150){throw "Centro dourado ausente no ícone de $file"}
  $bmp.Save((Join-Path (Resolve-Path 'visual-check').Path "$name.png"),[System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose();$icon.Dispose()
}
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$installer="release/CelGrade-LM-Setup-$version.exe"
Check-Icon 'release/win-unpacked/CelGrade LM.exe' 'executavel-icon'
Check-Icon $installer 'instalador-icon'
$target=Join-Path $env:RUNNER_TEMP 'celgrade-0100-smoke'
$p=Start-Process -FilePath (Resolve-Path $installer).Path -ArgumentList @('/S',"/D=$target") -Wait -PassThru
if($p.ExitCode -ne 0){throw "Falha na instalação: $($p.ExitCode)"}
$shell=New-Object -ComObject WScript.Shell
$desktopRoots=@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('CommonDesktopDirectory'))
$menuRoots=@([Environment]::GetFolderPath('StartMenu'),[Environment]::GetFolderPath('CommonStartMenu'))
foreach($group in @(@{name='Desktop';roots=$desktopRoots},@{name='Menu Iniciar';roots=$menuRoots})){
  $shortcut=$group.roots | Where-Object { $_ -and (Test-Path $_) } | ForEach-Object {Get-ChildItem $_ -Filter 'CelGrade LM.lnk' -Recurse -ErrorAction SilentlyContinue} | Select-Object -First 1
  if(-not $shortcut){throw "Atalho não encontrado: $($group.name)"}
  $link=$shell.CreateShortcut($shortcut.FullName)
  $exe=$link.TargetPath
  if(-not (Test-Path $exe)){throw "Destino inválido: $exe"}
  Check-Icon $exe ($group.name -replace ' ','-')
  Write-Output "PASS: atalho $($group.name), destino e ícone do aplicativo."
}
Write-Output 'PASS: instalação silenciosa em Windows e atalhos.'
