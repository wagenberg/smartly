<#
.SYNOPSIS
    Registrerer en daglig Windows Oppgaveplanlegger-jobb (man–fre kl. 22:45)
    som kjører Raptor QS Python-scriptet og kopierer raptor_qs_backtest_data.json
    til Google Drive for Desktop-mappen (slik at Apps Script alltid serverer ferske tall).

.EXAMPLE
    .\schedule_windows.ps1 `
        -PythonScript "C:\sti\til\ditt_raptor_script.py" `
        -OutputJson "C:\sti\til\raptor_qs_backtest_data.json" `
        -GoogleDriveTarget "G:\My Drive\raptor_qs_backtest_data.json"
#>

param(
    [Parameter(Mandatory = $true)]
    [string]$PythonScript,

    [Parameter(Mandatory = $true)]
    [string]$OutputJson,

    [Parameter(Mandatory = $true)]
    [string]$GoogleDriveTarget,

    [string]$PythonExe = "python",
    [string]$TaskName = "Smartly_RaptorQS_DailyUpdate",
    [string]$RunTime = "22:45"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $PythonScript)) {
    throw "Fant ikke Python-scriptet: $PythonScript"
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$runnerPath = Join-Path $scriptDir "run_daily_job.ps1"
$logPath = Join-Path $scriptDir "daily_update.log"

$runnerContent = @"
`$ErrorActionPreference = "Stop"
`$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path "$logPath" -Value "[`$timestamp] Starter oppdatering..."
try {
    Push-Location (Split-Path -Parent "$PythonScript")
    & "$PythonExe" "$PythonScript" *>> "$logPath"
    Pop-Location
    if (Test-Path "$OutputJson") {
        Copy-Item -Path "$OutputJson" -Destination "$GoogleDriveTarget" -Force
        Add-Content -Path "$logPath" -Value "[`$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] OK: Kopierte til $GoogleDriveTarget"
    } else {
        Add-Content -Path "$logPath" -Value "[`$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] FEIL: Fant ikke $OutputJson etter kjøring."
    }
} catch {
    Add-Content -Path "$logPath" -Value "[`$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] FEIL: `$_"
}
"@

Set-Content -Path $runnerPath -Value $runnerContent -Encoding UTF8

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runnerPath`""
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $RunTime
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

Write-Host "Registrert oppgave '$TaskName' (man–fre kl. $RunTime)." -ForegroundColor Green
Write-Host "Kjøreskript: $runnerPath"
Write-Host "Loggfil:     $logPath"
Write-Host ""
Write-Host "For å teste med én gang:"
Write-Host "  Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "For å fjerne oppgaven igjen:"
Write-Host "  Unregister-ScheduledTask -TaskName '$TaskName' -Confirm:`$false"
