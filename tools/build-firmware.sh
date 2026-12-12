#!/bin/sh
# Builds both firmwares and copies them to docs/firmware/ for the one-click installer on the guide page.
# The installer (ESP Web Tools) flashes one merged image per board from address 0.
# For the checkpoint the page adds a second part at 0x150000: the 4 KB "peer" partition holding the timer's address
# (built in the browser by docs/assets/peer.js; the layout is in partitions_checkpoint.csv).
# Run this after every firmware change, then commit docs/firmware/.
set -e
cd "$(dirname "$0")/.."
PIO=$(command -v pio || echo "$HOME/.platformio/penv/bin/pio")
"$PIO" run -e display -e checkpoint
mkdir -p docs/firmware
VERSION="$(date +%Y.%m.%d)-$(git rev-parse --short HEAD 2>/dev/null || echo local)"

write_manifest() {  # env, name, chip family
  cp ".pio/build/$1/firmware.factory.bin" "docs/firmware/$1.bin"
  cat > "docs/firmware/$1.json" <<JSON
{
  "name": "$2",
  "version": "$VERSION",
  "builds": [
    { "chipFamily": "$3", "parts": [ { "path": "$1.bin", "offset": 0 } ] }
  ]
}
JSON
}

write_manifest display "DetBMX display unit" "ESP32-C3"
write_manifest checkpoint "DetBMX checkpoint" "ESP32-C3"
echo "Wrote docs/firmware/ (version $VERSION)"
