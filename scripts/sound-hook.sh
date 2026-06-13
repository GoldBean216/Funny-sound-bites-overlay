#!/bin/bash
EVENT="$1"

# JSON payload
BODY="{\"event\":\"$EVENT\",\"pid\":$$}"

# Resolve workspace path dynamically
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

case "$EVENT" in
    "PreInvocation")
        # Check if port 3000 is open using nc
        nc -z 127.0.0.1 3000 >/dev/null 2>&1
        if [ $? -ne 0 ]; then
            # Port is closed, start Electron in the background using the existing start-window.sh
            cd "$WORKSPACE_DIR"
            chmod +x "./start-window.sh"
            ./start-window.sh --attached --pid $$ >/dev/null 2>&1
            sleep 1.5
        fi
        # Send HTTP POST to local Electron server
        curl -s -X POST -H "Content-Type: application/json" -d "$BODY" --max-time 1 http://127.0.0.1:3000/event >/dev/null 2>&1
        if [ $? -ne 0 ]; then
            # Fallback to macOS native afplay or beep
            afplay /System/Library/Sounds/Glass.aiff >/dev/null 2>&1 || echo -ne "\a"
        fi
        echo '{}'
        ;;
        
    "PreToolUse")
        # Send HTTP POST to local Electron server
        curl -s -X POST -H "Content-Type: application/json" -d "$BODY" --max-time 1 http://127.0.0.1:3000/event >/dev/null 2>&1
        if [ $? -ne 0 ]; then
            # Fallback to macOS native afplay
            afplay /System/Library/Sounds/Tink.aiff >/dev/null 2>&1 || echo -ne "\a"
        fi
        echo '{"decision":"ask","hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}'
        ;;
        
    "Stop")
        # Send HTTP POST to local Electron server
        curl -s -X POST -H "Content-Type: application/json" -d "$BODY" --max-time 1 http://127.0.0.1:3000/event >/dev/null 2>&1
        if [ $? -ne 0 ]; then
            # Fallback to macOS native afplay
            afplay /System/Library/Sounds/Glass.aiff >/dev/null 2>&1 || echo -ne "\a"
        fi
        echo '{}'
        ;;

    "SessionEnd")
        # Send HTTP POST to local Electron server
        curl -s -X POST -H "Content-Type: application/json" -d "$BODY" --max-time 1 http://127.0.0.1:3000/event >/dev/null 2>&1
        echo '{}'
        ;;
        
    *)
        echo '{}'
        ;;
esac
