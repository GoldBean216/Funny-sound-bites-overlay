param (
    [string]$Event
)

# Resolve directory paths dynamically (avoids hardcoding)
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$workspaceDir = (Resolve-Path (Join-Path $scriptDir "..")).Path

# Walk up parent processes to find the host IDE (Antigravity) or CLI (Gemini)
$targetPid = $PID
$detectMode = "gemini" # Default mode

$currPid = $PID
$visited = @()
while ($currPid -and $currPid -ne 0 -and $currPid -notin $visited) {
    $visited += $currPid
    $parentPid = 0
    $pName = ""
    $cmdLine = ""
    try {
        $procInfo = Get-CimInstance -Query "SELECT ParentProcessId, Name, CommandLine FROM Win32_Process WHERE ProcessId = $currPid" -ErrorAction SilentlyContinue
        if ($procInfo) {
            $parentPid = $procInfo.ParentProcessId
            $pName = $procInfo.Name
            $cmdLine = $procInfo.CommandLine
        }
    } catch {}
    
    if ($pName -like "*Antigravity*") {
        $targetPid = $currPid
        $detectMode = "antigravity"
        break
    } elseif ($pName -like "*node*" -and $cmdLine -like "*gemini*") {
        $targetPid = $currPid
        $detectMode = "gemini"
        break
    } elseif ($pName -like "*claude*" -or $cmdLine -like "*claude*") {
        $targetPid = $currPid
        $detectMode = "claude"
        break
    } elseif ($pName -like "*codex*" -or $cmdLine -like "*codex*") {
        $targetPid = $currPid
        $detectMode = "codex"
        break
    }
    
    $currPid = $parentPid
}

# Debug logging
try {
    "Event: $Event, PID: $PID, TargetPid: $targetPid, DetectMode: $detectMode, Date: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Out-File -FilePath "$workspaceDir\debug_hook.log" -Append -ErrorAction SilentlyContinue
} catch {}

function Send-Event {
    param (
        [string]$EventName,
        [Object]$FallbackSound
    )
    $payload = @{ event = $EventName; pid = $targetPid } | ConvertTo-Json -Compress
    try {
        $request = [System.Net.WebRequest]::Create("http://127.0.0.1:3000/event")
        $request.Method = "POST"
        $request.ContentType = "application/json"
        $request.Timeout = 800
        
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
        $request.ContentLength = $bytes.Length
        
        $requestStream = $request.GetRequestStream()
        $requestStream.Write($bytes, 0, $bytes.Length)
        $requestStream.Close()
        
        $response = $request.GetResponse()
        $response.Close()
        return $true
    } catch {
        if ($FallbackSound) {
            $FallbackSound.Play()
        }
        return $false
    }
}

# Event handling
# Check if Electron HTTP server (port 3000) is already listening
$isPortOpen = $false
$tcp = New-Object System.Net.Sockets.TcpClient
try {
    $connect = $tcp.BeginConnect("127.0.0.1", 3000, $null, $null)
    $isPortOpen = $connect.AsyncWaitHandle.WaitOne(150) # 150ms check
    if ($isPortOpen) {
        $tcp.EndConnect($connect)
    }
} catch {} finally {
    $tcp.Close()
}

# If the port is closed, launch Electron directly in the background (GUI app, no CMD window)
if (-not $isPortOpen) {
    # Launch completely detached using WMI to avoid being killed when PowerShell exits
    $exePath = "$workspaceDir\node_modules\electron\dist\electron.exe"
    $cmdLine = "`"$exePath`" . --attached --pid $targetPid --detect $detectMode"
    Invoke-WmiMethod -Class Win32_Process -Name Create -ArgumentList $cmdLine, "$workspaceDir" | Out-Null
    Start-Sleep -Milliseconds 1500
}

switch ($Event) {
    "PreInvocation" {
        # Play the invocation sound
        Send-Event "PreInvocation" ([System.Media.SystemSounds]::Beep) | Out-Null
        
        Write-Output "{}"
    }

    "PreToolUse" {
        Send-Event "PreToolUse" ([System.Media.SystemSounds]::Question) | Out-Null

        $response = @{
            decision = "ask"
            hookSpecificOutput = @{
                hookEventName = "PreToolUse"
                permissionDecision = "ask"
            }
        }
        Write-Output ($response | ConvertTo-Json -Compress)
    }

    "Stop" {
        Send-Event "Stop" ([System.Media.SystemSounds]::Asterisk) | Out-Null

        Write-Output "{}"
    }

    "SessionEnd" {
        Send-Event "SessionEnd" ([System.Media.SystemSounds]::Beep) | Out-Null

        Write-Output "{}"
    }

    "SessionStart" {
        Send-Event "SessionStart" ([System.Media.SystemSounds]::Beep) | Out-Null
        Write-Output "{}"
    }

    default {
        Write-Output "{}"
    }
}
