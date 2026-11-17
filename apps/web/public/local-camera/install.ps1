$ErrorActionPreference='Stop'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
if (-not [Environment]::Is64BitOperatingSystem) { throw 'O NodeOS Video Local precisa de Windows 64 bits.' }
$base=Join-Path $env:LOCALAPPDATA 'NodeOS\VideoLocal'
$runtime=Join-Path $base 'python-3.13.12'
$data=Join-Path $base 'dados'
$downloads=Join-Path $base 'downloads'
$ffmpegDir=Join-Path $base 'ffmpeg-9.0.2'
foreach($folder in @($base,$runtime,$data,$downloads,$ffmpegDir)){ New-Item -ItemType Directory -Force -Path $folder | Out-Null }
function Get-Verified([string]$url,[string]$path,[string]$hash){
 Write-Host "Baixando $([System.IO.Path]::GetFileName($path))..."
 Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $path
 if((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hash){throw "Integridade inválida para $([System.IO.Path]::GetFileName($path))."}
}
$pythonZip=Join-Path $downloads 'python-3.13.12-embed-amd64.zip'
$pythonExe=Join-Path $runtime 'pythonw.exe'
if(-not (Test-Path -LiteralPath $pythonExe)){
 Get-Verified 'https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip' $pythonZip '76F238F606250C87C6BEAC75DCCD35EE99070A13490555936ABB6CB64ECCE3D0'
 Expand-Archive -LiteralPath $pythonZip -DestinationPath $runtime -Force
 Remove-Item -LiteralPath $pythonZip -Force
}
$ffmpeg=Join-Path $ffmpegDir 'ffmpeg.exe'
if(-not (Test-Path -LiteralPath $ffmpeg)){
 $ffZip=Join-Path $downloads 'ffmpeg-9.0.2-essentials_build.zip'
 Get-Verified 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.zip' $ffZip '60F467265B1E312373DBCD92200C2618A74850F98D3D078E94296BB3FA2047BA'
 $extract=Join-Path $downloads 'ffmpeg-9.0.2-extract'
 New-Item -ItemType Directory -Force -Path $extract | Out-Null
 Expand-Archive -LiteralPath $ffZip -DestinationPath $extract -Force
 $executable=Join-Path $extract 'ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe'
 if(-not (Test-Path -LiteralPath $executable)) { throw 'Executável do FFmpeg não encontrado no pacote.' }
 Copy-Item -LiteralPath $executable -Destination $ffmpeg -Force
 $resolvedDownloads=(Resolve-Path -LiteralPath $downloads).Path
 $resolvedExtract=(Resolve-Path -LiteralPath $extract).Path
 if($resolvedExtract -ne (Join-Path $resolvedDownloads 'ffmpeg-9.0.2-extract')){throw 'Diretório temporário inesperado.'}
 Remove-Item -LiteralPath $resolvedExtract -Recurse -Force
 Remove-Item -LiteralPath $ffZip -Force
}
Get-Verified 'https://nodeos.com.br/local-camera/v4/relay.py' (Join-Path $runtime 'relay.py') 'DEE4E4C2AE79FDD1796A9D4D1827727AEB0EBB61FDDEF7875BC36A0F0A989AF2'
Get-Verified 'https://nodeos.com.br/local-camera/windows_secrets.py' (Join-Path $runtime 'windows_secrets.py') '3CC8BFB66FB0C9378786297AF928180C82DF633CF8DB920E17D703FB05C95DF0'
$startup=[Environment]::GetFolderPath('Startup')
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut((Join-Path $startup 'NodeOS Video Local.lnk'))
$link.TargetPath=$pythonExe
$link.Arguments='"{0}" --root "{1}" --ffmpeg "{2}"' -f (Join-Path $runtime 'relay.py'),$data,$ffmpeg
$link.WorkingDirectory=$runtime
$link.WindowStyle=7
$link.Description='NodeOS Video Local'
$link.Save()
try { $listener=Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 17654 -State Listen -ErrorAction Stop } catch { $listener=$null }
if ($listener) {
 $process=Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
 if ($process -and $process.ExecutablePath -eq $pythonExe -and $process.CommandLine.Contains((Join-Path $runtime 'relay.py'))) {
  Stop-Process -Id $listener.OwningProcess -ErrorAction Stop
  $listener=$null
 }
}
if(-not $listener){Start-Process -FilePath $pythonExe -ArgumentList $link.Arguments -WorkingDirectory $runtime -WindowStyle Hidden}
Write-Host 'NodeOS Video Local instalado. Abra NodeOS > Visao geral > Configurar > Conectar este computador.'



