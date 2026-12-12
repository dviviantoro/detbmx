#!/usr/bin/env bash
# Convert the source MP3s in assets/ to the format the controller plays from LittleFS:
# 16 kHz, mono, 16-bit PCM WAV. Output goes to data/ (the PlatformIO filesystem folder).
# Upload with: pio run -t uploadfs
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data

convert() {
  ffmpeg -y -loglevel error -i "assets/$1" -ac 1 -ar 16000 -sample_fmt s16 \
         -fflags +bitexact -flags:a +bitexact "data/$2"
  echo "assets/$1 -> data/$2"
}

convert bmx-gate-ready.mp3 ready.wav    # "ready" voice, before the random delay
convert bmx-gate-go.mp3    go.wav       # "go" beep, when the gate drops
convert i_am_master.mp3    master.wav   # announced when this controller becomes master
convert i_am_slave.mp3     slave.wav    # announced when another controller becomes master

