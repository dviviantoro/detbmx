#!/usr/bin/env bash
# Convert the source MP3s in assets/ to the format the controller plays from LittleFS:
# 16 kHz, mono, 16-bit PCM WAV. Output goes to data/ (the PlatformIO filesystem folder).
# Upload with: pio run -t uploadfs
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data

convert() {
  ffmpeg -y -loglevel error -i "assets/$1" ${3:+-af "$3"} -ac 1 -ar 16000 -sample_fmt s16 \
         -fflags +bitexact -flags:a +bitexact "data/$2"
  echo "assets/$1 -> data/$2"
}

convert bmx-gate-ready.mp3 ready.wav    # "ready" voice, before the random delay
# The "go" source has 0.5 s of nothing before its first beep. The light triggers as the sound starts (and the magnet
# GATE_DROP_AT_MS later, counted from the same start), so that is cut off, all but 15 ms. The website's simulator plays
# the same cut.
GO_TRIM="atrim=start=0.488,asetpts=PTS-STARTPTS,afade=t=in:d=0.005"
convert bmx-gate-go.mp3    go.wav  "$GO_TRIM"   # "go" beeps: the light runs with them, the gate drops with the long one
ffmpeg -y -loglevel error -i assets/bmx-gate-go.mp3 -af "$GO_TRIM" -b:a 64k -fflags +bitexact -flags:a +bitexact \
       docs/audio/go.mp3
convert i_am_master.mp3    master.wav   # announced when this controller becomes master
convert i_am_slave.mp3     slave.wav    # announced when another controller becomes master

