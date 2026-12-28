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
    navHome: ["Home", "Beranda"], navTimer: ["detbmx_timer", "detbmx_timer"], navGate: ["detbmx_gate", "detbmx_gate"],
    mTry: ["Try it in 3D", "Coba dalam 3D"],
    m1: ["Build", "Rakit"], m2: ["Load programs", "Isi program"], m3: ["Installation", "Instalasi"],    next: ["Next", "Lanjut"], back: ["Back", "Kembali"],
    helper: ["For the technical helper", "Untuk pendamping teknis"],
    prefTitle: ["Settings", "Pengaturan"],
    prefHelp: ["Stored in the microcontroller with the program. The defaults are fine.", "Tersimpan di mikrokontroler bersama program. Bawaan sudah cukup."],
    prefMore: ["More about these settings", "Selengkapnya tentang pengaturan ini"],
    instTitle: ["Set up and race", "Pasang dan balapan"],

    // ---- landing page ----
    heroKicker: ["BMX race kit", "Perlengkapan balap BMX"],
    heroH1a: ["Start every run.", "Mulai setiap lari."],
    heroH1b: ["Time every run.", "Catat setiap lari."],
    heroLead: ["A start gate and a timer for BMX tracks. Build them yourself.", "Gerbang start dan timer untuk lintasan BMX. Rakit sendiri."],
    heroCta1: ["Try detbmx_gate in 3D", "Coba detbmx_gate dalam 3D"],
    heroCta2: ["Try detbmx_timer in 3D", "Coba detbmx_timer dalam 3D"],
    fact1: ["kits to build", "set untuk dirakit"],
    fact2: ["models to try", "model untuk dicoba"],
    heroChipA: ["detbmx_gate · ready", "detbmx_gate · siap"], heroChipB: ["detbmx_timer · ready", "detbmx_timer · siap"],
    heroLive: ["live", "langsung"],
    prodKicker: ["The kit", "Perlengkapan"],
    prodTitle: ["Two products. Both ready to build.", "Dua produk. Keduanya siap dirakit."],
    p1Tag: ["Ready to build", "Siap dirakit"],
    p1Name: ["detbmx_timer", "detbmx_timer"],
    p1Text: ["Two detbmx_laser time the run. A big display shows it.", "Dua detbmx_laser mencatat waktu lari. Layar besar menampilkannya."],
    p1a: ["Big display, one button", "Layar besar, satu tombol"],
    p1b: ["Two detbmx_laser with sensors", "Dua detbmx_laser dengan sensor"],
    p1c: ["Radio link, no cables", "Tersambung radio, tanpa kabel"],
    p1Try: ["Try it in 3D", "Coba dalam 3D"], p1Build: ["Build guide", "Panduan merakit"],
    howKicker: ["The kit", "Perlengkapan"],
    howTitle: ["From pedal to finish line", "Dari pedal sampai garis finis"],
    hw1t: ["Put a detbmx_laser at each end", "Taruh detbmx_laser di tiap ujung"],
    hw1: ["One at the start, one at the finish.", "Satu di start, satu di finis."],
    hw2t: ["Ride through", "Lewati lintasan"],
    hw2: ["The first detbmx_laser starts the clock. The second stops it.", "detbmx_laser pertama memulai waktu. detbmx_laser kedua menghentikannya."],
    hw3t: ["Read your time", "Baca waktumu"],
    hw3: ["The time stays on the display until the next rider passes.", "Waktu tetap tampil sampai pembalap berikutnya lewat."],

    // ---- timer set page: the 3D model ----
    tsKicker: ["detbmx_timer", "detbmx_timer"],
    tsTitle: ["Try it. Everything is touchable.", "Coba sendiri. Semuanya bisa disentuh."],
    tsLead: ["The real detbmx_timer program, running in your browser.", "Program detbmx_timer asli, berjalan di browser kamu."],
    stageAlt3d: ["3D model of the detbmx_timer with a display, two detbmx_laser and a rider.", "Model 3D detbmx_timer dengan layar, dua detbmx_laser, dan pembalap."],
    viewsLabel: ["Camera", "Kamera"],
    vOverview: ["Overview", "Semua"], vTimer: ["detbmx_timer", "detbmx_timer"], vA: ["detbmx_laser A", "detbmx_laser A"], vB: ["detbmx_laser B", "detbmx_laser B"],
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
    try1: ["Move a detbmx_laser closer than 30 cm or farther than 1.8 m from its target: half the display blinks.", "Geser detbmx_laser lebih dekat dari 30 cm atau lebih jauh dari 1,8 m dari targetnya: separuh layar berkedip."],
    try2: ["Push the yellow button: a quick push resets, 1½ seconds changes the mode.", "Tekan tombol kuning: sebentar untuk reset, tahan 1,5 detik untuk ganti mode."],
    try3: ["Drag the rider through both beams, or press Send a rider.", "Seret pembalap melewati kedua sinar, atau tekan Kirim pembalap."],
    try4: ["Switch off a detbmx_laser or unplug its sensor.", "Matikan sebuah detbmx_laser atau cabut sensornya."],
    tagTimer: ["detbmx_timer", "detbmx_timer"], tagBoard: ["Target", "Target"], tagRider: ["Rider", "Pembalap"],
    tagHold: ["Keep holding… {s} / {total} s", "Terus tahan… {s} / {total} dtk"],
    zoneTag: ["good zone 0.3–1.8 m", "zona benar 0,3–1,8 m"],
    dNone: ["no target in sight", "tidak ada target"], dNear: ["too close", "terlalu dekat"], dFar: ["too far", "terlalu jauh"],
    tipTimer: ["Drag to move detbmx_timer", "Seret untuk memindahkan detbmx_timer"],
    tipCp: ["Drag to move this detbmx_laser", "Seret untuk memindahkan detbmx_laser ini"],
    tipBoard: ["Drag to move this target", "Seret untuk memindahkan target ini"],
    tipRider: ["Drag me through a beam", "Seret aku melewati sinar"],
    tipPush: ["Push. Hold 1½ s for the next mode.", "Tekan. Tahan 1,5 dtk untuk mode berikutnya."],
    tipOn: ["Click to switch on", "Klik untuk menyalakan"], tipOff: ["Click to switch off", "Klik untuk mematikan"],
    tipUnplug: ["Click to unplug the sensor", "Klik untuk mencabut sensor"], tipPlug: ["Click to plug the sensor back in", "Klik untuk memasang sensor lagi"],
    putBack: ["Put everything back", "Kembalikan semuanya"],
    howTitle2: ["Ready to build one?", "Siap merakit satu?"],

    sayTimerOff: ["detbmx_timer is off. Click the small switch on its top left.", "detbmx_timer mati. Klik saklar kecil di kiri atasnya."],
    sayBoot: ["Starting up. Every segment lights up briefly as a test.", "Mulai menyala. Semua segmen menyala sebentar sebagai tes."],
    sayMode: ["Mode {n}: {name}.", "Mode {n}: {name}."],
    modeName0: ["stopwatch", "stopwatch"], modeName1: ["countdown", "hitung mundur"], modeName2: ["test", "tes"],
    sayTest: ["Test mode. Every digit counts 0 to 9.", "Mode uji. Tiap angka menghitung 0 sampai 9."],
    sayRun: ["The clock is running. Go through the other detbmx_laser to stop it.", "Waktu berjalan. Lewati detbmx_laser yang satunya lagi untuk menghentikannya."],
    sayDone: ["Finished! Your time stays on the display until the next rider goes through a detbmx_laser.", "Selesai! Waktumu tetap tampil sampai pembalap berikutnya melewati detbmx_laser."],
    sayUp: ["Time is up! Go through a detbmx_laser to start again.", "Waktu habis! Lewati sebuah detbmx_laser untuk mulai lagi."],
    sayReady: ["Everything is ready. Go through a detbmx_laser to start the clock.", "Semua siap. Lewati salah satu detbmx_laser untuk memulai waktu."],
    sayNot: ["detbmx_laser {n} ({name}) {why}. Digits {d} are blinking.", "detbmx_laser {n} ({name}) {why}. Angka {d} berkedip."],
    sayNotUnknown: ["detbmx_laser {n} {why}. Digits {d} are blinking.", "detbmx_laser {n} {why}. Angka {d} berkedip."],
    whyOffline: ["is not connected", "tidak terhubung"],
    whyFault: ["cannot find its sensor", "tidak menemukan sensornya"],
    whyRange: ["has not seen its target stand still 30 cm to 1.8 m away for 5 seconds", "belum melihat targetnya diam selama 5 detik pada jarak 30 cm sampai 1,8 m"],
    sayNobody: ["No detbmx_laser has been heard yet. The whole display blinks.", "Belum ada detbmx_laser yang terdengar. Seluruh layar berkedip."],
    pgLink: ["Showing now: are detbmx_laser ready? (the letter after 1 and 2)", "Sedang tampil: apakah detbmx_laser siap? (huruf setelah 1 dan 2)"],
    pgBat0: ["Showing now: battery of detbmx_timer, {p} %", "Sedang tampil: baterai detbmx_timer, {p} %"],
    pgBat1: ["Showing now: battery of detbmx_laser 1, {p} %", "Sedang tampil: baterai detbmx_laser 1, {p} %"],
    pgBat2: ["Showing now: battery of detbmx_laser 2, {p} %", "Sedang tampil: baterai detbmx_laser 2, {p} %"],
    pgReady: ["Showing now: the start time", "Sedang tampil: waktu awal"],

    probTitle: ["More controls: batteries, switches, speed", "Kontrol lain: baterai, saklar, kecepatan"],
    cpA: ["detbmx_laser A", "detbmx_laser A"], cpB: ["detbmx_laser B", "detbmx_laser B"],
    power: ["Switched on", "Menyala"],
    plug: ["Sensor plugged in", "Sensor terpasang"],
    batt: ["Battery", "Baterai"],
    ownBatt: ["Battery of detbmx_timer", "Baterai detbmx_timer"],
    displayUnit: ["detbmx_timer", "detbmx_timer"],
    world: ["Time", "Waktu"],
    speed: ["Speed", "Kecepatan"],
    stReady: ["ready", "siap"], stRange: ["target not set", "target belum pas"], stFault: ["no sensor", "tanpa sensor"], stOff: ["not connected", "tidak terhubung"],
    needOn: ["Switch both detbmx_laser on first.", "Nyalakan kedua detbmx_laser dulu."],

    how1: ["Get the parts and connect the wires.", "Siapkan bahan dan sambungkan kabelnya."],
    how2: ["Load the programs: detbmx_timer first, then detbmx_laser.", "Isi program: detbmx_timer dulu, lalu kedua detbmx_laser."],
    how3: ["Put detbmx_laser beside the track, then ride through. The display shows your time.", "Letakkan detbmx_laser di samping lintasan, lalu lewati. Layar menunjukkan waktumu."],

    // ---- 1. build ----
    buildTitle: ["Build the three devices", "Rakit ketiga alat"],
    buildIntro: ["Build one detbmx_timer and two detbmx_laser.", "Rakit satu detbmx_timer dan dua detbmx_laser."],
    careTitle: ["Build with someone who knows electronics", "Rakit bersama orang yang paham elektronika"],
    care1: ["Lithium batteries can catch fire if + and − touch.", "Baterai lithium bisa terbakar kalau + dan − bersentuhan."],
    care2: ["Never use a dented, leaking or swollen battery.", "Jangan pakai baterai yang penyok, bocor, atau menggembung."],
    care3: ["Switch everything off while you connect wires. Connect the battery last.", "Matikan semuanya saat menyambung kabel. Sambungkan baterai paling akhir."],
    care4: ["Soldering and charging only with an adult.", "Menyolder dan mengisi baterai hanya bersama orang dewasa."],
    partsTitle: ["Get your parts", "Siapkan bahan"],
    gDisplay: ["For detbmx_timer (1)", "Untuk detbmx_timer (1 buah)"],
    gCp: ["For each detbmx_laser (2 of them)", "Untuk tiap detbmx_laser (2 buah)"],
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
    devDisplay: ["detbmx_timer", "detbmx_timer"], devCp: ["detbmx_laser (do it twice)", "detbmx_laser (kerjakan dua kali)"],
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
    wiringTech: ["Pins. detbmx_timer: GPIO 4 DATA, 5 CLK, 6 LATCH, 0 button (to 3V3, 10 kΩ to GND), 1 battery. detbmx_laser: GPIO 8 SDA, 9 SCL, 0 battery. Battery meter: 3-cell pack through 100 kΩ + 18 kΩ. More in the README on GitHub.", "Pin. detbmx_timer: GPIO 4 DATA, 5 CLK, 6 LATCH, 0 tombol (ke 3V3, 10 kΩ ke GND), 1 baterai. detbmx_laser: GPIO 8 SDA, 9 SCL, 0 baterai. Pengukur baterai: baterai 3 sel lewat 100 kΩ + 18 kΩ. Selengkapnya di README di GitHub."],

    // ---- 2. load programs ----
    installTitle: ["First load by USB: detbmx_timer first", "Isi pertama lewat USB: detbmx_timer dulu"],
    installIntro: ["Load by USB: detbmx_timer first, then the two detbmx_laser. Use Chrome or Edge on a computer.", "Isi lewat USB: detbmx_timer dulu, lalu kedua detbmx_laser. Pakai Chrome atau Edge di komputer."],
    s1Title: ["Load detbmx_timer", "Isi program detbmx_timer"],
    s1Text: ["detbmx_timer is the microcontroller with the big display.", "detbmx_timer adalah mikrokontroler dengan layar besar."],
    ins1: ["Plug the microcontroller into the computer with the USB data cable.", "Colokkan mikrokontroler ke komputer dengan kabel USB data."],
    ins3: ["Press the yellow button, pick the microcontroller, press Connect.", "Tekan tombol kuning, pilih mikrokontrolernya, tekan Connect."],
    ins4: ["Press Install and wait about a minute. Do not unplug it.", "Tekan Install dan tunggu sekitar satu menit. Jangan dicabut."],
    installDisplay: ["Load detbmx_timer", "Isi program detbmx_timer"],
    s1After: ["At “All done”, keep detbmx_timer plugged in and go to part B.", "Saat muncul “All done”, biarkan detbmx_timer tercolok dan lanjut ke bagian B."],
    s2Title: ["Get the address of detbmx_timer", "Ambil alamat detbmx_timer"],
    s2Text: ["detbmx_laser needs the address of your detbmx_timer, so it only talks to it.", "detbmx_laser perlu alamat detbmx_timer kamu, supaya hanya berbicara dengannya."],
    s2Read: ["Read it from detbmx_timer", "Baca dari detbmx_timer"],
    s2Type: ["Or type it here", "Atau ketik di sini"],
    s2Help: ["Keep detbmx_timer plugged in and on, press the button and choose it.", "Biarkan detbmx_timer tercolok dan menyala, tekan tombolnya dan pilih di daftar."],
    aReading: ["Listening to detbmx_timer… this takes a few seconds.", "Mendengarkan detbmx_timer… butuh beberapa detik."],
    aGot: ["Found it: {mac}. It is saved in this browser.", "Ketemu: {mac}. Tersimpan di browser ini."],
    aSaved: ["Saved in this browser: {mac}", "Tersimpan di browser ini: {mac}"],
    aNone: ["Nothing heard from detbmx_timer. Is it plugged in with its program loaded? Press reset and retry.", "Tidak ada suara dari detbmx_timer. Sudah tercolok dan programnya terisi? Tekan reset dan coba lagi."],
    aCancel: ["No microcontroller was chosen. Press the button again when detbmx_timer is plugged in.", "Belum ada mikrokontroler dipilih. Tekan tombolnya lagi setelah detbmx_timer tercolok."],
    aBad: ["Not a complete address. It has 12 letters and numbers, like 7C:DF:A1:00:42:18.", "Belum alamat yang lengkap. Isinya 12 huruf dan angka, seperti 7C:DF:A1:00:42:18."],
    aNoSerial: ["Use Chrome or Edge on a computer, or type the address.", "Pakai Chrome atau Edge di komputer, atau ketik alamatnya."],
    s3Title: ["Load the two detbmx_laser", "Isi program kedua detbmx_laser"],
    s3Text: ["Do this for each of the two detbmx_laser. The address of detbmx_timer is added for you.", "Lakukan ini untuk kedua detbmx_laser. Alamat detbmx_timer ditambahkan untukmu."],
    s3a: ["Plug in one detbmx_laser microcontroller (with the distance sensor).", "Colokkan satu mikrokontroler detbmx_laser (dengan sensor jarak)."],
    s3b: ["Press the yellow button, pick the microcontroller, press Connect, then Install.", "Tekan tombol kuning, pilih mikrokontrolernya, tekan Connect, lalu Install."],
    s3c: ["Unplug it and do the same for the other detbmx_laser.", "Cabut, lalu lakukan hal yang sama untuk detbmx_laser yang satunya."],
    installCp: ["Load a detbmx_laser", "Isi program sebuah detbmx_laser"],
    stepDone: ["I finished this step", "Saya sudah selesai dengan langkah ini"],
    stepLocked: ["Locked. Finish step {l} first.", "Terkunci. Selesaikan langkah {l} dulu."],
    stepLoaded: ["Loaded: {n} of {total}", "Terpasang: {n} dari {total}"],
    stepsCount: ["{n} of {total} steps done", "{n} dari {total} langkah selesai"],
    stepsReset: ["Start over", "Mulai dari awal"],
    s3Locked: ["Do part B first: detbmx_laser need the address of detbmx_timer.", "Kerjakan bagian B dulu: detbmx_laser membutuhkan alamat detbmx_timer."],
    s3Ready: ["Ready. These detbmx_laser will talk to detbmx_timer {mac}.", "Siap. detbmx_laser ini akan berbicara dengan detbmx_timer {mac}."],
    // ---- step C: the checkpoint's settings ----
    setTitle: ["detbmx_laser settings", "Pengaturan detbmx_laser"],
    setMin: ["Target from (cm)", "Target dari (cm)"],
    setMax: ["Target to (cm)", "Target sampai (cm)"],
    setPct: ["Trigger (%)", "Pemicu (%)"],
    setHelp: ["Automatic sets the trigger margin itself (at least 10 cm). Untick it for a fixed percentage: higher is more sensitive.", "Otomatis mengatur sendiri selisih pemicu (minimal 10 cm). Hilangkan centang untuk persentase tetap: makin tinggi makin peka."],
    setExample: ["Example: target at {board} cm, so a rider closer than {limit} cm counts.", "Contoh: target di {board} cm, jadi pembalap yang lebih dekat dari {limit} cm dihitung."],
    setAuto: ["Automatic trigger distance (recommended)", "Jarak picu otomatis (disarankan)"],
    setExampleAuto: ["Example: target at {board} cm, so a rider closer than about {limit} cm counts.", "Contoh: target di {board} cm, jadi pembalap yang lebih dekat dari sekitar {limit} cm dihitung."],
    setDefault: ["Use the defaults (30, 180, automatic)", "Pakai nilai bawaan (30, 180, otomatis)"],
    idleLabel: ["Sleep after", "Tidur setelah"],
    idle15: ["15 minutes", "15 menit"], idle30: ["30 minutes", "30 menit"], idle60: ["1 hour", "1 jam"],
    idleHelp: ["Sleep saves battery. Switch off and on to wake it. It never sleeps on USB.", "Tidur menghemat baterai. Matikan lalu nyalakan untuk membangunkannya. Tidak tidur saat USB."],
    setBadNumber: ["Type a whole number in all three boxes.", "Isi ketiga kotak dengan angka bulat."],
    setBadRange: ["The distances must be between 10 and 250 cm.", "Jarak harus antara 10 dan 250 cm."],
    setBadOrder: ["The first distance must be smaller than the second.", "Jarak pertama harus lebih kecil dari yang kedua."],
    setBadPct: ["The percentage must be between 10 and 95.", "Persentase harus antara 10 dan 95."],
    setFix: ["Fix the settings above to install.", "Perbaiki pengaturan di atas untuk bisa menginstal."],

    // ---- the consoles ----
    conTitle: ["See what each microcontroller is doing", "Lihat apa yang dilakukan tiap mikrokontroler"],
    conIntro: ["Plug in by USB and press Connect to see the log. The microcontroller may restart.", "Colok lewat USB dan tekan Connect untuk melihat log. Mikrokontroler bisa restart."],
    conNoSerial: ["The console needs Chrome or Edge on a computer.", "Konsol membutuhkan Chrome atau Edge di komputer."],
    conHide: ["Hide the lines that repeat every second", "Sembunyikan baris yang berulang tiap detik"],
    conSaveAll: ["Save all logs", "Simpan semua log"],
    conDisplay: ["Display", "Layar"], conCp1: ["detbmx_laser 1", "detbmx_laser 1"], conCp2: ["detbmx_laser 2", "detbmx_laser 2"],
    conConnect: ["Connect", "Hubungkan"], conDisconnect: ["Disconnect", "Putuskan"],
    conClear: ["Clear", "Kosongkan"], conSave: ["Save log", "Simpan log"], conSend: ["Send", "Kirim"],
    conOn: ["connected", "terhubung"], conOff: ["not connected", "belum terhubung"],
    conReset: ["Reset detbmx_timer", "Reset detbmx_timer"], conMode: ["Next mode", "Mode berikutnya"],
    conShow: ["Show settings", "Lihat pengaturan"], conLearn: ["Measure distance again", "Ukur ulang jarak"], conApply: ["Save the settings", "Simpan pengaturan"],
    conHelpDisplay: ["You can also type: r = reset detbmx_timer, m = next mode.", "Kamu juga bisa mengetik: r = reset detbmx_timer, m = mode berikutnya."],
    conHelpCp: ["Type: set 30 180 70 (target from, to, percent), c (measure again), ? (show settings).", "Ketik: set 30 180 70 (target dari, sampai, persen), c (ukur ulang), ? (lihat pengaturan)."],
    conConnected: ["Connected. Waiting for the microcontroller…", "Terhubung. Menunggu mikrokontroler…"],
    conDisconnected: ["Disconnected.", "Diputuskan."],
    conClosed: ["The USB connection was closed.", "Sambungan USB terputus."],
    conForInstall: ["Disconnected, so the installer can use the port.", "Diputuskan, supaya pemasang bisa memakai portnya."],
    conBusy: ["Could not open this port. Is it open elsewhere?", "Port ini tidak bisa dibuka. Apakah sedang dipakai di tempat lain?"],
    conWrongDisplay: ["This looks like a detbmx_laser, not detbmx_timer. Disconnect and pick another port.", "Ini sepertinya detbmx_laser, bukan detbmx_timer. Putuskan lalu pilih port lain."],
    conWrongCp: ["This looks like detbmx_timer, not a detbmx_laser. Disconnect and pick another port.", "Ini sepertinya detbmx_timer, bukan detbmx_laser. Putuskan lalu pilih port lain."],
    conBadSettings: ["Fix the settings first.", "Perbaiki dulu pengaturannya."],
    conOtherAddress: ["This detbmx_timer has another address than step B. If it is yours, read it again in step B and reload detbmx_laser.", "detbmx_timer ini beralamat lain dari langkah B. Kalau ini milikmu, baca lagi di langkah B dan isi ulang detbmx_laser."],
    hButton: ["The button reads as pressed. Check the wires; on a 4-leg button use two diagonal legs.", "Tombol terbaca ditekan. Cek kabelnya; pada tombol 4 kaki pakai dua kaki diagonal."],
    hStart: ["detbmx_timer started.", "detbmx_timer mulai."],
    hFinish: ["detbmx_timer stopped: this is the race time.", "detbmx_timer berhenti: ini waktu balapnya."],
    hOffline: ["detbmx_timer hears nothing from this detbmx_laser. Is it on? Was it loaded with the address of detbmx_timer?", "detbmx_timer tidak mendengar detbmx_laser ini. Sudah menyala? Apakah diisi dengan alamat detbmx_timer?"],
    hRange: ["Not ready: its target has not stood still in range for 5 seconds. Hold it still, or move it.", "Belum siap: targetnya belum diam dalam jangkauan selama 5 detik. Tahan diam, atau geser."],
    hFault: ["detbmx_laser cannot read its distance sensor. Check the four wires.", "detbmx_laser tidak bisa membaca sensor jaraknya. Periksa keempat kabelnya."],
    hVersion: ["One microcontroller has another version of the program. Install all three again.", "Ada mikrokontroler dengan versi program yang lain. Instal ulang ketiganya."],
    hRadio: ["The radio did not start. Press RESET on the microcontroller, or install it again.", "Radio tidak menyala. Tekan RESET di mikrokontroler, atau instal ulang."],
    hNoAnswer: ["detbmx_timer does not receive this detbmx_laser. Is it on, and close enough?", "detbmx_timer tidak menerima detbmx_laser ini. Apakah menyala dan cukup dekat?"],
    hNoSensor: ["The distance sensor does not answer. Check its wires: 3V3, GND, SDA 8, SCL 9.", "Sensor jarak tidak menjawab. Periksa kabelnya: 3V3, GND, SDA 8, SCL 9."],
    hSleep: ["Nothing happened for the chosen time, so it went to sleep. Switch it off and on to wake it.", "Tidak ada kegiatan selama waktu yang dipilih, jadi ia tidur. Matikan lalu nyalakan untuk membangunkannya."],
    hSensorLost: ["The sensor stopped answering. Check for a loose wire.", "Sensor berhenti menjawab. Periksa kabel yang longgar."],
    hTrigger: ["A crossing was seen and sent to the display.", "Lintasan terdeteksi dan dikirim ke layar."],
    hReady: ["This detbmx_laser is ready. A rider counts when closer than the second number.", "detbmx_laser ini siap. Pembalap dihitung bila lebih dekat dari angka kedua."],
    hNotReady: ["No target in place: it cannot start or stop detbmx_timer until the target stands still for 5 seconds.", "Tak ada target: ia tak bisa memulai atau menghentikan detbmx_timer sampai target diam 5 detik."],
    hRefused: ["Those settings are not possible, so nothing was changed.", "Pengaturan itu tidak bisa, jadi tidak ada yang diubah."],
    hNotRegistered: ["This detbmx_laser has no detbmx_timer address. It still works, but any detbmx_timer can hear it.", "detbmx_laser ini tidak punya alamat detbmx_timer. Tetap bekerja, tapi detbmx_timer mana pun bisa mendengarnya."],
    unsupported: ["Open this page in Chrome or Edge on a computer.", "Buka halaman ini di Chrome atau Edge di komputer."],
    needHttps: ["Open this page from its https address, not from a file.", "Buka halaman ini lewat alamat https-nya, bukan dari file."],
    whyAddr: ["Without the address, detbmx_laser talks to any detbmx_timer nearby. Replaced the detbmx_timer? Redo all three parts.", "Tanpa alamat, detbmx_laser berbicara dengan detbmx_timer mana pun di dekatnya. detbmx_timer diganti? Ulangi ketiga bagian."],
    sameDay: ["Load all three microcontrollers from this page, so they all run the same version.", "Isi ketiga mikrokontroler dari halaman ini, supaya semuanya memakai versi yang sama."],
    noPort: ["Not in the list? Use a USB data cable. Some need a driver (CP210x or CH340). Still failing: hold BOOT while plugging in.", "Tidak ada di daftar? Pakai kabel USB data. Sebagian butuh driver (CP210x atau CH340). Masih gagal: tahan BOOT saat mencolok."],
    workedTitle: ["How do I know it worked?", "Bagaimana tahu berhasil?"],
    worked1: ["detbmx_timer: all segments light up for 1½ seconds, then blink until both detbmx_laser are ready.", "detbmx_timer: semua segmen menyala 1,5 detik, lalu berkedip sampai kedua detbmx_laser siap."],
    worked2: ["detbmx_laser: switch on near detbmx_timer, aim at a target 30 cm to 1.8 m away. Its half of the display stops blinking in about 5 seconds.", "detbmx_laser: nyalakan di dekat detbmx_timer, arahkan ke target sejauh 30 cm sampai 1,8 m. Separuh layarnya berhenti berkedip dalam sekitar 5 detik."],
    installTech: ["You can also build with PlatformIO: pio run -e display -t upload and pio run -e checkpoint -t upload (see the README on GitHub). Microcontroller not found? Hold BOOT, press and release RESET, release BOOT, try again.", "Bisa juga dibuild dengan PlatformIO: pio run -e display -t upload dan pio run -e checkpoint -t upload (lihat README di GitHub). Mikrokontroler tak ditemukan? Tahan BOOT, tekan dan lepas RESET, lepas BOOT, coba lagi."],
    pairTech: ["The page writes the address into a small reserved area of the detbmx_laser memory (peer, at 0x310000); detbmx_laser sends its radio packets only to it. Without an address it broadcasts to any detbmx_timer. Without the installer, type p 7C:DF:A1:00:42:18 in the serial monitor, or build with -DTIMER_MAC. The settings are stored in the same area.", "Halaman menulis alamat ke area kecil khusus di memori detbmx_laser (peer, di 0x310000); detbmx_laser mengirim paket radionya hanya ke sana. Tanpa alamat, ia menyiarkan ke detbmx_timer mana pun. Tanpa installer, ketik p 7C:DF:A1:00:42:18 di serial monitor, atau build dengan -DTIMER_MAC. Pengaturannya disimpan di area yang sama."],

    // ---- 3. set up ----
    placeTitle: ["Put it beside the track", "Pasang di samping lintasan"],
    figAlt: ["Top view of the track with detbmx_laser, targets and display.", "Tampak atas lintasan dengan detbmx_laser, target, dan layar."],
    figCp: ["detbmx_laser", "detbmx_laser"], figBoard: ["Target", "Target"], figDist: ["0.3 – 1.8 m", "0,3 – 1,8 m"],
    figStart: ["1st beam: the clock starts", "Sinar 1: waktu mulai"], figStop: ["2nd beam: the clock stops", "Sinar 2: waktu berhenti"],
    figDisplay: ["detbmx_timer", "detbmx_timer"], figRider: ["rider", "pembalap"],
    pl1: ["Put one detbmx_laser at each end, beside the track.", "Taruh satu detbmx_laser di tiap ujung, di samping lintasan."],
    pl2: ["Across the track, put a flat, light target <b>30 cm to 1.8 m</b> away.", "Di seberang lintasan, taruh target datar berwarna terang sejauh <b>30 cm sampai 1,8 m</b>."],
    pl3: ["Aim the sensor straight at the target, at wheel or body height.", "Arahkan sensor lurus ke target, setinggi roda atau badan."],
    pl4: ["Switch on detbmx_laser. Move the target until its half of the display stops blinking. It must stand still <b>5 seconds</b>.", "Nyalakan detbmx_laser. Geser target sampai separuh layarnya berhenti berkedip. Target harus diam <b>5 detik</b>."],
    pl5: ["Switch the display on where everyone can see it.", "Nyalakan layar di tempat yang terlihat semua orang."],
    pl6: ["Keep strong sun off the target and sensor.", "Jauhkan sinar matahari kuat dari target dan sensor."],
    readTitle: ["Read the display", "Baca layarnya"],
    readIntro: ["Each half of the display is one detbmx_laser. A half that blinks is not ready.", "Tiap separuh layar adalah satu detbmx_laser. Separuh yang berkedip berarti belum siap."],
    rdy: ["Nothing blinks. Everything is ready. Go!", "Tidak ada yang berkedip. Semuanya siap. Jalan!"],
    rd1: ["Digits 1–2 blink: detbmx_laser 1 is not ready.", "Angka 1–2 berkedip: detbmx_laser 1 belum siap."],
    rd2: ["Digits 3–4 blink: detbmx_laser 2 is not ready.", "Angka 3–4 berkedip: detbmx_laser 2 belum siap."],
    rdAll: ["All blink: not ready yet. Normal right after switching on.", "Semua berkedip: belum siap. Wajar tepat setelah dinyalakan."],
    whichOne: ["“1” is the one you switch on first. The numbers do not mean start or finish.", "“1” adalah yang kamu nyalakan lebih dulu. Nomor tidak berarti start atau finis."],
    whyTitle: ["Why is it blinking?", "Kenapa berkedip?"],
    whyIntro: ["One screen shows detbmx_laser <b>1</b> and <b>2</b>, each with a letter.", "Satu layar menampilkan detbmx_laser <b>1</b> dan <b>2</b>, masing-masing dengan huruf."],
    lOk: ["<b>o</b> = ready.", "<b>o</b> = siap."],
    lOff: ["<b>-</b> = no signal. Is it switched on, and close enough?", "<b>-</b> = tidak ada sinyal. Sudah menyala dan cukup dekat?"],
    lFault: ["<b>E</b> = no sensor found. Check the 4 sensor wires.", "<b>E</b> = sensor tidak ditemukan. Cek 4 kabel sensor."],
    lRange: ["<b>r</b> = no target. Hold the target still for 5 seconds, 30 cm to 1.8 m away.", "<b>r</b> = tidak ada target. Tahan target diam 5 detik, sejauh 30 cm sampai 1,8 m."],
    warnOnly: ["A blinking half cannot start or stop detbmx_timer.", "Separuh yang berkedip tak bisa memulai atau menghentikan detbmx_timer."],
    placeTech: ["Ready = connected, sensor working, and a target that stood still for 5 seconds within range (30 to 180 cm unless set in step 2). A rider counts when closer than the target by a margin: automatic (at least 10 cm) or the percentage from step 2. A moved target needs 5 still seconds again. A crossing must last about 0.1 s.", "Siap = tersambung, sensor bekerja, dan ada target yang diam 5 detik dalam jangkauan (30 sampai 180 cm kecuali diatur di langkah 2). Pembalap dihitung kalau lebih dekat dari target dengan selisih tertentu: otomatis (minimal 10 cm) atau persentase dari langkah 2. Target yang bergeser perlu diam 5 detik lagi. Satu lintasan harus berlangsung sekitar 0,1 dtk."],

    // ---- 4. race ----
    raceTitle: ["Run a race", "Jalankan balapan"],
    rc1: ["Wait until nothing blinks.", "Tunggu sampai tidak ada yang berkedip."],
    rc2: ["Go through any detbmx_laser. The clock starts.", "Lewati salah satu detbmx_laser. Waktu mulai berjalan."],
    rc3: ["Go through the other one. detbmx_timer stops and shows your time.", "Lewati yang satunya. detbmx_timer berhenti dan menampilkan waktumu."],
    rc4: ["Next rider: go through a detbmx_laser at least 3 s after the finish. detbmx_timer restarts.", "Pembalap berikutnya: lewati detbmx_laser minimal 3 dtk setelah finis. detbmx_timer mulai lagi."],
    eitherWay: ["Either detbmx_laser can be the start.", "detbmx_laser mana pun bisa jadi start."],
    btnTitle: ["The button", "Tombolnya"],
    btnTap: ["Tap", "Tekan sebentar"], btnTapDo: ["Reset: cancels the race. Not needed between riders.", "Reset: membatalkan balapan. Tak perlu di antara pembalap."],
    btnHold: ["Hold for 1½ seconds", "Tahan 1,5 detik"], btnHoldDo: ["Next mode (see below).", "Mode berikutnya (lihat di bawah)."],
    modesTitle: ["The three modes", "Tiga mode"],
    modeP1: ["Stopwatch", "Stopwatch"], modeP1d: ["Counts up: 12.34 seconds, then minutes like 1:40.", "Menghitung naik: 12,34 detik, lalu menit seperti 1:40."],
    modeP2: ["Countdown", "Hitung mundur"], modeP2d: ["Counts down from 5:00. Blinks 0.00 at the end.", "Menghitung mundur dari 5:00. Berkedip 0,00 di akhir."],
    modeP3: ["Test", "Tes"], modeP3d: ["Every digit counts 0 to 9: a display test.", "Tiap angka menghitung 0 sampai 9: uji layar."],
    modeNote: ["The display shows P1, P2 or P3 for a moment.", "Layar menampilkan P1, P2, atau P3 sebentar."],
    batTitle: ["Batteries", "Baterai"],
    batIntro: ["Before a race the display shows each battery, like <b>b0:85</b>: detbmx_timer (0) or detbmx_laser (1, 2), then the percent. <b>--</b> means no reading.", "Sebelum balapan, layar menampilkan tiap baterai, seperti <b>b0:85</b>: detbmx_timer (0) atau detbmx_laser (1, 2), lalu persennya. <b>--</b> berarti tidak terbaca."],
    batLow: ["Below 15 % the screen blinks: charge it.", "Di bawah 15 % layarnya berkedip: isi daya."],
    batNone: ["detbmx_laser 1: no reading (off, or no battery).", "detbmx_laser 1: tidak terbaca (mati, atau tanpa baterai)."],
    batScreen: ["Battery of detbmx_timer: 85 %.", "Baterai detbmx_timer: 85 %."],
    chargeTitle: ["Before race day", "Sebelum hari balapan"],
    charge1: ["Charge all three batteries.", "Isi daya ketiga baterai."],
    charge2: ["Switch everything on and check that nothing blinks.", "Nyalakan semuanya dan periksa bahwa tidak ada yang berkedip."],
    charge3: ["Switch everything off after the race.", "Matikan semuanya setelah balapan."],

    // ---- help ----
    helpTitle: ["Something is wrong? Look here", "Ada masalah? Lihat di sini"],
    p1: ["The display stays dark", "Layar tetap gelap"],
    s1: ["The big display needs its own power. Check its GND joins the ESP32-C3's GND and DATA, CLK, LATCH are on the right pins.", "Layar besar butuh daya sendiri. Cek GND-nya tersambung ke GND ESP32-C3 dan DATA, CLK, LATCH di pin yang benar."],
    p2: ["The whole display blinks", "Seluruh layar berkedip"],
    s2: ["No detbmx_laser is ready. Switch them on, keep them near detbmx_timer, and hold each target still for 5 seconds.", "Belum ada detbmx_laser yang siap. Nyalakan, dekatkan ke detbmx_timer, dan tahan tiap target diam 5 detik."],
    p3: ["Half of the display blinks", "Separuh layar berkedip"],
    s3: ["That detbmx_laser is not ready. See the letter after its number on the first screen: - E or r (step 3).", "detbmx_laser itu belum siap. Lihat huruf setelah nomornya di layar pertama: - E atau r (langkah 3)."],
    p4: ["The clock starts by itself", "Waktu mulai sendiri"],
    s4: ["Something crossed a sensor, or a target moved. Keep people, flags and grass out of the beam, then press the button on detbmx_timer once.", "Ada yang melintas di depan sensor, atau target bergeser. Jauhkan orang, bendera, dan rumput dari sinar, lalu tekan tombol detbmx_timer sekali."],
    p5: ["The clock does not start", "Waktu tidak mau mulai"],
    s5: ["Pass between the sensor and its target and check nothing blinks. A very fast, thin thing can be missed.", "Lewati antara sensor dan targetnya, pastikan tak ada yang berkedip. Benda yang sangat cepat dan tipis bisa terlewat."],
    p6: ["It starts but never stops", "Mulai tapi tidak pernah berhenti"],
    s6: ["The other detbmx_laser does not reach detbmx_timer. Check it is on and close, and shows o.", "detbmx_laser yang lain tidak sampai ke detbmx_timer. Cek menyala, cukup dekat, dan menampilkan o."],
    p7: ["A battery screen blinks", "Tampilan baterai berkedip"],
    s7: ["That battery is below 15 % (about 11.1 V). b0 = detbmx_timer, b1 and b2 = detbmx_laser. Charge it.", "Baterai itu di bawah 15 % (sekitar 11,1 V). b0 = detbmx_timer, b1 dan b2 = detbmx_laser. Isi daya."],
    p8: ["A battery shows -- or 0", "Baterai menunjukkan -- atau 0"],
    s8: ["-- = no reading: detbmx_laser is off, has no battery meter, or no battery. 0 = empty pack (under about 10 V).", "-- = tidak terbaca: detbmx_laser mati, tanpa pengukur baterai, atau tanpa baterai. 0 = baterai kosong (di bawah sekitar 10 V)."],
    p9: ["The numbers look scrambled", "Angkanya terlihat acak"],
    s9: ["Your display may be a different kind. Ask a technical helper (see the README).", "Layarmu mungkin jenis lain. Tanya pendamping teknis (lihat README)."],
    p10: ["The Install button does nothing", "Tombol Install tidak berfungsi"],
    s10: ["Use Chrome or Edge on a computer, from the page’s https address.", "Pakai Chrome atau Edge di komputer, dari alamat https halaman ini."],
    p11: ["A detbmx_laser never reaches detbmx_timer", "detbmx_laser tidak pernah sampai ke detbmx_timer"],
    s11: ["Its address may be wrong, or the detbmx_timer was replaced: do step 2 again.", "Alamatnya mungkin salah, atau detbmx_timer diganti: ulangi langkah 2."],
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
  function pn(html) { return html.replace(/detbmx_(?:gate|lights|timer|laser)/g, '<span class="pn">$&</span>'); }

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
