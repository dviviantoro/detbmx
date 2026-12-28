#!/usr/bin/env python3
"""Publishes the program of one board for updates over the air (lib/board_update): copies the program-only image to
docs/firmware/ota/<kind>.bin and writes docs/firmware/ota/<kind>.json, which the board's own page reads from the website:

    {"kind": "gate", "version": "2026.12.19-168ec18", "build": 187, "size": 1221589, "sha256": "...", "file": "gate.bin"}

`build` is the number of commits: a board offers "Update" only when this is bigger than the build it runs. The version
and the build come from lib/board_update/fw_version.h, which the build wrote (tools/fw_version.py), and are checked
against the text inside the image, so the manifest can never describe another program than the file next to it.

usage: tools/publish_ota.py <kind> <program-only image, e.g. .pio/build/detbmx-display/firmware.bin>
"""
import hashlib
import json
import os
import re
import shutil
import sys

KINDS = ("gate", "light", "display", "checkpoint")
SLOT = 0x180000          # partitions_*.csv: the size of a program slot


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in KINDS:
        sys.exit("usage: publish_ota.py <%s> <image>" % "|".join(KINDS))
    kind, image = sys.argv[1], sys.argv[2]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "lib", "board_update", "fw_version.h")) as f:
        header = f.read()
    version = re.search(r'FW_VERSION "([^"]+)"', header).group(1)
    build = int(re.search(r"FW_BUILD (\d+)", header).group(1))
    with open(image, "rb") as f:
        data = f.read()

    if data[0] != 0xE9 or int.from_bytes(data[12:14], "little") != 5:
        sys.exit("%s is not a program image for the ESP32-C3" % image)
    if len(data) > SLOT:
        sys.exit("%s is %d bytes: it does not fit a program slot (%d)" % (image, len(data), SLOT))
    marker = ("DETBMX-FW:%s:%s" % (kind, version)).encode()
    if marker not in data:
        sys.exit("%s does not carry %r: it was not built as the %s program of this version" % (image, marker.decode(), kind))

    out = os.path.join(root, "docs", "firmware", "ota")
    os.makedirs(out, exist_ok=True)
    shutil.copyfile(image, os.path.join(out, kind + ".bin"))
    manifest = {
        "kind": kind,
        "version": version,
        "build": build,
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "file": kind + ".bin",
    }
    with open(os.path.join(out, kind + ".json"), "w") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print("published %s: version %s, build %d, %d bytes" % (kind, version, build, len(data)))


main()
