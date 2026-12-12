#pragma once
// Translates a checkpoint's clock (its millis()) into the display's, from the packets it sends anyway.
//
// Every packet says when it was sent, on the checkpoint's clock; the display knows when it arrived, on its own.
//     arrived - sent = difference between the clocks + travel time
// Travel time is never negative and is longer only now and then (retries, a queue), so the SMALLEST of the
// recent differences is the closest to the real one. What remains, the shortest travel time, is the same for
// both checkpoints and cancels in the race time.
#include <stdint.h>

struct ClockSync {
  static const int SAMPLES = 16;                  // about the last 16 s of heartbeats: clock drift stays under 1 ms
  static const int32_t RESTART_MS = 2000;         // no packet travels this long: the clock itself changed
  static const uint32_t STALE_MS = 60000;         // after this much silence the old samples have drifted

  uint32_t diff[SAMPLES] = {};
  int count = 0, at = 0;
  uint32_t lastSent = 0, lastArrived = 0;

  // One packet: `sentMs` from the packet, `arrivedMs` when it came in.
  void add(uint32_t sentMs, uint32_t arrivedMs) {
    const uint32_t d = arrivedMs - sentMs;
    if (count) {
      const int32_t jump = (int32_t)(d - offset());
      const bool restarted = (int32_t)(sentMs - lastSent) < 0 || jump > RESTART_MS || jump < -RESTART_MS;
      if (restarted || arrivedMs - lastArrived > STALE_MS) count = at = 0;
    }
    lastSent = sentMs;
    lastArrived = arrivedMs;
    diff[at] = d;
    at = (at + 1) % SAMPLES;
    if (count < SAMPLES) count++;
  }

  uint32_t offset() const {
    uint32_t best = diff[0];
    for (int i = 1; i < count; i++)
      if ((int32_t)(diff[i] - best) < 0) best = diff[i];   // signed: the difference may be "negative"
    return best;
  }

  // A moment on the checkpoint's clock, on the display's clock.
  uint32_t toLocal(uint32_t remoteMs) const { return remoteMs + offset(); }
};
