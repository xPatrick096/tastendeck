# Liest „Läuft gerade“ aus den Windows-Mediensteuerelementen (GSMTC) und schreibt bei Änderungen eine JSON-Zeile.
# Kein Spotify-Konto nötig. Läuft dauerhaft, beendet sich mit dem Elternprozess (-ParentPid).
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Await($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(5000) | Out-Null; $t.Result }

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

$last = ''
while ($true) {
  # ReadLineAsync auf der Konsole blockiert in PS 5.1 → Elternprozess prüfen statt stdin
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit 0 }
  try {
    $sessions = @($mgr.GetSessions())
    $s = $sessions | Where-Object { $_.SourceAppUserModelId -like '*Spotify*' } | Select-Object -First 1
    if (-not $s) { $s = $mgr.GetCurrentSession() }
    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $status = [string]$s.GetPlaybackInfo().PlaybackStatus
      $o = [ordered]@{ app = $s.SourceAppUserModelId; title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; status = $status }
    } else { $o = [ordered]@{ app = $null; status = 'Closed' } }
    $json = $o | ConvertTo-Json -Compress
    # shortcut: kein Cover (WinRT-Stream in PS 5.1 nicht lesbar), Cover kommt aus der Spotify-API
    if ($json -ne $last) { [Console]::Out.WriteLine($json); [Console]::Out.Flush(); $last = $json }
  } catch { [Console]::Out.WriteLine((@{ error = $_.Exception.Message } | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
  Start-Sleep -Milliseconds 800
}
