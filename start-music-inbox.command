#!/bin/bash
cd "/Users/joeback/Documents/Codex/2026-05-21/i-want-to-build-a-small" || exit 1

if ! pgrep -f "node server.mjs" >/dev/null 2>&1; then
  nohup npm start >/tmp/music-inbox.log 2>&1 &
  sleep 2
fi

open "http://127.0.0.1:3000/"
