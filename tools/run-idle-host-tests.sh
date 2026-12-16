#!/usr/bin/env bash
# Runs the hardware-free part of auto sleep (include/idle_sleep.h: the record the website writes, and the quiet-time
# clock) on this computer. Needs a C++17 compiler. The display and checkpoint programs are run for real, sleeping
# included, by tools/run-timer-host-tests.sh; the website side is checked by tools/idle-test.js.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)/idle_host_tests"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined -Iinclude \
    tools/host_tests/idle_host_tests.cpp -o "$out"
"$out"
