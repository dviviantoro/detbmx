# DetBMX boards: schematics, revision A (for review)

Schematics only. No board layout yet and no footprints assigned: those come after this review.

All four sheets in one file: [detbmx-schematics.pdf](detbmx-schematics.pdf). To edit, open a board's `.kicad_pro` in KiCad 7 or newer.

| Board | Build | Modules (on headers) | Raw parts |
|---|---|---|---|
| [gate_controller](gate_controller/) | 2 | ESP32-C3 Super Mini, 5 V buck (2 A), MAX98357A amplifier | MAX3485, 2N7002, AO3400A, AO4407A, SM712, SS14, SS34 |
| [light_indicator](light_indicator/) | 2 | ESP32-C3 Super Mini, 5 V buck (3 A) | 74AHCT125, AO4407A, SS14 |
| [display_unit](display_unit/) | 1 | ESP32-C3 Super Mini, 5 V buck (1 A) | 74AHCT125, AO4407A, SS14 |
| [checkpoint](checkpoint/) | 2 | ESP32-C3 Super Mini, 5 V buck (1 A), VL53L0X | AO4407A, SS14 |

The GPIO numbers are the ones in the firmware, so no program changes.

## What differs from the hand-wired build

| Change | Why |
|---|---|
| RS-485: a MAX3485 at 3.3 V replaces the 5 V module | No level shifting. A 2N7002 switches the direction from TX, as the firmware needs |
| Light data: a 74AHCT125 replaces the level converter and its 2.2 kΩ pull-up | The fix the main README suggests for WS2818 flicker |
| Display DATA, CLK, LATCH go through a 74AHCT125 | The 74HC595 board gets full 5 V signals (new) |
| Magnet: AO3400A replaces the MOSFET module | |
| Added on every board: fuse, reverse-polarity MOSFET, D1 in series to the ESP32's 5V pin | D1 lowers that pin to about 4.6 V, below the 4.8 to 5.2 V the website's check asks for |
| Added: 1 kΩ and 100 nF on pedal and button inputs, SM712 and a termination jumper on RS-485 | Noise and surges on long cables |

## To confirm before layout

1. The pin order and row spacing of your ESP32-C3 Super Mini.
2. The pin order of your MAX98357A and VL53L0X modules.
3. Which buck module you will use (its size and pads).
4. The magnet's current. The driver is meant for less than 2 A.
5. That the display driver board takes 5 V logic.

## Not tested

Nothing here has been built. Try the RS-485 circuit on a breadboard first: it is the part that departs most from what has run so far. Keep to one power source at a time (USB or battery) until D1 has been checked on a real board. On USB alone, the amplifier and the light rings have no power.

## What was checked

KiCad 7.0.11 exported each sheet's netlist. Every net matched a connection list written from the design, and each microcontroller pin matched the firmware's constant. KiCad's electrical rules check was **not** run (this version has no command for it): run it in the KiCad window.
