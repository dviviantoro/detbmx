/* The words of the "lights & signals" page, in two languages: key: [English, Bahasa Indonesia].
   Loaded after i18n.js; it adds to the same dictionary. Keys start with sg_. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App || !App.T) return;

  var S = {
    navSignals: ["Lights", "Arti lampu"],
    sg_link: ["Every light, sound and screen explained →", "Arti semua lampu, suara, dan layar →"],
    sg_kicker: ["Race-day reference", "Panduan hari balapan"],
    sg_title: ["What is it telling you?", "Apa yang ia katakan?"],
    sg_lead: ["Every light, ring, sound and screen of the gate set and the timer set: what it means and what to do.",
              "Setiap lampu, cincin, suara, dan layar dari set gerbang dan set timer: artinya dan yang harus dilakukan."],
    sg_tabGate: ["Gate set", "Set gerbang"],
    sg_tabTimer: ["Timer set", "Set timer"],

    // ---------------- gate set: ready ----------------
    sg_readyTitle: ["Ready to race", "Siap balapan"],
    sg_readyGate: ["Both gate controllers show this, each light shows three LEDs on each of its top two rings (role on top: white for the master, blue for the slave; cyan below it for ready) and the two batteries on the rings below, and both gates are held. Press the master’s pedal.", "Kedua pengendali gerbang menampilkan ini, tiap lampu menyalakan tiga LED di masing-masing dari dua cincin teratas (peran di paling atas: putih untuk master, biru untuk slave; cyan di bawahnya tanda siap) dan dua baterai di cincin di bawahnya, dan kedua gerbang tertahan. Injak pedal master."],
    sg_rMaster: ["Master", "Master"], sg_rSlave: ["Slave", "Slave"],
    sg_rNoMaster: ["Green, green, green: no master yet, nothing starts. Hold one pedal for 3 seconds.", "Hijau, hijau, hijau: belum ada master, tidak ada yang mulai. Tahan satu pedal 3 detik."],
    sg_rAlone: ["Green, green, yellow: a gate used on its own. That is ready too.", "Hijau, hijau, kuning: gerbang yang dipakai sendiri. Itu juga siap."],

    // ---------------- gate set: the three lights ----------------
    sg_ledsTitle: ["The three lights on a gate controller", "Tiga lampu di pengendali gerbang"],
    sg_ledsIntro: ["Read them left to right. At switch-on all three show red, then green, then blue: that is only the test.",
                   "Baca dari kiri ke kanan. Saat dinyalakan ketiganya menampilkan merah, hijau, lalu biru: itu hanya uji."],
    sg_col1: ["1 · Battery", "1 · Baterai"], sg_col2: ["2 · Its light indicator", "2 · Indikator lampunya"], sg_col3: ["3 · Gate", "3 · Gerbang"],
    sg_b_good: ["<b>Green</b> 11.4 V or more. Ready.", "<b>Hijau</b> 11,4 V atau lebih. Siap."],
    sg_b_mid: ["<b>Yellow</b> 10.8 to 11.4 V. Charge after racing.", "<b>Kuning</b> 10,8 sampai 11,4 V. Isi setelah balapan."],
    sg_b_low: ["<b>Red</b> 10.2 to 10.8 V. Charge soon.", "<b>Merah</b> 10,2 sampai 10,8 V. Segera isi."],
    sg_b_crit: ["<b>Blinking red</b> below 10.2 V. Charge now: a flat battery lets the gate go.", "<b>Merah berkedip</b> di bawah 10,2 V. Isi sekarang: baterai habis melepas gerbang."],
    sg_b_none: ["<b>Purple</b> no reading (below 5 V). Check the divider wire to GPIO0.", "<b>Ungu</b> tidak terbaca (di bawah 5 V). Periksa kabel pembagi tegangan ke GPIO0."],
    sg_l_ok: ["<b>Green</b> its light answers.", "<b>Hijau</b> lampunya menjawab."],
    sg_l_lost: ["<b>Red</b> not answering, or not paired. The gate still drops, but no light: check its power, the distance and the pairing.",
                "<b>Merah</b> tidak menjawab, atau belum dipasangkan. Gerbang tetap jatuh, tapi tanpa lampu: periksa daya, jarak, dan pemasangannya."],
    sg_l_unk: ["<b>Purple</b> not checked yet. Wait a second.", "<b>Ungu</b> belum diperiksa. Tunggu sebentar."],
    sg_g_master: ["<b>White</b> master. Its pedal starts both gates.", "<b>Putih</b> master. Pedalnya memulai kedua gerbang."],
    sg_g_slave: ["<b>Blue</b> slave. Its own pedal does nothing.", "<b>Biru</b> slave. Pedalnya sendiri tidak berbuat apa-apa."],
    sg_g_nomaster: ["<b>Green</b> the other controller is heard, no master yet. Hold one pedal for 3 s.", "<b>Hijau</b> pengendali lain terdengar, belum ada master. Tahan satu pedal 3 dtk."],
    sg_g_alone: ["<b>Yellow</b> no other controller heard. The pedal starts this gate only. Two gates? Check the cable.", "<b>Kuning</b> tidak ada pengendali lain. Pedal hanya memulai gerbang ini. Pakai dua gerbang? Periksa kabelnya."],
    sg_g_wait: ["<b>Purple</b> just switched on, nothing heard yet. Wait 5 s.", "<b>Ungu</b> baru menyala, belum ada yang terdengar. Tunggu 5 dtk."],
    sg_g_fault: ["<b>Blinking red</b> sound fault. It will not start and keeps the gate held: load the program again.", "<b>Merah berkedip</b> gangguan suara. Ia tidak mau mulai dan tetap menahan gerbang: isi programnya lagi."],

    // ---------------- gate set: sounds ----------------
    sg_soundTitle: ["What you hear", "Yang terdengar"],
    sg_play: ["▶ Play", "▶ Putar"],
    sg_s_ready: ["“Ready” voice", "Suara “siap”"],
    sg_s_ready_d: ["A run has started, about 5½ seconds. Riders get set. A random 2 to 6 s wait follows.", "Lari dimulai, sekitar 5½ detik. Pembalap bersiap. Lalu tunggu acak 2 sampai 6 dtk."],
    sg_s_go: ["“Go” tones", "Nada “go”"],
    sg_s_go_d: ["The gate drops on the long tone, and its light starts at the same moment.", "Gerbang jatuh di nada panjang, dan lampunya menyala pada saat yang sama."],
    sg_s_master: ["“I am master”", "“I am master”"],
    sg_s_master_d: ["This controller’s pedal was held 3 s. It is in charge now.", "Pedal pengendali ini ditahan 3 dtk. Sekarang ia yang memimpin."],
    sg_s_slave: ["“I am slave”", "“I am slave”"],
    sg_s_slave_d: ["Another controller became the master. Said 1 s after it.", "Pengendali lain jadi master. Diucapkan 1 dtk setelahnya."],
    sg_s_none: ["Too quiet? Each press of volume up is one step louder. With a sound fault the third light blinks red.", "Terlalu pelan? Tiap tekan volume naik satu tingkat lebih keras. Kalau gangguan suara, lampu ketiga berkedip merah."],

    // ---------------- gate set: the light rings ----------------
    sg_ringTitle: ["The light indicator’s four rings", "Empat cincin indikator lampu"],
    sg_ringIntro: ["Green on top, then yellow, yellow, and red at the bottom. At the start they light from the bottom up. Between starts the rings are a status panel: the role on top and ready to start below it, three LEDs each, then the light’s battery and, at the bottom, the gate controller’s battery, each filling its ring by how full it is.", "Hijau paling atas, lalu kuning, kuning, dan merah paling bawah. Saat start menyala dari bawah ke atas. Di antara start, cincin menjadi panel status: peran di paling atas dan siap start di bawahnya, masing-masing tiga LED, lalu baterai lampu dan, di paling bawah, baterai pengendali gerbang, masing-masing mengisi cincinnya sesuai isinya."],
    sg_t_boot: ["Switched on", "Saat dinyalakan"],
    sg_t_boot_d: ["The rings come on one by one and go off: all four work. Then the status panel appears.", "Cincin menyala satu per satu lalu padam: keempatnya berfungsi. Lalu panel status muncul."],
    sg_t_start: ["Start", "Start"],
    sg_t_start_d: ["As its gate drops: from the bottom up, red, yellow, yellow, green, 0.1 s apart. On for 5 s, then dark.", "Saat gerbangnya jatuh: dari bawah ke atas, merah, kuning, kuning, hijau, selang 0,1 dtk. Menyala 5 dtk, lalu padam."],
    sg_t_check: ["Battery gauges", "Pengukur baterai"],
    sg_t_check_d: ["The two battery rings show this all the time: more LEDs = fuller, all 12 = full. Holding both volume buttons of the controller adds only a purple bottom ring if the controller is silent.", "Dua cincin baterai selalu menampilkan ini: makin banyak LED = makin penuh, ke-12 = penuh. Menahan kedua tombol volume pengendali hanya menambah cincin bawah ungu kalau pengendali tidak terdengar."],
    sg_t_idle: ["Waiting for a start", "Menunggu start"],
    sg_t_idle_d: ["White master and cyan ready on top, then both batteries as green gauges. A light that is switched off is completely dark.", "Putih master dan cyan siap di atas, lalu kedua baterai sebagai pengukur hijau. Lampu yang mati gelap sepenuhnya."],
    sg_t_status: ["What the controller is doing", "Apa yang dilakukan pengendali"],
    sg_t_status_d: ["Ring 1 is the role: white master, blue slave, green no master yet, yellow no other controller. Ring 2 is readiness: cyan ready, purple just switched on, blinking red sound fault, blinking purple the controller is not heard. Everything is dark during a start.", "Cincin 1 adalah peran: putih master, biru slave, hijau belum ada master, kuning tidak ada pengendali lain. Cincin 2 adalah kesiapan: cyan siap, ungu baru menyala, merah berkedip gangguan suara, ungu berkedip pengendali tidak terdengar. Semuanya gelap saat start."],
    sg_t_low: ["Low battery", "Baterai rendah"],
    sg_t_low_d: ["That ring is red and nearly empty of LEDs. Bottom = controller, above = light. Charge soon.", "Cincin itu merah dan hanya sedikit LED yang menyala. Bawah = pengendali, atasnya = lampu. Segera isi."],
    sg_t_crit: ["Nearly empty", "Hampir habis"],
    sg_t_crit_d: ["One red LED blinks. Charge now.", "Satu LED merah berkedip. Isi sekarang."],
    sg_t_none: ["No reading", "Tidak terbaca"],
    sg_t_none_d: ["3 purple LEDs. Above: the light’s battery wire to GPIO0. Bottom: during a check, the controller is off or out of range.", "3 LED ungu. Atas: kabel baterai lampu ke GPIO0. Bawah: saat cek, pengendali mati atau di luar jangkauan."],
    sg_gaugeTitle: ["Reading a battery ring", "Membaca cincin baterai"],
    sg_gauge_n: ["LEDs lit", "LED menyala"], sg_gauge_v: ["Battery", "Baterai"], sg_gauge_c: ["Colour", "Warna"],
    sg_green: ["Green", "Hijau"], sg_yellow: ["Yellow", "Kuning"], sg_red: ["Red", "Merah"], sg_redBlink: ["Blinking red", "Merah berkedip"],
    sg_orMore: ["12.6 V or more", "12,6 V atau lebih"],
    sg_about: ["about {v} V", "sekitar {v} V"],
    sg_below: ["below {v} V", "di bawah {v} V"],

    // ---------------- timer set ----------------
    sg_tReadyIntro: ["Before a race the display shows these screens one after another. <b>Ready</b> means nothing blinks, no dot blinks, and both checkpoints show <b>o</b>.",
                     "Sebelum balapan layar menampilkan layar-layar ini bergantian. <b>Siap</b> artinya tidak ada yang berkedip, tidak ada titik berkedip, dan kedua pos menunjukkan <b>o</b>."],
    sg_c_link: ["Checkpoint 1 and 2: both ready (o).", "Pos 1 dan 2: keduanya siap (o)."],
    sg_c_b0: ["Battery of the display unit: 85 %.", "Baterai unit layar: 85 %."],
    sg_c_b1: ["Battery of checkpoint 1: 90 %.", "Baterai pos 1: 90 %."],
    sg_c_b2: ["Battery of checkpoint 2: full (FU).", "Baterai pos 2: penuh (FU)."],
    sg_c_time: ["Waiting at zero. Ride!", "Menunggu di nol. Gas!"],

    sg_scrTitle: ["Screen by screen", "Layar demi layar"],
    sg_d_lamp: ["<b>Switch-on test</b>, 1.5 s: every segment should light.", "<b>Uji saat dinyalakan</b>, 1,5 dtk: semua segmen harus menyala."],
    sg_d_ok: ["<b>o</b> checkpoint ready.", "<b>o</b> pos siap."],
    sg_d_off: ["<b>-</b> no signal for 3.5 s: off, flat or out of range.", "<b>-</b> tidak ada sinyal 3,5 dtk: mati, habis, atau di luar jangkauan."],
    sg_d_fault: ["<b>E</b> its distance sensor does not work: check its wires.", "<b>E</b> sensor jaraknya tidak berfungsi: periksa kabelnya."],
    sg_d_range: ["<b>r</b> what it looks at is not 1.5 to 2 m away: aim it again.", "<b>r</b> benda yang dilihatnya tidak 1,5 sampai 2 m: arahkan ulang."],
    sg_d_bat: ["<b>b0:85</b> battery: 0 = display unit, 1 and 2 = checkpoints; 85 %. <b>FU</b> = full. The page blinks below 15 % (about 11.1 V).", "<b>b0:85</b> baterai: 0 = unit layar, 1 dan 2 = pos; 85 %. <b>FU</b> = penuh. Layar ini berkedip di bawah 15 % (sekitar 11,1 V)."],
    sg_d_zero: ["<b>Ready</b>, stopwatch mode.", "<b>Siap</b>, mode stopwatch."],
    sg_d_count: ["<b>Ready</b>, countdown mode: 5 minutes.", "<b>Siap</b>, mode hitung mundur: 5 menit."],
    sg_d_run: ["<b>Running</b> or <b>finished</b> (it stops): seconds and hundredths.", "<b>Berjalan</b> atau <b>selesai</b> (berhenti): detik dan perseratus."],
    sg_d_long: ["From 100 s on: minutes and seconds.", "Mulai 100 dtk: menit dan detik."],
    sg_d_up: ["<b>Blinking 00.00</b>: the countdown is over.", "<b>00.00 berkedip</b>: hitung mundur selesai."],
    sg_d_mode: ["<b>P1 / P2 / P3</b>: the mode you just chose: stopwatch, countdown, test.", "<b>P1 / P2 / P3</b>: mode yang baru dipilih: stopwatch, hitung mundur, tes."],
    sg_d_test: ["<b>Test mode</b>: all digits count 0 to 9.", "<b>Mode tes</b>: semua angka menghitung 0 sampai 9."],

    sg_blinkTitle: ["A blinking half: not ready", "Separuh berkedip: belum siap"],
    sg_h_left: ["Left half: checkpoint 1.", "Separuh kiri: pos 1."],
    sg_h_right: ["Right half: checkpoint 2.", "Separuh kanan: pos 2."],
    sg_h_both: ["Everything blinks: both.", "Semua berkedip: keduanya."],
    sg_h_note: ["It blinks on every screen before a race until the checkpoint is ready. A trigger still starts the timer, so fix it first.",
                "Berkedip di semua layar sebelum balapan sampai pos siap. Sensor yang terpicu tetap memulai timer, jadi perbaiki dulu."],

    sg_dotTitle: ["A blinking dot: low battery", "Titik berkedip: baterai hampir habis"],
    sg_dot1: ["1st dot: checkpoint 1.", "Titik ke-1: pos 1."],
    sg_dot2: ["2nd dot (it is also the colon): checkpoint 2.", "Titik ke-2 (juga titik dua): pos 2."],
    sg_dot4: ["Last dot: the display unit.", "Titik terakhir: unit layar."],
    sg_dot_note: ["Below 15 %. It shows on every screen, also during a race. Charge after the run.", "Di bawah 15 %. Muncul di semua layar, juga saat balapan. Isi setelah lari."],

    sg_tMore: ["The button and the checkpoints", "Tombol dan pos"],
    sg_btn: ["<b>Press</b> the button: reset to ready. <b>Hold 1.5 s</b>: next mode.", "<b>Tekan</b> tombol: kembali siap. <b>Tahan 1,5 dtk</b>: mode berikutnya."],
    sg_cp: ["The checkpoints have no lights of their own: the display speaks for them.", "Pos tidak punya lampu sendiri: layar yang bicara untuk mereka."]
  };

  for (var k in S) App.T[k] = S[k];
})();
