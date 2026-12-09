/* All the words on the page, in two languages: key: [English, Bahasa Indonesia].
   Elements use data-t="key" (text, may contain simple tags) and data-t-aria="key" (screen-reader label). */
(function () {
  'use strict';

  var T = {
    // ---- header, steps, buttons ----
    subtitle: ["A wireless race timer. Go through one checkpoint to start the clock, and the other to stop it.",
               "Pencatat waktu balap nirkabel. Lewati satu pos untuk memulai waktu, dan pos lainnya untuk menghentikannya."],
    homeLink: ["Home page", "Halaman awal"],
    langLabel: ["Language", "Bahasa"],
    m1: ["Build", "Rakit"], m2: ["Load program", "Isi program"], m3: ["Set up", "Pasang"], m4: ["Race", "Balapan"],
    next: ["Next", "Lanjut"], back: ["Back", "Kembali"],
    helper: ["For the technical helper", "Untuk pendamping teknis"],

    // ---- home ----
    homeTitle: ["Try the timer before you build it", "Coba pencatat waktunya sebelum merakit"],
    homeIntro: ["This is the real timer program, running in your browser. Press the buttons and watch the display.",
                "Ini program pencatat waktu yang asli, berjalan di browsermu. Tekan tombolnya dan lihat layarnya."],
    stageAlt: ["A big red four-digit display, like the real one.", "Layar empat angka merah yang besar, seperti aslinya."],
    simA: ["Go through checkpoint A", "Lewati pos A"],
    simB: ["Go through checkpoint B", "Lewati pos B"],
    simRace: ["Run a race for me", "Jalankan balapan"],
    simReset: ["Tap the button (reset)", "Tekan tombol (reset)"],
    simMode: ["Hold the button (next mode)", "Tahan tombol (ganti mode)"],
    simHint: ["The real timer has one button: tap it to reset, hold it for 1½ seconds to change mode.",
              "Pencatat waktu asli punya satu tombol: tekan sebentar untuk reset, tahan 1,5 detik untuk ganti mode."],

    sayBoot: ["Starting up. Every light turns on for a moment, to test them.", "Mulai menyala. Semua lampu menyala sebentar untuk dites."],
    sayMode: ["Mode {n}: {name}.", "Mode {n}: {name}."],
    modeName0: ["stopwatch", "stopwatch"], modeName1: ["countdown", "hitung mundur"], modeName2: ["test", "tes"],
    sayTest: ["Test mode. Every digit counts from 0 to 9, so you can check that all the lights work.",
              "Mode tes. Tiap angka menghitung dari 0 sampai 9, supaya kamu bisa memeriksa semua lampunya."],
    sayRun: ["The timer is running. Go through the other checkpoint to stop it.", "Waktu berjalan. Lewati pos yang satunya lagi untuk menghentikannya."],
    sayDone: ["Finished! Your time stays on the display. Tap the button to reset.", "Selesai! Waktumu tetap tampil di layar. Tekan tombol untuk reset."],
    sayUp: ["Time is up! Tap the button to reset.", "Waktu habis! Tekan tombol untuk reset."],
    sayReady: ["Everything is ready. Go through a checkpoint to start the timer.", "Semua siap. Lewati salah satu pos untuk memulai waktu."],
    sayNot: ["Checkpoint {n} ({name}) {why}. Digits {d} are blinking.", "Pos {n} ({name}) {why}. Angka {d} berkedip."],
    sayNotUnknown: ["Checkpoint {n} {why}. Digits {d} are blinking.", "Pos {n} {why}. Angka {d} berkedip."],
    whyOffline: ["is not connected", "tidak terhubung"],
    whyFault: ["cannot find its sensor", "tidak menemukan sensornya"],
    whyRange: ["is not looking at something 1.5 to 2 metres away", "tidak menghadap ke benda sejauh 1,5 sampai 2 meter"],
    sayNobody: ["No checkpoint has been heard yet. The whole display blinks.", "Belum ada pos yang terdengar. Seluruh layar berkedip."],
    pgLink: ["Showing now: are the checkpoints ready? (the letter after 1 and 2)", "Sedang tampil: apakah pos siap? (huruf setelah 1 dan 2)"],
    pgBat0: ["Showing now: battery of the display unit, {p} %", "Sedang tampil: baterai unit layar, {p} %"],
    pgBat1: ["Showing now: battery of checkpoint 1, {p} %", "Sedang tampil: baterai pos 1, {p} %"],
    pgBat2: ["Showing now: battery of checkpoint 2, {p} %", "Sedang tampil: baterai pos 2, {p} %"],
    pgReady: ["Showing now: the start time", "Sedang tampil: waktu awal"],

    probTitle: ["Make something go wrong", "Buat sesuatu jadi bermasalah"],
    probHint: ["Try these, and watch which digits blink.", "Coba ini, dan lihat angka mana yang berkedip."],
    cpA: ["Checkpoint A", "Pos A"], cpB: ["Checkpoint B", "Pos B"],
    power: ["Switched on", "Menyala"],
    plug: ["Sensor plugged in", "Sensor terpasang"],
    dist: ["Distance to its board", "Jarak ke papannya"],
    zone: ["The green mark is the right distance: 1.5 to 2 m.", "Tanda hijau adalah jarak yang benar: 1,5 sampai 2 m."],
    batt: ["Battery", "Baterai"],
    ownBatt: ["Battery of the display unit", "Baterai unit layar"],
    displayUnit: ["Display unit", "Unit layar"],
    world: ["Time", "Waktu"],
    speed: ["Speed", "Kecepatan"],
    stReady: ["ready", "siap"], stRange: ["wrong distance", "jarak salah"], stFault: ["no sensor", "tanpa sensor"], stOff: ["not connected", "tidak terhubung"],
    needOn: ["(Switch both checkpoints on first.)", "(Nyalakan kedua pos dulu.)"],
    noSensor: ["Checkpoint {name} has no sensor, so it cannot see anyone.", "Pos {name} tanpa sensor, jadi tidak bisa melihat siapa pun."],
    isOff: ["Checkpoint {name} is switched off.", "Pos {name} sedang mati."],

    howTitle: ["What do I do?", "Apa yang harus dilakukan?"],
    how1: ["Get the parts and connect the wires.", "Siapkan bahan dan sambungkan kabelnya."],
    how2: ["Plug each board into a computer and load the program from this page.", "Colokkan tiap papan ke komputer dan isi programnya dari halaman ini."],
    how3: ["Put the two checkpoints beside the track and check the display.", "Letakkan dua pos di samping lintasan dan periksa layarnya."],
    how4: ["Ride or run through. The display shows your time.", "Lewati lintasan. Layar menunjukkan waktumu."],
    start: ["Start!", "Mulai!"],

    // ---- 1. build ----
    buildTitle: ["Build the three devices", "Rakit ketiga alat"],
    buildIntro: ["You make one display unit and two checkpoints. The two checkpoints are exactly the same.",
                 "Kamu membuat satu unit layar dan dua pos. Kedua pos itu persis sama."],
    careTitle: ["Do this with someone who has built electronics before", "Kerjakan bersama orang yang pernah merakit elektronik"],
    care1: ["Rechargeable lithium batteries can get very hot or catch fire if the + and − wires touch.", "Baterai lithium isi ulang bisa sangat panas atau terbakar kalau kabel + dan − bersentuhan."],
    care2: ["Never use a battery that is dented, leaking or swollen.", "Jangan pakai baterai yang penyok, bocor, atau kembung."],
    care3: ["Switch everything off while you connect wires. Connect the battery last.", "Matikan semuanya saat menyambung kabel. Sambungkan baterai paling akhir."],
    care4: ["Soldering and charging only with an adult.", "Menyolder dan mengisi baterai hanya bersama orang dewasa."],
    partsTitle: ["Get your parts", "Siapkan bahan"],
    gDisplay: ["For the display unit (1 of them)", "Untuk unit layar (1 buah)"],
    gCp: ["For each checkpoint (2 of them)", "Untuk tiap pos (2 buah)"],
    gAll: ["For each of the three devices", "Untuk masing-masing dari ketiga alat"],
    gTools: ["Also", "Juga perlu"],
    partC3: ["ESP32-C3 board (Lolin C3 Mini). The brain of the display.", "Papan ESP32-C3 (Lolin C3 Mini). Otak layar."],
    partLed: ["Big 4-digit 7-segment display with its driver board (74HC595)", "Layar 7-segmen 4 angka yang besar beserta papan drivernya (74HC595)"],
    partPower: ["A power supply for the big display. Check the voltage printed on its board.", "Sumber daya untuk layar besar. Cek tegangan yang tertulis di papannya."],
    partBtn: ["1 push button", "1 tombol tekan"],
    partEsp: ["ESP32 board (ESP32 DevKit). The brain of a checkpoint.", "Papan ESP32 (ESP32 DevKit). Otak sebuah pos."],
    partTof: ["VL53L0X distance sensor", "Sensor jarak VL53L0X"],
    partTarget: ["A flat, light-coloured board for the sensor to look at", "Papan datar berwarna terang untuk dilihat sensor"],
    partBat: ["1 lithium battery (one cell) and a way to charge it", "1 baterai lithium (satu sel) dan cara mengisinya"],
    partRes: ["2 resistors of 100 kΩ (they let the display read the battery)", "2 resistor 100 kΩ (agar layar bisa membaca baterai)"],
    partWires: ["Jumper wires", "Kabel jumper"],
    partUsb: ["USB data cable (not a charge-only cable)", "Kabel USB data (bukan kabel khusus pengisi daya)"],
    partPc: ["A computer with Chrome or Edge", "Komputer dengan Chrome atau Edge"],
    wiringTitle: ["Connect the wires", "Sambungkan kabel"],
    wiringHint: ["Tick each wire when it is done. Pin names are printed on the boards. Match the names.",
                 "Centang tiap kabel kalau sudah. Nama kaki tertulis di papan. Cocokkan namanya."],
    wiresLeft: ["{n} of {total} wires done", "{n} dari {total} kabel selesai"],
    devDisplay: ["Display unit", "Unit layar"], devCp: ["Checkpoint (do it twice)", "Pos (kerjakan dua kali)"],
    wDisp: ["The big display", "Layar besar"],
    wDispNote: ["Names on display boards differ. Match by meaning: DATA (may say SDI), CLK (may say SCK), LATCH (may say LAT).",
                "Nama di papan layar berbeda-beda. Cocokkan lewat artinya: DATA (mungkin tertulis SDI), CLK (SCK), LATCH (LAT)."],
    wDispPower: ["The big display needs its own power. Connect its power input to its own supply. Wire 4 joins the grounds, which is also needed.",
                 "Layar besar butuh daya sendiri. Sambungkan input dayanya ke sumber dayanya sendiri. Kabel 4 menyatukan ground, ini juga wajib."],
    wBtn: ["The button", "Tombolnya"],
    wBtnNote: ["It does not matter which leg of the button goes where.", "Tidak masalah kaki tombol yang mana disambung ke mana."],
    wBox: ["Big display board", "Papan layar besar"], wBoxBtn: ["Button", "Tombol"], wBoxSensor: ["Distance sensor", "Sensor jarak"],
    leg1: ["leg 1", "kaki 1"], leg2: ["leg 2", "kaki 2"],
    wSensor: ["The distance sensor", "Sensor jarak"],
    wSensorNote: ["Some sensor boards say VCC instead of VIN. Use the 3.3 V pin of the ESP32, never 5 V.",
                  "Sebagian papan sensor menulis VCC, bukan VIN. Pakai kaki 3,3 V di ESP32, jangan pernah 5 V."],
    wMeter: ["The battery meter", "Pengukur baterai"],
    wMeterNote: ["Do this on all three devices. Two equal resistors split the battery voltage in half, so the board can measure it safely. Skip it and the battery level will be wrong, but the timer still works.",
                 "Lakukan di ketiga alat. Dua resistor yang sama membagi dua tegangan baterai, supaya papan bisa mengukurnya dengan aman. Kalau dilewati, tingkat baterai salah, tapi pencatat waktu tetap jalan."],
    pinWord: ["pin", "kaki"],
    mRes1: ["resistor 1", "resistor 1"], mRes2: ["resistor 2", "resistor 2"],
    mBat: ["Battery +", "Baterai +"], mGnd: ["GND (battery −)", "GND (baterai −)"], mMid: ["middle point", "titik tengah"],
    mw1: ["Battery + to one end of resistor 1", "Baterai + ke satu ujung resistor 1"],
    mw2: ["Other end of resistor 1 to one end of resistor 2 (this is the middle point)", "Ujung lain resistor 1 ke satu ujung resistor 2 (ini titik tengah)"],
    mw3: ["Other end of resistor 2 to GND. The battery − also goes to GND.", "Ujung lain resistor 2 ke GND. Baterai − juga ke GND."],
    mw4: ["The middle point to pin {pin} of the board", "Titik tengah ke kaki {pin} di papan"],
    powerNote: ["For a first test, power each board from USB. For the real thing, each device runs from one lithium battery. Ask your helper for a battery charger / boost board that suits your boards.",
                "Untuk uji coba pertama, beri daya tiap papan dari USB. Untuk dipakai sungguhan, tiap alat berjalan dari satu baterai lithium. Tanya pendampingmu soal papan pengisi / penaik tegangan yang cocok."],
    wiringTech: ["Pins in detail: the display unit uses GPIO 4 (DATA), 5 (CLK), 6 (LATCH), 3 (button) and 0 (battery). A checkpoint uses GPIO 21 (SDA), 22 (SCL) and 34 (battery). The battery meter assumes a single lithium cell (4.2 V full). More detail, settings and the code are in the README on GitHub.",
                 "Kaki secara rinci: unit layar memakai GPIO 4 (DATA), 5 (CLK), 6 (LATCH), 3 (tombol) dan 0 (baterai). Sebuah pos memakai GPIO 21 (SDA), 22 (SCL) dan 34 (baterai). Pengukur baterai mengandaikan satu sel lithium (4,2 V penuh). Rincian lain, pengaturan, dan kodenya ada di README di GitHub."],

    // ---- 2. install ----
    installTitle: ["Put the program on each board", "Isi program ke tiap papan"],
    installIntro: ["You do this from this page. Nothing to download. Use Chrome or Edge on a computer.", "Kamu melakukannya dari halaman ini. Tidak perlu mengunduh apa pun. Pakai Chrome atau Edge di komputer."],
    ins1: ["Plug one board into the computer with the USB data cable.", "Colokkan satu papan ke komputer dengan kabel USB data."],
    ins2: ["Press the green button for that board, below.", "Tekan tombol hijau untuk papan itu, di bawah."],
    ins3: ["Pick the board in the list and press Connect.", "Pilih papannya di daftar dan tekan Connect."],
    ins4: ["Press Install and wait about a minute. Do not unplug it.", "Tekan Install dan tunggu sekitar satu menit. Jangan dicabut."],
    ins5: ["Then do the next board.", "Lalu kerjakan papan berikutnya."],
    boardDisplay: ["Display unit", "Unit layar"], boardCp: ["Checkpoint", "Pos"],
    once: ["do this once", "kerjakan sekali"], twice: ["do this twice", "kerjakan dua kali"],
    boardDisplayInfo: ["The ESP32-C3 board that drives the big display.", "Papan ESP32-C3 yang menjalankan layar besar."],
    boardCpInfo: ["The ESP32 board with the distance sensor. Both checkpoints get the same program.", "Papan ESP32 dengan sensor jarak. Kedua pos mendapat program yang sama."],
    installDisplay: ["Install display program", "Pasang program layar"],
    installCp: ["Install checkpoint program", "Pasang program pos"],
    unsupported: ["This browser cannot install programs. Open this page in Chrome or Edge on a computer.", "Browser ini tidak bisa memasang program. Buka halaman ini di Chrome atau Edge di komputer."],
    needHttps: ["Open this page from its https address, not from a file.", "Buka halaman ini lewat alamat https-nya, bukan dari file."],
    sameDay: ["Install all three boards from this page, one after the other. A board with an older program cannot talk to a newer one.",
              "Pasang ketiga papan dari halaman ini, satu per satu. Papan dengan program lama tidak bisa berbicara dengan program baru."],
    noPort: ["Nothing in the list? Try another USB cable: it must carry data. Some boards need a driver (CP210x or CH340). If it still fails, hold the board's BOOT button while you plug in the cable.",
             "Tidak ada di daftar? Coba kabel USB lain: harus kabel data. Sebagian papan butuh driver (CP210x atau CH340). Kalau masih gagal, tahan tombol BOOT di papan saat mencolok kabel."],
    workedTitle: ["How do I know it worked?", "Bagaimana tahu berhasil?"],
    worked1: ["Display unit: every light turns on for 1½ seconds, then the numbers start to blink. That means it is waiting for the checkpoints.",
              "Unit layar: semua lampu menyala 1,5 detik, lalu angka-angka mulai berkedip. Artinya ia menunggu pos."],
    worked2: ["Checkpoint: it has no screen. The display will tell you about it in the next step.", "Pos: tidak punya layar. Layar akan memberi tahu tentang pos di langkah berikutnya."],
    installTech: ["You can also build the programs yourself with PlatformIO: pio run -e display -t upload and pio run -e checkpoint -t upload. See the README on GitHub. The installer here uses the files in the firmware folder of this site. A bare ESP32 module with no USB port needs a USB-serial adapter (CP2102 or CH340): adapter TXD to RX0 (GPIO 3), RXD to TX0 (GPIO 1), GND to GND, and GPIO 0 to GND while installing.",
                  "Kamu juga bisa membangun programnya sendiri dengan PlatformIO: pio run -e display -t upload dan pio run -e checkpoint -t upload. Lihat README di GitHub. Pemasang di sini memakai berkas di folder firmware situs ini. Modul ESP32 polos tanpa port USB butuh adaptor USB-serial (CP2102 atau CH340): TXD adaptor ke RX0 (GPIO 3), RXD ke TX0 (GPIO 1), GND ke GND, dan GPIO 0 ke GND selama pemasangan."],

    // ---- 3. set up ----
    placeTitle: ["Put it beside the track", "Pasang di samping lintasan"],
    figAlt: ["A track seen from above. Each checkpoint stands on one side and looks across the track at a board. The display unit is next to the track.",
             "Lintasan dilihat dari atas. Tiap pos berdiri di satu sisi dan melihat ke seberang lintasan ke sebuah papan. Unit layar ada di samping lintasan."],
    figCp: ["Checkpoint", "Pos"], figBoard: ["Board", "Papan"], figDist: ["1.5 – 2 m", "1,5 – 2 m"],
    figStart: ["1st beam: timer starts", "Sinar 1: waktu mulai"], figStop: ["2nd beam: timer stops", "Sinar 2: waktu berhenti"],
    figDisplay: ["Display unit", "Unit layar"], figRider: ["rider", "pembalap"],
    pl1: ["Put one checkpoint at each end of the course, at the side of the track.", "Letakkan satu pos di tiap ujung lintasan, di samping jalur."],
    pl2: ["Across the track, put a flat, light-coloured board for the sensor to look at. It must be <b>1.5 to 2 metres</b> away. Measure it.",
          "Di seberang lintasan, taruh papan datar berwarna terang untuk dilihat sensor. Jaraknya harus <b>1,5 sampai 2 meter</b>. Ukur dengan meteran."],
    pl3: ["Aim the sensor straight at the board, at the height of the wheel or body that will pass.", "Arahkan sensor lurus ke papan, setinggi roda atau badan yang akan lewat."],
    pl4: ["Keep the track clear, then switch the checkpoint on. For the first second it learns what “normal” looks like.", "Kosongkan lintasan, lalu nyalakan pos. Selama detik pertama ia mempelajari seperti apa keadaan “normal”."],
    pl5: ["Switch the display unit on and put it where everybody can see it.", "Nyalakan unit layar dan taruh di tempat yang bisa dilihat semua orang."],
    pl6: ["Keep strong sunlight off the board and the sensor. In bright sun the sensor sees less far.", "Jauhkan sinar matahari yang kuat dari papan dan sensor. Di bawah matahari terik, sensor melihat lebih dekat."],
    readTitle: ["Read the display", "Baca layarnya"],
    readIntro: ["Before a race, the display tells you if everything is ready. Each half belongs to one checkpoint. A half that blinks is a checkpoint that is not ready.",
                "Sebelum balapan, layar memberi tahu apakah semuanya siap. Tiap separuh layar milik satu pos. Separuh yang berkedip berarti pos itu belum siap."],
    rdy: ["Nothing blinks. Everything is ready. Go!", "Tidak ada yang berkedip. Semuanya siap. Jalan!"],
    rd1: ["Digits 1–2 blink: checkpoint 1 is not ready.", "Angka 1–2 berkedip: pos 1 belum siap."],
    rd2: ["Digits 3–4 blink: checkpoint 2 is not ready.", "Angka 3–4 berkedip: pos 2 belum siap."],
    rdAll: ["Everything blinks: no checkpoint is ready yet. Normal right after switching on.", "Semua berkedip: belum ada pos yang siap. Wajar tepat setelah dinyalakan."],
    whichOne: ["Which checkpoint is “1”? The display numbers them in the order it hears them. Switch one on first, and that one is 1. The numbers have nothing to do with start and finish.",
               "Pos mana yang “1”? Layar memberi nomor sesuai urutan yang didengarnya. Nyalakan satu dulu, itulah nomor 1. Nomor tidak ada hubungannya dengan start dan finish."],
    whyTitle: ["Why is it blinking?", "Kenapa berkedip?"],
    whyIntro: ["The display shows several screens one after another. One of them shows the two checkpoints: <b>1</b> and <b>2</b>, each followed by a letter.",
               "Layar menampilkan beberapa tampilan bergantian. Salah satunya menunjukkan kedua pos: <b>1</b> dan <b>2</b>, masing-masing diikuti sebuah huruf."],
    lOk: ["<b>o</b> = ready.", "<b>o</b> = siap."],
    lOff: ["<b>-</b> = no signal. Is it switched on, and close enough?", "<b>-</b> = tidak ada sinyal. Sudah menyala dan cukup dekat?"],
    lFault: ["<b>E</b> = it cannot find its sensor. Check the 4 sensor wires.", "<b>E</b> = tidak menemukan sensornya. Periksa 4 kabel sensor."],
    lRange: ["<b>r</b> = wrong distance. Aim at a board 1.5 to 2 metres away.", "<b>r</b> = jarak salah. Arahkan ke papan sejauh 1,5 sampai 2 meter."],
    warnOnly: ["The blinking is only a warning. You can still start a race if you want to.", "Kedipan hanya peringatan. Kamu tetap bisa memulai balapan kalau mau."],
    placeTech: ["Ready means: connected, sensor working, and a resting distance between 1.5 and 2.0 m (IDLE_MIN_MM and IDLE_MAX_MM in the display program). The sensor’s long-range mode reaches about 2 m only with a light, flat board and little sunlight. Very fast, thin things can be missed, because a crossing must last about 0.1 s. All settings are in the README.",
                "Siap artinya: terhubung, sensor bekerja, dan jarak diam antara 1,5 dan 2,0 m (IDLE_MIN_MM dan IDLE_MAX_MM di program layar). Mode jarak jauh sensor hanya mencapai sekitar 2 m dengan papan datar yang terang dan sedikit sinar matahari. Benda yang sangat cepat dan tipis bisa terlewat, karena sebuah lintasan harus berlangsung sekitar 0,1 detik. Semua pengaturan ada di README."],

    // ---- 4. race ----
    raceTitle: ["Run a race", "Jalankan balapan"],
    rc1: ["Wait until nothing blinks.", "Tunggu sampai tidak ada yang berkedip."],
    rc2: ["Go through any checkpoint. The timer starts.", "Lewati salah satu pos. Waktu mulai berjalan."],
    rc3: ["Go through the other checkpoint. The timer stops and your time stays on the display.", "Lewati pos yang satunya. Waktu berhenti dan waktumu tetap tampil di layar."],
    rc4: ["Tap the button to reset for the next rider.", "Tekan tombol untuk reset bagi pembalap berikutnya."],
    eitherWay: ["Either checkpoint can be the start. They are not labelled, so you can run the course in either direction.", "Pos mana pun boleh jadi start. Tidak ada label, jadi lintasan bisa dilewati dari arah mana saja."],
    btnTitle: ["The button", "Tombolnya"],
    btnTap: ["Tap", "Tekan sebentar"], btnTapDo: ["Reset. Ready for the next run.", "Reset. Siap untuk lari berikutnya."],
    btnHold: ["Hold for 1½ seconds", "Tahan 1,5 detik"], btnHoldDo: ["Next mode (see below).", "Mode berikutnya (lihat di bawah)."],
    modesTitle: ["The three modes", "Tiga mode"],
    modeP1: ["Stopwatch", "Stopwatch"], modeP1d: ["Counts up. Shows seconds and hundredths, like 12.34. After 100 seconds it shows minutes and seconds, like 01:40.", "Menghitung maju. Menampilkan detik dan seperseratus detik, seperti 12.34. Setelah 100 detik menampilkan menit dan detik, seperti 01:40."],
    modeP2: ["Countdown", "Hitung mundur"], modeP2d: ["Counts down from 05:00. Starts and stops with the checkpoints. Blinks 00.00 at the end.", "Menghitung mundur dari 05:00. Mulai dan berhenti bersama pos. Berkedip 00.00 di akhir."],
    modeP3: ["Test", "Tes"], modeP3d: ["Every digit counts 0 to 9. Use it to check the lights.", "Tiap angka menghitung 0 sampai 9. Pakai untuk memeriksa lampunya."],
    modeNote: ["After you hold the button, the display shows P1, P2 or P3 for a moment.", "Setelah menahan tombol, layar menampilkan P1, P2 atau P3 sebentar."],
    batTitle: ["Batteries", "Baterai"],
    batIntro: ["The display also checks all three batteries. One of its screens looks like <b>b0:85</b>: b = battery, the number after b says whose (0 = display unit, 1 and 2 = checkpoints), and the rest is the percent. FU means full.",
               "Layar juga memeriksa ketiga baterai. Salah satu tampilannya seperti <b>b0:85</b>: b = baterai, angka setelah b menunjukkan milik siapa (0 = unit layar, 1 dan 2 = pos), dan sisanya persen. FU berarti penuh."],
    batLow: ["When a battery is below 15 %, a little dot blinks: the first dot is checkpoint 1, the second dot is checkpoint 2, the last dot is the display unit. Charge it.",
             "Kalau baterai di bawah 15 %, sebuah titik kecil berkedip: titik pertama untuk pos 1, titik kedua untuk pos 2, titik terakhir untuk unit layar. Isi dayanya."],
    batDot: ["Last dot blinking: the display unit’s battery is low.", "Titik terakhir berkedip: baterai unit layar hampir habis."],
    batScreen: ["Battery of the display unit: 85 %.", "Baterai unit layar: 85 %."],
    chargeTitle: ["Before race day", "Sebelum hari balapan"],
    charge1: ["Charge all three batteries.", "Isi daya ketiga baterai."],
    charge2: ["Switch everything on and check that nothing blinks.", "Nyalakan semuanya dan periksa bahwa tidak ada yang berkedip."],
    charge3: ["Switch everything off after the race.", "Matikan semuanya setelah balapan."],

    // ---- help ----
    helpTitle: ["Something is wrong? Look here", "Ada masalah? Lihat di sini"],
    p1: ["The display stays dark", "Layar tetap gelap"],
    s1: ["The big display needs its own power. Also check that its GND wire is joined to the ESP32-C3’s GND, and that DATA, CLK and LATCH are on the right pins.", "Layar besar butuh daya sendiri. Periksa juga kabel GND-nya tersambung ke GND ESP32-C3, dan DATA, CLK, LATCH ada di kaki yang benar."],
    p2: ["The whole display blinks", "Seluruh layar berkedip"],
    s2: ["No checkpoint is ready yet. Switch the checkpoints on and bring them close to the display.", "Belum ada pos yang siap. Nyalakan kedua pos dan dekatkan ke layar."],
    p3: ["Half of the display blinks", "Separuh layar berkedip"],
    s3: ["That checkpoint is not ready. Look at the letter after its number on the first screen: - E or r. See “Read the display” in step 3.", "Pos itu belum siap. Lihat huruf setelah nomornya di tampilan pertama: - E atau r. Lihat “Baca layarnya” di langkah 3."],
    p4: ["The timer starts by itself", "Waktu mulai sendiri"],
    s4: ["Something moved in front of a sensor, or it was in the way when the checkpoint was switched on. Clear the track, then switch that checkpoint off and on again.", "Ada yang bergerak di depan sensor, atau ada yang menghalangi saat pos dinyalakan. Kosongkan lintasan, lalu matikan dan nyalakan lagi pos itu."],
    p5: ["The timer does not start", "Waktu tidak mau mulai"],
    s5: ["Make sure you pass between the sensor and its board. Check that nothing blinks. A very fast, thin thing can be missed.", "Pastikan kamu lewat di antara sensor dan papannya. Periksa bahwa tidak ada yang berkedip. Benda yang sangat cepat dan tipis bisa terlewat."],
    p6: ["It starts but never stops", "Mulai tapi tidak pernah berhenti"],
    s6: ["The other checkpoint is not reaching the display. Check that it is on, close enough, and shows o on the first screen.", "Pos yang satunya tidak terdengar oleh layar. Periksa bahwa ia menyala, cukup dekat, dan menunjukkan o di tampilan pertama."],
    p7: ["A dot blinks", "Sebuah titik berkedip"],
    s7: ["A battery is low. First dot = checkpoint 1, second = checkpoint 2, last = display unit. Charge it.", "Baterai hampir habis. Titik pertama = pos 1, kedua = pos 2, terakhir = unit layar. Isi dayanya."],
    p8: ["A battery shows 0 %", "Baterai menunjukkan 0 %"],
    s8: ["The battery meter (two resistors) is not connected, or no battery is connected. The timer still works.", "Pengukur baterai (dua resistor) belum tersambung, atau baterai belum tersambung. Pencatat waktu tetap bekerja."],
    p9: ["The numbers look scrambled", "Angkanya terlihat acak"],
    s9: ["Your display board may be a different kind from ours. Ask a technical helper, and see the README on GitHub.", "Papan layarmu mungkin berbeda jenis dari milik kami. Tanya pendamping teknis, dan lihat README di GitHub."],
    p10: ["The Install button does nothing", "Tombol Install tidak berfungsi"],
    s10: ["Use Chrome or Edge on a computer, and open the page from its https address.", "Pakai Chrome atau Edge di komputer, dan buka halaman lewat alamat https-nya."],
    footRepo: ["Source code, wiring details and all settings are on GitHub.", "Kode sumber, rincian kabel, dan semua pengaturan ada di GitHub."]
  };

  var lang = 'en';
  var listeners = [];

  function t(key, vars) {
    var e = T[key];
    if (!e) return key;
    var s = e[lang === 'id' ? 1 : 0];
    if (vars) for (var k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }

  function apply() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach(function (n) { n.innerHTML = t(n.getAttribute('data-t')); });
    document.querySelectorAll('[data-t-aria]').forEach(function (n) { n.setAttribute('aria-label', t(n.getAttribute('data-t-aria'))); });
    document.querySelectorAll('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-lang') === lang ? 'true' : 'false'); });
    listeners.forEach(function (f) { f(lang); });
  }

  function setLang(l, remember) {
    lang = l === 'id' ? 'id' : 'en';
    if (remember) { try { localStorage.setItem('detbmx-lang', lang); } catch (e) {} }
    apply();
  }

  function initialLang() {
    var q = /[?&]lang=(id|en)\b/.exec(location.search);
    if (q) return q[1];
    try { var s = localStorage.getItem('detbmx-lang'); if (s === 'id' || s === 'en') return s; } catch (e) {}
    return /^id\b/i.test(navigator.language || '') ? 'id' : 'en';
  }

  window.DetBMX = window.DetBMX || {};
  window.DetBMX.T = T;
  window.DetBMX.t = t;
  window.DetBMX.getLang = function () { return lang; };
  window.DetBMX.onLang = function (f) { listeners.push(f); };
  window.DetBMX.i18nStart = function () {
    document.querySelectorAll('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { setLang(b.getAttribute('data-lang'), true); });
    });
    setLang(initialLang(), false);
  };
})();
