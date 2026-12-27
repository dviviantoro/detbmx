/* The words of the gate "lights" page and the timer "screens" page, in two languages: key: [English, Bahasa Indonesia].
   Loaded after i18n.js; it adds to the same dictionary. Keys start with sg_. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App || !App.T) return;

  var S = {
    navSignals: ["Lights", "Arti lampu"],
    navScreens: ["Screens", "Arti layar"],
    sg_link: ["Every light and sound explained →", "Arti semua lampu dan suara →"],
    sg_linkTimer: ["Every screen explained →", "Arti semua layar →"],
    sg_kicker: ["Race-day reference", "Panduan hari balapan"],
    sg_title: ["What is it telling you?", "Apa yang ia katakan?"],
    sg_leadGate: ["What each ring and sound means, and what to do.", "Arti tiap cincin dan suara, dan apa yang harus dilakukan."],
    sg_leadTimer: ["What each screen of the timer means, and what to do.", "Arti tiap layar timer, dan apa yang harus dilakukan."],

    // ---------------- gate set: ready ----------------
    sg_readyTitle: ["Ready to race", "Siap balapan"],
    sg_readyGate: ["Top rings: the role (white master, blue slave) and cyan = ready. Rings below: the batteries. Both gates are held. Press the master’s pedal.", "Cincin atas: peran (putih master, biru slave) dan cyan = siap. Cincin di bawahnya: baterai. Kedua gerbang tertahan. Tekan pedal master."],
    sg_rMaster: ["Master", "Master"], sg_rSlave: ["Slave", "Slave"],
    sg_rNoMaster: ["Top ring green, second ring dark: no master yet. Hold one pedal 3 seconds.", "Cincin atas hijau, cincin kedua gelap: belum ada master. Tahan satu pedal 3 detik."],
    sg_rAlone: ["Top ring yellow, second ring cyan: a gate used on its own. That is ready too.", "Cincin atas kuning, cincin kedua cyan: gerbang yang dipakai sendiri. Itu juga siap."],

    // ---------------- gate set: the three lights ----------------
    sg_ledsTitle: ["What each ring tells you", "Arti tiap cincin"],
    sg_ledsIntro: ["The rings, top to bottom. All dark during a start.", "Cincin dari atas ke bawah. Semua gelap selama start."],
    sg_col1: ["1 · Role", "1 · Peran"], sg_col2: ["2 · Ready", "2 · Siap"], sg_col3: ["3 and 4 · Batteries", "3 dan 4 · Baterai"],
    sg_b_good: ["<b>Green</b> 11.4 V or more. Ready.", "<b>Hijau</b> 11,4 V atau lebih. Siap."],
    sg_b_mid: ["<b>Yellow</b> 10.8 to 11.4 V. Charge after racing.", "<b>Kuning</b> 10,8 sampai 11,4 V. Isi setelah balapan."],
    sg_b_low: ["<b>Red</b> 10.2 to 10.8 V. Charge soon.", "<b>Merah</b> 10,2 sampai 10,8 V. Segera isi."],
    sg_b_crit: ["<b>Blinking red</b> below 10.2 V. Charge now: a flat battery lets the gate go.", "<b>Merah berkedip</b> di bawah 10,2 V. Isi sekarang: baterai habis melepas gerbang."],
    sg_b_none: ["<b>Purple</b> no reading (below 5 V). Check the divider wire to GPIO0.", "<b>Ungu</b> tidak terbaca (di bawah 5 V). Periksa kabel pembagi tegangan ke GPIO0."],
    sg_r_ok: ["<b>Cyan</b> ready to start.", "<b>Cyan</b> siap start."],
    sg_r_lost: ["<b>Blinking purple</b> the light hears no controller: check its power, the distance and the pairing.", "<b>Ungu berkedip</b> lampu tidak mendengar pengendali: periksa daya, jarak, dan pemasangannya."],
    sg_g_master: ["<b>White</b> master. Its pedal starts both gates.", "<b>Putih</b> master. Pedalnya memulai kedua gerbang."],
    sg_g_slave: ["<b>Blue</b> slave. Its own pedal does nothing.", "<b>Biru</b> slave. Pedalnya sendiri tidak berbuat apa-apa."],
    sg_g_nomaster: ["<b>Green</b> other controller heard, no master yet. Hold one pedal 3 s.", "<b>Hijau</b> pengendali lain terdengar, belum ada master. Tahan satu pedal 3 dtk."],
    sg_g_alone: ["<b>Yellow</b> other controller not heard: this pedal starts only this gate. Check the cable.", "<b>Kuning</b> pengendali lain tak terdengar: pedal ini hanya memulai gerbang ini. Cek kabelnya."],
    sg_r_new: ["<b>Purple</b> just switched on, nothing heard yet. Wait 5 s.", "<b>Ungu</b> baru menyala, belum ada yang terdengar. Tunggu 5 dtk."],
    sg_r_fault: ["<b>Blinking red</b> sound fault. It will not start and keeps the gate held: load the program again.", "<b>Merah berkedip</b> gangguan suara. Ia tidak mau mulai dan tetap menahan gerbang: isi programnya lagi."],

    // ---------------- gate set: sounds ----------------
    sg_soundTitle: ["What you hear", "Yang terdengar"],
    sg_play: ["▶ Play", "▶ Putar"],
    sg_s_ready: ["“Ready” voice", "Suara “siap”"],
    sg_s_ready_d: ["A run has started, about 5½ seconds. Riders get set. A random 1.2 to 2.7 s wait follows.", "Lari dimulai, sekitar 5½ detik. Pembalap bersiap. Lalu tunggu acak 1,2 sampai 2,7 dtk."],
    sg_s_go: ["“Go” tones", "Nada “go”"],
    sg_s_go_d: ["The light starts with the first beep. The gate drops 0.32 s later, just before green.", "Lampu mulai dengan bip pertama. Gerbang jatuh 0,32 dtk kemudian, sesaat sebelum hijau."],
    sg_s_master: ["“I am master”", "“I am master”"],
    sg_s_master_d: ["This controller’s pedal was held 3 s. It is in charge now.", "Pedal pengendali ini ditahan 3 dtk. Sekarang ia yang memimpin."],
    sg_s_slave: ["“I am slave”", "“I am slave”"],
    sg_s_slave_d: ["Another controller became the master. Said 1 s after it.", "Pengendali lain jadi master. Diucapkan 1 dtk setelahnya."],
    sg_s_none: ["Too quiet? Each press of volume up is one step louder. A sound fault blinks the light’s second ring red.", "Terlalu pelan? Tiap tekan volume naik menambah satu tingkat. Gangguan suara membuat cincin kedua lampu berkedip merah."],

    // ---------------- gate set: the light rings ----------------
    sg_ringTitle: ["The light indicator’s four rings", "Empat cincin indikator lampu"],
    sg_ringIntro: ["Red on top, then yellow, yellow, green, like a traffic light. At a start they light from the top down. Between starts they show status: role, ready, the light’s battery, the controller’s battery.", "Merah di atas, lalu kuning, kuning, hijau, seperti lampu lalu lintas. Saat start menyala dari atas ke bawah. Di antara start menampilkan status: peran, siap, baterai lampu, baterai pengendali."],
    sg_t_boot: ["Switched on", "Saat dinyalakan"],
    sg_t_boot_d: ["The rings come on one by one and go off: all four work. Then the status appears.", "Cincin menyala satu per satu lalu padam: keempatnya bekerja. Lalu status muncul."],
    sg_t_start: ["Start", "Start"],
    sg_t_start_d: ["With the “go” tones: red, yellow, yellow, green from the top, 0.12 s apart, one per beep. The gate drops just before green. On for 5 s, then dark.", "Bersama nada “go”: merah, kuning, kuning, hijau dari atas, berjarak 0,12 dtk, satu per bip. Gerbang jatuh sesaat sebelum hijau. Menyala 5 dtk, lalu gelap."],
    sg_t_check: ["Battery gauges", "Pengukur baterai"],
    sg_t_check_d: ["The two battery rings are always shown: more LEDs = fuller, 12 = full. Holding both volume buttons adds a purple bottom ring only if the controller is silent.", "Kedua cincin baterai selalu tampil: makin banyak LED = makin penuh, 12 = penuh. Menahan kedua tombol volume menambah cincin bawah ungu hanya kalau pengendali diam."],
    sg_t_idle: ["Waiting for a start", "Menunggu start"],
    sg_t_idle_d: ["White master and cyan ready on top, then both batteries as green gauges. A light that is off is fully dark.", "Putih master dan cyan siap di atas, lalu kedua baterai sebagai pengukur hijau. Lampu yang mati gelap total."],
    sg_t_status: ["What the controller is doing", "Apa yang dilakukan pengendali"],
    sg_t_status_d: ["Ring 1 = role: white master, blue slave, green no master yet, yellow no other controller. Ring 2 = ready: cyan ready, purple just switched on, blinking red sound fault, blinking purple controller not heard. All dark during a start.", "Cincin 1 = peran: putih master, biru slave, hijau belum ada master, kuning tak ada pengendali lain. Cincin 2 = siap: cyan siap, ungu baru dinyalakan, merah berkedip gangguan suara, ungu berkedip pengendali tak terdengar. Semua gelap saat start."],
    sg_t_low: ["Low battery", "Baterai rendah"],
    sg_t_low_d: ["That ring is red with few LEDs. Bottom = controller, above = light. Charge soon.", "Cincin itu merah dengan sedikit LED. Bawah = pengendali, atas = lampu. Segera isi daya."],
    sg_t_crit: ["Nearly empty", "Hampir habis"],
    sg_t_crit_d: ["One red LED blinks. Charge now.", "Satu LED merah berkedip. Isi sekarang."],
    sg_t_none: ["No reading", "Tidak terbaca"],
    sg_t_none_d: ["3 purple LEDs. Above: battery wire to GPIO0. Bottom: during a check, the controller is off or out of range.", "3 LED ungu. Di atas: kabel baterai ke GPIO0. Di bawah: saat pengecekan, pengendali mati atau di luar jangkauan."],
    sg_gaugeTitle: ["Reading a battery ring", "Membaca cincin baterai"],
    sg_gauge_n: ["LEDs lit", "LED menyala"], sg_gauge_v: ["Battery", "Baterai"], sg_gauge_c: ["Colour", "Warna"],
    sg_green: ["Green", "Hijau"], sg_yellow: ["Yellow", "Kuning"], sg_red: ["Red", "Merah"], sg_redBlink: ["Blinking red", "Merah berkedip"],
    sg_orMore: ["12.6 V or more", "12,6 V atau lebih"],
    sg_about: ["about {v} V", "sekitar {v} V"],
    sg_below: ["below {v} V", "di bawah {v} V"],

    // ---------------- timer set ----------------
    sg_tReadyIntro: ["Before a race the display shows these screens one after another. <b>Ready</b> means nothing blinks and both checkpoints show <b>o</b>.", "Sebelum balapan layar menampilkan layar-layar ini bergantian. <b>Siap</b> artinya tidak ada yang berkedip dan kedua pos menunjukkan <b>o</b>."],
    sg_c_link: ["Checkpoint 1 and 2: both ready (o).", "Pos 1 dan 2: keduanya siap (o)."],
    sg_c_b0: ["Battery of the display unit: 85 %.", "Baterai unit layar: 85 %."],
    sg_c_b1: ["Battery of checkpoint 1: 90 %.", "Baterai pos 1: 90 %."],
    sg_c_b2: ["Battery of checkpoint 2: 99 % (full).", "Baterai pos 2: 99 % (penuh)."],
    sg_c_time: ["Waiting at zero. Ride!", "Menunggu di nol. Gas!"],

    sg_scrTitle: ["Screen by screen", "Layar demi layar"],
    sg_d_lamp: ["<b>Switch-on test</b>, 1.5 s: every segment should light.", "<b>Uji saat dinyalakan</b>, 1,5 dtk: semua segmen harus menyala."],
    sg_d_ok: ["<b>o</b> checkpoint ready.", "<b>o</b> pos siap."],
    sg_d_off: ["<b>-</b> no signal for 3.5 s: off, flat or out of range.", "<b>-</b> tidak ada sinyal 3,5 dtk: mati, habis, atau di luar jangkauan."],
    sg_d_fault: ["<b>E</b> its distance sensor does not work: check its wires.", "<b>E</b> sensor jaraknya tidak berfungsi: periksa kabelnya."],
    sg_d_range: ["<b>r</b> no board: hold it still for 5 s, 30 cm to 1.8 m away.", "<b>r</b> tak ada papan: tahan diam 5 dtk, sejauh 30 cm sampai 1,8 m."],
    sg_d_bat: ["<b>b0:85</b> battery: 0 = display, 1 and 2 = checkpoints; 85 % (0 to 99). <b>--</b> = no reading. Blinks below 15 % (about 11.1 V).", "<b>b0:85</b> baterai: 0 = layar, 1 dan 2 = pos; 85 % (0 sampai 99). <b>--</b> = tidak terbaca. Berkedip di bawah 15 % (sekitar 11,1 V)."],
    sg_d_zero: ["<b>Ready</b>, stopwatch mode.", "<b>Siap</b>, mode stopwatch."],
    sg_d_count: ["<b>Ready</b>, countdown mode: 5 minutes.", "<b>Siap</b>, mode hitung mundur: 5 menit."],
    sg_d_run: ["<b>Running</b> or <b>finished</b> (it stops): seconds and hundredths.", "<b>Berjalan</b> atau <b>selesai</b> (berhenti): detik dan perseratus."],
    sg_d_long: ["From 100 s on: minutes and seconds.", "Mulai 100 dtk: menit dan detik."],
    sg_d_up: ["<b>Blinking 0.00</b>: the countdown is over.", "<b>0.00 berkedip</b>: hitung mundur selesai."],
    sg_d_mode: ["<b>P1 / P2 / P3</b>: the mode you just chose: stopwatch, countdown, test.", "<b>P1 / P2 / P3</b>: mode yang baru dipilih: stopwatch, hitung mundur, tes."],
    sg_d_test: ["<b>Test mode</b>: all digits count 0 to 9.", "<b>Mode tes</b>: semua angka menghitung 0 sampai 9."],

    sg_blinkTitle: ["A blinking half: not ready", "Separuh berkedip: belum siap"],
    sg_h_left: ["Left half: checkpoint 1.", "Separuh kiri: pos 1."],
    sg_h_right: ["Right half: checkpoint 2.", "Separuh kanan: pos 2."],
    sg_h_both: ["Everything blinks: both.", "Semua berkedip: keduanya."],
    sg_h_note: ["It blinks until the checkpoint is ready. Until then it cannot start or stop the timer.", "Berkedip sampai pos siap. Sebelum itu ia tak bisa memulai atau menghentikan timer."],

    sg_tMore: ["The button and the checkpoints", "Tombol dan pos"],
    sg_btn: ["<b>Press</b> the button: reset to ready. <b>Hold 1.5 s</b>: next mode.", "<b>Tekan</b> tombol: kembali siap. <b>Tahan 1,5 dtk</b>: mode berikutnya."],
    sg_cp: ["Checkpoints have no lights: the display speaks for them.", "Pos tak punya lampu: layar yang berbicara untuk mereka."]
  };

  for (var k in S) App.T[k] = S[k];
})();
