/* All the words on the page, in two languages: key: [English, Bahasa Indonesia].
   Elements use data-t="key" (text, may contain simple tags) and data-t-aria="key" (screen-reader label), data-t-alt="key" (image description). */
(function () {
  'use strict';

  var T = {
    // ---- header, menu, buttons ----
    skip: ["Skip to the content", "Lompat ke isi halaman"],
    homeLink: ["Home page", "Halaman awal"],
    menuLabel: ["Main menu", "Menu utama"],
    langLabel: ["Language", "Bahasa"],
    themeLabel: ["Dark mode", "Mode gelap"],
    navHome: ["Home", "Beranda"], navTimer: ["detbmx-display", "detbmx-display"], navGate: ["detbmx-gate", "detbmx-gate"],
    mTry: ["Try it in 3D", "Coba dalam 3D"],
    m1: ["Build", "Rakit"], m2: ["Load programs", "Isi program"], m3: ["Installation", "Instalasi"],    next: ["Next", "Lanjut"], back: ["Back", "Kembali"],
    helper: ["For the technical helper", "Untuk pendamping teknis"],
    prefTitle: ["Settings", "Pengaturan"],
    prefHelp: ["Saved with the program. The defaults are fine.", "Disimpan bersama program. Bawaan sudah cukup."],
    prefMore: ["Help", "Bantuan"],
    instTitle: ["Set up and race", "Pasang dan balapan"],

    // ---- landing page ----
    heroKicker: ["BMX race kit", "Perlengkapan balap BMX"],
    heroH1a: ["Start every run.", "Mulai setiap lari."],
    heroH1b: ["Time every run.", "Catat setiap lari."],
    heroLead: ["A start gate (detbmx-gate) and a timer (detbmx-display) for BMX tracks. Build them yourself.", "Gerbang start (detbmx-gate) dan timer (detbmx-display) untuk lintasan BMX. Rakit sendiri."],
    heroCta1: ["Try detbmx-gate in 3D", "Coba detbmx-gate dalam 3D"],
    heroCta2: ["Try detbmx-display in 3D", "Coba detbmx-display dalam 3D"],
    fact1: ["kits to build", "set untuk dirakit"],
    fact2: ["models to try", "model untuk dicoba"],
    heroChipA: ["detbmx-gate · ready", "detbmx-gate · siap"], heroChipB: ["detbmx-display · ready", "detbmx-display · siap"],
    heroLive: ["live", "langsung"],
    prodKicker: ["The kit", "Perlengkapan"],
    prodTitle: ["Two products. Both ready to build.", "Dua produk. Keduanya siap dirakit."],
    p1Tag: ["Ready to build", "Siap dirakit"],
    p1Name: ["detbmx-display", "detbmx-display"],
    p1Text: ["Two detbmx-checkpoint time the run. A big display shows it.", "Dua detbmx-checkpoint mencatat waktu lari. Layar besar menampilkannya."],
    p1a: ["Big display, one button", "Layar besar, satu tombol"],
    p1b: ["Two detbmx-checkpoint with sensors", "Dua detbmx-checkpoint dengan sensor"],
    p1c: ["Radio link, no cables", "Tersambung radio, tanpa kabel"],
    p1Try: ["Try it in 3D", "Coba dalam 3D"], p1Build: ["Build guide", "Panduan merakit"],
    howKicker: ["The kit", "Perlengkapan"],
    howTitle: ["From pedal to finish line", "Dari pedal sampai garis finis"],
    hw1t: ["Put a detbmx-checkpoint at each end", "Taruh detbmx-checkpoint di tiap ujung"],
    hw1: ["One at the start, one at the finish.", "Satu di start, satu di finis."],
    hw2t: ["Ride through", "Lewati lintasan"],
    hw2: ["The first detbmx-checkpoint starts the clock. The second stops it.", "detbmx-checkpoint pertama memulai waktu. detbmx-checkpoint kedua menghentikannya."],
    hw3t: ["Read your time", "Baca waktumu"],
    hw3: ["The time stays on the display until the next rider passes.", "Waktu tetap tampil sampai pembalap berikutnya lewat."],

    // ---- timer set page: the 3D model ----
    tsKicker: ["detbmx-display", "detbmx-display"],
    tsTitle: ["Try it. Everything is touchable.", "Coba sendiri. Semuanya bisa disentuh."],
    tsLead: ["The real detbmx-display program, running in your browser.", "Program detbmx-display asli, berjalan di browser kamu."],
    stageAlt3d: ["3D model of the detbmx-display with a display, two detbmx-checkpoint and a rider.", "Model 3D detbmx-display dengan layar, dua detbmx-checkpoint, dan pembalap."],
    viewsLabel: ["Camera", "Kamera"],
    vOverview: ["Overview", "Semua"], vTimer: ["detbmx-display", "detbmx-display"], vA: ["detbmx-checkpoint A", "detbmx-checkpoint A"], vB: ["detbmx-checkpoint B", "detbmx-checkpoint B"],
    hintDrag: ["Drag things to move them · push the yellow button · drag the floor to turn · scroll to zoom", "Seret untuk memindahkan · tekan tombol kuning · seret lantai untuk memutar · gulir untuk zoom"],
    loading3d: ["Loading the 3D model…", "Memuat model 3D…"],
    noGlTitle: ["The 3D model cannot start in this browser.", "Model 3D tidak bisa jalan di browser ini."],
    noGl: ["Try a newer browser. The buttons still work.", "Coba browser yang lebih baru. Tombolnya tetap berfungsi."],
    sideTitle: ["What the display says", "Kata layarnya"],
    stageAlt: ["A big red four-digit display.", "Layar empat angka merah yang besar."],
    simRide: ["Send a rider", "Kirim pembalap"],
    simHome: ["Rider back to the start", "Pembalap ke garis start"],
    simTap: ["Tap the button", "Tekan tombol"],
    simHold: ["Hold the button", "Tahan tombol"],
    tryTitle: ["Things to try", "Hal yang bisa dicoba"],
    try1: ["Move a detbmx-checkpoint closer than 30 cm or farther than 1.8 m from its target: half the display blinks.", "Geser detbmx-checkpoint lebih dekat dari 30 cm atau lebih jauh dari 1,8 m dari targetnya: separuh layar berkedip."],
    try2: ["Push the yellow button: a quick push resets, 1½ seconds changes the mode.", "Tekan tombol kuning: sebentar untuk reset, tahan 1,5 detik untuk ganti mode."],
    try3: ["Drag the rider through both beams, or press Send a rider.", "Seret pembalap melewati kedua sinar, atau tekan Kirim pembalap."],
    try4: ["Switch off a detbmx-checkpoint or unplug its sensor.", "Matikan sebuah detbmx-checkpoint atau cabut sensornya."],
    tagTimer: ["detbmx-display", "detbmx-display"], tagBoard: ["Target", "Target"], tagRider: ["Rider", "Pembalap"],
    tagHold: ["Keep holding… {s} / {total} s", "Terus tahan… {s} / {total} dtk"],
    zoneTag: ["good zone 0.3–1.8 m", "zona benar 0,3–1,8 m"],
    dNone: ["no target in sight", "tidak ada target"], dNear: ["too close", "terlalu dekat"], dFar: ["too far", "terlalu jauh"],
    tipTimer: ["Drag to move detbmx-display", "Seret untuk memindahkan detbmx-display"],
    tipCp: ["Drag to move this detbmx-checkpoint", "Seret untuk memindahkan detbmx-checkpoint ini"],
    tipBoard: ["Drag to move this target", "Seret untuk memindahkan target ini"],
    tipRider: ["Drag me through a beam", "Seret aku melewati sinar"],
    tipPush: ["Push. Hold 1½ s for the next mode.", "Tekan. Tahan 1,5 dtk untuk mode berikutnya."],
    tipOn: ["Click to switch on", "Klik untuk menyalakan"], tipOff: ["Click to switch off", "Klik untuk mematikan"],
    tipUnplug: ["Click to unplug the sensor", "Klik untuk mencabut sensor"], tipPlug: ["Click to plug the sensor back in", "Klik untuk memasang sensor lagi"],
    putBack: ["Put everything back", "Kembalikan semuanya"],
    howTitle2: ["Ready to build one?", "Siap merakit satu?"],

    sayTimerOff: ["detbmx-display is off. Click the small switch on its top left.", "detbmx-display mati. Klik saklar kecil di kiri atasnya."],
    sayBoot: ["Starting up. Every segment lights up briefly as a test.", "Mulai menyala. Semua segmen menyala sebentar sebagai tes."],
    sayMode: ["Mode {n}: {name}.", "Mode {n}: {name}."],
    modeName0: ["stopwatch", "stopwatch"], modeName1: ["countdown", "hitung mundur"], modeName2: ["test", "tes"],
    sayTest: ["Test mode. Every digit counts 0 to 9.", "Mode uji. Tiap angka menghitung 0 sampai 9."],
    sayRun: ["The clock is running. Go through the other detbmx-checkpoint to stop it.", "Waktu berjalan. Lewati detbmx-checkpoint yang satunya lagi untuk menghentikannya."],
    sayDone: ["Finished! Your time stays on the display until the next rider goes through a detbmx-checkpoint.", "Selesai! Waktumu tetap tampil sampai pembalap berikutnya melewati detbmx-checkpoint."],
    sayUp: ["Time is up! Go through a detbmx-checkpoint to start again.", "Waktu habis! Lewati sebuah detbmx-checkpoint untuk mulai lagi."],
    sayReady: ["Everything is ready. Go through a detbmx-checkpoint to start the clock.", "Semua siap. Lewati salah satu detbmx-checkpoint untuk memulai waktu."],
    sayNot: ["detbmx-checkpoint {n} ({name}) {why}. Digits {d} are blinking.", "detbmx-checkpoint {n} ({name}) {why}. Angka {d} berkedip."],
    sayNotUnknown: ["detbmx-checkpoint {n} {why}. Digits {d} are blinking.", "detbmx-checkpoint {n} {why}. Angka {d} berkedip."],
    whyOffline: ["is not connected", "tidak terhubung"],
    whyFault: ["cannot find its sensor", "tidak menemukan sensornya"],
    whyRange: ["has not seen its target stand still 30 cm to 1.8 m away for 5 seconds", "belum melihat targetnya diam selama 5 detik pada jarak 30 cm sampai 1,8 m"],
    sayNobody: ["No detbmx-checkpoint has been heard yet. The whole display blinks.", "Belum ada detbmx-checkpoint yang terdengar. Seluruh layar berkedip."],
    pgLink: ["Showing now: are detbmx-checkpoint ready? (the letter after 1 and 2)", "Sedang tampil: apakah detbmx-checkpoint siap? (huruf setelah 1 dan 2)"],
    pgBat0: ["Showing now: battery of detbmx-display, {p} %", "Sedang tampil: baterai detbmx-display, {p} %"],
    pgBat1: ["Showing now: battery of detbmx-checkpoint 1, {p} %", "Sedang tampil: baterai detbmx-checkpoint 1, {p} %"],
    pgBat2: ["Showing now: battery of detbmx-checkpoint 2, {p} %", "Sedang tampil: baterai detbmx-checkpoint 2, {p} %"],
    pgReady: ["Showing now: the start time", "Sedang tampil: waktu awal"],

    probTitle: ["More controls: batteries, switches, speed", "Kontrol lain: baterai, saklar, kecepatan"],
    cpA: ["detbmx-checkpoint A", "detbmx-checkpoint A"], cpB: ["detbmx-checkpoint B", "detbmx-checkpoint B"],
    power: ["Switched on", "Menyala"],
    plug: ["Sensor plugged in", "Sensor terpasang"],
    batt: ["Battery", "Baterai"],
    ownBatt: ["Battery of detbmx-display", "Baterai detbmx-display"],
    displayUnit: ["detbmx-display", "detbmx-display"],
    world: ["Time", "Waktu"],
    speed: ["Speed", "Kecepatan"],
    stReady: ["ready", "siap"], stRange: ["target not set", "target belum pas"], stFault: ["no sensor", "tanpa sensor"], stOff: ["not connected", "tidak terhubung"],
    needOn: ["Switch both detbmx-checkpoint on first.", "Nyalakan kedua detbmx-checkpoint dulu."],

    how1: ["Get the parts and connect the wires.", "Siapkan bahan dan sambungkan kabelnya."],
    how2: ["Load the programs: detbmx-display first, then detbmx-checkpoint.", "Isi program: detbmx-display dulu, lalu kedua detbmx-checkpoint."],
    how3: ["Put detbmx-checkpoint beside the track, then ride through. The display shows your time.", "Letakkan detbmx-checkpoint di samping lintasan, lalu lewati. Layar menunjukkan waktumu."],

    // ---- 1. build ----
    buildTitle: ["Build the three devices", "Rakit ketiga alat"],
    buildIntro: ["Build one detbmx-display and two detbmx-checkpoint.", "Rakit satu detbmx-display dan dua detbmx-checkpoint."],
    careTitle: ["Build with someone who knows electronics", "Rakit bersama orang yang paham elektronika"],
    care1: ["Lithium batteries can catch fire if + and − touch.", "Baterai lithium bisa terbakar kalau + dan − bersentuhan."],
    care2: ["Never use a dented, leaking or swollen battery.", "Jangan pakai baterai yang penyok, bocor, atau menggembung."],
    care3: ["Switch everything off while you connect wires. Connect the battery last.", "Matikan semuanya saat menyambung kabel. Sambungkan baterai paling akhir."],
    care4: ["Soldering and charging only with an adult.", "Menyolder dan mengisi baterai hanya bersama orang dewasa."],
    partsTitle: ["Get your parts", "Siapkan bahan"],
    gDisplay: ["For detbmx-display (1)", "Untuk detbmx-display (1 buah)"],
    gCp: ["For each detbmx-checkpoint (2 of them)", "Untuk tiap detbmx-checkpoint (2 buah)"],
    gAll: ["For each of the three devices", "Untuk masing-masing dari ketiga alat"],
    gTools: ["Also", "Juga perlu"],
    partC3: ["ESP32-C3 microcontroller (Lolin C3 Mini)", "Mikrokontroler ESP32-C3 (Lolin C3 Mini)"],
    partLed: ["Big 4-digit display with driver (74HC595)", "Layar 4 angka besar dengan driver (74HC595)"],
    partPower: ["Power supply for the display", "Catu daya untuk layar"],
    partBtn: ["1 push button and a 10 kΩ resistor", "1 tombol tekan dan resistor 10 kΩ"],
    partEsp: ["ESP32-C3 microcontroller (Lolin C3 Mini or Super Mini)", "Mikrokontroler ESP32-C3 (Lolin C3 Mini atau Super Mini)"],
    partTof: ["VL53L0X distance sensor", "Sensor jarak VL53L0X"],
    partTarget: ["Flat, light-coloured target for the sensor", "Target datar berwarna terang untuk sensor"],
    partBat: ["3-cell lithium pack (12.6 V full) and a 3-cell charger", "Baterai lithium 3 sel (12,6 V penuh) dan pengisi daya 3 sel"],
    partRes: ["100 kΩ and 18 kΩ resistors, 100 nF capacitor", "Resistor 100 kΩ dan 18 kΩ, kapasitor 100 nF"],
    partBuck: ["1 step-down (buck) converter set to 5 V", "1 konverter step-down (buck) diatur ke 5 V"],
    partWires: ["Jumper wires", "Kabel jumper"],
    partUsb: ["USB data cable (not a charge-only cable)", "Kabel USB data (bukan kabel khusus pengisi daya)"],
    partPc: ["A computer with Chrome or Edge", "Komputer dengan Chrome atau Edge"],
    wiringTitle: ["Connect the wires", "Sambungkan kabel"],
    wiringHint: ["Tick each wire when done. Match the pin names printed on the parts.", "Centang tiap kabel kalau sudah. Samakan dengan nama pin yang tercetak di komponen."],
    wiresLeft: ["{n} of {total} wires done", "{n} dari {total} kabel selesai"],
    devDisplay: ["detbmx-display", "detbmx-display"], devCp: ["detbmx-checkpoint (do it twice)", "detbmx-checkpoint (kerjakan dua kali)"],
    wDisp: ["The big display", "Layar besar"],
    wDispNote: ["Display pin names differ: DATA (may say SDI), CLK (may say SCK), LATCH (may say LAT).", "Nama pin layar berbeda-beda: DATA (bisa tertulis SDI), CLK (bisa SCK), LATCH (bisa LAT)."],
    wDispPower: ["The big display needs its own power. Wire 4 joins the grounds.", "Layar besar butuh catu daya sendiri. Kabel 4 menyatukan ground."],
    wBtn: ["The button", "Tombolnya"],
    wBtnNote: ["The resistor keeps pin 0 low until the button is pressed. On a 4-leg button use two diagonal legs.", "Resistor menahan pin 0 tetap rendah sampai tombol ditekan. Pada tombol 4 kaki pakai dua kaki diagonal."],
    bw1: ["3V3 to one leg of the button", "3V3 ke satu kaki tombol"],
    bw2: ["The other leg of the button to pin {pin} of the microcontroller", "Kaki tombol yang lain ke kaki {pin} di mikrokontroler"],
    bw3: ["10 kΩ resistor from pin {pin} to GND", "Resistor 10 kΩ dari kaki {pin} ke GND"],
    wBox: ["Big display", "Layar besar"], wBoxBtn: ["Button", "Tombol"], wBoxSensor: ["Distance sensor", "Sensor jarak"],
    wSensor: ["The distance sensor", "Sensor jarak"],
    wSensorNote: ["Some sensor modules say VCC, not VIN. Use the 3.3 V pin, never 5 V.", "Sebagian modul sensor menulis VCC, bukan VIN. Pakai pin 3,3 V, jangan 5 V."],
    wMeter: ["The battery meter", "Pengukur baterai"],
    wMeterNote: ["Do this on all three. Two resistors (100 kΩ and 18 kΩ) shrink the battery voltage so the microcontroller can measure it. Never use two equal ones: 6.3 V damages the pin. Solder the 100 nF capacitor across resistor 2.", "Lakukan di ketiganya. Dua resistor (100 kΩ dan 18 kΩ) mengecilkan tegangan baterai agar mikrokontroler bisa mengukurnya. Jangan pakai dua yang sama: 6,3 V merusak pin. Solder kapasitor 100 nF di kedua ujung resistor 2."],
    pinWord: ["pin", "kaki"],
    mRes1: ["resistor 1", "resistor 1"], mRes2: ["resistor 2", "resistor 2"],
    mBat: ["Battery +", "Baterai +"], mGnd: ["GND (battery −)", "GND (baterai −)"], mMid: ["middle point", "titik tengah"],
    mw1: ["Battery + to one end of resistor 1", "Baterai + ke satu ujung resistor 1"],
    mw2: ["Other end of resistor 1 to one end of resistor 2 (the middle point)", "Ujung lain resistor 1 ke satu ujung resistor 2 (titik tengah)"],
    mw3: ["Other end of resistor 2 to GND. The battery − also goes to GND.", "Ujung lain resistor 2 ke GND. Baterai − juga ke GND."],
    mw4: ["The middle point to pin {pin} of the microcontroller", "Titik tengah ke kaki {pin} di mikrokontroler"],
    powerNote: ["Test on USB first. Then power each device from a 3-cell pack through a 5 V buck converter. Never connect the pack straight to a microcontroller.", "Uji dulu dengan USB. Lalu beri daya tiap alat dari baterai 3 sel lewat konverter buck 5 V. Jangan sambungkan baterai langsung ke mikrokontroler."],
    wiringTech: ["Pins. detbmx-display: GPIO 4 DATA, 5 CLK, 6 LATCH, 0 button (to 3V3, 10 kΩ to GND), 1 battery. detbmx-checkpoint: GPIO 8 SDA, 9 SCL, 0 battery. Battery meter: 3-cell pack through 100 kΩ + 18 kΩ. More in the README on GitHub.", "Pin. detbmx-display: GPIO 4 DATA, 5 CLK, 6 LATCH, 0 tombol (ke 3V3, 10 kΩ ke GND), 1 baterai. detbmx-checkpoint: GPIO 8 SDA, 9 SCL, 0 baterai. Pengukur baterai: baterai 3 sel lewat 100 kΩ + 18 kΩ. Selengkapnya di README di GitHub."],

    // ---- 2. load programs ----
    installTitle: ["Load by USB", "Isi lewat USB"],
    installIntro: ["Use Chrome or Edge on a computer. Load detbmx-display first, then the two detbmx-checkpoint.", "Pakai Chrome atau Edge di komputer. Isi detbmx-display dulu, lalu dua detbmx-checkpoint."],
    s1Title: ["Load detbmx-display", "Isi program detbmx-display"],
    ins1: ["Plug it into the computer with a USB data cable.", "Colok ke komputer dengan kabel USB data."],
    ins3: ["Press the yellow button, pick it in the list, press Connect.", "Tekan tombol kuning, pilih di daftar, tekan Connect."],
    ins4: ["Press Install. Wait a minute. Do not unplug.", "Tekan Install. Tunggu semenit. Jangan dicabut."],
    installDisplay: ["Load detbmx-display", "Isi program detbmx-display"],
    s1After: ["At “All done”, go to B. Keep it plugged in.", "Saat “All done”, lanjut ke B. Biarkan tetap tercolok."],
    s2Title: ["Read the address", "Baca alamatnya"],
    s2Read: ["Read it from detbmx-display", "Baca dari detbmx-display"],
    s2Type: ["Or type it here", "Atau ketik di sini"],
    s2Help: ["Keep it plugged in, press the button, choose it.", "Biarkan tercolok, tekan tombol, pilih."],
    aReading: ["Listening to detbmx-display… this takes a few seconds.", "Mendengarkan detbmx-display… butuh beberapa detik."],
    aGot: ["Found it: {mac}. It is saved in this browser.", "Ketemu: {mac}. Tersimpan di browser ini."],
    aSaved: ["Saved in this browser: {mac}", "Tersimpan di browser ini: {mac}"],
    aNone: ["Nothing heard from detbmx-display. Is it plugged in with its program loaded? Press reset and retry.", "Tidak ada suara dari detbmx-display. Sudah tercolok dan programnya terisi? Tekan reset dan coba lagi."],
    aCancel: ["No microcontroller was chosen. Press the button again when detbmx-display is plugged in.", "Belum ada mikrokontroler dipilih. Tekan tombolnya lagi setelah detbmx-display tercolok."],
    aBad: ["Not a complete address. It has 12 letters and numbers, like 7C:DF:A1:00:42:18.", "Belum alamat yang lengkap. Isinya 12 huruf dan angka, seperti 7C:DF:A1:00:42:18."],
    aNoSerial: ["Use Chrome or Edge on a computer, or type the address.", "Pakai Chrome atau Edge di komputer, atau ketik alamatnya."],
    s3Title: ["Load the two detbmx-checkpoint", "Isi program kedua detbmx-checkpoint"],
    s3Text: ["Do this for each detbmx-checkpoint.", "Lakukan untuk tiap detbmx-checkpoint."],
    s3a: ["Plug in one detbmx-checkpoint.", "Colok satu detbmx-checkpoint."],
    s3b: ["Press the yellow button, pick it, press Connect, then Install.", "Tekan tombol kuning, pilih, tekan Connect, lalu Install."],
    s3c: ["Unplug it. Do the same for the other one.", "Cabut. Lakukan hal yang sama untuk yang satunya."],
    installCp: ["Load a detbmx-checkpoint", "Isi program sebuah detbmx-checkpoint"],
    stepDone: ["I finished this step", "Saya sudah selesai dengan langkah ini"],
    stepLocked: ["Locked. Finish step {l} first.", "Terkunci. Selesaikan langkah {l} dulu."],
    stepLoaded: ["Loaded: {n} of {total}", "Terpasang: {n} dari {total}"],
    stepsCount: ["{n} of {total} steps done", "{n} dari {total} langkah selesai"],
    stepsReset: ["Start over", "Mulai dari awal"],
    s3Locked: ["Do B first.", "Selesaikan B dulu."],
    s3Ready: ["Ready. These detbmx-checkpoint will talk to detbmx-display {mac}.", "Siap. detbmx-checkpoint ini akan berbicara dengan detbmx-display {mac}."],
    // ---- step C: the checkpoint's settings ----
    setTitle: ["detbmx-checkpoint settings", "Pengaturan detbmx-checkpoint"],
    setMin: ["Target from (cm)", "Target dari (cm)"],
    setMax: ["Target to (cm)", "Target sampai (cm)"],
    setPct: ["Trigger (%)", "Pemicu (%)"],
    setHelp: ["Automatic picks the distance itself. Untick it to set a percentage: higher is more sensitive.", "Otomatis memilih jarak sendiri. Hilangkan centang untuk mengatur persen: makin tinggi makin peka."],
    setExample: ["Example: target at {board} cm: a rider closer than {limit} cm counts.", "Contoh: target di {board} cm: pembalap yang lebih dekat dari {limit} cm dihitung."],
    setAuto: ["Automatic trigger distance (recommended)", "Jarak picu otomatis (disarankan)"],
    setExampleAuto: ["Example: target at {board} cm: a rider closer than about {limit} cm counts.", "Contoh: target di {board} cm: pembalap yang lebih dekat dari sekitar {limit} cm dihitung."],
    setDefault: ["Use the defaults (30, 180, automatic)", "Pakai nilai bawaan (30, 180, otomatis)"],
    idleLabel: ["Sleep after", "Tidur setelah"],
    idle15: ["15 minutes", "15 menit"], idle30: ["30 minutes", "30 menit"], idle60: ["1 hour", "1 jam"],
    idleHelp: ["Sleep saves battery. Switch off and on to wake it. It never sleeps on USB.", "Tidur menghemat baterai. Matikan lalu nyalakan untuk membangunkan. Tidak tidur saat USB."],
    setBadNumber: ["Type a whole number in all three boxes.", "Isi ketiga kotak dengan angka bulat."],
    setBadRange: ["The distances must be between 10 and 250 cm.", "Jarak harus antara 10 dan 250 cm."],
    setBadOrder: ["The first distance must be smaller than the second.", "Jarak pertama harus lebih kecil dari yang kedua."],
    setBadPct: ["The percentage must be between 10 and 95.", "Persentase harus antara 10 dan 95."],
    setFix: ["Fix the settings above to install.", "Perbaiki pengaturan di atas untuk bisa menginstal."],

    // ---- the consoles ----
    conTitle: ["Watch the log", "Lihat log"],
    conIntro: ["Plug in, press Connect. It may restart.", "Colok, tekan Connect. Ia bisa restart."],
    conNoSerial: ["The console needs Chrome or Edge on a computer.", "Konsol membutuhkan Chrome atau Edge di komputer."],
    conHide: ["Hide repeating lines", "Sembunyikan baris berulang"],
    conSaveAll: ["Save all logs", "Simpan semua log"],
    conDisplay: ["detbmx-display", "detbmx-display"], conCp1: ["detbmx-checkpoint 1", "detbmx-checkpoint 1"], conCp2: ["detbmx-checkpoint 2", "detbmx-checkpoint 2"],
    conConnect: ["Connect", "Hubungkan"], conDisconnect: ["Disconnect", "Putuskan"],
    conClear: ["Clear", "Kosongkan"], conSave: ["Save log", "Simpan log"], conSend: ["Send", "Kirim"],
    conOn: ["connected", "terhubung"], conOff: ["not connected", "belum terhubung"],
    conReset: ["Reset detbmx-display", "Reset detbmx-display"], conMode: ["Next mode", "Mode berikutnya"],
    conShow: ["Show settings", "Lihat pengaturan"], conLearn: ["Measure distance again", "Ukur ulang jarak"], conApply: ["Save the settings", "Simpan pengaturan"],
    conHelpDisplay: ["You can also type: r = reset detbmx-display, m = next mode.", "Kamu juga bisa mengetik: r = reset detbmx-display, m = mode berikutnya."],
    conHelpCp: ["Type: set 30 180 70 (target from, to, percent), c (measure again), ? (show settings).", "Ketik: set 30 180 70 (target dari, sampai, persen), c (ukur ulang), ? (lihat pengaturan)."],
    conConnected: ["Connected. Waiting for the microcontroller…", "Terhubung. Menunggu mikrokontroler…"],
    conDisconnected: ["Disconnected.", "Diputuskan."],
    conClosed: ["The USB connection was closed.", "Sambungan USB terputus."],
    conForInstall: ["Disconnected, so the installer can use the port.", "Diputuskan, supaya pemasang bisa memakai portnya."],
    conBusy: ["Could not open this port. Is it open elsewhere?", "Port ini tidak bisa dibuka. Apakah sedang dipakai di tempat lain?"],
    conWrongDisplay: ["This looks like a detbmx-checkpoint, not detbmx-display. Disconnect and pick another port.", "Ini sepertinya detbmx-checkpoint, bukan detbmx-display. Putuskan lalu pilih port lain."],
    conWrongCp: ["This looks like detbmx-display, not a detbmx-checkpoint. Disconnect and pick another port.", "Ini sepertinya detbmx-display, bukan detbmx-checkpoint. Putuskan lalu pilih port lain."],
    conBadSettings: ["Fix the settings first.", "Perbaiki dulu pengaturannya."],
    conOtherAddress: ["This detbmx-display has another address than step B. If it is yours, read it again in step B and reload detbmx-checkpoint.", "detbmx-display ini beralamat lain dari langkah B. Kalau ini milikmu, baca lagi di langkah B dan isi ulang detbmx-checkpoint."],
    hButton: ["The button reads as pressed. Check the wires; on a 4-leg button use two diagonal legs.", "Tombol terbaca ditekan. Cek kabelnya; pada tombol 4 kaki pakai dua kaki diagonal."],
    hStart: ["detbmx-display started.", "detbmx-display mulai."],
    hFinish: ["detbmx-display stopped: this is the race time.", "detbmx-display berhenti: ini waktu balapnya."],
    hOffline: ["detbmx-display hears nothing from this detbmx-checkpoint. Is it on? Was it loaded with the address of detbmx-display?", "detbmx-display tidak mendengar detbmx-checkpoint ini. Sudah menyala? Apakah diisi dengan alamat detbmx-display?"],
    hRange: ["Not ready: its target has not stood still in range for 5 seconds. Hold it still, or move it.", "Belum siap: targetnya belum diam dalam jangkauan selama 5 detik. Tahan diam, atau geser."],
    hFault: ["detbmx-checkpoint cannot read its distance sensor. Check the four wires.", "detbmx-checkpoint tidak bisa membaca sensor jaraknya. Periksa keempat kabelnya."],
    hVersion: ["One microcontroller has another version of the program. Install all three again.", "Ada mikrokontroler dengan versi program yang lain. Instal ulang ketiganya."],
    hRadio: ["The radio did not start. Press RESET on the microcontroller, or install it again.", "Radio tidak menyala. Tekan RESET di mikrokontroler, atau instal ulang."],
    hNoAnswer: ["detbmx-display does not receive this detbmx-checkpoint. Is it on, and close enough?", "detbmx-display tidak menerima detbmx-checkpoint ini. Apakah menyala dan cukup dekat?"],
    hNoSensor: ["The distance sensor does not answer. Check its wires: 3V3, GND, SDA 8, SCL 9.", "Sensor jarak tidak menjawab. Periksa kabelnya: 3V3, GND, SDA 8, SCL 9."],
    hSleep: ["Nothing happened for the chosen time, so it went to sleep. Switch it off and on to wake it.", "Tidak ada kegiatan selama waktu yang dipilih, jadi ia tidur. Matikan lalu nyalakan untuk membangunkannya."],
    hSensorLost: ["The sensor stopped answering. Check for a loose wire.", "Sensor berhenti menjawab. Periksa kabel yang longgar."],
    hTrigger: ["A crossing was seen and sent to detbmx-display.", "Lintasan terdeteksi dan dikirim ke detbmx-display."],
    hReady: ["This detbmx-checkpoint is ready. A rider counts when closer than the second number.", "detbmx-checkpoint ini siap. Pembalap dihitung bila lebih dekat dari angka kedua."],
    hNotReady: ["No target in place: it cannot start or stop detbmx-display until the target stands still for 5 seconds.", "Tak ada target: ia tak bisa memulai atau menghentikan detbmx-display sampai target diam 5 detik."],
    hRefused: ["Those settings are not possible, so nothing was changed.", "Pengaturan itu tidak bisa, jadi tidak ada yang diubah."],
    hNotRegistered: ["This detbmx-checkpoint has no detbmx-display address. It still works, but any detbmx-display can hear it.", "detbmx-checkpoint ini tidak punya alamat detbmx-display. Tetap bekerja, tapi detbmx-display mana pun bisa mendengarnya."],
    unsupported: ["Open this page in Chrome or Edge on a computer.", "Buka halaman ini di Chrome atau Edge di komputer."],
    needHttps: ["Open this page from its https address, not from a file.", "Buka halaman ini lewat alamat https-nya, bukan dari file."],
    noPort: ["Not listed? Use a USB data cable, or install a driver (CP210x or CH340). Still not: hold BOOT while you plug in.", "Tidak ada? Pakai kabel USB data, atau pasang driver (CP210x atau CH340). Masih tidak: tahan BOOT saat mencolok."],
    workedTitle: ["Did it work?", "Berhasil?"],
    worked1: ["detbmx-display: all segments light up, then blink until both detbmx-checkpoint are ready.", "detbmx-display: semua segmen menyala, lalu berkedip sampai kedua detbmx-checkpoint siap."],
    worked2: ["detbmx-checkpoint: aim it at a target 30 cm to 1.8 m away. Its half of the display stops blinking after 5 seconds.", "detbmx-checkpoint: arahkan ke target sejauh 30 cm sampai 1,8 m. Separuh layarnya berhenti berkedip setelah 5 detik."],
    installTech: ["PlatformIO: pio run -e detbmx-display -t upload and pio run -e detbmx-checkpoint -t upload. Not found? Hold BOOT, press RESET, release BOOT.", "PlatformIO: pio run -e detbmx-display -t upload dan pio run -e detbmx-checkpoint -t upload. Tidak ditemukan? Tahan BOOT, tekan RESET, lepas BOOT."],
    pairTech: ["The page writes the address of detbmx-display into a reserved area of detbmx-checkpoint (peer, at 0x310000). Without the installer: type p 7C:DF:A1:00:42:18 in the serial monitor, or build with -DTIMER_MAC.", "Halaman menulis alamat detbmx-display ke area khusus di detbmx-checkpoint (peer, di 0x310000). Tanpa installer: ketik p 7C:DF:A1:00:42:18 di serial monitor, atau build dengan -DTIMER_MAC."],

    // ---- 3. set up ----
    placeTitle: ["Put it beside the track", "Pasang di samping lintasan"],
    figAlt: ["Top view of the track with detbmx-checkpoint, targets and display.", "Tampak atas lintasan dengan detbmx-checkpoint, target, dan layar."],
    figCp: ["detbmx-checkpoint", "detbmx-checkpoint"], figBoard: ["Target", "Target"], figDist: ["0.3 – 1.8 m", "0,3 – 1,8 m"],
    figStart: ["1st beam: the clock starts", "Sinar 1: waktu mulai"], figStop: ["2nd beam: the clock stops", "Sinar 2: waktu berhenti"],
    figDisplay: ["detbmx-display", "detbmx-display"], figRider: ["rider", "pembalap"],
    pl1: ["Put one detbmx-checkpoint at each end, beside the track.", "Taruh satu detbmx-checkpoint di tiap ujung, di samping lintasan."],
    pl2: ["Put a flat, light target across the track, <b>30 cm to 1.8 m</b> away.", "Taruh target datar berwarna terang di seberang lintasan, sejauh <b>30 cm sampai 1,8 m</b>."],
    pl3: ["Aim the sensor at the target.", "Arahkan sensor ke target."],
    pl4: ["Switch on detbmx-checkpoint. Keep the target still <b>5 seconds</b>, until its half of the display stops blinking.", "Nyalakan detbmx-checkpoint. Tahan target diam <b>5 detik</b>, sampai separuh layarnya berhenti berkedip."],
    pl5: ["Switch on detbmx-display where everyone can see it.", "Nyalakan detbmx-display di tempat yang terlihat semua orang."],
    pl6: ["Keep strong sun off the target and sensor.", "Jauhkan sinar matahari kuat dari target dan sensor."],
    readTitle: ["Read the display", "Baca layarnya"],
    readIntro: ["Each half of the display is one detbmx-checkpoint. Blinking = not ready.", "Tiap separuh layar adalah satu detbmx-checkpoint. Berkedip = belum siap."],
    rdy: ["Nothing blinks: ready. Go!", "Tidak ada yang berkedip: siap. Jalan!"],
    rd1: ["Digits 1–2 blink: detbmx-checkpoint 1 is not ready.", "Angka 1–2 berkedip: detbmx-checkpoint 1 belum siap."],
    rd2: ["Digits 3–4 blink: detbmx-checkpoint 2 is not ready.", "Angka 3–4 berkedip: detbmx-checkpoint 2 belum siap."],
    rdAll: ["All blink: not ready yet (normal at switch-on).", "Semua berkedip: belum siap (wajar saat baru menyala)."],
    whyTitle: ["Why is it blinking?", "Kenapa berkedip?"],
    whyIntro: ["The first screen shows a letter for each detbmx-checkpoint:", "Layar pertama menampilkan satu huruf untuk tiap detbmx-checkpoint:"],
    lOk: ["<b>o</b> = ready.", "<b>o</b> = siap."],
    lOff: ["<b>-</b> = no signal. Switch it on, bring it closer.", "<b>-</b> = tak ada sinyal. Nyalakan, dekatkan."],
    lFault: ["<b>E</b> = no sensor found. Check the 4 sensor wires.", "<b>E</b> = sensor tidak ditemukan. Cek 4 kabel sensor."],
    lRange: ["<b>r</b> = no target. Keep it still 5 seconds, 30 cm to 1.8 m away.", "<b>r</b> = tak ada target. Tahan diam 5 detik, sejauh 30 cm sampai 1,8 m."],
    placeTech: ["Ready = connected, sensor working, target still for 5 s within range (30 to 180 cm, or your settings). A rider counts when closer than the target by a margin (automatic, at least 10 cm, or your percentage). A crossing lasts about 0.1 s.", "Siap = tersambung, sensor bekerja, target diam 5 dtk dalam jangkauan (30 sampai 180 cm, atau pengaturanmu). Pembalap dihitung bila lebih dekat dari target dengan selisih tertentu (otomatis, minimal 10 cm, atau persenmu). Satu lintasan berlangsung sekitar 0,1 dtk."],

    // ---- 4. race ----
    raceTitle: ["Run a race", "Jalankan balapan"],
    rc1: ["Wait until nothing blinks.", "Tunggu sampai tidak ada yang berkedip."],
    rc2: ["Go through any detbmx-checkpoint. The clock starts.", "Lewati salah satu detbmx-checkpoint. Waktu mulai berjalan."],
    rc3: ["Go through the other one. detbmx-display stops and shows your time.", "Lewati yang satunya. detbmx-display berhenti dan menampilkan waktumu."],
    rc4: ["Next rider: wait 3 s after the finish, then go through. It restarts.", "Pembalap berikutnya: tunggu 3 dtk setelah finis, lalu lewati. Ia mulai lagi."],
    btnTitle: ["The button", "Tombolnya"],
    btnTap: ["Tap", "Tekan sebentar"], btnTapDo: ["Reset the race.", "Atur ulang balapan."],
    btnHold: ["Hold for 1½ seconds", "Tahan 1,5 detik"], btnHoldDo: ["Next mode (see below).", "Mode berikutnya (lihat di bawah)."],
    modesTitle: ["The three modes", "Tiga mode"],
    modeP1: ["Stopwatch", "Stopwatch"], modeP1d: ["Counts up: 12.34 seconds, then minutes like 1:40.", "Menghitung naik: 12,34 detik, lalu menit seperti 1:40."],
    modeP2: ["Countdown", "Hitung mundur"], modeP2d: ["Counts down from 5:00. Blinks 0.00 at the end.", "Menghitung mundur dari 5:00. Berkedip 0,00 di akhir."],
    modeP3: ["Test", "Tes"], modeP3d: ["Every digit counts 0 to 9: a display test.", "Tiap angka menghitung 0 sampai 9: uji layar."],
    batTitle: ["Batteries", "Baterai"],
    batIntro: ["Before a race the display shows batteries: <b>b0:85</b> = detbmx-display (0) or detbmx-checkpoint (1, 2), 85 %. <b>--</b> = no reading.", "Sebelum balapan layar menampilkan baterai: <b>b0:85</b> = detbmx-display (0) atau detbmx-checkpoint (1, 2), 85 %. <b>--</b> = tak terbaca."],
    batLow: ["Below 15 % the screen blinks: charge it.", "Di bawah 15 % layarnya berkedip: isi daya."],
    batScreen: ["Battery of detbmx-display: 85 %.", "Baterai detbmx-display: 85 %."],
    chargeTitle: ["Before race day", "Sebelum hari balapan"],
    charge1: ["Charge all three batteries.", "Isi daya ketiga baterai."],
    charge2: ["Switch everything on and check that nothing blinks.", "Nyalakan semuanya dan periksa bahwa tidak ada yang berkedip."],
    charge3: ["Switch everything off after the race.", "Matikan semuanya setelah balapan."],

    // ---- help ----
    helpTitle: ["Something is wrong? Look here", "Ada masalah? Lihat di sini"],
    p1: ["The display stays dark", "Layar tetap gelap"],
    s1: ["The big display needs its own power. Check its GND joins the ESP32-C3's GND and DATA, CLK, LATCH are on the right pins.", "Layar besar butuh daya sendiri. Cek GND-nya tersambung ke GND ESP32-C3 dan DATA, CLK, LATCH di pin yang benar."],
    p2: ["The whole display blinks", "Seluruh layar berkedip"],
    s2: ["No detbmx-checkpoint is ready. Switch them on, keep them near detbmx-display, and hold each target still for 5 seconds.", "Belum ada detbmx-checkpoint yang siap. Nyalakan, dekatkan ke detbmx-display, dan tahan tiap target diam 5 detik."],
    p3: ["Half of the display blinks", "Separuh layar berkedip"],
    s3: ["That detbmx-checkpoint is not ready. See the letter after its number on the first screen: - E or r (step 3).", "detbmx-checkpoint itu belum siap. Lihat huruf setelah nomornya di layar pertama: - E atau r (langkah 3)."],
    p4: ["The clock starts by itself", "Waktu mulai sendiri"],
    s4: ["Something crossed a sensor, or a target moved. Keep people, flags and grass out of the beam, then press the button on detbmx-display once.", "Ada yang melintas di depan sensor, atau target bergeser. Jauhkan orang, bendera, dan rumput dari sinar, lalu tekan tombol detbmx-display sekali."],
    p5: ["The clock does not start", "Waktu tidak mau mulai"],
    s5: ["Pass between the sensor and its target and check nothing blinks. A very fast, thin thing can be missed.", "Lewati antara sensor dan targetnya, pastikan tak ada yang berkedip. Benda yang sangat cepat dan tipis bisa terlewat."],
    p6: ["It starts but never stops", "Mulai tapi tidak pernah berhenti"],
    s6: ["The other detbmx-checkpoint does not reach detbmx-display. Check it is on and close, and shows o.", "detbmx-checkpoint yang lain tidak sampai ke detbmx-display. Cek menyala, cukup dekat, dan menampilkan o."],
    p7: ["A battery screen blinks", "Tampilan baterai berkedip"],
    s7: ["That battery is below 15 % (about 11.1 V). b0 = detbmx-display, b1 and b2 = detbmx-checkpoint. Charge it.", "Baterai itu di bawah 15 % (sekitar 11,1 V). b0 = detbmx-display, b1 dan b2 = detbmx-checkpoint. Isi daya."],
    p8: ["A battery shows -- or 0", "Baterai menunjukkan -- atau 0"],
    s8: ["-- = no reading: detbmx-checkpoint is off, has no battery meter, or no battery. 0 = empty pack (under about 10 V).", "-- = tidak terbaca: detbmx-checkpoint mati, tanpa pengukur baterai, atau tanpa baterai. 0 = baterai kosong (di bawah sekitar 10 V)."],
    p9: ["The numbers look scrambled", "Angkanya terlihat acak"],
    s9: ["Your display may be a different kind. Ask a technical helper (see the README).", "Layarmu mungkin jenis lain. Tanya pendamping teknis (lihat README)."],
    p10: ["The Install button does nothing", "Tombol Install tidak berfungsi"],
    s10: ["Use Chrome or Edge on a computer, from the page’s https address.", "Pakai Chrome atau Edge di komputer, dari alamat https halaman ini."],
    p11: ["A detbmx-checkpoint never reaches detbmx-display", "detbmx-checkpoint tidak pernah sampai ke detbmx-display"],
    s11: ["Its address may be wrong, or the detbmx-display was replaced: do step 2 again.", "Alamatnya mungkin salah, atau detbmx-display diganti: ulangi langkah 2."],
    footRepo: ["Source code, wiring details and all settings are on GitHub.", "Kode sumber, rincian kabel, dan semua pengaturan ada di GitHub."]
  };

  var lang = 'id';
  var listeners = [];

  function t(key, vars) {
    var e = T[key];
    if (!e) return key;
    var s = e[lang === 'id' ? 1 : 0];
    if (vars) for (var k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }

  // the four product names never change: not translated, and not set in capitals inside a heading (.pn, see style.css)
  function pn(html) { return html.replace(/detbmx-(?:gate|light|display|checkpoint)(?:-\d{3})?/g, '<span class="pn">$&</span>'); }

  function apply() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach(function (n) {
      var html = t(n.getAttribute('data-t'));
      n.innerHTML = getComputedStyle(n).textTransform === 'uppercase' ? pn(html) : html;      // only in capitals' places: a span would split a flex row
    });
    document.querySelectorAll('[data-t-alt]').forEach(function (n) { n.setAttribute('alt', t(n.getAttribute('data-t-alt'))); });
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
    return 'id';                                     // Bahasa Indonesia unless the visitor chose English
  }

  window.DetBMX = window.DetBMX || {};
  window.DetBMX.T = T;
  window.DetBMX.t = t;
  window.DetBMX.pn = pn;
  window.DetBMX.getLang = function () { return lang; };
  window.DetBMX.onLang = function (f) { listeners.push(f); };
  window.DetBMX.i18nStart = function () {
    document.querySelectorAll('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { setLang(b.getAttribute('data-lang'), true); });
    });
    setLang(initialLang(), false);
  };
})();
