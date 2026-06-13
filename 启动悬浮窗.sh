#!/bin/bash
cd "$(dirname "$0")"
nohup npx -y electron . >/dev/null 2>&1 &
exit 0
