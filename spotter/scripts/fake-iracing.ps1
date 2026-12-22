# A stand-in for iRacing: shares live data under the same names and in the same layout (irsdk_defines.h), 60 times a second.
# A car is on the left. With -Pit it's clear for 2 s, then a car left, then pit road at twice the limit. Runs for the given number of seconds, then says it has closed, as iRacing does.
param([int]$Seconds = 10, [switch]$Pit)
$vars = @(@('IsOnTrack', 1, 1), @('SessionNum', 2, 0), @('CarLeftRight', 2, 2), @('Speed', 4, 50), @('OnPitRoad', 1, 0), @('DisplayUnits', 2, 1)) # name, type (1 yes/no, 2 whole, 4 decimal), value
$yaml = "---`nWeekendInfo:`n TrackID: 9`n SubSessionID: 77`n TrackPitSpeedLimit: 72.00 kph`nSessionInfo:`n Sessions:`n - SessionNum: 0`n   SessionType: Race`n...`n"
$varAt = 112; $yamlAt = $varAt + 144 * $vars.Count; $bufAt = $yamlAt + 1024; $bufLen = 4 * $vars.Count
$map = [IO.MemoryMappedFiles.MemoryMappedFile]::CreateNew('Local\IRSDKMemMapFileName', 65536)
$ready = New-Object Threading.EventWaitHandle($false, 'AutoReset', 'Local\IRSDKDataValidEvent')
$m = $map.CreateViewAccessor()
function Text($at, $s) { $b = [Text.Encoding]::ASCII.GetBytes($s); $m.WriteArray($at, $b, 0, $b.Length) }
$i = 0; foreach ($n in 2, 1, 60, 1, 1024, $yamlAt, $vars.Count, $varAt, 1, $bufLen) { $m.Write(4 * $i++, [int]$n) }
$m.Write(52, [int]$bufAt)
Text $yamlAt $yaml
for ($i = 0; $i -lt $vars.Count; $i++) {
  $at = $varAt + 144 * $i; $m.Write($at, [int]$vars[$i][1]); $m.Write($at + 4, [int](4 * $i)); $m.Write($at + 8, [int]1); Text ($at + 16) $vars[$i][0]
  if ($vars[$i][1] -eq 4) { $m.Write($bufAt + 4 * $i, [single]$vars[$i][2]) } else { $m.Write($bufAt + 4 * $i, [int]$vars[$i][2]) }
}
Write-Output 'ready'
$end = (Get-Date).AddSeconds($Seconds); $tick = 1000
$from = Get-Date
function Drive($t) {
  $left = $t -ge 2 -and $t -lt 4; $road = $t -ge 6 -and $t -lt 9
  $m.Write($bufAt + 8, [int]$(if ($left) { 2 } else { 1 })); $m.Write($bufAt + 12, [single]$(if ($road) { 40 } else { 50 })); $m.Write($bufAt + 16, [int]$road)
}
while ((Get-Date) -lt $end) { $tick++; if ($Pit) { Drive ((Get-Date) - $from).TotalSeconds }; $m.Write(48, [int]$tick); [void]$ready.Set(); Start-Sleep -Milliseconds 16 }
$m.Write(4, [int]0); Start-Sleep -Seconds 2
