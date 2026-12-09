#!/usr/bin/env bash
# Simulates one start of the two gate controllers on the RS-485 bus, on this computer.
# Needs a C++17 compiler. Options are passed on; see tools/simulate_start.cpp.
#   ./tools/run-gate-simulation.sh
#   ./tools/run-gate-simulation.sh --pedal both --loss 30 --seed 7
#   ./tools/run-gate-simulation.sh --runs 1000 --loss 20
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)/simulate_start"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined \
    -Ilib/gate_protocol tools/simulate_start.cpp -o "$out"
"$out" "$@"
