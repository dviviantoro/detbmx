#!/usr/bin/env bash
# Runs the local update's hardware-free part (lib/board_update/board_net.h: the "net" record, the checks on a program that
# is sent to a board, SHA-256) on this computer. Needs a C++17 compiler. The website side is checked by tools/net-test.js.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)/board_update_host_tests"
c++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined -Ilib/board_update \
    tools/host_tests/board_update_host_tests.cpp -o "$out"
"$out"
