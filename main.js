const { app, BrowserWindow, screen, ipcMain } = require('electron');
const http = require('http');
const path = require('path');
const { exec } = require('child_process');

// Disable autoplay policy restrictions to allow background audio playback without user gestures
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Set user data path to a local folder in the workspace to avoid permission issues when running headlessly/detached
const userDataPath = path.join(__dirname, '.electron-userdata');
app.setPath('userData', userDataPath);

let initialPid = null;
const pidIndex = process.argv.indexOf('--pid');
if (pidIndex !== -1 && pidIndex < process.argv.length - 1) {
    initialPid = parseInt(process.argv[pidIndex + 1], 10);
}

let mainWindow = null;
let server = null;
let isManuallyPositioned = false;

function createWindow() {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { workArea } = primaryDisplay;

    // Set overlay size - default to circular button size (90x90 including padding)
    const width = 90;
    const height = 90;
 
    // Position window at the top-right corner (20px margins)
    const x = workArea.x + workArea.width - width - 20;
    const y = workArea.y + 20;
 
    mainWindow = new BrowserWindow({
        width: width,
        height: height,
        x: x,
        y: y,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        resizable: false,
        skipTaskbar: true,
        hasShadow: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            autoplayPolicy: 'no-user-gesture-required'
        }
    });

    // Make it stay above full-screen apps on macOS
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    
    // Make visible on all virtual workspaces/spaces
    mainWindow.setVisibleOnAllWorkspaces(true);

    mainWindow.loadFile('index.html');

    mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
        console.log(`[Renderer Log] ${message} (at ${path.basename(sourceId)}:${line})`);
    });

    if (initialPid) {
        setTimeout(() => {
            repositionToPid(initialPid);
        }, 100);
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

// Start HTTP server to listen for events from the CLI hooks
function startServer() {
    server = http.createServer((req, res) => {
        // Handle POST requests to /event
        if (req.method === 'POST' && req.url === '/event') {
            let body = '';
            req.on('data', chunk => {
                body += chunk.toString();
            });
            req.on('end', () => {
                try {
                    const data = JSON.parse(body);
                    if (mainWindow && data.event) {
                        // Forward event to renderer process
                        mainWindow.webContents.send('play-event', data.event);

                        if (data.pid) {
                            repositionToPid(data.pid);
                        }
                    }
                } catch (e) {
                    console.error('Failed to parse POST body:', e);
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok' }));
            });
        } else {
            res.writeHead(404);
            res.end();
        }
    });

    // Listen on localhost port 3000
    server.listen(3000, '127.0.0.1', () => {
        console.log('Server running on http://127.0.0.1:3000');
    });
}

// Hide Dock icon on macOS so it runs completely as a background utility
if (process.platform === 'darwin') {
    app.dock.hide();
}

app.whenReady().then(() => {
    createWindow();
    startServer();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

ipcMain.on('quit-app', () => {
    app.quit();
});

ipcMain.on('resize-window', (event, { width, height }) => {
    if (mainWindow) {
        const bounds = mainWindow.getBounds();
        const primaryDisplay = screen.getPrimaryDisplay();
        const { workArea } = primaryDisplay;

        // Calculate center of the current window
        const centerX = bounds.x + (bounds.width / 2);
        const centerY = bounds.y + (bounds.height / 2);

        // Determine the screen center to find the quadrant
        const screenCenterX = workArea.x + (workArea.width / 2);
        const screenCenterY = workArea.y + (workArea.height / 2);

        let newX = bounds.x;
        let newY = bounds.y;

        // Quadrant-based anchor selection to grow inward from screen edges smoothly
        if (centerX > screenCenterX) {
            // Right half of screen -> anchor right edge (grow to the left)
            newX = (bounds.x + bounds.width) - width;
        } else {
            // Left half of screen -> anchor left edge (grow to the right)
            newX = bounds.x;
        }

        if (centerY > screenCenterY) {
            // Bottom half of screen -> anchor bottom edge (grow upwards)
            newY = (bounds.y + bounds.height) - height;
        } else {
            // Top half of screen -> anchor top edge (grow downwards)
            newY = bounds.y;
        }

        // Clamp to screen workArea to prevent going off-screen
        const minX = workArea.x;
        const maxX = workArea.x + workArea.width - width;
        const minY = workArea.y;
        const maxY = workArea.y + workArea.height - height;

        if (newX < minX) newX = minX;
        if (newX > maxX) newX = maxX;
        if (newY < minY) newY = minY;
        if (newY > maxY) newY = maxY;

        mainWindow.setBounds({
            x: Math.round(newX),
            y: Math.round(newY),
            width: width,
            height: height
        });
    }
});

ipcMain.on('move-window-by', (event, { deltaX, deltaY }) => {
    if (mainWindow) {
        isManuallyPositioned = true; // Mark as manually positioned when user drags the window
        const bounds = mainWindow.getBounds();
        mainWindow.setBounds({
            x: Math.round(bounds.x + deltaX),
            y: Math.round(bounds.y + deltaY),
            width: bounds.width,
            height: bounds.height
        });
    }
});

app.on('will-quit', () => {
    if (server) {
        server.close();
    }
});

function getAttachedWindowRect(target, callback) {
    if (process.platform !== 'win32' || !target) {
        callback(null);
        return;
    }

    const escapedTarget = String(target).replace(/'/g, "''");

    const psScript = `
        Add-Type -TypeDefinition @"
        using System;
        using System.Text;
        using System.Runtime.InteropServices;
        using System.Collections.Generic;
        public class Win32 {
            [DllImport("user32.dll")]
            public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
            [DllImport("user32.dll")]
            public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
            [DllImport("user32.dll", CharSet = CharSet.Auto)]
            public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
            [DllImport("user32.dll", CharSet = CharSet.Auto)]
            public static extern int GetClassName(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
            [DllImport("user32.dll")]
            public static extern bool IsWindowVisible(IntPtr hWnd);
            [DllImport("user32.dll")]
            public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
            public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
            public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        }
"@;
        $target = '${escapedTarget}';
        $appPid = ${process.pid};
        $currentPid = 0;
        if ($target -match '^\\d+$') {
            $currentPid = [int]$target;
        } else {
            $wmiProc = Get-WmiObject -Query "SELECT ProcessId, ParentProcessId, Name, CommandLine FROM Win32_Process WHERE Name = 'node.exe' OR Name = 'Antigravity.exe' OR Name = 'claude.exe' OR Name = 'codex.exe'" | Where-Object { $_.CommandLine -like "*$target*" } | Select-Object -First 1;
            if ($wmiProc) {
                $currentPid = $wmiProc.ProcessId;
            }
        }
        if (-not $currentPid -or $currentPid -eq 0) { exit 1 };
        
        $ancestors = @($currentPid);
        $curr = $currentPid;
        $visited = @();
        while ($curr -and $curr -ne 0 -and $curr -notin $visited) {
            $visited += $curr;
            $parentPid = 0;
            try {
                $wmi = Get-WmiObject -Query "SELECT ParentProcessId FROM Win32_Process WHERE ProcessId = $curr" -ErrorAction SilentlyContinue;
                if ($wmi) {
                    $parentPid = $wmi.ParentProcessId;
                    if ($parentPid -and $parentPid -ne 0) {
                        $ancestors += $parentPid;
                    }
                }
            } catch {}
            $curr = $parentPid;
        }

        $visibleWindows = New-Object System.Collections.Generic.List[PSObject];
        $delegate = [Win32+EnumWindowsProc] {
            param($hwnd, $lparam)
            if ([Win32]::IsWindowVisible($hwnd)) {
                $wpid = 0;
                [Win32]::GetWindowThreadProcessId($hwnd, [ref]$wpid);
                if ($wpid -ne $appPid) {
                    $title = New-Object System.Text.StringBuilder 256;
                    [Win32]::GetWindowText($hwnd, $title, 256);
                    $class = New-Object System.Text.StringBuilder 256;
                    [Win32]::GetClassName($hwnd, $class, 256);
                    $visibleWindows.Add([PSCustomObject]@{
                        HWND = $hwnd;
                        PID = $wpid;
                        Title = $title.ToString();
                        Class = $class.ToString();
                    });
                }
            }
            return $true;
        };
        [Win32]::EnumWindows($delegate, [IntPtr]::Zero);

        $foundWindow = $null;
        foreach ($ancestor in $ancestors) {
            $matches = $visibleWindows | Where-Object { $_.PID -eq $ancestor };
            if ($matches) {
                $bestMatch = $null;
                foreach ($m in $matches) {
                    if (-not $bestMatch) {
                        $bestMatch = $m;
                    } elseif ($m.Class -eq 'CASCADIA_HOSTING_WINDOW_CLASS' -or $m.Class -eq 'ConsoleWindowClass') {
                        $bestMatch = $m;
                    } elseif ($m.Title -and -not $bestMatch.Title) {
                        $bestMatch = $m;
                    }
                }
                if ($bestMatch) {
                    $foundWindow = $bestMatch;
                    break;
                }
            }
        }

        if ($foundWindow) {
            $rect = New-Object Win32+RECT;
            if ([Win32]::GetWindowRect($foundWindow.HWND, [ref]$rect)) {
                Write-Output "$($rect.Left),$($rect.Top),$($rect.Right),$($rect.Bottom)";
                exit 0;
            }
        }
        exit 1;
    `.replace(/\r?\n/g, ' ').trim();

    exec(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${psScript}"`, (error, stdout, stderr) => {
        if (error) {
            callback(null);
            return;
        }
        const parts = stdout.trim().split(',');
        if (parts.length === 4) {
            const rect = {
                left: parseInt(parts[0], 10),
                top: parseInt(parts[1], 10),
                right: parseInt(parts[2], 10),
                bottom: parseInt(parts[3], 10)
            };
            callback(rect);
        } else {
            callback(null);
        }
    });
}

function repositionToPid(pid) {
    if (!pid || !mainWindow || isManuallyPositioned) return;
    getAttachedWindowRect(pid, (rect) => {
        if (mainWindow) {
            const bounds = mainWindow.getBounds();
            let newX, newY;
            if (rect) {
                newX = rect.right - bounds.width;
                newY = rect.top;
            } else {
                // Fallback to top-right of screen
                const primaryDisplay = screen.getPrimaryDisplay();
                const { workArea } = primaryDisplay;
                newX = workArea.x + workArea.width - bounds.width - 20;
                newY = workArea.y + 20;
            }
            mainWindow.setBounds({
                x: Math.round(newX),
                y: Math.round(newY),
                width: bounds.width,
                height: bounds.height
            });
        }
    });
}

ipcMain.on('reposition-to-attached', (event, detectMode) => {
    if (!mainWindow || detectMode === 'none' || isManuallyPositioned) return;

    getAttachedWindowRect(detectMode, (rect) => {
        if (mainWindow) {
            const bounds = mainWindow.getBounds();
            let newX, newY;
            if (rect) {
                newX = rect.right - bounds.width;
                newY = rect.top;
            } else {
                // Fallback to top-right of screen
                const primaryDisplay = screen.getPrimaryDisplay();
                const { workArea } = primaryDisplay;
                newX = workArea.x + workArea.width - bounds.width - 20;
                newY = workArea.y + 20;
            }
            mainWindow.setBounds({
                x: Math.round(newX),
                y: Math.round(newY),
                width: bounds.width,
                height: bounds.height
            });
        }
    });
});

ipcMain.on('reset-manual-position', () => {
    isManuallyPositioned = false;
});


