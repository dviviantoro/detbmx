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
    net_help: ["Optional: for updating over Wi-Fi later. Default hotspot: detbmx / detbmx123, or type your own. Empty name = no Wi-Fi.", "Opsional: untuk update lewat Wi-Fi nanti. Hotspot bawaan: detbmx / detbmx123, atau ketik sendiri. Nama kosong = tanpa Wi-Fi."],
    net_ssid: ["Hotspot name", "Nama hotspot"],
    net_pass: ["Hotspot password", "Kata sandi hotspot"],
    net_showPass: ["Show the password", "Tampilkan kata sandi"],
    net_hidePass: ["Hide the password", "Sembunyikan kata sandi"],
    net_passNote: ["Each board stores the password unprotected, and the default is public: use your own if others may be near. 2.4 GHz only (iPhone: Maximise Compatibility). This page forgets it when you close the tab.", "Tiap papan menyimpan kata sandi tanpa perlindungan, dan yang bawaan itu publik: pakai milikmu sendiri kalau ada orang lain di dekat. Hanya 2,4 GHz (iPhone: Maximise Compatibility). Halaman ini melupakannya saat tab ditutup."],
    net_badSsid: ["The hotspot name must be 1 to 32 characters.", "Nama hotspot harus 1 sampai 32 karakter."],
    net_badPass: ["The hotspot password must be 8 to 63 characters (or empty, for an open hotspot).", "Kata sandi hotspot harus 8 sampai 63 karakter (atau kosong, untuk hotspot terbuka)."],
    net_badName: ["Fix the board name below first.", "Perbaiki dulu nama papan di bawah."],
    net_nameLabel: ["Name of this board", "Nama papan ini"],
    net_nameBad: ["Type 1 to 8 letters a to z, digits or -, for example 001.", "Ketik 1 sampai 8 huruf a sampai z, angka atau -, misalnya 001."],
    net_nameOk: ["Address on the hotspot: http://{name}.local", "Alamat di hotspot: http://{name}.local"],
    net_nameUsed: ["This number was already used in this browser. Use another one.", "Nomor ini sudah dipakai di browser ini. Pakai nomor lain."],
    net_nameOff: ["Type a hotspot name above to give this board a name for later updates.", "Ketik nama hotspot di atas untuk memberi papan ini nama untuk update nanti."],

    // ---- the pointer on Load programs ----
    ota_usbOnly: ["For boards with no program yet. Boards that have one update over Wi-Fi.", "Untuk papan yang belum berisi program. Papan yang sudah berisi di-update lewat Wi-Fi."],
    ota_goUpdate: ["Update a board over Wi-Fi →", "Update papan lewat Wi-Fi →"],

    // ---- the Update pages ----
    navUpdate: ["Update", "Update"],
    ota_title: ["Update a board, no cable", "Update papan, tanpa kabel"],
    ota_intro: ["For a board that already has a program. Choose settings here, download an update file, then send it from the board's own page.", "Untuk papan yang sudah berisi program. Pilih pengaturan di sini, unduh file update, lalu kirim dari halaman papan itu sendiri."],
    ota_newBoard: ["A new board, or one from before Wi-Fi updates, needs USB first.", "Papan baru, atau yang dibuat sebelum ada update Wi-Fi, harus lewat USB dulu."],
    ota_goUsb: ["← Load over USB (first time)", "← Isi lewat USB (pertama kali)"],
    ota_back: ["Back to the start", "Kembali ke awal"],
    ota_step1: ["In a board's card, check the sleep time and the wait (gate) or range (checkpoint). They go into the file with the program.", "Di kartu sebuah papan, cek waktu tidur dan tunggu (gerbang) atau jangkauan (pos). Semuanya masuk ke file bersama programnya."],
    ota_step2: ["Only if needed, open the basic settings: name, hotspot, partner address. An empty field keeps the board's own.", "Hanya kalau perlu, buka pengaturan dasar: nama, hotspot, alamat pasangan. Isian kosong berarti papan memakai miliknya."],
    ota_step3: ["Press “Download the update file”. Do it at home: at the track you need no internet.", "Tekan “Unduh file update”. Lakukan di rumah: di lintasan tidak perlu internet."],
    ota_step4: ["At the track, switch on your phone's hotspot (2.4 GHz), then the board. After about 2 seconds it waits for you.", "Di lintasan, nyalakan hotspot HP-mu (2,4 GHz), lalu papannya. Setelah sekitar 2 detik papan menunggumu."],
    ota_step5: ["On a laptop or phone on the same hotspot, press Open. It uses the board number (001 at first). Not opening? Use the address your hotspot lists for the board.", "Di laptop atau HP yang memakai hotspot sama, tekan Open. Ia memakai nomor papan (mula-mula 001). Tak terbuka? Pakai alamat yang dicantumkan hotspot untuk papan itu."],
    ota_step6: ["On the board's page press “Choose the update file…” and pick your file. The board saves it and restarts. “Finish and restart the board” leaves without updating.", "Di halaman papan tekan “Pilih file update…” dan pilih file-mu. Papan menyimpannya lalu restart. “Selesai dan nyalakan ulang papan” keluar tanpa update."],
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
    ota_alertBody: ["A new number changes the board's address. With a typo in the new hotspot the board never joins, and only USB fixes it (unless you keep the old one as a backup). A new partner address changes who it talks to.", "Nomor baru mengubah alamat papan. Kalau hotspot baru salah ketik, papan tak pernah masuk dan hanya USB yang memperbaikinya (kecuali hotspot lama disimpan sebagai cadangan). Alamat pasangan baru mengubah dengan siapa ia berbicara."],
    ota_willChange: ["This file will change: {list}.", "File ini akan mengubah: {list}."],
    ota_basicOpen: ["Change the basic settings…", "Ubah pengaturan dasar…"],
    ota_openConfirm: ["Careful: the basic settings change who the board is.\n\n- A new number changes its address.\n- A new hotspot with a typo never joins; only USB can fix it.\n- A new partner address changes who it talks to.\n\nOpen the basic settings?", "Hati-hati: pengaturan dasar mengubah siapa papan itu.\n\n- Nomor baru mengubah alamatnya.\n- Hotspot baru yang salah ketik tak pernah masuk; hanya USB yang bisa memperbaikinya.\n- Alamat pasangan baru mengubah dengan siapa ia berbicara.\n\nBuka pengaturan dasar?"],
    ota_newNum: ["New number (empty = keep the name)", "Nomor baru (kosong = nama tetap)"],
    ota_newSsid: ["New hotspot name (empty = keep)", "Nama hotspot baru (kosong = tetap)"],
    ota_newPass: ["Its password (empty = open hotspot)", "Kata sandinya (kosong = hotspot terbuka)"],
    ota_backup: ["Keep the old hotspot as a backup", "Simpan hotspot lama sebagai cadangan"],
    ota_peer: ["Partner address (empty = keep)", "Alamat pasangan (kosong = tetap)"],
    ota_unpair: ["Forget the partner instead", "Lupakan pasangan saja"],

    // what is wrong with what is typed
    ota_badWait: ["The wait must be 0.5 to 8 seconds, the shortest not above the longest.", "Jeda harus 0,5 sampai 8 detik, yang tersingkat tidak lebih dari yang terlama."],
    ota_badRange: ["Range: 10 to 250 cm, the first smaller than the second; trigger automatic, or 10 to 95 %.", "Jangkauan: 10 sampai 250 cm, yang pertama lebih kecil dari yang kedua; pemicu otomatis, atau 10 sampai 95 %."],
    ota_autoOld: ["Automatic needs a checkpoint that already runs this version. For an older one, untick Automatic and type a percentage, or untick the technical settings.", "Otomatis butuh pos yang sudah memakai versi ini. Untuk pos lama, hilangkan centang Otomatis dan ketik persentase, atau hilangkan centang pengaturan teknis."],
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
    ota_numLabel: ["Its number now", "Nomornya sekarang"],
    ota_open: ["Open the board's page", "Buka halaman papan"],
    ota_address: ["Opens http://{name}.local (on the hotspot, with the board in update mode)", "Membuka http://{name}.local (di hotspot, dengan papan dalam mode update)"],

    ota_goodTitle: ["Good to know", "Perlu diketahui"],
    ota_good1: ["Technical settings go with every file (untick to send only the program). Basic settings go only when filled in.", "Pengaturan teknis ikut di setiap file (hilangkan centang untuk mengirim program saja). Pengaturan dasar hanya ikut kalau diisi."],
    ota_good2: ["The board checks the whole file first. A wrong or damaged file is refused and nothing is written.", "Papan memeriksa seluruh file lebih dulu. File yang salah atau rusak ditolak dan tidak ada yang ditulis."],
    ota_good3: ["A new program that stops working within 6 seconds is replaced by the old one at the next power-on.", "Program baru yang berhenti bekerja dalam 6 detik diganti program lama saat dinyalakan berikutnya."],
    ota_good4: ["The file holds a new hotspot password in plain text: keep it private and delete it after use. Anyone on your hotspot can update a board, so do not share its password. The board's page is plain http.", "File berisi kata sandi hotspot baru sebagai teks biasa: simpan sendiri dan hapus setelah dipakai. Siapa pun di hotspotmu bisa meng-update papan, jadi jangan bagikan kata sandinya. Halaman papan memakai http biasa."],
    ota_good5: ["A new name or hotspot is used from the next start: switch the new hotspot on before the board.", "Nama atau hotspot baru dipakai mulai start berikutnya: nyalakan hotspot baru sebelum papannya."],
    ota_good6: ["Gate controller and display: hold the pedal (or button) 0.7 seconds to leave update mode, or at power-on to skip it. The light and checkpoint have no button.", "Pengendali gerbang dan layar: tahan pedal (atau tombol) 0,7 detik untuk keluar dari mode update, atau saat dinyalakan untuk melewatinya. Lampu dan pos tak punya tombol."]
  };

  for (var k in N) App.T[k] = N[k];
})();
