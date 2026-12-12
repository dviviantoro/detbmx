#!/usr/bin/env bash
# Runs the gate controller set's hardware-free checks (message formats, who starts the run,
# lost messages, simultaneous pedals, master and slave, battery levels, MAC addresses) on this computer.
# Needs a C++17 compiler.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)/gate_host_tests"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined \
    -Ilib/gate_protocol -Ilib/device_status \
    tools/host_tests/gate_host_tests.cpp -o "$out"
"$out"
