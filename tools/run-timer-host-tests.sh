#!/usr/bin/env bash
# Runs the timer set's real display and checkpoint programs on this computer, with simulated clocks,
# sensors and radio: is the displayed race time right when packets arrive late? Needs a C++17 compiler.
# TIMER_TEST_LOG=1 ./tools/run-timer-host-tests.sh   also prints what the boards say on their serial ports.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)/timer_host_tests"
c++ -std=c++17 -Wall -fsanitize=address,undefined \
    -Itools/host_tests/timer/stubs -Iinclude -Ilib/board_update \
    tools/host_tests/timer/timer_host_tests.cpp -o "$out"
"$out"
