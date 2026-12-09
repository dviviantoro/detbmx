#!/usr/bin/env bash
# Builds the GATE CONTROLLER SET firmware and copies it to docs/firmware/ so the
# website can flash it from the browser (ESP Web Tools, Chrome or Edge).
# (The timer set has its own script: tools/build-firmware.sh)
#
#   ./tools/build-gate-firmware.sh
#
# Run it again after every firmware change, then commit docs/firmware/.
# Needs PlatformIO (pio) and python3. Writes:
#   docs/firmware/light-indicator.json        light indicator  (ESP-01)
#   docs/firmware/gate-controller.json        gate controller  (ESP32-C3)
#   docs/firmware/gate-controller-test.json   speaker test     (ESP32-C3)
set -euo pipefail
cd "$(dirname "$0")/.."

PIO="$(command -v pio || true)"
[ -n "$PIO" ] || PIO="$HOME/.platformio/penv/bin/pio"
[ -x "$PIO" ] || { echo "PlatformIO (pio) not found" >&2; exit 1; }

for env in light_indicator gate_controller gate_controller_test; do
    "$PIO" run -e "$env"
done
for env in gate_controller gate_controller_test; do
    "$PIO" run -e "$env" -t buildfs
    "$PIO" run -e "$env" -t idedata > /dev/null     # flash offsets, read below
done

# Date and commit the build was made from; shown in the installer window.
VERSION="$(date +%Y.%m.%d)-$(git rev-parse --short HEAD 2>/dev/null || echo local)"
export VERSION

python3 - <<'PY'
import json, os, shutil, struct, sys

root = os.getcwd()
build = os.path.join(root, ".pio", "build")
out = os.path.join(root, "docs", "firmware")
version = os.environ["VERSION"]


def read(path):
    with open(path, "rb") as f:
        return f.read()


def idedata(env):
    with open(os.path.join(build, env, "idedata.json")) as f:
        return json.load(f)["extra"]["flash_images"]


def partitions(path):
    """{label: (offset, size)} from a compiled partition table."""
    data, table = read(path), {}
    for i in range(0, len(data) - 31, 32):
        entry = data[i:i + 32]
        if entry[:2] != b"\xaa\x50":
            break
        offset, size = struct.unpack("<II", entry[4:12])
        table[entry[12:28].rstrip(b"\0").decode()] = (offset, size)
    return table


def put(src, folder, name):
    os.makedirs(os.path.join(out, folder), exist_ok=True)
    shutil.copyfile(src, os.path.join(out, folder, name))
    return f"{folder}/{name}"


def manifest(slug, title, chip, parts):
    doc = {
        "name": title,
        "version": version,
        "new_install_prompt_erase": False,
        "new_install_improv_wait_time": 0,
        "builds": [{"chipFamily": chip, "parts": [
            {"path": p, "offset": o} for p, o in parts]}],
    }
    with open(os.path.join(out, slug + ".json"), "w") as f:
        json.dump(doc, f, indent=2)
        f.write("\n")


# ---- light indicator: one image at 0x0 ----------------------------------
light = os.path.join(build, "light_indicator", "firmware.bin")
header = read(light)[:4]
if header[0] != 0xE9 or header[2] != 3:
    sys.exit("light indicator image is not flash mode DOUT; "
             "check board_build.flash_mode in platformio.ini")
manifest("light-indicator", "DetBMX light indicator", "ESP8266",
         [(put(light, "light-indicator", "firmware.bin"), 0)])

# ---- gate controller + speaker test: share everything but the app -------
gate, test = "gate_controller", "gate_controller_test"
parts = []
for image in idedata(gate):
    name = os.path.basename(image["path"])
    parts.append((put(image["path"], "gate-controller", name),
                  int(image["offset"], 16)))

layout = partitions(os.path.join(build, gate, "partitions.bin"))
app_offset = layout["app0"][0]
fs_offset, fs_size = layout["spiffs"]

fs_image = os.path.join(build, gate, "littlefs.bin")
if os.path.getsize(fs_image) != fs_size:
    sys.exit("littlefs.bin does not match the spiffs partition size")
app_size = os.path.getsize(os.path.join(build, gate, "firmware.bin"))
if app_size > layout["app0"][1]:
    sys.exit("firmware does not fit the app0 partition")

# The test build must use exactly the same boot files and sound files, or the
# shared copies would be wrong for it.
for name in ("bootloader.bin", "partitions.bin", "littlefs.bin"):
    if read(os.path.join(build, gate, name)) != read(os.path.join(build, test, name)):
        sys.exit(f"{name} differs between {gate} and {test}; build them apart")

gate_app = put(os.path.join(build, gate, "firmware.bin"),
               "gate-controller", "firmware.bin")
test_app = put(os.path.join(build, test, "firmware.bin"),
               "gate-controller", "test-firmware.bin")
fs = put(fs_image, "gate-controller", "littlefs.bin")

manifest("gate-controller", "DetBMX gate controller", "ESP32-C3",
         parts + [(gate_app, app_offset), (fs, fs_offset)])
manifest("gate-controller-test", "DetBMX speaker test", "ESP32-C3",
         parts + [(test_app, app_offset), (fs, fs_offset)])

print("wrote docs/firmware, version", version)
PY

ls -l docs/firmware docs/firmware/*/
