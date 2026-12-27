/* The words of updating boards over Wi-Fi, in two languages: key: [English, Bahasa Indonesia]. Two places use them:
   - Load programs (the first load, over USB): the hotspot of the phone and the name of each board, written into the board;
   - the Update pages (#update, #gate-update): choose the settings, download one update file (the program and the settings
     together), open the board's own page.
   Loaded after i18n.js; it adds to the same dictionary. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App || !App.T) return;

  var N = {
    // ---- Load programs (USB): the hotspot and the name, for later updates ----
    net_title: ["Wi-Fi updates later (optional)", "Update lewat Wi-Fi nanti (opsional)"],
    net_help: ["Optional. Later you can update a board over Wi-Fi, no cable. For that, each board needs a name and your phone's hotspot. The fields start with the default hotspot (detbmx / detbmx123): set your phone to that, or type your own. Leave the hotspot name empty to skip Wi-Fi.", "Opsional. Nanti papan bisa di-update lewat Wi-Fi, tanpa kabel. Untuk itu tiap papan butuh nama dan hotspot HP-mu. Isian dimulai dengan hotspot bawaan (detbmx / detbmx123): atur HP-mu ke itu, atau ketik sendiri. Kosongkan nama hotspot kalau tidak mau Wi-Fi."],
    net_ssid: ["Hotspot name", "Nama hotspot"],
    net_pass: ["Hotspot password", "Kata sandi hotspot"],
    net_showPass: ["Show the password", "Tampilkan kata sandi"],
    net_hidePass: ["Hide the password", "Sembunyikan kata sandi"],
    net_passNote: ["The password is saved in each board unprotected, and the default is public. If others may be near, type your own, one you use nowhere else: anyone with a hotspot of that name and password near a switched-on board can update it. The hotspot must be 2.4 GHz (iPhone: Maximise Compatibility). This page forgets the password when you close the tab.", "Kata sandi disimpan di tiap papan tanpa perlindungan, dan yang bawaan itu publik. Kalau ada orang lain di dekat, ketik milikmu sendiri, yang tidak kamu pakai di tempat lain: siapa pun yang menyalakan hotspot dengan nama dan kata sandi itu di dekat papan yang menyala bisa meng-update-nya. Hotspot harus 2,4 GHz (iPhone: Maximise Compatibility). Halaman ini melupakan kata sandi saat tab ditutup."],
    net_badSsid: ["The hotspot name must be 1 to 32 characters.", "Nama hotspot harus 1 sampai 32 karakter."],
    net_badPass: ["The hotspot password must be 8 to 63 characters (or empty, for an open hotspot).", "Kata sandi hotspot harus 8 sampai 63 karakter (atau kosong, untuk hotspot terbuka)."],
    net_badName: ["Fix the board name below first.", "Perbaiki dulu nama papan di bawah."],
    net_nameLabel: ["Name of this board", "Nama papan ini"],
    net_nameBad: ["Type 1 to 8 letters a to z, digits or -, for example 001.", "Ketik 1 sampai 8 huruf a sampai z, angka atau -, misalnya 001."],
    net_nameOk: ["Address on the hotspot: http://{name}.local", "Alamat di hotspot: http://{name}.local"],
    net_nameUsed: ["This number was already used in this browser. Two boards with one name clash: use another number.", "Nomor ini sudah dipakai di browser ini. Dua papan dengan satu nama saling bentrok: pakai nomor lain."],
    net_nameOff: ["Type a hotspot name above to give this board a name for later updates.", "Ketik nama hotspot di atas untuk memberi papan ini nama untuk update nanti."],

    // ---- the pointer on Load programs ----
    ota_usbOnly: ["This page is for a board with no program yet. A board that has one is updated over Wi-Fi, no cable.", "Halaman ini untuk papan yang belum berisi program. Papan yang sudah berisi di-update lewat Wi-Fi, tanpa kabel."],
    ota_goUpdate: ["Update a board over Wi-Fi →", "Update papan lewat Wi-Fi →"],

    // ---- the Update pages ----
    navUpdate: ["Update", "Update"],
    ota_title: ["Update a board, no cable", "Update papan, tanpa kabel"],
    ota_intro: ["For a board that already has a program. Choose its settings here, download one update file, then send it to the board from the board's own page.", "Untuk papan yang sudah berisi program. Pilih pengaturannya di sini, unduh satu file update, lalu kirim ke papan dari halaman papan itu sendiri."],
    ota_newBoard: ["A new board, or one from before Wi-Fi updates, needs a USB load first.", "Papan baru, atau yang diisi sebelum ada update Wi-Fi, harus diisi lewat USB dulu."],
    ota_goUsb: ["← Load over USB (first time)", "← Isi lewat USB (pertama kali)"],
    ota_back: ["Back to the start", "Kembali ke awal"],
    ota_step1: ["In a board's card, check the technical settings: sleep time, and the wait (gate) or range (checkpoint). They go into the file together with the program.", "Di kartu sebuah papan, cek pengaturan teknis: waktu tidur, dan tunggu (gerbang) atau jangkauan (pos). Semuanya masuk ke file bersama programnya."],
    ota_step2: ["Only if needed, open the basic settings: name, hotspot, partner address. A pop-up warns you first. An empty field keeps the board's own.", "Hanya kalau perlu, buka pengaturan dasar: nama, hotspot, alamat pasangan. Sebuah pop-up memperingatkanmu dulu. Isian kosong berarti papan memakai miliknya."],
    ota_step3: ["Press “Download the update file”. Do it at home: at the track the laptop needs only the hotspot, not the internet.", "Tekan “Unduh file update”. Lakukan di rumah: di lintasan laptop hanya butuh hotspot, tanpa internet."],
    ota_step4: ["At the track, switch your phone's hotspot on (2.4 GHz), then the board. After about 2 seconds it waits for you (see its card).", "Di lintasan, nyalakan hotspot HP-mu (2,4 GHz), lalu papannya. Setelah sekitar 2 detik papan menunggumu (lihat kartunya)."],
    ota_step5: ["On a laptop or phone on the same hotspot, press Open. It uses the board number (001 at first; set another under “Its number now” in the basic settings). Not opening? Use the address your hotspot lists for the board.", "Di laptop atau HP yang memakai hotspot sama, tekan Open. Ia memakai nomor papan (001 mula-mula; atur nomor lain di “Nomornya sekarang” pada pengaturan dasar). Tak terbuka? Pakai alamat yang dicantumkan hotspot untuk papan itu."],
    ota_step6: ["On the board's page press “Choose the update file…” and pick your file. The board saves it, says what it saved, and restarts. “Finish and restart the board” leaves without updating.", "Di halaman papan tekan “Pilih file update…” dan pilih file-mu. Papan menyimpannya, menyebutkan apa yang tersimpan, lalu restart. “Selesai dan nyalakan ulang papan” keluar tanpa update."],
    ota_k_gate: ["Gate controller", "Pengendali gerbang"],
    ota_k_light: ["Light indicator", "Indikator lampu"],
    ota_k_display: ["Display", "Display"],
    ota_k_checkpoint: ["Checkpoint", "Checkpoint"],
    ota_sig_gate: ["Waiting for you: one beep when it joins the hotspot; the magnet stays held.", "Menunggumu: satu bip saat masuk ke hotspot; magnet tetap menahan."],
    ota_sig_light: ["Waiting for you: one cyan ring.", "Menunggumu: satu cincin cyan."],
    ota_sig_display: ["Waiting for you: it shows UPd.", "Menunggumu: menampilkan UPd."],
    ota_sig_checkpoint: ["Waiting for you: it has no indicator (its serial port prints [UPDATE]).", "Menunggumu: tidak punya indikator (port serialnya menulis [UPDATE])."],
    ota_info: ["Version {version} · build {build} · {mb} MB", "Versi {version} · build {build} · {mb} MB"],
    ota_infoNone: ["The newest version could not be read: open this page from the website.", "Versi terbaru tidak terbaca: buka halaman ini dari website."],

    // technical settings: in every update file
    ota_techTitle: ["Technical settings", "Pengaturan teknis"],
    ota_techOn: ["Put these in the file; the board applies them with the program", "Masukkan ke file; papan menerapkannya bersama program"],

    // basic settings: hidden until the person has read the warning; an empty field changes nothing
    ota_basicTitle: ["Basic settings (dangerous)", "Pengaturan dasar (berbahaya)"],
    ota_alertTitle: ["Careful: these change who the board is.", "Hati-hati: ini mengubah siapa papan itu."],
    ota_alertBody: ["A new number changes the board's address. A new hotspot is used from the next start: with a typo the board never joins, and only USB can fix it (unless you keep the old hotspot as a backup, below). A new partner address changes who it talks to. Empty = keep.", "Nomor baru mengubah alamat papan. Hotspot baru dipakai mulai start berikutnya: kalau salah ketik papan tak pernah masuk, dan hanya USB yang bisa memperbaikinya (kecuali hotspot lama disimpan sebagai cadangan, di bawah). Alamat pasangan baru mengubah dengan siapa ia berbicara. Kosong = tetap."],
    ota_willChange: ["This file will change: {list}.", "File ini akan mengubah: {list}."],
    ota_basicOpen: ["Change the basic settings…", "Ubah pengaturan dasar…"],
    ota_openConfirm: ["Careful: the basic settings change who the board is.\n\n- A new number changes its address.\n- A new hotspot is used from the next start: with a typo it never joins, and only USB can fix it (unless you keep the old hotspot as a backup).\n- A new partner address changes who it talks to.\n\nOpen the basic settings?", "Hati-hati: pengaturan dasar mengubah siapa papan itu.\n\n- Nomor baru mengubah alamatnya.\n- Hotspot baru dipakai mulai start berikutnya: kalau salah ketik tak pernah masuk, dan hanya USB yang bisa memperbaikinya (kecuali hotspot lama disimpan sebagai cadangan).\n- Alamat pasangan baru mengubah dengan siapa ia berbicara.\n\nBuka pengaturan dasar?"],
    ota_newNum: ["New number (empty = keep the name)", "Nomor baru (kosong = nama tetap)"],
    ota_newSsid: ["New hotspot name (empty = keep)", "Nama hotspot baru (kosong = tetap)"],
    ota_newPass: ["Its password (empty = open hotspot)", "Kata sandinya (kosong = hotspot terbuka)"],
    ota_backup: ["Keep the old hotspot as a backup, in case the new one has a typo", "Simpan hotspot lama sebagai cadangan, kalau yang baru salah ketik"],
    ota_peer: ["Partner address (empty = keep)", "Alamat pasangan (kosong = tetap)"],
    ota_unpair: ["Forget the partner instead", "Lupakan pasangan saja"],

    // what is wrong with what is typed
    ota_badWait: ["The wait must be 0.5 to 8 seconds, the shortest not above the longest.", "Jeda harus 0,5 sampai 8 detik, yang tersingkat tidak lebih dari yang terlama."],
    ota_badRange: ["Range: 10 to 250 cm, the first smaller than the second; trigger automatic, or 10 to 95 %.", "Jangkauan: 10 sampai 250 cm, yang pertama lebih kecil dari yang kedua; pemicu otomatis, atau 10 sampai 95 %."],
    ota_autoOld: ["Automatic needs a checkpoint that already runs this version: an older board refuses the file. For its first update, untick Automatic and type a percentage, or untick the technical settings.", "Otomatis butuh pos yang sudah memakai versi ini: papan lama menolak filenya. Untuk update pertamanya, hilangkan centang Otomatis dan ketik persentase, atau hilangkan centang pengaturan teknis."],
    ota_passNoSsid: ["A password needs a hotspot name.", "Kata sandi butuh nama hotspot."],
    ota_badPeer: ["That is not a board address (example: A4:CF:12:9B:7E:02).", "Itu bukan alamat papan (contoh: A4:CF:12:9B:7E:02)."],

    // the file
    ota_download: ["Download the update file", "Unduh file update"],
    ota_working: ["Preparing the file…", "Menyiapkan file…"],
    ota_badSize: ["the file on the website is not the size it says", "file di website tidak sebesar yang dikatakan"],
    ota_badSum: ["the file on the website does not match its checksum: try again, and tell whoever runs the website", "file di website tidak cocok dengan checksum-nya: coba lagi, dan beri tahu pengelola website"],
    ota_dlFail: ["The program could not be downloaded: {why}", "Program tidak bisa diunduh: {why}"],
    ota_made: ["File ready: {name}. In it: {list}.", "File siap: {name}. Isinya: {list}."],
    ota_madeNone: ["only the program: every setting of the board stays", "hanya program: semua pengaturan papan tetap"],
    ota_w_sleep: ["sleep time {x}", "waktu tidur {x}"],
    ota_w_wait: ["wait {x}", "jeda {x}"],
    ota_w_range: ["range {a}–{b} cm, trigger {c} %", "jangkauan {a}–{b} cm, pemicu {c} %"],
    ota_w_rangeAuto: ["range {a}–{b} cm, trigger automatic", "jangkauan {a}–{b} cm, pemicu otomatis"],
    ota_w_name: ["new name {x}", "nama baru {x}"],
    ota_w_ssid: ["new hotspot {x}", "hotspot baru {x}"],
    ota_w_backup: ["old hotspot kept as backup", "hotspot lama disimpan sebagai cadangan"],
    ota_w_peer: ["partner {x}", "pasangan {x}"],
    ota_w_unpair: ["partner forgotten", "pasangan dilupakan"],
    ota_plain: ["Only the program, no settings (plain file)", "Hanya program, tanpa pengaturan (file biasa)"],
    ota_numLabel: ["Its number now (builds the address below)", "Nomornya sekarang (membentuk alamat di bawah)"],
    ota_open: ["Open the board's page", "Buka halaman papan"],
    ota_address: ["Opens http://{name}.local (on the hotspot, with the board in update mode)", "Membuka http://{name}.local (di hotspot, dengan papan dalam mode update)"],

    ota_goodTitle: ["Good to know", "Perlu diketahui"],
    ota_good1: ["Technical settings go with every file (untick them to send only the program). Basic settings go only when you fill them in: an empty field keeps the board's own.", "Pengaturan teknis ikut di setiap file (hilangkan centangnya untuk mengirim program saja). Pengaturan dasar hanya ikut kalau kamu isi: isian kosong berarti papan memakai miliknya."],
    ota_good2: ["The board checks the whole file before changing anything: board kind, program checksum, every setting. A wrong, damaged or cut file is refused and nothing is written.", "Papan memeriksa seluruh file sebelum mengubah apa pun: jenis papan, checksum program, setiap pengaturan. File yang salah, rusak, atau terpotong ditolak dan tidak ada yang ditulis."],
    ota_good3: ["A new program that stops working within 6 seconds is replaced by the old one at the next power-on.", "Program baru yang berhenti bekerja dalam 6 detik diganti program lama saat dinyalakan berikutnya."],
    ota_good4: ["The file holds a new hotspot password in plain text: keep it private, delete it after use. Anyone on your hotspot can update a board, so do not share the hotspot password. The page is plain http: a small board cannot hold a certificate.", "File berisi kata sandi hotspot baru sebagai teks biasa: simpan sendiri, hapus setelah dipakai. Siapa pun di hotspotmu bisa meng-update papan, jadi jangan bagikan kata sandi hotspot. Halamannya http biasa: papan kecil tak bisa menyimpan sertifikat."],
    ota_good5: ["A new name is the board's address from the next restart, and a new hotspot is used from the next start: switch that hotspot on before the board.", "Nama baru jadi alamat papan mulai restart berikutnya, dan hotspot baru dipakai mulai start berikutnya: nyalakan hotspot itu sebelum papannya."],
    ota_good6: ["Gate controller and display: hold the pedal (or button) 0.7 seconds to leave update mode; hold it at power-on to skip it. The light and checkpoint have no button.", "Pengendali gerbang dan layar: tahan pedal (atau tombol) 0,7 detik untuk keluar dari mode update; tahan saat dinyalakan untuk melewatinya. Lampu dan pos tak punya tombol."]
  };

  for (var k in N) App.T[k] = N[k];
})();
