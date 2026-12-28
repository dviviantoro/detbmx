# DetBMX: a BMX race kit you build yourself

Two products that work on their own and fit together on a BMX start hill:

| | detbmx-gate | Timer set |
|---|---|---|
| What it does | Starts the run: a voice says "ready", a random 1.2 to 2.7 s wait, the "go" tones play and the light towers run red, yellow, yellow, green from the top down, and the gates drop together just before the green | Times the run: ride through the first detbmx-checkpoint and the clock starts, through the second and it stops, a big 7-segment display shows the time |
| Devices | 2 detbmx-gate and 2 detbmx-light (all ESP32-C3) | 1 detbmx-display and 2 detbmx-checkpoint (all ESP32-C3, the detbmx-checkpoint with a VL53L0X) |
| Link | RS-485 cable between the two detbmx-gate, ESP-NOW radio from each detbmx-gate to its own light | ESP-NOW radio only |
| Section | [detbmx-gate](#detbmx-gate) | [Timer set](#timer-set-7-segment-display--esp-now-detbmx-checkpoint) |

> **Website (for people new to electronics):** [`docs/`](docs/index.html) is published with GitHub Pages at https://dviviantoro.github.io/detbmx/, in English and Bahasa Indonesia. The landing page shows both products. Each product has the same four steps:
>
> 1. **Try it in 3D**: the real programs running in a 3D model you can push, switch and break on purpose.
> 2. **Build**: parts list, wiring with tick boxes, and a check after every stage.
> 3. **Load programs**: a one-click installer for Chrome or Edge (Web Serial, no software to install).
> 4. **Set up** and **Start/Race**: where to put things, what the lights and detbmx-display mean.
>
> The detbmx-gate is installed from the browser with its detbmx-light's address inside, so no separate pairing step is needed. Each section also has a reference page saying what everything means and what to do: **Lights** in the detbmx-gate section (every light, ring and sound) and **Screens** in the timer set section (every screen of detbmx-display).

> **Status:** both products build, and the logic of each is ported to the in-browser simulators and checked against the real C++ headers from the command line (see [Tests and tools](#tests-and-tools)). Single devices have been tried on hardware with the bench tests (`*_test`): the detbmx-gate, and on their new pins the light rings, the battery readings and the detbmx-checkpoint's distance sensor. Of the real programs, the detbmx-display's digits and both detbmx-checkpoint have been run together, and on 2026-12-13 two detbmx-gate with their two detbmx-light were run on a desk: pairing, choosing the master, starts on both gates together, the ignored slave pedal, the RS-485 cable pulled and put back, and the light panel. No gate hung on the magnets. **The browser installers and the radio range have not been tested on hardware yet.**

## Repository layout

| Path | What is in it |
|---|---|
| `src/detbmx-gate/`, `src/detbmx-light/` | Gate firmware: detbmx-gate and detbmx-light |
| `src/detbmx-gate-test/` | Bench test of the detbmx-gate: pedal, volume buttons, magnet, DAC, battery and master/slave over RS-485 |
| `src/detbmx-light-test/` | Bench test of the four LED rings (counted from the bottom) and the battery reading, on an ESP32-C3 |
| `src/detbmx-display/`, `src/detbmx-checkpoint/`, `src/detbmx-display-bittest/` | Timer set firmware: detbmx-display, detbmx-checkpoint and a segment-bit wiring check |
| `src/detbmx-display-test/` | Bench test of the detbmx-display on its own: the 7-segment digits, the button and the battery |
| `src/detbmx-checkpoint-test/` | Bench test of one detbmx-checkpoint on an ESP32-C3: the VL53L0X distance and the battery, no ESP-NOW |
| `lib/gate_protocol/`, `lib/device_status/`, `lib/wav_file/` | Gate code shared by the detbmx-gate, the detbmx-light and the host tests: messages, the run controller with master and slave, battery levels, the battery gauges, LEDs, the address of the light |
| `include/` | Timer set protocol, clock sync and battery code; the radio settings both sets share; auto sleep (`idle_sleep.h`, `deep_sleep.h`) |
| `lib/board_update/` | Update over Wi-Fi, for all four programs: the board's name and hotspot record, the update file (program with settings), the page the board serves, the upload check ([Update without a cable](#update-without-a-cable)) |
| `hardware/` | Two complete sets of KiCad circuit boards (modular and raw components) for every device, PDFs, Gerber and drill files to upload to JLCPCB ([`fabrication/`](hardware/fabrication/)), and [3D-printable cases](hardware/enclosure/README.md) for each. Nothing has been built or printed yet, and the files have not been uploaded to JLCPCB: see [hardware/README.md](hardware/README.md) |
| `data/` | Voice clips of the detbmx-gate (flashed to its LittleFS) |
| `docs/` | The website: `index.html`, `assets/` (simulators, installer, translations), `firmware/` (ready-made images), `hardware/` (the Hardware page: board pictures, PDFs and the 3D cases, made by `tools/build-hardware-site.py`), `audio/`, `img/` |
| `tools/` | Build scripts and the checks below |


## Tests and tools

Run from the repository root.

```bash
# Both sets
node tools/radio-test.js                   # every program that uses ESP-NOW lowers the transmit power (include/radio.h); the listening ones stay awake
./tools/run-idle-host-tests.sh             # auto sleep's record and quiet-time clock (include/idle_sleep.h), shared by all four programs (needs a C++17 compiler)
node tools/idle-test.js                    # the auto sleep dropdown of the website: the image it writes against the firmware's reader, the flash layout of all four boards, the installer manifests
./tools/run-update-host-tests.sh           # update over the air: the board's name and hotspot record, the SHA-256, how an uploaded program is judged, and how the update file's header is read in pieces of any size (lib/board_update/board_net.h, board_bundle.h; needs a C++17 compiler)
node tools/net-test.js                     # update over the air as the website and the firmware share it: the "net" image and the update file against the firmware's own readers, the flash layout (two program slots) of all four boards, the published programs and how each kind of board judges them
node tools/board-page-test.js              # the page a board serves while updating, driven in a real headless Chrome against a model of the board (tools/mock-board.js); skips itself when there is no Chrome (CHROME=/path, SHOTS=dir saves screenshots)
node --test tools/web_tests/*.mjs          # the website's install buttons (sleep time, random wait, the board's name and hotspot) and the Update pages (the settings, the update file they make), with the real page scripts

# detbmx-gate set
node tools/gate-test.js                    # the in-browser gate simulator against the real C++ headers (scenarios, a whole two-gate world, thousands of starts): 127 checks
./tools/run-gate-host-tests.sh             # message formats, master and slave, lost messages, battery levels and gauges, MAC addresses, how a detbmx-gate learns its light (needs a C++17 compiler)
node --test tools/web_tests/serial_helper.test.mjs   # the browser's Web Serial helper (MAC reading) against a fake serial port

# Timer set
./tools/run-timer-host-tests.sh            # the real detbmx-display and detbmx-checkpoint programs with simulated clocks, sensors and late or lost packets (needs a C++17 compiler)
node tools/sim-test.js                     # the in-browser display simulator
node tools/peer-test.js                    # what the website writes into a detbmx-checkpoint and a detbmx-gate, against the headers and partition tables
node tools/gate-wait-test.js               # the website's random wait fields: the image it writes against the firmware's reader (gate_wait.h), the flash layout, the manifest
node --test tools/web_tests/console_core.test.mjs   # the logic of the website's console panels, and that their hints match what the programs print

# Hardware page of the website (boards and 3D cases)
node tools/hardware-test.js                # docs/hardware/: every picture, PDF and STL exists and is what hardware.json and case.json say, both languages' words, and the page in a real headless Chrome with software WebGL (the 3D view is counted in pixels; skips the browser part when there is none)
python3 tools/build-hardware-site.py       # copy the boards' pictures and PDFs and the cases from hardware/ into docs/hardware/ (needs Pillow, pdftoppm; commit docs/hardware/ afterwards)
# the cases themselves: hardware/enclosure/ (CadQuery), see hardware/enclosure/README.md

# Firmware images for the website (commit docs/firmware/ afterwards)
./tools/build-gate-firmware.sh             # detbmx-light and detbmx-gate (also the programs for update over the air, docs/firmware/ota/)
./tools/build-firmware.sh                  # detbmx-display and detbmx-checkpoint (the same)
```

After changing any firmware, rebuild its images. Otherwise the installer on the website keeps flashing the old program.

---

## Power

Every board runs at 80 MHz (`platformio.ini`) and rests between the rounds of its program.

| Board | How it saves power |
|---|---|
| detbmx-checkpoint | It only sends, so its radio is off between messages. It waits for the sensor without spinning |
| detbmx-gate | It only sends, so its radio is off between link checks. It stays on from the start of a run to its end |
| detbmx-light | The status rings are dimmer than the start light (`PANEL_BRIGHTNESS`). Its radio listens all the time: a missed "go" would be a missed start |
| detbmx-display | Its radio listens all the time: a missed message would be a missed crossing |

The two big loads are the gate's magnet and detbmx-display's LEDs, and the programs reduce neither while they work. A gate falls when its magnet weakens, so the detbmx-gate never lets it go to save power: it does so only when it goes to sleep (below). **How much power the above saves has not been measured yet.**

### Auto sleep

A board that has been quiet for a chosen time goes into deep sleep, to save the battery of a unit that was left switched on. The time is chosen on the website, in *Load programs*, with a dropdown for each set: **15 minutes** (the default), **30 minutes** or **1 hour**. It is written into every board while its program is installed, so choose it before you load the boards, and load a board again to change it.

| Board | Something happening (resets the quiet time) | What goes off when it sleeps |
|---|---|---|
| detbmx-display | a crossing, a press of the button, a detbmx-checkpoint that becomes ready, a command over USB | all segments dark, the three lines to the driver board held low, radio off |
| detbmx-checkpoint | a crossing, its board put in place or moved, a command over USB | the sensor stopped, radio off |
| detbmx-gate | a pedal or button held down, any start (the master's own, or one it follows) | **the magnet is released: the gate drops**; audio, RS-485 cable and radio off |
| detbmx-light | any message from its detbmx-gate, the link check every second too | rings dark, radio off |

What does **not** count, because it goes on by itself: the detbmx-checkpoint' heartbeat, the detbmx-gate' "I am here" on the cable, the link check to the light (the light is the exception above: it counts it, so it never sleeps while its detbmx-gate is awake, and it goes up to one time after its detbmx-gate). A detbmx-checkpoint going offline does not count for detbmx-display either.

- **Waking:** only the power switch: switch the board off and on. Nothing else wakes it (the radio and the cable cannot wake this chip), and the USB connection of the computer is gone while it sleeps.
- **Never on USB power:** a board only sleeps when it measures a battery (more than 5 V on its divider). Without one, a cable may be all that powers it and somebody may be working on it. A board whose divider is not built (`BAT_SENSE 0` on the light) never sleeps.
- **Never during a start,** and not while a pedal or button is held.
- **No choice, no sleep:** a program put on the board another way (`pio run -t upload`) has no record, so it uses `IDLE_SLEEP_MIN_DEFAULT` (0 = never). The browser installer always writes one.
- **Every board keeps its own clock.** In normal use every board sees the same crossings, so they sleep together. A rider who passes only one detbmx-checkpoint keeps only that detbmx-checkpoint and detbmx-display awake; the other sleeps on time.
- **How it is stored:** a 4 KB custom data partition `idle` at `0x311000` on all four boards ([partitions_checkpoint.csv](partitions_checkpoint.csv), [partitions_gate.csv](partitions_gate.csv), and [partitions_idle.csv](partitions_idle.csv) for detbmx-display and the light). The record is `DBMI`, version 1, the minutes (low byte first) and a check byte ([include/idle_sleep.h](include/idle_sleep.h)); the page builds the same bytes in [docs/assets/idle.js](docs/assets/idle.js). It has its own sector because a detbmx-checkpoint rewrites its whole `peer` sector when you change a setting.
- **The pins that matter are held** through the sleep (`gpio_hold_en`): the magnet's switch low, detbmx-display's data, clock and latch lines low, the light's ring data line low, the RS-485 transmit line high and the audio lines low. A floating pin could switch the magnet, light segments or make noise. After a reset, not a power-off, the programs let go of them again.
- **Not measured:** the current of a sleeping board. The chip itself needs about 5 µA, but what is left on the board (the buck module, the 3.3 V regulator and its power LED, the 0.1 mA battery divider, the amplifier, the sensor and above all the 48 LEDs of the light, which draw some current even when dark) was never measured. If the sleeping current is too high, a switch that cuts the battery from the whole board does more than software can.

---

## Update without a cable

There are two separate ways to put a program on a board, with two separate pages on the website:

| | **First load: USB** | **Update: Wi-Fi** |
|---|---|---|
| For | a board that has never had a program | a board that already has one from the first load |
| Page | *Load programs* (step 2 of each set) | *Update* (the last entry of each set's step bar: `#update`, `#gate-update`) |
| Needs | a USB cable, Chrome or Edge on a computer | your phone's hotspot, any laptop or phone with a browser |
| What it writes | **everything**: the program and all the board's settings, name and hotspot | the program and the **technical** settings; the **basic** ones only if you ask |

**Technical settings** are the ones you tune between races: the sleep time (all four boards), the random wait before "go" (detbmx-gate) and the board range and the trigger (detbmx-checkpoint: automatic, or a fixed share). **Basic settings** are the ones that say what the board *is*: its name, the hotspot it joins and the address of its partner (the light of a detbmx-gate, the detbmx-display of a detbmx-checkpoint). An update changes the first, and leaves the second alone unless you open them on the Update page (a pop-up warns you first) and fill them in.

**First load, over USB** (the *Load programs* pages). Besides the program, the page writes the board's settings. In its box *Wi-Fi updates later (optional)* it also takes:

- the **hotspot name and password** of your phone, the one you will switch on later to update the boards;
- a **number for each board**, in the box under it: the board is named `detbmx-<kind>-<number>`, for example `detbmx-gate-001`, `detbmx-light-001`, `detbmx-display-001`, `detbmx-checkpoint-002`. The page suggests the next free number and warns about one it has already loaded in this browser (two boards with one name get in each other's way).

The fields start with the default hotspot **`detbmx`** with the password **`detbmx123`**: set your phone's hotspot to that and every board loaded here finds it, or type your own. Empty the hotspot name and the board is loaded as before, without update mode. The password is written into the board's memory, **not encrypted**, and the default one is public (it is on the page): anyone who starts a hotspot with that name and password while a board is switched on near it can update that board, so type your own if others may be around, and use one you use nowhere else. The page remembers the hotspot name, but keeps a password you typed only until the tab is closed. The board is told **no website**: its update is always a file you chose.

**Update, over Wi-Fi** (the *Update* pages):

1. In the **card of the board**, check its technical settings. They start as the ones of the USB page (and can be unticked: *Put these in the file*, then the file is the program alone). Under them are the **basic settings**, hidden at first because they change who the board is. *Change the basic settings…* first shows a warning in a pop-up and opens the form only if you say yes. There you can fill in its number now (so the card can build the board's address) and a new number for the name, a new hotspot with its password (the old one can stay as a backup, which is on by default), the partner's address, or *Forget the partner*; the form carries a red warning too. Fill in only what should change: an empty field keeps what the board has. Under the form the page says what the file will change. Nothing in that box is remembered by the page.
2. Press **Download the update file**. The page builds it in the browser from the program it publishes and the settings you chose, and checks the program against its published checksum first. It is one file per board, can be made in advance at home (at the track the laptop only needs the hotspot), and is named `detbmx-<kind>-<version>-update.bin`. A plain program with no settings is also offered, as a small link under the button.
3. Switch the phone's hotspot on (2.4 GHz; on an iPhone: *Maximise Compatibility*), then the board. It listens for the hotspot for about two seconds (a little longer when it finds one and joins it). detbmx-display shows `SrcH`, then `UPd`; the light shows one blue ring, then a cyan one; the detbmx-gate beeps once it has joined; the detbmx-checkpoint has no indicator (serial port only).
4. On a laptop or another phone on the **same hotspot** open `http://detbmx-gate-001.local` (the card builds the link from the board's number, 001 at first; if the board has another, type it as *Its number now* in the basic settings, which are what that number belongs to). If a device does not find `.local` names, use the IP address that the hotspot's list of connected devices shows for the board.
5. On the board's page press *Choose the update file…* and pick the file from step 2. The board reads its header and checks it all **before it writes anything**: that it is for this kind of board, that every setting is one this board has and allows, the program's size, chip, kind and SHA-256. A file for another kind of board (a light's on a detbmx-gate), one that is cut short or damaged, one that does not fit, and one with a setting the board does not have are all refused, and nothing changes. Only when the whole program is in the spare slot are the settings written; then the page lists what was saved (and what was not, if a write failed), gives the new address if the name changed, and the board restarts by itself. *Finish and restart the board* leaves without updating, as do 10 minutes without a request, a hotspot that is gone for a minute and, on the detbmx-gate and detbmx-display, the pedal or the button held for 0.7 s.

The board's own page shows only what matters while updating: which board it is (kind, name and address, its own address for pairing, program version, battery, the hotspot it is on) and the buttons to choose the file and to finish. It has no settings of its own: every change, a quick one at the track too, is an update file: the program again, with the new settings.

**Good to know**

- **The basic settings are never touched by chance.** The partner's address, the name and the hotspot live in areas that an update never writes by itself: only an update file that contains them (you filled them in) changes them. A plain program file, or an update file with the technical settings only, leaves all of them as they are. Only a USB install erases the board, and then the website writes everything again.
- **Changing the hotspot cannot lock the board out of Wi-Fi by a typo,** as long as the old hotspot is kept as a backup (the box is ticked by default): the board tries the new hotspot, then the old one. A new name becomes the address from the next restart on, and a new hotspot is where the board looks from the next start on, so switch that hotspot on before the board.
- **A bad program cannot lock a board.** There are two program slots. An update writes the one that is not running, and the board only keeps it after it has run for 6 seconds; if it dies before, the next power-on goes back to the old program. (A program that starts but is itself wrong is not caught: it needs a USB install.)
- **No hotspot, no delay to speak of.** Without your hotspot in range the board gives up after about two seconds and starts normally. A board with no hotspot written never even looks. The detbmx-gate (pedal) and detbmx-display (button) skip update mode for one start when that is held at power-on; the light and the detbmx-checkpoint have nothing to hold, so switch the hotspot off to use them without update mode. A hotspot that is found but cannot be joined makes the board say so for a moment (`Err` on detbmx-display, red rings on the light, a beep on the detbmx-gate) and then start normally; a refused password is one attempt (a few seconds), but a join that merely times out is tried at up to five transmit powers (below), about 20 seconds at most, at every start.
- **The radio's power while joining.** The boards of this kit do not all work at the chip's full transmit power (the timer set's boards sent nothing above 8.5 dBm, [include/radio.h](include/radio.h)): such a board hears the hotspot but its request to join never arrives, so it seems not to connect. Update mode therefore sets the radio to 8.5 dBm before it looks for the hotspot (the detbmx-gate starts at the chip's own power, which is what it was tried with), and a join that fails is tried again at 5, 13, 2 and 20 dBm. The power that worked is kept in the board's settings (`txp`) and tried first next time. The serial port says what happens: `[UPDATE] hotspot "detbmx" found: signal -48 dBm, channel 6`, `joining hotspot "detbmx" at 8.5 dBm`, `not joined at 8.5 dBm: <reason>` or `joined at 5.0 dBm, signal -50 dBm`. A hotspot that is far away may need a higher power than a few metres: hold the phone close to the board. The rings of the light during update mode are dim (`UPDATE_BRIGHTNESS`) on purpose, so that the radio and the LEDs do not pull a weak supply down together.
- **A detbmx-gate keeps the magnet held** while it is in update mode, so a gate does not fall; the boards do nothing else until they leave.
- **Versions.** A program is named `YEAR.MONTH.DAY-<commit>` (a `+` means it was built with uncommitted changes) and has a build number, the number of commits. `tools/fw_version.py` writes it at every build. The Update page shows both.
- **No encryption.** The board's page is plain `http` on the hotspot (a small board cannot hold a certificate, and an `https` page such as the website cannot send to an `http` address, which is why the file is sent from the board's own page). Anyone who is on your hotspot can open the page and update the board: use a hotspot password you do not share. An update file that changes the hotspot holds the new password in plain text: keep it to yourself and delete it after use.
- **First time on this layout.** The flash layout changed to make room for two program slots (the small areas `peer`, `idle`, `wait` and `net` moved to `0x310000`..`0x313000`, the voice clips to `0x320000`). A board loaded before must be installed once over USB from the website; after that it updates over Wi-Fi.

**For developers**

- The firmware is in [lib/board_update/](lib/board_update): `board_net.h` (the record, SHA-256 and the program check, no Arduino code so the host tests can compile it), `board_bundle.h` (the update file's header: reader and the limits of every setting), `board_update.cpp` (the Wi-Fi, mDNS and web server, and how a file is received), `update_page.h` (the board's page, English and Indonesian). Each program gives it a few functions (`boardupdate::Hooks`): what its partner is, how to read and save its settings, what to show.
- The website: [docs/assets/net-ui.js](docs/assets/net-ui.js) (hotspot and names on the USB pages), [docs/assets/update-ui.js](docs/assets/update-ui.js) (the Update pages), [docs/assets/bundle.js](docs/assets/bundle.js) (builds the update file's header), the words in [docs/assets/i18n-net.js](docs/assets/i18n-net.js).
- **The update file** (everything little-endian; described at the top of `board_bundle.h`): `"DBMU"`, version 1, kind of board (1 detbmx-gate, 2 detbmx-light, 3 detbmx-display, 4 detbmx-checkpoint), the settings' length (2) and the program's length (4), the program's SHA-256 (32), the settings as items *tag, length, data*, a CRC-16/CCITT-FALSE of all of that (2), then the program exactly as `docs/firmware/ota/<kind>.bin`. Items: `01` sleep time (minutes: 15, 30 or 60), `02` random wait (shortest and longest, ms, 500 to 8000), `03` range (from and to in cm, trigger %; 0 = automatic), `10` name and hotspot (number, hotspot, password, flags), `11` partner address (zero = forget). A program image starts with `0xE9` and an update file with `D`, so the board knows which it got from the first byte. Each item at most once; a board that has no such setting refuses the file.
- `tools/build-*.sh` publish every program alone as `docs/firmware/ota/<kind>.bin` and `<kind>.json` (`kind`, `version`, `build`, `size`, `sha256`, `file`; [tools/publish_ota.py](tools/publish_ota.py)). The Update page reads the manifests to show the version and to build the file; the file is made in the browser, so the website stays plain static files.
- The image of the `net` area is `DBMN`, version 1, six length-prefixed texts (name, hotspot, password, old hotspot, its password, website) and a CRC-16/CCITT-FALSE; [docs/assets/net.js](docs/assets/net.js) builds it, `node tools/net-test.js` compiles the firmware's readers (`board_net.h` for the record, `board_bundle.h` for the update file) and checks that both sides agree, byte for byte, for every kind of board and every setting, also with every byte of a header damaged. The website text is always empty: nothing writes or uses it any more (the board's page used to fetch from it), and the field is kept so that the record stays as it is.
- Try the board's page with no board: `node tools/mock-board.js gate 8080` serves the real page against a model of the board (it reads update files the same way).
- **Not tested on hardware yet:** the Wi-Fi, mDNS, web server and flash code is compiled for all four boards and its rules are tested on the computer, but it has not run on a real ESP32-C3. How long an upload takes, whether phones resolve `.local` names, whether the hotspot of every phone is found and how the board's flash writes of the settings behave after a real update are still to be tried.

### Going back to the version without Wi-Fi updates

Update over Wi-Fi was added in one merge, and the state just before it is kept as the tag `pre-ota` (the website with the old installer images and the old flash layout). Two ways back:

- **The website and the repository.** Undo the merge with one commit, which puts every file back exactly as it was at `pre-ota` (this was rehearsed: the result is identical to the tag):
  ```
  git checkout master && git pull
  git log --merges --oneline -3          # find "Merge branch 'ota-local-update'"
  git revert -m 1 <that merge>
  git push origin master                 # the website follows within a minute or two
  ```
  To only *look* at the old version, or to serve it from your computer: `git worktree add ../detbmx-pre-ota pre-ota`, then `python3 -m http.server` inside its `docs/` and open `http://localhost:8000` in Chrome.
- **A board that already has the new layout.** Open the old website (or the local copy of `pre-ota` above), go to *Load programs* and load the board again over USB. The old installers write the old partition table and the boot selector as well as the program (the detbmx-gate's installer writes `partitions.bin` and `boot_app0.bin`; detbmx-display and the detbmx-checkpoint are one image from address 0), so the board is back on the old layout whatever it was running, including after an update over Wi-Fi. The website writes the settings again as part of that load (sleep time, range, wait, partner address); a board's name and hotspot do not exist in the old version.

---

## detbmx-gate

What changed last, how the set behaves and what is still open: [HANDOFF-GATE.md](HANDOFF-GATE.md).

Two gates side by side on the start hill. Each gate is held up by an electromagnet and has a **detbmx-gate** (the brain) and a **detbmx-light** (four LED rings on a stand). One detbmx-gate is chosen as **master**, and its pedal starts both gates.

### How a run works

Once, after switching on:

1. **Hold one pedal for 3 s.** That detbmx-gate becomes the **master** (the top ring of its light turns white) and says "I am master". One second after it has finished, the other says "I am slave" (blue). There is no gate number to set: every detbmx-gate runs the same firmware.

Then, for every start:

2. **Hold the master's pedal for 0.5 s.** The slave's pedal does nothing.
3. Every detbmx-gate plays the **"ready" voice** (about 5.5 s).
4. The master waits a random **1.2 to 2.7 s** (set on the website before loading the detbmx-gate, 0.5 to 8 s), then tells the others to go.
5. **Go:** every detbmx-gate starts the tones and, at the same moment, sends "go" by radio to **its own detbmx-light** (rings light from the top down: red, yellow, yellow, green, one with each beep, 120 ms apart). It releases its magnet (the gate drops) `GATE_DROP_AT_MS` = 360 ms after the tones start: in the same moment as the green and the long tone, not with the red. A magnet needs a few ms to let go, so the gate is seen falling a moment after that (not measured on a real gate). The beeps give no countdown: the only warning is the "ready" voice and the random wait.
6. After **4 s** the magnet is energized again, so the gate can be lifted back and sticks. The lights go off 5 s after green.

| Situation | What a pedal does |
|---|---|
| A detbmx-gate on its own (no other one on the cable) | Held 0.5 s: a run on this gate |
| Others on the cable, no master yet | Held 3 s: this detbmx-gate is the master. Anything shorter does nothing, so no gate drops by itself |
| This detbmx-gate is the master | Held 0.5 s: a run on every gate |
| This detbmx-gate is a slave | Nothing |

**Leaving:** unplug a slave's RS-485 cable and after about 3.5 s it works on its own again; plugged back in, it follows the master again. The master stays the master until it is switched off, so to choose another one, switch it off and on, then hold the other pedal. Switching a master off frees its slaves after about 3.5 s.

A slave drops only after it has played "ready" for that run: one that is plugged in or unplugged halfway stays held (one that was already told "go" releases and holds again by itself). A detbmx-gate whose sound clips cannot be read refuses to start a run (otherwise the gate would drop in silence) and the second ring of its light blinks red. A detbmx-gate that loses power or is reset drops its gate: **a gate held by a magnet falls whenever the magnet loses power.**

The rules are in [lib/gate_protocol/gate_run.h](lib/gate_protocol/gate_run.h), which has no hardware in it: the firmware, the host tests and the website's simulator follow the same ones.

```mermaid
flowchart LR
    subgraph G1["Gate 1"]
        C1["detbmx-gate<br/>ESP32-C3"] -->|MOSFET| M1[Magnet]
        P1[Pedal] --> C1
        C1 -. "ESP-NOW" .-> L1["detbmx-light<br/>ESP32-C3 + 4 rings"]
    end
    subgraph G2["Gate 2"]
        C2["detbmx-gate<br/>ESP32-C3"] -->|MOSFET| M2[Magnet]
        P2[Pedal] --> C2
        C2 -. "ESP-NOW" .-> L2["detbmx-light<br/>ESP32-C3 + 4 rings"]
    end
    C1 <-->|"RS-485, 115200 baud"| C2
```

### What the detbmx-light shows between starts

The light is the status panel of its gate set, always on: rings 1 and 2 show three LEDs as marks, rings 3 and 4 are battery gauges:

| Ring | Shows |
|---|---|
| 1 (top) | **Role:** white master, blue slave, yellow no other detbmx-gate, green another detbmx-gate but no master yet |
| 2 | **Ready to start:** cyan ready, dark while no master is chosen, purple just switched on, blinking red sound fault (starts are disabled), blinking purple the detbmx-gate is not heard (off, out of range, or not paired) |
| 3 | **The light's own battery** |
| 4 (bottom) | **The detbmx-gate's battery**, dark while the detbmx-gate is not heard |

The status rings are dimmer than the start light, to save the battery (`PANEL_BRIGHTNESS`); a battery check is at full brightness. At power-up the rings come on from the top down, red, yellow, yellow, green, then all off.

Every ring is dark from the "ready" voice until the start lights go out, so riders see nothing but the start light. The detbmx-gate sends its state and its battery with every link check (`bmx_light,0,<decivolts>,<level>,<state>,`), about once a second and at once when the state changes.

### The batteries on the detbmx-light

Rings 3 and 4 show how full each battery is: the more of the 12 LEDs are lit, the fuller it is, one LED at 10.2 V and all twelve (100%) at 12.6 V. The number comes from the voltage alone, so treat it as a guide, not a meter; a charging pack reads high. The colour is the level: green good, yellow medium, red low, blinking red nearly empty, with the limits at 11.4 V, 10.8 V and 10.2 V. They suit a 3S lithium-ion pack (12.6 V full); change `BAT_*` in [src/detbmx-gate/config.h](src/detbmx-gate/config.h) and [src/detbmx-light/config.h](src/detbmx-light/config.h) for another type.

If a battery cannot be read, its ring shows **3 purple LEDs**. The light drops the detbmx-gate's ring when it has not heard the detbmx-gate for 3.5 s, so an old reading never lingers; just after switching on, and while both volume buttons of a detbmx-gate are held for 1 s, the dropped ring shows purple instead. A start always wins: every ring is dark then.

To read its own battery the light needs a **100 kΩ + 18 kΩ divider** (100 nF across the 18 kΩ) from its 3S pack to **GPIO0**, the same as the detbmx-gate: 1.92 V at 12.6 V. Never use two equal resistors with this pack. Without the divider the light shows "no reading" for itself and everything else keeps working. After building it, compare the `[BATTERY]` line in the light's serial log with a multimeter once and adjust `BAT_CALIBRATION` in [src/detbmx-light/config.h](src/detbmx-light/config.h).

The code for this lives in [lib/gate_protocol/light_view.h](lib/gate_protocol/light_view.h), shared by the light's firmware, the host tests and the website's simulator (which are checked against each other by `node tools/gate-test.js`).

### Wiring

Signals marked (LS) go through the 4-channel logic level converter (the board is 3.3 V, the LEDs and the RS-485 module are 5 V). The website has the wiring diagrams, a tick list per build stage and a check to measure after each one.

**detbmx-gate (ESP32-C3 Super Mini, `lolin_c3_mini`)**

| Pin | Use |
|---|---|
| GPIO0 | battery voltage, through a divider (100 kΩ + 18 kΩ, 100 nF across the 18 kΩ) |
| GPIO1 | pedal, to 3V3 when pressed, 10 kΩ pull-down |
| GPIO2 | volume down, to 3V3 when pressed, 10 kΩ pull-down (boot pin, see below) |
| GPIO3 | volume up, to 3V3 when pressed, 10 kΩ pull-down |
| GPIO4 | MOSFET gate, high holds the gate |
| GPIO5, 6, 7 | I2S amplifier BCLK, DIN, LRC |
| GPIO20 | RS-485 RO, data out of the module (LS channel 3) |
| GPIO21 | RS-485 DI, data into the module (LS channel 2) |

The pedal and both volume buttons are pull-down: LOW at rest, HIGH when pressed. The pins are the ones of [the bench test](#bench-test-of-one-detbmx-gate-detbmx-gate-test), which has been tried on hardware. The RS-485 module has to switch direction by itself (only TX and RX). A detbmx-gate wired for an earlier version of this program sends on GPIO10: move that wire to GPIO21.

**GPIO2 is a boot pin.** The ESP32-C3 datasheet says it does not decide the boot mode, but recommends pulling it up because of glitches. The volume down pull-down holds it LOW, and the board it was tried on starts normally. If a board does not start, disconnect the volume down wire and try again.

**detbmx-light (ESP32-C3 Super Mini, `lolin_c3_mini`)**

| Pin | Use |
|---|---|
| GPIO4 | LED data through converter channel 1 (LV1), 2.2 kΩ pull-up from HV1 to 5 V, 330 Ω in series to ring 1 DIN |
| GPIO0 | battery voltage through a divider (100 kΩ + 18 kΩ, 100 nF across the 18 kΩ). Optional: see [the batteries on the detbmx-light](#the-batteries-on-the-detbmx-light) |
| 5V | the 5 V supply that also feeds the rings. Unplug it before connecting USB-C |
| Rings | 4 × 12 LED WS2818 in a chain from the top of the lamp (ring 1) down to ring 4, 1000 µF across the 5 V close to ring 1. They light from the top down, like a traffic light: red, yellow, yellow, green |

GPIO4 and GPIO0 are the pins of [the bench test](#bench-test-of-the-detbmx-light-detbmx-light-test).

The data line of the converter's fast channel is marginal for WS2818 LEDs. The 2.2 kΩ pull-up helps; if the rings still flicker or show wrong colours, a 74AHCT125 buffer on 5 V is the usual fix. Neither has been tried on this hardware.

### Build and flash the gates

**Easiest:** the website, *detbmx-gate*, then *Load programs*. There are three parts, the same way as for the *Timer set*. Each is a card with a tick box: a card stays locked until the cards before it are ticked, and it ticks itself when its program has loaded or the address has been read. The ticks are kept in the browser.

| Part | What | How |
|---|---|---|
| A | detbmx-light | ESP32-C3 over its own USB-C, press Install (one merged image at offset 0) |
| B | Its address | The page reads the line `[BOOT] detbmx-light, MAC …` that the light repeats every 2 s, or you type the address. Kept in the browser until the next light is loaded |
| C | detbmx-gate | Installs the program, the voice clips and the light's address (bootloader at 0x0, partitions at 0x8000, boot_app0 at 0xE000, firmware at 0x10000, address at 0x310000, LittleFS at 0x320000) |

Do A, B and C once for every gate: the programs are identical, only the address differs. Press **Start over** above the cards before the next gate. Under the cards is a console for the light and one for the detbmx-gate. **Flash a detbmx-gate and its light from the same version**: a light with an older program ignores the whole link check of a newer detbmx-gate and loses its battery reading. **Never connect USB-C while the board's 5 V pin is fed from the stepdown**, and keep the magnet unplugged until the last step.

**With PlatformIO:**

```bash
pio run -e detbmx-light -t upload                 # each detbmx-light
pio run -e detbmx-gate -t uploadfs               # voice clips, once per detbmx-gate
pio run -e detbmx-gate -t upload                 # each detbmx-gate
pio device monitor -b 115200 --port <port>
```

### Bench test of one detbmx-gate (`detbmx-gate-test`)

A single program to try the pedal, the volume buttons, the magnet, the sound, the battery reading and the RS-485 link between detbmx-gate. No detbmx-light or ESP-NOW.

```bash
pio run -e detbmx-gate-test -t uploadfs   # voice clips, once
pio run -e detbmx-gate-test -t upload
pio device monitor -e detbmx-gate-test    # every press and magnet change is printed
```

| Do this | What happens |
|---|---|
| Hold the pedal 0.5 s | "Ready" voice, random wait of 1.2 to 2.7 s, three short beeps and one long tone. The light starts with the first beep (red); the magnet releases 360 ms later, in the same moment as the long tone (green), and holds again 4 s after that |
| Press volume up | One step louder (up to 10), with a tone higher than the last |
| Press volume down | One step quieter (down to 1), with a tone lower than the last |
| Do nothing | The serial monitor prints the battery voltage and its level (good, medium, low, critical) every 5 s, and at once when the level changes |
| Another detbmx-gate on the RS-485 bus, no master yet: hold the pedal 3 s | This detbmx-gate is the **master** and says so. All others are **slaves** and say so 1 s after the master has finished |
| Another detbmx-gate on the RS-485 bus, no master yet: let the pedal go before 3 s | Nothing: a master has to be chosen first |
| On the master: hold the pedal 0.5 s | The run happens on every detbmx-gate: each plays the voice and the tones, and all magnets release together |
| On a slave: the pedal | Nothing. Only the master starts runs |
| On a slave: unplug its RS-485 cable | After about 4 s it works on its own again. Plugged back in, it joins the master again |

The volume starts at 1, the quietest step, after every power-up or reset.

Its pins are the real detbmx-gate's (the table under Wiring above):

| ESP32-C3 pin | Connects to |
|---|---|
| GPIO0 | battery divider: battery + → 100 kΩ → this pin → 18 kΩ → GND, with 100 nF across the 18 kΩ. 12.6 V gives 1.92 V |
| GPIO1 | foot button to 3V3. Add a 10 kΩ pull-down if a long cable makes it start by itself |
| GPIO2 | volume down button to 3V3. This is a boot pin, see below |
| GPIO3 | volume up button to 3V3 |
| GPIO4 | MOSFET of the magnet (HIGH = held, LOW = released) |
| GPIO5, 6, 7 | DAC BCK, DIN, LCK |
| GPIO20 | data **out** of the RS-485 module (RO) |
| GPIO21 | data **in** of the RS-485 module (DI) |

All three buttons are pull-down: the pin is LOW at rest and HIGH when pressed.

**RS-485:** use a module that switches direction by itself (only TX and RX). Between the detbmx-gate join A to A, B to B and ground to ground. A module with a MAX485 chip needs 5 V, and then its data out is 5 V too: bring it to GPIO20 through the level converter or a divider. A MAX3485 module runs from 3V3 and connects directly. Modules label their TXD and RXD pins in different ways, so if nothing is heard, swap the two wires.

**Master and slave:** nobody has a role at power-up, and a detbmx-gate switched on or plugged in later learns it from the others. While another detbmx-gate is connected and there is no master, no run starts: a pedal held 3 s makes that detbmx-gate the master. The master sends "ready" and then "go" over the cable. "Go" comes at the start of the tones, and every detbmx-gate releases its own magnet at once, on a hardware timer. A slave drops only after it has played "ready" for that run: one that is plugged in or unplugged halfway stays held. A slave that was already told "go" releases and holds again by itself. If the master is switched off, the slaves are on their own again after about 4 s. Without a connection, check the module's power, the TX and RX wires and the A and B wires. The monitor prints every 10 s how many bytes have arrived.

**Battery:** the test uses the detbmx-gate's own battery code with the levels of a 3S pack. Compare the printed voltage with a multimeter and set `BAT_CALIBRATION` to multimeter volts divided by printed volts. The magnet is a load, so the voltage reads a little lower while it holds. Without a battery (USB only) the log says "no reading".

**GPIO2 is a boot pin**, see the note under Wiring above. The test board starts normally with the pull-down on it.

If the DAC board is a PCM5102A, connect its SCK pin to GND, and put an amplifier between it and the speaker. The magnet is powered as soon as the program starts: keep riders off the gate, and remember that the master's pedal drops every connected gate.

### Bench test of the detbmx-light (`detbmx-light-test`)

Drives the four rings and reads the battery on an ESP32-C3, with no ESP-NOW. It is not the real detbmx-light program (`src/detbmx-light`), which uses the same pins. Both light the start from the top ring down.

```bash
pio run -e detbmx-light-test -t upload
pio device monitor -e detbmx-light-test
```

| ESP32-C3 pin | Connects to |
|---|---|
| GPIO4 | LED data in (DIN of the first ring), through the level converter if you use one |
| GPIO0 | battery divider, the same as the detbmx-gate: battery + → 100 kΩ → this pin → 18 kΩ → GND, with 100 nF across the 18 kΩ |

The chain starts at the top ring and the test counts the rings from the bottom: the last ring of the chain is ring 1. The start light is the exception: it goes from the top down, like the real program. Five patterns run in turn, again and again:

| Pattern | What you see |
|---|---|
| 1 `rings` | One ring at a time, from the bottom up, then filling up from the bottom |
| 2 `leds` | One LED at a time round every ring. LED 1 is the first LED of each ring in the chain |
| 3 `colours` | Every ring red, then green, then blue. If red and green look swapped, set `LED_ORDER` to `NEO_RGB` |
| 4 `start` | The start light from the top down: red, yellow, yellow, green, 120 ms apart, held for 3 s |
| 5 `battery` | A live gauge of the battery on ring 2 from the bottom, where the detbmx-light shows its own: 1 to 12 LEDs, green good, yellow medium, red low, blinking red nearly empty, three purple LEDs with no reading |

The serial monitor also prints the battery voltage, its level and the millivolts GPIO0 sees every 5 s, the same way as in the detbmx-gate test (see there for the calibration). The millivolts let you check the divider with a multimeter: pack voltage divided by 6.556 should match them. With no reading it says every 2 s what GPIO0 sees in millivolts: a 12.6 V pack gives about 1900 mV, so a value near 350 to 450 mV means no voltage reaches the pin (battery off, a loose wire on GPIO0, or the battery minus not joined to the ESP32 ground). Type 1 to 5 in the serial monitor to repeat only that pattern, and `a` to run all of them again. If your chain starts at the bottom ring instead, set `CHAIN_STARTS_AT_TOP` to `false`.

### Pairing a detbmx-gate with its light

Each detbmx-gate keeps the address of **its own** detbmx-light in its memory (NVS), so it survives power-off. Without one the detbmx-gate still starts and drops its gate, but its light never starts, and three LEDs on the light's second ring keep blinking purple.

The website's part C writes the address next to the program, into a 4 KB partition `peer` at `0x310000` ([partitions_gate.csv](partitions_gate.csv), after the two program slots). At its next start the detbmx-gate takes it over into NVS and empties the partition. The format is in [lib/device_status/installed_peer.h](lib/device_status/installed_peer.h). The installer erases the whole board first, so the address has to come with every install. The same page writes the *auto sleep* time into a second 4 KB partition, `idle` at `0x311000` (see [Auto sleep](#auto-sleep)), and the *random wait* into a third, `wait` at `0x312000`: the two fields "Shortest wait" and "Longest wait" in part C of the gate install page, 0.5 to 8 seconds in steps of 0.1, 1.2 and 2.7 at first and remembered in the browser. The record is `DBMW`, a version, the two times in ms and a check byte ([lib/gate_protocol/gate_wait.h](lib/gate_protocol/gate_wait.h)). A detbmx-gate without a record (a PlatformIO upload) uses `GATE_WAIT_MIN_MS` and `GATE_WAIT_MAX_MS` of its `config.h`, and says which one it used in `[BOOT] random wait ...`. Wrong times (outside the range, shortest above longest) lock the install button. Only the master's numbers count, because the master picks the wait for both gates.

After a PlatformIO upload, or to change the light without installing again, type in the detbmx-gate's console or serial monitor (115200 baud):

| Command | What it does |
|---|---|
| `pair A4:CF:12:9B:7E:01` | Saves that detbmx-light |
| `peer` | Shows the saved address |
| `unpair` | Forgets it |

### Configuration

Set in [src/detbmx-gate/config.h](src/detbmx-gate/config.h), [src/detbmx-light/config.h](src/detbmx-light/config.h) and [lib/gate_protocol/gate_protocol.h](lib/gate_protocol/gate_protocol.h). The browser installer flashes the defaults: for anything else, build with PlatformIO.

| Setting | Default | Meaning |
|---|---|---|
| `GATE_HOLD_LEVEL`, `GATE_DROP_LEVEL` | `HIGH`, `LOW` | Flip both if your MOSFET driver is inverted (the gate would be released while idle) |
| `FOOT_HOLD_MS` | 500 | How long the pedal must be held to start a run |
| `MASTER_HOLD_MS` | 3000 | Held this long with another detbmx-gate connected: this one is the master |
| `SLAVE_AFTER_MS` | 1000 | A slave says "I am slave" this long after the master has finished |
| `GATE_DROP_AT_MS` | 360 | Time from the start of the "go" clip to the magnet's release. The light does not wait for it: it starts with the first beep. 360 = with the long tone and the green; 240 = with the second yellow; 0 = with the red. The magnet needs a few ms to let go (not measured on a real gate): film the gate in slow motion and, if it falls after the green, lower this a little, then rebuild the detbmx-gate |
| `GATE_DROP_MS` | 4000 | How long the magnet stays released |
| `FOLLOW_TIMEOUT_MS` | 15000 | A slave gives up a run when the master's "go" never comes |
| `GATE_WAIT_MIN_MS`, `GATE_WAIT_MAX_MS` (detbmx-gate `config.h`) | 1200, 2700 | The random wait between the "ready" voice and "go", chosen by the master. Only for a program installed without the website: the website's two fields (0.5 to 8 s) win over it. The build refuses values outside 0.5 to 8 s, because the slaves give up after 15 s and the "ready" voice takes 5.5 s of it |
| `VOLUME_MIN`, `VOLUME_MAX`, `VOLUME_DEFAULT` | 1, 10, 1 | Volume steps. It starts at the quietest one and the level you choose is saved. There is no mute: riders must hear "ready". Each press beeps at the new level (higher is louder), except during a start |
| `LED_ORDER` | `NEO_GRB` | Change to `NEO_RGB` if red and green look swapped |
| `LED_BRIGHTNESS`, `PANEL_BRIGHTNESS` | 100, 30 | 0 to 255: the light's start light, and its status rings between starts |
| `START_COLOR_1` to `START_COLOR_4` (detbmx-light `config.h`) | red `255, 0, 0`; yellow `255, 200, 0`; yellow `255, 255, 0`; green `0, 255, 0` | The start light's colour of each ring, top ring first, as red, green, blue (0 to 255). The second ring has less green than the third: the same yellow looks greener on it (the green LED is the brightest, and the rings further down the chain get a little less voltage). If it still looks green, lower the green of the second ring; if it looks orange, raise it |
| `BAT_DIVIDER_RATIO`, `BAT_CALIBRATION` | 6.556, 1.0 | Divider ((100 kΩ + 18 kΩ) / 18 kΩ) and a correction from a multimeter reading |
| `BAT_GOOD_V`, `BAT_MEDIUM_V`, `BAT_LOW_V` | 11.4, 10.8, 10.2 | Battery light thresholds (3S lithium-ion), in both config files |
| `BATTERY_CHECK_HOLD_MS` | 1000 | Both volume buttons held this long: the light runs a battery check (its battery rings show anyway) |
| `BAT_EMPTY_MV`, `BAT_FULL_MV` | 10200, 12600 | detbmx-light: the voltages for one LED and for all twelve |
| `BAT_SENSE`, `BAT_DIVIDER_RATIO`, `BAT_CALIBRATION` | 1, 6.556, 1.0 | detbmx-light: is the divider on GPIO0 built, its ratio, and a multimeter correction |
| `LIGHT_STEP_MS`, `LIGHT_HOLD_MS` | 120, 5000 | Time between rings, and how long all rings stay on |
| `ESPNOW_CHANNEL`, `RS485_BAUD` | 1, 115200 | Radio channel and cable speed |
| `IDLE_SLEEP_MIN_DEFAULT` | 0 | detbmx-gate and detbmx-light ([auto sleep](#auto-sleep)): minutes of nothing before the board sleeps, for a program installed without the website. 0 = never. The website's choice (15, 30 or 60) wins over it |

### Safety

- **A gate held by a magnet falls whenever the magnet loses power**: switching the detbmx-gate off, a flat battery, a reset, an install, power-up. Make sure a falling gate cannot hurt anyone, and use a prop or lock if you can.
- Connect the magnets **last**. Test with a 12 V lamp in place of the magnet.
- **A detbmx-gate that goes to sleep releases the magnet too**, after the time chosen on the website (15 minutes, 30 minutes or 1 hour) without a pedal or button press or a start, on battery power. The gate drops by itself, with nobody pressing anything. Choose a long time when riders may wait on the gate, and do not leave a gate with riders on it unattended.
- Charge the battery before race day, and never let it run out with riders on the gate.
- Check the polarity of your MOSFET module before the first real start: if the gate is released while the detbmx-gate is idle, the driver is inverted.

### Known limits (detbmx-gate)

- Not tested on hardware: a start with a real gate on the magnets, the browser installers and the radio range. The 3D model's sizes are exaggerated for visibility.
- The radio runs far below full power ([include/radio.h](include/radio.h): the detbmx-light at 8.5 dBm, the detbmx-gate at 5 dBm), which shortens its range: keep each detbmx-light close to its detbmx-gate and check that the light's second ring is not blinking purple.
- The two gates drop a few milliseconds apart (the master's "go" takes time on the cable). The 3D page shows the skew the simulator calculates; it has not been measured on real gates.
- Two gates start together only once a master is chosen. The choice is not saved: choose again after switching the master off.
- If the RS-485 cable breaks, the slave is on its own after about 3.5 s and the gates no longer start together. The top ring of its light turns from blue to yellow: look before each race.
- No encryption or authentication on the radio or the cable.
- The browser installer cannot change compile-time settings (such as the MOSFET polarity or LED order); use PlatformIO for those.
- The original `countdown_timer` and `check_point` projects of the source repository are not part of this one.

---

## Timer set: 7-segment display + ESP-NOW detbmx-checkpoint

A wireless race timer made of three devices:

- **1 detbmx-display** (ESP32-C3) that drives a large 4-digit 7-segment display laid out `MM:SS`.
- **2 detbmx-checkpoint units** (ESP32-C3 + VL53L0X time-of-flight sensor) that detect someone passing through.

All three devices are battery powered and measure their own battery. The big display is the one indicator of the whole system: before a race it shows whether each detbmx-checkpoint is connected, whether its distance sensor works, whether a board stands behind its beam (30 cm to 1.8 m away unless changed), and the battery level of every device. A detbmx-checkpoint that is not ready makes its half of detbmx-display blink.

The two detbmx-checkpoint are **not labeled**. The first one triggered starts the detbmx-display, the other one stops it. You can swap them or run the course in the opposite direction without changing anything.

> **Status:** the display driver and digit mapping were tested on the real detbmx-display (segment order and digit order confirmed). On 2026-12-13, on a desk: the long range ESP-NOW link worked (500 of 500 packets each way), the displayed times matched timed test runs (sensor reading and finish faked), also with messages held back and after a detbmx-checkpoint restart, both detbmx-checkpoint connected to detbmx-display and became ready, and the console on the website showed their logs. The ready-after-5-seconds rule was also checked against 100 s of readings recorded from a real detbmx-checkpoint. **Not yet confirmed on hardware:** crossings timed on a track, the range there, changing the settings from the website, and the battery percentages against a multimeter. The race logic is also checked in the in-browser simulator (`node tools/sim-test.js`) and with the real programs on a computer (`./tools/run-timer-host-tests.sh`).

---

### System overview

```mermaid
flowchart LR
    subgraph CP1["detbmx-checkpoint (ESP32-C3 + VL53L0X)"]
        S1[VL53L0X] -->|I2C| E1[ESP32-C3]
        BAT1[Battery + divider] -->|ADC| E1
    end
    subgraph CP2["detbmx-checkpoint (ESP32-C3 + VL53L0X)"]
        S2[VL53L0X] -->|I2C| E2[ESP32-C3]
        BAT2[Battery + divider] -->|ADC| E2
    end
    subgraph DSP["detbmx-display"]
        D[ESP32-C3] -->|DATA / CLK / LATCH| B[74HC595 display board]
        B --> L[4-digit 7-segment]
        BTN[Button] --> D
        BAT0[Battery + divider] -->|ADC| D
    end
    E1 -. "ESP-NOW: heartbeat + battery every 1 s, trigger on crossing" .-> D
    E2 -. "ESP-NOW: heartbeat + battery every 1 s, trigger on crossing" .-> D
```

#### Typical course

```
   Checkpoint A                                   Checkpoint B
  (or B: either works)                           (or A)
        |                                             |
        |<------------------ course ----------------->|
        |                                             |
   runner crosses first                         runner crosses second
   => timer STARTS                              => timer STOPS, result frozen

   Display unit can be anywhere within radio range of both checkpoints (not measured yet, see Known limits).
```

---

### How it works

#### detbmx-checkpoint

1. It starts the VL53L0X in its **long-range profile** (`LONG_RANGE_MODE`, reaches about 2 m) and reads it continuously (about 33 ms per reading).
2. **Getting ready.** Once a second it takes the middle value of that second's good readings. When 5 values in a row agree within 5 cm (`STILL_MM`) and their average is inside the detbmx-checkpoint's range (30 to 180 cm unless changed, with 5 cm to spare at both ends), it is **ready**: that average is the **normal** distance, the board. Standing still for 5 s means the detbmx-checkpoint, the board and the track are ready to race.
3. **While ready**, something closer than the normal distance by more than a **margin** (see [detbmx-checkpoint settings](#detbmx-checkpoint-settings): worked out by the detbmx-checkpoint itself unless a fixed share is chosen) for `CONFIRM_SAMPLES` (3) readings in a row counts as a crossing. A reading farther than usual never does. The **time** of the crossing is the first of those readings. Readings the sensor itself marks as failed are left out: in bright light it fails often and answers "nothing in range", which must not count as a rider. **While not ready it reports no crossings at all**, so carrying the board around does not start the detbmx-display.
4. It sends a trigger packet over ESP-NOW, with that time on its own clock, to the detbmx-display it is registered to (sent 3 times, to survive a lost packet) and will not trigger again until the path is clear and 500 ms have passed.
5. The normal distance follows slow drift. If the middle value is more than 10 cm (`MOVED_MM`) away from it, or there is no board at all, for 2 seconds in a row, the board was moved or taken away: not ready, until it stands still for 5 s again.
6. Once a second it sends a **status packet** (heartbeat) with its battery voltage and percentage, its current **idle distance** (smoothed), whether it is **ready** and a **sensor fault flag**. detbmx-display uses this to know the detbmx-checkpoint is connected and ready.
7. If the sensor is missing or stops answering for 1.5 s, the detbmx-checkpoint does **not** halt: it keeps sending heartbeats with the fault flag (so detbmx-display can say so) and tries to start the sensor again every 2 s.

Both detbmx-checkpoint run **identical firmware** and are told which detbmx-display to talk to when they are flashed (see [Registering the detbmx-display](#registering-the-detbmx-display)). The detbmx-display needs no list of detbmx-checkpoint: it learns their addresses by itself.

#### detbmx-display

1. Receives packets and notes when they arrive. Every packet also says when it was sent on the detbmx-checkpoint's clock, so detbmx-display keeps track of the difference between the two clocks ([include/clock_sync.h](include/clock_sync.h)) and times a crossing by **when it happened**: a message that arrives late does not change the race time.
2. Identifies each detbmx-checkpoint by the sender's MAC address (learned automatically). The first detbmx-checkpoint heard is called **detbmx-checkpoint 1**, the second **detbmx-checkpoint 2**. This is only a display label, it has nothing to do with start or finish.
3. Treats a detbmx-checkpoint as **connected** while it has sent any packet in the last 3.5 s, and as **ready** when it is connected, its sensor works and it says its board is in place (see [Ready check](#ready-check)).
4. Measures its own battery every 2 s.
5. Applies the race rules:

| State | Event | Result |
|---|---|---|
| Ready | Trigger from any detbmx-checkpoint | detbmx-display starts. That detbmx-checkpoint is remembered as "start". |
| Running | Trigger from the **other** detbmx-checkpoint (more than 200 ms after the start) | detbmx-display stops, time stays on screen. |
| Running | Trigger from the **same** detbmx-checkpoint again | Ignored. |
| Finished (or the countdown ran out) | Trigger from **either** detbmx-checkpoint, more than 3 s after the finish | **New race, no reset needed.** The old time is cleared and the detbmx-display starts again. That detbmx-checkpoint is remembered as "start". |
| Finished | Trigger within 3 s of the finish | Ignored: it is the same rider still passing (rear wheel, a trailing arm). The log says `crossing ignored`. |
| Any | Short button press | Reset to ready. Only needed to cancel a race in progress, or to see the status screens again. |
| Any | Button held 1.5 s | Next mode (also resets). |

Repeated copies of the same trigger are discarded using the packet's sequence number.

**Between riders nobody touches the detbmx-display:** the finished time stays on detbmx-display until the next rider goes through a detbmx-checkpoint, which starts the next race by itself. The 3 s wait is `RESTART_LOCKOUT_MS`, measured from the moment of the finish crossing (not from when its message arrived). A race that is still running is not restarted by a detbmx-checkpoint: if a rider falls and never finishes, press the button.

#### Status screens (before the race)

While the detbmx-display is ready (not started), detbmx-display cycles through status screens:

| Screen | Example | Meaning | Time |
|---|---|---|---|
| Link | `1o2o` | detbmx-checkpoint 1 and 2. `o` = ready, `-` = no signal, `E` = sensor not available, `r` = no board in place. `1o2-` means detbmx-checkpoint 2 is offline. | 2 s |
| Battery, this detbmx-display | `b0:85` | `b` = battery, `0` = this detbmx-display, then percent, 0 to 99 | 1.5 s |
| Battery, detbmx-checkpoint 1 | `b1:72` | `b1:--` while detbmx-checkpoint 1 is not connected | 1.5 s |
| Battery, detbmx-checkpoint 2 | `b2: 5` | `b2:--` while detbmx-checkpoint 2 is not connected | 1.5 s |
| Ready | `0.00` (or `5:00` in countdown mode) | The start value. Steady = go. | 3 s |

A battery page blinks when its charge is below 15 %. `--` means there is no reading: the detbmx-checkpoint is not connected, or the board's battery pin sees less than 5 V (USB power, no divider). The cycle stops as soon as the race starts, and the next rider restarts the detbmx-display by itself, so tap the button to see the batteries again. Status screens are not shown in test mode.

#### Ready check

detbmx-display tells you whether the system is ready to race. A detbmx-checkpoint is **ready** when all of these are true:

1. it is **connected** (a packet in the last 3.5 s),
2. its **distance sensor works** (not unplugged, not failed),
3. its **board is in place**: it has stood still for 5 seconds inside the range, **30 cm to 1.8 m** unless set otherwise. The detbmx-checkpoint decides this itself (see [How it works](#detbmx-checkpoint)), so each one can have its own range.

While a detbmx-checkpoint is **not** ready, its half of detbmx-display blinks on every status screen, before the race starts:

| What blinks | Meaning |
|---|---|
| nothing | both detbmx-checkpoint ready, the start value `0.00` is steady |
| digits 1-2 | detbmx-checkpoint 1 is not ready |
| digits 3-4 | detbmx-checkpoint 2 is not ready |
| all four digits | neither is ready (for example right after power-up, before any detbmx-checkpoint is heard) |

The **link screen** says why, with a letter in place of the `o`:

| Link screen | Meaning | What to do |
|---|---|---|
| `1o2o` | both ready | |
| `1-2o` | detbmx-checkpoint 1 offline: switched off, out of radio range, or another channel | power it, check `ESPNOW_CHANNEL` |
| `1E2o` | detbmx-checkpoint 1 is connected but its sensor is not available | check SDA / SCL / 3.3 V / GND of the VL53L0X (the detbmx-checkpoint retries every 2 s, no restart needed) |
| `1r2o` | detbmx-checkpoint 1 has no board in place: not still for 5 s yet, or too near, too far, or nothing to see | hold the board still; read the end of its `status` lines (`still 3 of 5 s`, `board outside 30-180 cm`, `no board seen`) |

Notes:

- A detbmx-checkpoint that is not ready **sends no crossings**, so it can neither start nor stop the detbmx-display. detbmx-display itself does not lock anything: it times whatever it receives, and the button always works. The blinking only shows before the start; a running race or a result is never blanked.
- Digits 1-2 mean detbmx-checkpoint **1** and digits 3-4 detbmx-checkpoint **2**: the numbering is the order detbmx-display first heard them (see above), not the physical position.
- **Setting up at the track:** switch the detbmx-checkpoint on and move the board until its half stops blinking. After moving a board that was already ready, wait until nothing blinks and press the detbmx-display's button once: moving a board *closer* looks like a rider to the sensor.
- The detbmx-display's serial port logs every change, for example `checkpoint 1: NOT READY, board not in place: idle 2200 mm (wanted 300-1800 mm, still for 5 s)`, and every 5 s it prints what each detbmx-checkpoint last reported.
- Set `READY_INDICATOR` to `false` to switch the blinking off.

#### detbmx-checkpoint settings

| Setting | Default | Range | Meaning |
|---|---|---|---|
| Board from / to | 30 / 180 cm | 10 - 250 cm, from < to | Where the board may stand (5 cm more or less at both ends). The detbmx-checkpoint is **ready** once it has stood still there for 5 s |
| Trigger | **automatic** | automatic, or 10 - 95 % | A crossing is something **closer than the normal distance by more than a margin**. Automatic: the detbmx-checkpoint works the margin out itself (below). A share: closer than this share of the normal distance, so with the board at 150 cm and 70 %, closer than 105 cm; higher = more sensitive |

**The automatic margin.** The sensor's reading of the board is never steady: it jumps by a centimetre or two on a calm day and by many more in bright light, and a margin smaller than that would start races by itself. So once a second the detbmx-checkpoint measures how much the board's readings jump (the distance from the middle reading to the 90th percentile, doubled, plus twice how far the middle reading lies from the normal distance) and keeps a margin of **twice that, at least 10 cm and at most half of the normal distance** (`include/triggerlimit.h`). It rises at once when the readings start to jump and falls back over about 10 s. Only the farther half of the readings counts, because a rider makes readings smaller and never bigger, so riders do not widen it. The log says what it chose: `READY: normal distance 1500 mm, triggers below 1400 mm (automatic: readings jump about 0 mm, margin 100 mm)`.

Roughly, for a board at 150 cm (from a computer simulation of the algorithm, not from the real sensor):

| The readings jump by (standard deviation) | Margin | Triggers below |
|---|---|---|
| under 1 cm (calm) | 10 cm | 140 cm |
| 1.5 cm | about 12 cm | about 138 cm |
| 3 cm | about 23 cm | about 127 cm |
| 6 cm (bright light) | about 46 cm | about 104 cm |

In that simulation 24 hours of nothing in the beam gave no crossing, with even, spiky and drifting noise of 0.5 to 6 cm; the factors (`AUTO_SPREAD_X` 2, `SPREAD_WANDER_X` 2, `AUTO_MARGIN_MIN_MM` 100) are a first guess for the real sensor and have not been tried on a real detbmx-checkpoint. Something thin and far from the sensor may not change the reading at all (the sensor looks through a cone of about 25 degrees); that is the sensor, not the margin.

They are chosen on the website (*Load programs*, part C) and written into the detbmx-checkpoint together with the detbmx-display's address, so each detbmx-checkpoint can have its own. To change them later without installing again, send `set 30 180 auto` (or `set 30 180 70` for a fixed share) over USB (the website's console has a button for it), or use the Update page. A detbmx-checkpoint that was installed before there was an automatic trigger keeps the share it was given (70 %); a detbmx-checkpoint given no settings uses automatic. A detbmx-checkpoint with the older program refuses an update file that holds Automatic: for the first update of such a board, untick Automatic and type a percentage. Choosing the range outside what the sensor can reach only means the detbmx-checkpoint never shows as ready.

#### Low-battery warning

A low battery (below `LOW_BATTERY_PCT`, 15 %) makes its own battery screen blink before a race. The percent comes from the voltage: 15 % is a pack of about 11.1 V, 0 % about 10 V.

If the percent looks wrong, compare the voltage in the serial log (`detbmx-display battery 63% (11701 mV)`, `detbmx-checkpoint 1 ... battery 3% (10488 mV)`) with a multimeter on the pack. If the two differ, change `BATTERY_DIVIDER_RATIO`.

`LOW_BATTERY_DOTS` (off) can also blink a decimal point on every screen while a battery is low: first digit = detbmx-checkpoint 1, second = detbmx-checkpoint 2 (this dot is also the colon), last = this detbmx-display. It stops again at `LOW_BATTERY_CLEAR_PCT` (18 %).

#### Modes

After a long press detbmx-display shows `P1`, `P2` or `P3` for about a second.

| Mode | Name | Behaviour |
|---|---|---|
| `P1` | Stopwatch | Counts up from `0.00`. Shows `SS.hh` (seconds and hundredths) below 100 s, then `MM:SS`. |
| `P2` | Countdown | Counts down from `COUNTDOWN_SECONDS` (default 5:00) in `MM:SS`, then `SS.hh` below 100 s. Starts and stops with the detbmx-checkpoint. Blinks `0.00` at zero. |
| `P3` | Test | All four digits show 0 to 9, changing every second. Used to check the display. detbmx-checkpoint are ignored. |

In every mode a time has no zero in front: the first place stays dark below 10 s (and, in `MM:SS`, below 10 min).

At power-up all segments, dots and the colon light for 1.5 s as a lamp test.

#### Radio protocol

Defined in [include/protocol.h](include/protocol.h). All packets are **ESP-NOW** (no Wi-Fi network or router is involved) on **channel 1** (`ESPNOW_CHANNEL`), unencrypted, in Espressif's **long range mode** at 250 kbit/s (`LONG_RANGE_RADIO`). A detbmx-checkpoint sends them to the MAC address of the detbmx-display it is registered to (unicast, so the radio reports whether the detbmx-display acknowledged); a detbmx-checkpoint that has never been registered broadcasts instead, which any detbmx-display hears.

| Field | Size | Meaning |
|---|---|---|
| `magic` | 1 byte | `0xC7`, rejects unrelated packets |
| `type` | 1 byte | `1` = trigger (crossing), `2` = status (heartbeat, every 1 s) |
| `seq` | 2 bytes | trigger only: increments per trigger; the 3 repeats share one value |
| `distanceMm` | 2 bytes | trigger: the reading that caused it. Status: the current idle distance (smoothed); `0` = sensor unavailable, `8190` = nothing in range |
| `baselineMm` | 2 bytes | normal distance (for debugging); `0` = not ready |
| `batteryMv` | 2 bytes | battery voltage in millivolts |
| `batteryPct` | 1 byte | battery charge, 0 to 100 |
| `flags` | 1 byte | bit 0 (`FLAG_SENSOR_FAULT`) = the distance sensor does not answer; bit 1 (`FLAG_READY`) = the board is in place |
| `sentMs` | 4 bytes | the detbmx-checkpoint's clock (`millis()`) when this copy was handed to the radio |
| `eventMs` | 4 bytes | trigger: its clock when the sensor first saw the crossing. Status: the same as `sentMs` |
| `boardMinMm` | 2 bytes | the detbmx-checkpoint's own ready range: from |
| `boardMaxMm` | 2 bytes | ... to |

The packet grew when fields were added, so **flash detbmx-display and both detbmx-checkpoint together**; a device on old firmware ignores packets of the other size, and detbmx-display says so in its log.

---

### Wiring

#### detbmx-display (ESP32-C3, `lolin_c3_mini`)

```
   ESP32-C3                       Display driver board (74HC595 + ULN2803)
 +-----------+                   +-------------------------------------+
 |   GPIO 4  |------ DATA ----->| DATA / SDI / R                      |
 |   GPIO 5  |------ CLK  ----->| CLK / SCK                           |
 |   GPIO 6  |------ LATCH ---->| LAT / strobe                        |
 |   GND     |------ GND  ----->| GND   <-- must be common            |
 +-----------+                   |                                     |
                                 | V+  <---- external supply           |
   Button                        +-------------------------------------+
 +-----------+
 |   3V3     |---[ button ]---+
 |   GPIO 0  |----------------+
 |   GND     |---[ 10 kΩ ]----+         (the pin is LOW until the button is pressed)
 +-----------+
```

- **Battery monitor:** connect the battery through a voltage divider to GPIO 1 (see [Battery monitoring](#battery-monitoring)).
- detbmx-display needs its **own power supply**. A display this large cannot be powered from the ESP32. Check the voltage printed on the driver board.
- The **grounds must be connected** between the ESP32 and the display board.
- Signal pin labels vary between boards, so match by function (data, clock, latch), not by name.
- GPIO 0 is used for the button. You can change `BUTTON_PIN` in [src/detbmx-display/main.cpp](src/detbmx-display/main.cpp).
- A push button with 4 legs has them joined in pairs. Wire two **diagonally opposite** legs: two legs of the same pair are always connected, and detbmx-display then sees the button held down all the time.

#### Bench test of the detbmx-display (`detbmx-display-test`)

Checks the display board, the button and the battery divider without any detbmx-checkpoint or ESP-NOW. The wiring is that of the detbmx-display above, battery on GPIO1 included:

| ESP32-C3 pin | Connects to |
|---|---|
| GPIO4, GPIO5, GPIO6 | DATA, CLK, LATCH of the driver board, with a common GND |
| GPIO0 | button to 3V3, with 10 kΩ from the pin to GND |
| GPIO1 | battery divider for the 3S pack: battery + → 100 kΩ → this pin → 18 kΩ → GND, with 100 nF across the 18 kΩ (1.92 V at 12.6 V) |

```bash
pio run -e detbmx-display-test -t upload --upload-port <port>
pio device monitor -b 115200 --port <port>
```

The patterns run one after another. A press of the button skips to the next one. In the serial monitor, type 1 to 5 to repeat one and `a` to run all again.

| Pattern | What it shows | What it finds |
|---|---|---|
| 1 `all` | Every segment and dot | Dead segments, a weak power supply |
| 2 `digits` | 0 to 9 on all digits | Wrong or missing segments |
| 3 `segments` | A to G and the dot, one at a time, named on the serial monitor | A different wiring order (`HW_BIT`). Digit 3 is upside down, so its dot is at the top |
| 4 `places` | 1, 2, 3, 4 one place at a time from the left, then `1234` | The digit order |
| 5 `battery` | The pack voltage (`10.6U`), then the percent as the real detbmx-display shows it (`b0: 4`) | The divider. `----` means no reading |

The serial monitor also prints the voltage, the percent and the millivolts GPIO1 sees every 5 s. Compare the voltage with a multimeter; if it differs, change `BATTERY_DIVIDER_RATIO`.

#### detbmx-checkpoint (ESP32-C3 + VL53L0X)

```
   ESP32-C3 (lolin_c3_mini)        VL53L0X breakout
 +-----------------+             +------------------+
 |  3V3            |------------>| VIN              |
 |  GND            |------------>| GND              |
 |  GPIO 8 (SDA)   |<----------->| SDA              |
 |  GPIO 9 (SCL)   |------------>| SCL              |
 +-----------------+             +------------------+
        |
      USB 5 V (or the 3S pack through a 5 V buck converter)
```

GPIO8 and GPIO9 are read by the chip while it starts. The pull-ups on the sensor breakout keep both high, which is a normal start; do not hold GPIO9 low at power-up.

- Point the sensor across the path at a wall, post or reflector on the opposite side, **30 cm to 1.8 m away**: the detbmx-checkpoint becomes ready once the target has stood still there for 5 s. The runner breaks the beam and the reading drops.
- The VL53L0X reads up to about 1.2 m in its standard mode. The detbmx-checkpoint firmware switches it to the long-range profile, which can reach about 2 m **only with a light, flat target facing the sensor and not in direct sunlight**. If a detbmx-checkpoint shows `r` although the target really is at 1.5 - 1.8 m and stands still, read `idle=... mm` on its serial port; a VL53L1X (up to about 4 m) is the usual upgrade, but it needs a different library and firmware.
- **Battery monitor:** connect the battery through a voltage divider to GPIO 0 (see [Battery monitoring](#battery-monitoring)).
- For another ESP32-C3 board layout, adjust `SDA_PIN` / `SCL_PIN` in [src/detbmx-checkpoint/main.cpp](src/detbmx-checkpoint/main.cpp).

#### Bench test of one detbmx-checkpoint (`detbmx-checkpoint-test`)

Checks a distance sensor and a battery divider on their own, without a detbmx-display or ESP-NOW. It runs on an ESP32-C3 (`lolin_c3_mini`) and sets the VL53L0X up exactly like the real detbmx-checkpoint (long-range profile, 33 ms per reading), so the distances are the ones the detbmx-checkpoint would see.

| ESP32-C3 pin | Connects to |
|---|---|
| 3V3, GND | VL53L0X VIN and GND |
| GPIO8 (SDA) | VL53L0X SDA |
| GPIO9 (SCL) | VL53L0X SCL |
| GPIO0 | battery divider for the 3S pack (12.6 V full), the same as the detbmx-gate: battery + → 100 kΩ → this pin → 18 kΩ → GND, with 100 nF across the 18 kΩ (1.92 V at 12.6 V) |

The divider is the one every device of the timer set uses, see [Battery monitoring](#battery-monitoring).

```bash
pio run -e detbmx-checkpoint-test -t upload --upload-port <port>
pio device monitor -b 115200 --port <port>
```

| Serial line | Meaning |
|---|---|
| `[DIST] 1523 mm (smallest 1519, largest 1527, 8 readings)` | Every 250 ms: the average distance and the spread of the readings in that time. Wave a hand in front of the sensor and the number drops |
| `[DIST] nothing in range` | The target is too far, too dark or not facing the sensor |
| `[BATTERY] 11.62 V, 58 % (GPIO0 sees 1772 mV)` | Every 2 s: the pack voltage, the percent (the voltage of one cell on the curve in [include/battery.h](include/battery.h)) and the millivolts at the pin. Compare the voltage with a multimeter; if it differs, change `BATTERY_DIVIDER_RATIO` in the test |
| `[BATTERY] no reading` | Under 5 V: USB only, or the divider is not connected to GPIO0 |
| `[I2C] devices found: 0x29` | The sensor is on the bus. `none` means a wrong or loose SDA, SCL, 3.3 V or GND wire |

If the sensor does not answer, the test scans the I2C bus once, retries every 2 s and keeps logging the battery.

#### Battery monitoring

Every device runs from a **3-cell lithium-ion pack (12.6 V full)** and measures it through the same divider into one ADC pin:

```
  Battery +  ----[ R1 100k ]----+----[ R2 18k ]---- GND        100 nF across R2
                                |
                           ADC pin  (display: GPIO 1, checkpoint: GPIO 0)
```

- **Do not use 100k + 100k.** With a 12.6 V pack that puts 6.3 V on the pin, which can damage the board. With 100k + 18k the pin sees 1.92 V.
- The firmware multiplies the pin voltage back using `BATTERY_DIVIDER_RATIO` = (R1 + R2) / R2 = 6.5556. Change it if you use different resistors, or to match a multimeter reading.
- The percent is that of the average cell: pack voltage / 3 on a typical discharge curve in [include/battery.h](include/battery.h), so treat it as approximate. "Low" (15 %) is about 11.15 V for the pack. For other chemistries or cell counts, change `BATTERY_CELLS`, the table and the divider.
- **The boards cannot run from 12.6 V.** Power each one from its pack through a step-down (buck) converter set to 5 V, into the 5V / VIN pin, and charge the pack with a 3-cell charger.
- Use an **ADC1** pin (GPIO 0 to 4 on the ESP32-C3). GPIO5, the only ADC2 pin, does not work with this Arduino core.
- The divider draws about 0.1 mA all the time, so disconnect the pack when the detbmx-display is put away.
- A battery screen shows `--` when there is nothing to measure: the pin reads less than a 5 V pack would give (USB power only, or no divider). A loose pin can read more, and then shows a small number.

#### Display segment mapping (measured, for reference)

The driver board's bits are not in the usual a to g order. A bit test on the real detbmx-display showed hardware bits 0 to 7 light segments **C, D, E, G, F, DP, A, B**. The code translates the standard font to this order (`HW_BIT` table).

Digit 3 is mounted **upside down** on detbmx-display, which puts its dot at the top-left. Together with digit 2's lower dot it forms the colon. The code rotates the segment pattern 180° for that digit (`ROTATED_DIGITS_MASK`).

---

### Console and logs

On the website, under the three parts of the timer set's *Load programs*, is one console for detbmx-display and one for each detbmx-checkpoint (Web Serial: Chrome or Edge on a computer). Connect a board by USB to read its log with the time of each line and a short explanation of the important ones, send it commands, and save one log or all three as a text file. Connecting may restart the board; the page lets go of the ports before an install. A serial monitor at 115200 shows the same lines.

| Board | Command | Effect |
|---|---|---|
| detbmx-display | `r` / `m` | reset the detbmx-display / next mode |
| detbmx-checkpoint | `?` | show its address, timer, settings, ready state, battery |
| detbmx-checkpoint | `set 30 180 auto` | board range in cm and the trigger (`auto`, or a percent such as `70`); stored and used at once (ready again after 5 s) |
| detbmx-checkpoint | `c` | start over: ready again after 5 s of standing still |
| detbmx-checkpoint | `p 7C:DF:A1:00:42:18` / `p` | register that detbmx-display / forget it (settings are kept; restarts) |

| Line in the log | Meaning |
|---|---|
| `status battery=3900 mV (63%) idle=1752 mm failed=2/30  READY normal=1750 mm` | every second: battery, distance seen now, readings the sensor marked as failed since the last line, ready state (or `not ready: still 3 of 5 s`, `not ready: board outside 30-180 cm`, `not ready: no board seen`) |
| `READY: normal distance 1750 mm, triggers below 1650 mm (automatic: ...)` | the board is in place: ready to race (a fixed share prints the line without the bracket) |
| `NOT READY: the board moved, from 1750 to 1000 mm` | no longer ready (also `NOT READY: no board seen`) |
| `TRIGGER seq=3 distance=640 baseline=1750 limit=1225` | a crossing: something at 640 mm, closer than the limit of 1225 mm |
| `path clear again` | armed for the next crossing |
| `button: pressed` / `button: released after 180 ms` | detbmx-display: what its button does. Nothing when you press it = the pin never reaches 3V3 |
| `button: already pressed at start. ...` | detbmx-display: check the button's two wires (see Wiring); it is ignored until it lets go |
| `detbmx-checkpoint 1 AA:..: heard 400 ms ago, ready, idle 1752 mm (wanted 300-1800), sensor ok, battery 63% (3900 mV)` | detbmx-display, every 5 s |
| `START by ...` / `FINISH by ...` | detbmx-display; `heard N ms after the crossing` is the delay that was taken out of the time. A start that ends with `the finished time is cleared` began a new race right after a finished one |
| `crossing ignored: 1200 ms after the finish, ...` | detbmx-display: a crossing within `RESTART_LOCKOUT_MS` of the finish, the same rider still passing. It did not start a race |
| `detbmx-display auto sleep: after 15 min ...` / `... : off` | detbmx-display, at start: how long it waits (`off` = the program was installed without a choice). A detbmx-checkpoint says `detbmx-checkpoint auto sleep: ...` |
| `detbmx-display auto sleep: nothing happened for 15 min. Switching off ...` | the last line before the board goes to sleep. Its port disappears from the computer. Switch it off and on to wake it |

### Registering the detbmx-display

The detbmx-checkpoint must know the radio address (MAC) of the detbmx-display, and that address is only known once the detbmx-display has been flashed. So the order is fixed: **detbmx-display first, then the two detbmx-checkpoint.**

1. Flash the detbmx-display. Every 2 s it prints `detbmx-display=7C:DF:A1:00:42:18` on its serial port (115200).
2. The installer page reads that line over Web Serial (or you type the address from the label/serial monitor). 
3. The page adds a 4 KB *address image* to the detbmx-checkpoint install, so each detbmx-checkpoint is flashed with the program **and** the detbmx-display's address in one go. Both detbmx-checkpoint get the same address; do not label them.

How it is stored: the detbmx-checkpoint has its own partition table ([partitions_checkpoint.csv](partitions_checkpoint.csv)) with a 4 KB custom data partition `peer` at `0x310000`. The record is defined in [include/protocol.h](include/protocol.h) (`PeerConfig`: magic `DBMX`, version 2, 6 address bytes, trigger percent, board range in mm, a check byte; a version 1 record with the address alone is still read, with the default settings). The page builds the same record in [docs/assets/peer.js](docs/assets/peer.js); `node tools/peer-test.js` compiles the real header and checks that both agree.

Other ways to register, in the order the detbmx-checkpoint looks for them:

| Way | How |
|---|---|
| The page (normal) | step 3 of the installer |
| Serial command | open the detbmx-checkpoint's console or serial monitor and type `p 7C:DF:A1:00:42:18`; it stores the address and restarts. Just `p` clears it |
| Compiled in | `build_flags = -DTIMER_MAC=\"7C:DF:A1:00:42:18\"` in [platformio.ini](platformio.ini) (used only if the partition holds no address) |
| Nothing | the detbmx-checkpoint broadcasts, so any detbmx-display hears it |

If a registered detbmx-checkpoint prints `detbmx-display does not answer`, the detbmx-display is off, out of range, or the address is wrong (re-register it).

The same page also writes the **auto sleep** time into every board, detbmx-display too, in a second partition `idle` at `0x311000`: see [Auto sleep](#auto-sleep). detbmx-display and detbmx-light have their own partition table for it ([partitions_idle.csv](partitions_idle.csv)).

---

### Build and flash

**Easiest:** open the website, go to *Timer set*, then *Load program*, plug the **detbmx-display** in and press its Install button (Chrome or Edge, no software needed). The page reads the detbmx-display's address, then offers the detbmx-checkpoint install, which you run once for each of the two detbmx-checkpoint. It writes the ready-made images from [`docs/firmware/`](docs/firmware/).

**Developers:** after changing any firmware, run `tools/build-firmware.sh`. It builds both environments and refreshes `docs/firmware/` (one merged image and one manifest per board), which you then commit. Otherwise the installer on the page keeps flashing the old program. The protocol and the detbmx-checkpoint partition table changed with the registration feature, and all partition tables changed with auto sleep, so **flash all three devices** after updating.

To build and flash by hand, install [PlatformIO](https://platformio.org/):

```bash
# detbmx-display (ESP32-C3)
pio run -e detbmx-display -t upload --upload-port <port>

# detbmx-checkpoint: flash the same firmware to both devices, then register the timer
pio run -e detbmx-checkpoint -t upload --upload-port <port>
#   then in the serial monitor:  p <timer address>     (see "Registering the timer")

# Serial monitor
pio device monitor -b 115200 --port <port>
```

The port on macOS looks like `/dev/cu.usbmodemXXXX`. Do not use `/dev/cu.Bluetooth-Incoming-Port`.

**No USB-serial adapter is needed:** every board here is an ESP32-C3 with native USB. If a board is not found, hold BOOT, press and release RESET, release BOOT, and try again.

---

### Configuration

| Setting | File | Default | Meaning |
|---|---|---|---|
| `IDLE_SLEEP_MIN_DEFAULT` | detbmx-display, detbmx-checkpoint | 0 | Minutes of nothing before the board sleeps, for a program installed without the website. 0 = never. The website's choice (15, 30 or 60) wins over it: see [Auto sleep](#auto-sleep) |
| `COUNTDOWN_SECONDS` | detbmx-display | 300 | Start value of countdown mode (max 5999) |
| `MIN_RACE_MS` | detbmx-display | 200 | Ignore a finish trigger this soon after the start |
| `RESTART_LOCKOUT_MS` | detbmx-display | 3000 | After a finish, crossings this soon are the same rider and do not start a new race. Later ones do, with no reset. Too short: a slow rider's rear wheel restarts the detbmx-display. Too long: a quick next rider is missed |
| `LONG_PRESS_MS` | detbmx-display | 1500 | Hold time for mode change |
| `BUTTON_PIN` | detbmx-display | 0 | Button input: HIGH while pressed |
| `SEG_ACTIVE_HIGH`, `MSB_FIRST` | detbmx-display | true, true | Shift register polarity and bit order |
| `REVERSE_DIGITS` | detbmx-display | true | Digit order (digit 1 = leftmost) |
| `ROTATED_DIGITS_MASK` | detbmx-display | `0x04` | Which digits are mounted upside down |
| `TRIGGER_PCT_DEFAULT` | [protocol.h](include/protocol.h) | 0 (automatic) | Trigger of a detbmx-checkpoint that was given none (0 = automatic, else a percent of 10 to 95) |
| `AUTO_SPREAD_X`, `SPREAD_WANDER_X` | [triggerlimit.h](include/triggerlimit.h) | 2, 2 | Automatic trigger: the margin is this many times the spread of the board's readings; the wander of the one-second middle reading counts this many times in that spread |
| `AUTO_MARGIN_MIN_MM`, `AUTO_MARGIN_MAX_PCT` | [triggerlimit.h](include/triggerlimit.h) | 100, 50 | Automatic trigger: the margin is at least 10 cm and at most this percent of the normal distance |
| `BOARD_MIN_MM_DEFAULT`, `BOARD_MAX_MM_DEFAULT` | [protocol.h](include/protocol.h) | 300, 1800 | Board range of a detbmx-checkpoint that was given none |
| `SLICE_MS` | detbmx-checkpoint | 1000 | The readings of this long give one value (their median) |
| `READY_SLICES` | detbmx-checkpoint | 5 | Ready after this many of those values agree (5 s) |
| `STILL_MM` | detbmx-checkpoint | 50 | How closely they must agree |
| `RANGE_SLACK_MM` | detbmx-checkpoint | 50 | The board may stand this far outside its range |
| `MOVED_MM`, `MOVED_SLICES` | detbmx-checkpoint | 100, 2 | While ready: this far from normal for this many seconds = moved |
| `CONFIRM_SAMPLES` | detbmx-checkpoint | 3 | Consecutive readings needed |
| `LONG_RANGE_MODE` | detbmx-checkpoint | true | VL53L0X long-range profile (about 2 m, noisier, sensitive to light) |
| `TIMING_BUDGET_US` | detbmx-checkpoint | 33000 | Sensor measurement time (lower is faster but shorter range and noisier) |
| `SENSOR_FAULT_MS` | detbmx-checkpoint | 1500 | No valid reading for this long = sensor unavailable |
| `SENSOR_RETRY_MS` | detbmx-checkpoint | 2000 | How often a missing sensor is tried again |
| `REARM_MS` | detbmx-checkpoint | 500 | Minimum time between triggers |
| `LINK_TIMEOUT_MS` | detbmx-display | 3500 | detbmx-checkpoint is "disconnected" after this long without a packet |
| `READY_INDICATOR` | detbmx-display | true | `false` switches the blinking "not ready" halves off |
| `READY_BLINK_MS` | detbmx-display | 500 | Time the digits stay on, and then off, while not ready |
| `LOW_BATTERY_PCT` | detbmx-display | 15 | A battery page blinks below this |
| `LOW_BATTERY_CLEAR_PCT` | detbmx-display | 18 | A warning dot (if switched on) stops at or above this |
| `LOW_BATTERY_DOTS` | detbmx-display | false | `true` also blinks a warning dot on every screen |
| `NO_BATTERY_MV` | detbmx-display | 5000 | Below this a battery shows `--` |
| `DOT_BLINK_MS` | detbmx-display | 400 | Time the dot stays on, and then off |
| `BATTERY_ADC_PIN` | detbmx-display | 1 | ADC pin for the divider |
| `BATTERY_ADC_PIN` | detbmx-checkpoint | 0 | ADC pin for the divider (ADC1 only) |
| `BATTERY_DIVIDER_RATIO` | both | 6.5556 | (R1 + R2) / R2 = (100 kΩ + 18 kΩ) / 18 kΩ, for the 3S pack |
| `STATUS_INTERVAL_MS` | [protocol.h](include/protocol.h) | 1000 | How often a detbmx-checkpoint sends its heartbeat |
| `ESPNOW_CHANNEL` | [protocol.h](include/protocol.h) | 1 | Must be the same on all devices |

---

### Testing without detbmx-checkpoint

Open detbmx-display's serial monitor (115200) and type:

| Key | Action |
|---|---|
| `a` | Simulate a trigger from detbmx-checkpoint A (preceded by a ready heartbeat) |
| `b` | Simulate a trigger from detbmx-checkpoint B (preceded by a ready heartbeat) |
| `A` | Simulate one heartbeat of a ready detbmx-checkpoint A (idle 1.75 m, board in place) |
| `B` | Simulate one heartbeat of a ready detbmx-checkpoint B |
| `r` | Reset |
| `m` | Next mode |

The website simulator and the logic behind it are checked from the command line:

```bash
node tools/sim-test.js     # the in-browser port of detbmx-display firmware
node tools/peer-test.js    # the address image, the partition table and the install manifest against the real protocol.h
```

Typing `a` then `b` should start and stop the stopwatch. Typing `a` twice should only start it. After a finish, typing `a` or `b` within 3 s is ignored, and later it starts a new race without `r`. Simulated detbmx-checkpoint send one heartbeat per key press, so they show as offline (and their half blinks) 3.5 s after the last key.

The detbmx-checkpoint prints `TRIGGER seq=... distance=... baseline=... limit=...` on its serial port each time it fires, and detbmx-display prints `START` / `FINISH` with the last two bytes of the detbmx-checkpoint's MAC.

---

### Troubleshooting

| Symptom | Likely cause |
|---|---|
| A board is dark and silent, and its USB port is gone | It went to sleep (auto sleep): nothing happened for the time chosen when it was installed. Switch it off and on. The last line of its log said `auto sleep: nothing happened for ... min` |
| A board never goes to sleep | It is on USB power (it measures no battery), has no divider, or was installed without the website, so no time was chosen. Or something keeps happening: a detbmx-checkpoint that flips between ready and not ready keeps itself and detbmx-display awake |
| detbmx-display is dark | detbmx-display board not powered, grounds not shared, or DATA/CLK/LATCH on the wrong pins |
| Digits scrambled or segments wrong | Check `HW_BIT`, `MSB_FIRST` and `SEG_ACTIVE_HIGH` |
| Digits appear right-to-left | Toggle `REVERSE_DIGITS` |
| The detbmx-display started again right after a finish, or did not start again | A crossing within `RESTART_LOCKOUT_MS` (3 s) of the finish is ignored (`crossing ignored`), a later one starts a new race. A slow rider whose rear wheel breaks the beam after more than 3 s restarts the detbmx-display: raise `RESTART_LOCKOUT_MS`. A next rider who comes within 3 s is missed: lower it. A race that is still running never restarts by itself: press the button |
| The button does not reset | Connect detbmx-display in the website's console and press it. No `button:` line: check the button between **3V3** and GPIO 0, the 10 kΩ from GPIO 0 to GND, and the contact. `already pressed at start`: the button is connected all the time, for example by two legs that are always joined. `released after` and `reset -> ready`, then `START by ...`: the button works, and something passed a detbmx-checkpoint right after |
| detbmx-checkpoint prints "VL53L0X not found - check wiring (retrying)", display shows `E` | I2C wiring, wrong SDA/SCL pins, or no 3.3 V on the sensor. The detbmx-checkpoint keeps retrying, no restart needed |
| detbmx-display blinks and the link screen shows `r` | No board in place. Hold it still for 5 s; read the end of the detbmx-checkpoint's `status` lines. Too far or nothing seen: re-aim, move the board closer, or change the range. Under bright light the long-range profile may not reach 1.8 m |
| Whole display blinks | No detbmx-checkpoint has been heard yet (power them) or neither is ready; see the link screen |
| detbmx-checkpoint triggers constantly | Something keeps coming closer than the limit (grass, a flag, people): clear the beam. With a fixed share, lower it, or choose automatic |
| detbmx-checkpoint never triggers | It is not ready (see `status`), or the runner does not come closer than the limit (see `READY: ... triggers below` in its log): move the detbmx-checkpoint closer to the track. With a fixed share, raise it, or choose automatic |
| The detbmx-display starts although nobody passed | Install the current detbmx-checkpoint program (older ones counted failed readings as a rider). Then check that nobody moved a board and that neither the detbmx-checkpoint nor its board shakes |
| Link screen shows `1-2-` | The detbmx-checkpoint are off, out of radio range, on a different channel, or run a program from before the radio power fix (install detbmx-display and both detbmx-checkpoint again). Check each detbmx-checkpoint's serial output for `status battery=...` lines |
| A battery screen shows `--`, 0 or a wrong number | Divider not connected, wrong ADC pin, or wrong `BATTERY_DIVIDER_RATIO`. The detbmx-checkpoint prints the voltage as `status battery=<mV>`; compare it with a multimeter |
| detbmx-display does not react to detbmx-checkpoint | Different Wi-Fi channel, a Wi-Fi mode other than station set on one device, or the detbmx-checkpoint is registered to a different detbmx-display (type `p` on the detbmx-checkpoint, then register again) |
| detbmx-checkpoint prints `detbmx-display does not answer` | The detbmx-display is off or out of range, or the address stored in the detbmx-checkpoint is not this detbmx-display's. Read `detbmx-display=...` on the detbmx-display and register that address |
| First crossing starts, nothing stops it | Both triggers came from the same detbmx-checkpoint; the other one is not reaching the detbmx-display |

### Known limits

- **Auto sleep wakes only with the power switch** and has not been measured or tried on hardware: the programs were run on a computer (`./tools/run-timer-host-tests.sh`) but not compiled for the chip here. Each board counts its own quiet time, so a rider who passes one detbmx-checkpoint only leaves the other asleep first. See [Auto sleep](#auto-sleep).
- **Radio range:** the boards send at 8.5 dBm instead of full power ([include/radio.h](include/radio.h)), because at full power nothing they send can be received. On a desk the signal arrived weak (about -66 dBm), so the timer set uses long range mode (`LONG_RANGE_RADIO`). The gain has not been measured: walk each detbmx-checkpoint out to its place and watch the link screen before a race. If the range is too short, try boards with a better antenna.
- **Timing accuracy:** radio delay does not count, because a crossing is timed by the detbmx-checkpoint's clock (checked in `./tools/run-timer-host-tests.sh`, not yet measured on the track). What is left is the sensor: it takes a reading about every 33 ms, so each end can be up to that much late. This is fine for human-scale timing, not for competition-grade results.
- **Same latency for both detbmx-checkpoint:** the shortest radio travel time is the same at both ends and cancels out in the elapsed time.
- **No encryption or authentication:** any ESP-NOW device on channel 1 with the right packet format can trigger the detbmx-display.
- **Fast or narrow objects:** an object passing through the beam faster than the sensor's sample time may be missed.
- **1.8 m is near the edge of the VL53L0X:** the long-range profile reaches it only with a good target and little sunlight, and it is noisier there (hence the 3-sample confirmation and the one-second middle values). Indoors in daylight, with a target only 74 cm away, one reading in six failed; those are ignored, but a rider whose every reading failed would be missed. If it is not reliable outdoors, a VL53L1X sensor is the usual upgrade.
- **A board moved closer looks like a rider** for the first 2 seconds, until the detbmx-checkpoint sees that it stays there. Press the button after adjusting boards.
- **Do not stand in a beam:** anything that stays there for 2 seconds counts as a moved board. That detbmx-checkpoint is then not ready until it has seen its board for 5 seconds again.
