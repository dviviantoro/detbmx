#!/usr/bin/env bash
# Runs the gate controller set's hardware-free checks (message formats, master and slave, whole runs on
# several controllers, battery levels, MAC addresses, how a controller learns its light) on this computer.
# Needs a C++17 compiler.
set -euo pipefail
cd "$(dirname "$0")/.."
dir="$(mktemp -d)"
out="$dir/gate_host_tests"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined \
    -Ilib/gate_protocol -Ilib/device_status \
    tools/host_tests/gate_host_tests.cpp -o "$out"
"$out"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined \
    -Itools/host_tests/pairing/stubs -Ilib/device_status \
    tools/host_tests/pairing/pairing_host_tests.cpp lib/device_status/peer_pairing.cpp -o "$dir/pairing_host_tests"
"$dir/pairing_host_tests"
