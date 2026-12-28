#pragma once
// How close something must come to count as a crossing, for the checkpoint (src/detbmx-checkpoint/main.cpp).
//
// The VL53L0X reading of the board is never steady: it jumps by a centimetre or two on a calm day and by many
// more in daylight. A crossing is something closer than the normal distance by MORE than that jumping, or the
// checkpoint would start races by itself. The limit can be chosen in two ways (CheckpointSettings.triggerPct):
//   a share (10 to 95 %)    limit = normal distance x share. Simple, but the person has to guess a share that is
//                           safe in the worst light and still sees a thin object.
//   automatic (0)           limit = normal distance minus a margin the checkpoint works out itself from how much
//                           its readings jump right now: twice their spread, never less than 10 cm and never
//                           more than half of the normal distance.
// The spread is taken from the readings of the board itself, once per slice (one second): the width between the
// middle reading and the 90th percentile, doubled, plus twice how far the middle reading of the slice lies from
// the normal distance (a level that wanders for a second or two fools the first part, which only sees the jumping
// inside one slice). Only the farther half of the readings is used because things in the beam make readings
// smaller, never bigger, so a rider does not widen the margin.
// Tried on a computer (a model of the noise, not the real sensor): 24 hours of nothing in the beam, with even, spiky and
// drifting noise of 0.5 to 6 cm, gave no crossing. The factors above are a first guess for the real sensor.
#include <stdint.h>
#include "protocol.h"

#define AUTO_SPREAD_X        2.0f    // margin = this many times the spread ...
#define AUTO_MARGIN_MIN_MM   100.0f  // ... but at least this ...
#define AUTO_MARGIN_MAX_PCT  50      // ... and at most this share of the normal distance
#define SPREAD_WANDER_X      2.0f    // how much of the slice's distance from the normal distance is added to its spread
#define SPREAD_FALL          0.1f    // a wider spread is taken at once, a narrower one a tenth at a time (about 10 s)

// The spread of one slice: `sorted` holds its n readings (mm) in ascending order, `median` is their middle value.
// Twice the distance from the middle to the 90th percentile (about 2.6 standard deviations when the jumps are even).
inline float sliceSpreadMm(const uint16_t *sorted, int n, float median) {
  if (n < 2) return 0;
  const float upper = sorted[(n * 9) / 10 < n ? (n * 9) / 10 : n - 1];
  return upper > median ? 2.0f * (upper - median) : 0;
}

// The spread of a slice that was seen while ready: the jumping inside it, and how far its middle lies from the normal distance.
inline float spreadWithWander(float within, float medianMm, float normalMm) {
  const float off = medianMm > normalMm ? medianMm - normalMm : normalMm - medianMm;
  return within + SPREAD_WANDER_X * off;
}

// The spread kept between slices: grows at once, shrinks slowly.
inline float followSpread(float kept, float slice) {
  return slice > kept ? slice : kept + (slice - kept) * SPREAD_FALL;
}

// How far below the normal distance the limit lies, when the trigger is automatic.
inline float autoMarginMm(float normalMm, float spreadMm) {
  float margin = AUTO_SPREAD_X * spreadMm;
  if (margin < AUTO_MARGIN_MIN_MM) margin = AUTO_MARGIN_MIN_MM;
  const float most = normalMm * AUTO_MARGIN_MAX_PCT / 100.0f;
  return margin > most ? most : margin;
}

// Anything closer than this is a crossing.
inline float triggerLimitMm(uint8_t triggerPct, float normalMm, float spreadMm) {
  if (triggerPct != TRIGGER_PCT_AUTO) return normalMm * triggerPct / 100.0f;
  return normalMm - autoMarginMm(normalMm, spreadMm);
}
