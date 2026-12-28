# 3D-printable cases

One case for each device, for both sets of boards (modular and raw): 8 cases. Each is made to fit the real board, because the generator reads the outline, the mounting holes and every connector from the board's own `.kicad_pcb` file in `../modular/` or `../raw/`.

You can turn them on the website (Hardware page, "3D cases"). The files are in the folders here: `<set>/<device>/<part>.stl` to print and `<part>.step` to edit in a CAD program. `case.json` in each folder lists the parts, sizes and what to buy.

## Status: read this first

- **No case has been printed.** The boards were never built either, so a case has not been tried on a real board.
- What a program checked (`check.py`): every part is a closed solid, every part is as big as `case.json` says, and with the board placed inside, no wall, standoff, pillar or lid touches the board or the envelope of any of its tall parts. A box pushed into a wall is found by that check (`check.py --selftest`).
- What nobody checked: that a real module, jack or JST plug fits its opening, how tight the lid and the screws are on your printer, and the strength of the thin parts. Print the tray alone first and hold your board in it.
- **Assumptions, change them at the top of `build.py` and build again:**

| Assumed | Value | Where |
|---|---|---|
| Round speaker of the detbmx-gate | 40 mm across, up to 6 mm thick, glued in a ring under the lid | `SPEAKER_D`, `SPEAKER_T` |
| LED ring inside the light tower | raw set: 60 mm, the round ring board of this repository. **Modular set: 37 mm, a guess** for a 12 LED ring module. Measure yours | `RING_D` |
| Height of every part above the board | typical values for each footprint (`HEIGHTS` in `kicad_board.py`), the same as the 3D pictures. A JST plug is taken as 16 mm tall (the plug and the bend of its wire) | `kicad_board.py` |
| Material | PETG or ASA, 0.2 mm layers, 3 walls, 20 % infill. PLA softens in a hot car | |
| Weather | **Not waterproof.** The lid sits on a rim with no seal and the cable openings are open | |

## What every case has

- A **tray** and a **lid** held by four M3 screws. The screws go through the lid, through hollow pillars, through the board's own mounting holes into four standoffs in the tray, so the same screws hold the board and close the case. The standoff holes are 2.7 mm for self-tapping M3 screws (drill them to 4.2 mm for heat-set inserts).
- 2 mm of room around the board, walls 2.4 mm, a lid with an inner rim, rounded corners.
- An **opening in the wall for every connector** (terminal blocks, JST XH, USB-C), cut at the right height for that part and **engraved with its name** under the opening: BAT, SWITCH, VOL+, VOL-, MAGNET, A B GND, PEDAL, SPEAKER, RINGS, USB-C.
- The lid and the button caps are exported **upside down, ready to print**. Everything else prints as it is.

## What differs by device

| Device | Extra | Screws, other things to buy |
|---|---|---|
| detbmx-gate | Hole pattern (hex grille) in the lid over the speaker, placed where the parts under the lid are lowest | 4 × M3, a 40 mm speaker |
| detbmx-light | The case is the **foot of a tower**. Four identical **ring tiers** (30 mm each) and a cap stack on the lid and hold the four LED rings; three M3 threaded rods through hex nut pockets clamp the lid, the tiers and the cap. Each tier has pillars for the rods, lugs for the ring board and three cable holes. Print four tiers | 4 × M3, 3 × M3 threaded rod 127 mm, 6 × M3 nut, 4 LED rings |
| detbmx-display | A lid window above every digit (and the small ones for the dot and colon LEDs on the raw board), a printed **MODE button cap** over the switch, and on the raw board two small holes for RESET and BOOT | 4 × M3 (25 mm raw, 30 mm modular) |
| detbmx-checkpoint | A 9 mm window in the lid for the distance sensor, and a **tripod foot**: a hex pocket for a 1/4"-20 nut in the base, with four feet that keep it level | 4 × M3, 1 × 1/4"-20 nut |

Sizes (outside, millimetres):

| Device | Modular | Raw |
|---|---|---|
| detbmx-gate | 138.8 × 100.8 × 30.2 | 120.8 × 92.8 × 30.2 |
| detbmx-light (foot, without the tower) | 104.8 × 74.8 × 30.2 | 92.8 × 76.2 × 30.2 |
| detbmx-display | 196.8 × 122.8 × 28.2 | 172.8 × 100.8 × 24.2 |
| detbmx-checkpoint | 100.8 × 70.8 × 32.6 | 80.8 × 60.8 × 28.6 |

The modular display needs one more thing: its ESP32 Super Mini is mounted with its USB-C port pointing into the board, 90 mm from the wall it faces, so a straight opening is not possible. The case has an opening in the nearest wall instead, for a USB-C extension cable (a panel-mount socket on a short lead) that plugs into the module. `case.json` says so in `notes`.

## Rebuild

Needs Python 3 and [CadQuery](https://cadquery.readthedocs.io/) (`pip install cadquery trimesh manifold3d numpy` in a virtual environment; about 1.5 GB).

```bash
python3 -m venv cadenv && cadenv/bin/pip install cadquery trimesh manifold3d numpy
cadenv/bin/python hardware/enclosure/build.py                     # all 8 cases (about two minutes)
cadenv/bin/python hardware/enclosure/build.py raw detbmx-checkpoint      # one case: set and device
cadenv/bin/python hardware/enclosure/check.py                     # fit and closed-solid checks of every case
cadenv/bin/python hardware/enclosure/check.py --selftest          # proves the check sees a collision
python3 tools/build-hardware-site.py                              # copy the cases and pictures to docs/hardware/ for the website
node tools/hardware-test.js                                       # the website page, in a browser
```

If you change a board, rebuild its case: the openings and the holes follow the `.kicad_pcb`. `kicad_board.py` is the reader of those files (it needs no KiCad), `build.py` the case design, `check.py` the checks.

Tolerances in `build.py` (`CLEAR`, the 0.25 mm lid gap, the hole sizes) are first guesses; a printer that makes parts too big or too small will want them changed.
