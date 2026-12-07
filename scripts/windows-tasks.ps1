param(
  [Parameter(Mandatory)][string]$Work,
  [Parameter(Mandatory)][string]$Python,
  [switch]$WeChat,
  [switch]$Apply
)
$ErrorActionPreference='Stop'
$Work=(Resolve-Path -LiteralPath $Work).Path
$Python=(Resolve-Path -LiteralPath $Python).Path
$Pythonw=Join-Path (Split-Path $Python) 'pythonw.exe'
if (!(Test-Path -LiteralPath $Pythonw)) {throw 'Missing pythonw.exe'}
$ProfileData=Get-Content -LiteralPath (Join-Path $Work 'settings.json') -Raw -Encoding utf8 | ConvertFrom-Json
if ($ProfileData.worker -notmatch '^[a-z][a-z0-9-]{4,53}[a-z0-9]$') {throw 'Invalid name'}
$User=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$Jobs=@(@{Kind='Pages';Dir=(Join-Path $Work 'engine');Args='-I -B -X utf8 kb.py sync --apply'})
if ($WeChat) {
  $Jobs+=@{Kind='Inbox';Dir=(Join-Path $Work 'receiver');Args='-B -X utf8 -m local.sync'}
}
foreach ($Job in $Jobs) {
  $Name='BoardVault-'+$ProfileData.worker+'-'+$Job.Kind
  $Current=Get-ScheduledTask -TaskPath '\' -TaskName $Name -ErrorAction SilentlyContinue
  if ($Current) {
    if ($Current.Actions.Count -ne 1 -or $Current.Actions[0].WorkingDirectory -ne $Job.Dir -or $Current.Actions[0].Arguments -ne $Job.Args -or $Current.Actions[0].Execute -ne $Pythonw) {throw 'Different task already uses this name'}
    Write-Output "Already registered $Name"
    continue
  }
  Write-Output "$Name | $Pythonw | $($Job.Dir) | $($Job.Args)"
  if (!$Apply) {continue}
  $Action=New-ScheduledTaskAction -Execute $Pythonw -Argument $Job.Args -WorkingDirectory $Job.Dir
  $Logon=New-ScheduledTaskTrigger -AtLogOn -User $User
  $Timer=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(15) -RepetitionInterval (New-TimeSpan -Minutes 15)
  $Principal=New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
  $Settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskPath '\' -TaskName $Name -Action $Action -Trigger @($Logon,$Timer) -Settings $Settings -Principal $Principal |Out-Null
  Start-ScheduledTask -TaskName $Name
}
