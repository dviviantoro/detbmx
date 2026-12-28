#!/bin/sh
# Builds both firmwares and copies them to docs/firmware/ for the one-click installer on the guide page.
# The installer (ESP Web Tools) flashes one merged image per board from address 0.
# For the checkpoint the page adds a second part at 0x310000: the 4 KB "peer" partition holding the timer's address
# (built in the browser by docs/assets/peer.js; the layout is in partitions_checkpoint.csv).
# For both boards the page adds one more part at 0x311000: the 4 KB "idle" partition holding the auto sleep time chosen
# on the page (docs/assets/idle.js; partitions_checkpoint.csv, and partitions_idle.csv for the display), and, when a
# hotspot was typed, one at 0x313000: the board's name and the hotspot ("net", docs/assets/net.js).
# So an image written here must end before the second program slot at 0x190000: node tools/idle-test.js checks it.
# It also publishes the program alone (docs/firmware/ota/<kind>.bin and .json) for updates over the air: a board's own
# page fetches it from the website (lib/board_update, tools/publish_ota.py).
# Run this after every firmware change, then commit docs/firmware/.
set -e
cd "$(dirname "$0")/.."
PIO=$(command -v pio || echo "$HOME/.platformio/penv/bin/pio")
"$PIO" run -e detbmx-display -e detbmx-checkpoint
mkdir -p docs/firmware
# The version and the build number were written by the build itself (tools/fw_version.py): the installer window shows the same.
VERSION="$(sed -n 's/#define FW_VERSION "\(.*\)"/\1/p' lib/board_update/fw_version.h)"

write_manifest() {  # env (= the file name), name shown in the installer, chip family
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

write_manifest detbmx-display "detbmx-display" "ESP32-C3"
write_manifest detbmx-checkpoint "detbmx-checkpoint" "ESP32-C3"
python3 tools/publish_ota.py display .pio/build/detbmx-display/firmware.bin
python3 tools/publish_ota.py checkpoint .pio/build/detbmx-checkpoint/firmware.bin
echo "Wrote docs/firmware/ (version $VERSION)"
