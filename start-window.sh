#!/bin/bash
cd "$(dirname "$0")"
npx -y electron . "$@" >/dev/null 2>&1 &
