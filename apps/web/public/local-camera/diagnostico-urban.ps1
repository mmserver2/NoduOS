$ErrorActionPreference = 'Continue'
$ips = @('10.20.10.10','10.20.10.11','10.20.10.12','10.20.10.17')
Write-Host '=== NodeOS: diagnostico do video local (sem senhas ou imagens) ==='
Write-Host "Horario: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
Write-Host '--- Computador e rede ---'
Get-CimInstance Win32_ComputerSystem | Select-Object Model,NumberOfLogicalProcessors,@{n='MemoriaGB';e={[math]::Round($_.TotalPhysicalMemory/1GB,1)}} | Format-List
Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription,LinkSpeed,Status | Format-Table -AutoSize
Write-Host '--- Teste da rede das cameras (10 pings cada) ---'
foreach ($ip in $ips) {
 $p = @(Test-Connection -ComputerName $ip -Count 10 -ErrorAction SilentlyContinue)
 $avg = if ($p.Count) { [math]::Round(($p | Measure-Object -Property ResponseTime -Average).Average,1) } else { '-' }
 $max = if ($p.Count) { ($p | Measure-Object -Property ResponseTime -Maximum).Maximum } else { '-' }
 Write-Host "$ip recebidos=$($p.Count)/10 media_ms=$avg max_ms=$max"
}
Write-Host '--- Servico local ---'
try { Invoke-RestMethod 'http://127.0.0.1:17654/v1/health' -Headers @{Origin='https://nodeos.com.br'} -TimeoutSec 5 | Format-List } catch { Write-Host 'Servico local indisponivel.' }
Write-Host '--- Amostras de 30 segundos: mantenha as cameras abertas no NodeOS ---'
$logical = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
for ($i=1; $i -le 6; $i++) {
 $first=@{}; Get-Process ffmpeg -ErrorAction SilentlyContinue | ForEach-Object { $first[$_.Id]=$_.CPU }
 Start-Sleep -Seconds 5
 $ff=@(Get-Process ffmpeg -ErrorAction SilentlyContinue)
 $cpu=0; foreach ($p in $ff) { if($first.ContainsKey($p.Id) -and $null -ne $p.CPU) {$cpu += [math]::Max(0,($p.CPU-$first[$p.Id]))} }
 $load=(Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
 $cache=Join-Path $env:LOCALAPPDATA 'NodeOS\VideoLocal\dados\cache'
 $dirs=@(Get-ChildItem -LiteralPath $cache -Directory -Filter 'nodeos-camera-*' -ErrorAction SilentlyContinue)
 $ages=@(); foreach($d in $dirs){$last=Get-ChildItem -LiteralPath $d.FullName -Filter 'segment-*.ts' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if($last){$ages += [math]::Round(((Get-Date)-$last.LastWriteTime).TotalSeconds,1)} else {$ages += 'sem-segmento'}}
 $pct=if($logical){[math]::Round(100*$cpu/(5*$logical),1)}else{'-'}
 Write-Host "amostra=$i CPU_total_percent=$load CPU_ffmpeg_percent=$pct processos_ffmpeg=$($ff.Count) transmissoes_locais=$($dirs.Count) idade_ultimos_segmentos_s=$($ages -join ',')"
}
Write-Host '=== Fim. Envie somente esta saida ao suporte. ==='
