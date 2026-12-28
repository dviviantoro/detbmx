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
    net_help: ["For updates over Wi-Fi later. Default: detbmx / detbmx123. No name = no Wi-Fi.", "Untuk update lewat Wi-Fi nanti. Bawaan: detbmx / detbmx123. Tanpa nama = tanpa Wi-Fi."],
    net_ssid: ["Hotspot name", "Nama hotspot"],
    net_pass: ["Hotspot password", "Kata sandi hotspot"],
    net_showPass: ["Show the password", "Tampilkan kata sandi"],
    net_hidePass: ["Hide the password", "Sembunyikan kata sandi"],
    net_passNote: ["The default password is public: use your own. 2.4 GHz only (iPhone: Maximise Compatibility).", "Kata sandi bawaan itu publik: pakai milikmu. Hanya 2,4 GHz (iPhone: Maximise Compatibility)."],
    net_badSsid: ["The hotspot name must be 1 to 32 characters.", "Nama hotspot harus 1 sampai 32 karakter."],
    net_badPass: ["The hotspot password must be 8 to 63 characters (or empty, for an open hotspot).", "Kata sandi hotspot harus 8 sampai 63 karakter (atau kosong, untuk hotspot terbuka)."],
    net_badName: ["Fix the microcontroller name below first.", "Perbaiki dulu nama mikrokontroler di bawah."],
    net_nameLabel: ["Name of this microcontroller", "Nama mikrokontroler ini"],
    net_nameBad: ["Type 1 to 8 letters a to z, digits or -, for example 001.", "Ketik 1 sampai 8 huruf a sampai z, angka atau -, misalnya 001."],
    net_nameOk: ["Address on the hotspot: http://{name}.local", "Alamat di hotspot: http://{name}.local"],
    net_nameUsed: ["This number was already used in this browser. Use another one.", "Nomor ini sudah dipakai di browser ini. Pakai nomor lain."],
    net_nameOff: ["Type a hotspot name above to give this microcontroller a name for later updates.", "Ketik nama hotspot di atas untuk memberi mikrokontroler ini nama untuk update nanti."],

    // ---- the pointer on Load programs ----
    ota_usbOnly: ["New microcontroller? Use USB. Already loaded? Update over Wi-Fi.", "Mikrokontroler baru? Pakai USB. Sudah terisi? Update lewat Wi-Fi."],
    ota_goUpdate: ["Update over Wi-Fi →", "Update lewat Wi-Fi →"],

    // ---- the Update pages ----
    navUpdate: ["Update", "Update"],
    ota_title: ["Update over Wi-Fi", "Update lewat Wi-Fi"],
    ota_intro: ["No cable. Choose settings, download a file, send it.", "Tanpa kabel. Pilih pengaturan, unduh file, kirim."],
    ota_newBoard: ["New microcontroller? Use USB first.", "Mikrokontroler baru? Pakai USB dulu."],
    ota_goUsb: ["← Load by USB", "← Isi lewat USB"],
    ota_back: ["Back to the start", "Kembali ke awal"],
    ota_step1: ["Check the settings in each card. They go into the file.", "Cek pengaturan di tiap kartu. Semuanya masuk ke file."],
    ota_step2: ["Only if needed: open the basic settings (name, hotspot, partner). Empty = keep.", "Hanya jika perlu: buka pengaturan dasar (nama, hotspot, pasangan). Kosong = tetap."],
    ota_step3: ["Press “Download the update file”. Do this at home.", "Tekan “Unduh file update”. Lakukan ini di rumah."],
    ota_step4: ["At the track, switch on your phone's hotspot (2.4 GHz), then the microcontroller. It waits for you after 2 seconds.", "Di lintasan, nyalakan hotspot HP-mu (2,4 GHz), lalu mikrokontrolernya. Setelah 2 detik ia menunggumu."],
    ota_step5: ["On a phone or laptop on the same hotspot, press Open. Not opening? Use the address your hotspot lists.", "Di HP atau laptop di hotspot yang sama, tekan Open. Tak terbuka? Pakai alamat yang dicantumkan hotspot."],
    ota_step6: ["On its page press “Choose the update file…” and pick your file. It restarts by itself. “Finish and restart the microcontroller” leaves without updating.", "Di halamannya tekan “Pilih file update…” dan pilih file-mu. Ia restart sendiri. “Selesai dan nyalakan ulang mikrokontroler” keluar tanpa update."],
    ota_k_gate: ["detbmx-gate", "detbmx-gate"],
    ota_k_light: ["detbmx-light", "detbmx-light"],
    ota_k_display: ["detbmx-display", "detbmx-display"],
    ota_k_checkpoint: ["detbmx-checkpoint", "detbmx-checkpoint"],
    ota_sig_gate: ["Waiting for you: one beep when it joins the hotspot; the magnet stays held.", "Menunggumu: satu bip saat masuk ke hotspot; magnet tetap menahan."],
    ota_sig_light: ["Waiting for you: one cyan ring.", "Menunggumu: satu cincin cyan."],
    ota_sig_display: ["Waiting for you: it shows UPd.", "Menunggumu: menampilkan UPd."],
    ota_sig_checkpoint: ["Waiting for you: it has no indicator (its serial port prints [UPDATE]).", "Menunggumu: tidak punya indikator (port serialnya menulis [UPDATE])."],
    ota_info: ["Version {version} · build {build} · {mb} MB", "Versi {version} · build {build} · {mb} MB"],
    ota_infoNone: ["The newest version could not be read: open this page from the website.", "Versi terbaru tidak terbaca: buka halaman ini dari website."],

    // technical settings: in every update file
    ota_techTitle: ["Technical settings", "Pengaturan teknis"],
    ota_techOn: ["Send these with the program", "Kirim ini bersama program"],

    // basic settings: hidden until the person has read the warning; an empty field changes nothing
    ota_basicTitle: ["Basic settings (dangerous)", "Pengaturan dasar (berbahaya)"],
    ota_alertTitle: ["Careful: these change who the microcontroller is.", "Hati-hati: ini mengubah siapa mikrokontroler itu."],
    ota_alertBody: ["New number = new address. A typo in a new hotspot = only USB can fix it. New partner = it talks to someone else.", "Nomor baru = alamat baru. Salah ketik di hotspot baru = hanya USB yang bisa memperbaiki. Pasangan baru = ia berbicara dengan yang lain."],
    ota_willChange: ["This file will change: {list}.", "File ini akan mengubah: {list}."],
    ota_basicOpen: ["Change the basic settings…", "Ubah pengaturan dasar…"],
    ota_openConfirm: ["Careful: the basic settings change who the microcontroller is.\n\n- A new number changes its address.\n- A new hotspot with a typo never joins; only USB can fix it.\n- A new partner address changes who it talks to.\n\nOpen the basic settings?", "Hati-hati: pengaturan dasar mengubah siapa mikrokontroler itu.\n\n- Nomor baru mengubah alamatnya.\n- Hotspot baru yang salah ketik tak pernah masuk; hanya USB yang bisa memperbaikinya.\n- Alamat pasangan baru mengubah dengan siapa ia berbicara.\n\nBuka pengaturan dasar?"],
    ota_newNum: ["New number (empty = keep the name)", "Nomor baru (kosong = nama tetap)"],
    ota_newSsid: ["New hotspot name (empty = keep)", "Nama hotspot baru (kosong = tetap)"],
    ota_newPass: ["Its password (empty = open hotspot)", "Kata sandinya (kosong = hotspot terbuka)"],
    ota_backup: ["Keep the old hotspot as a backup", "Simpan hotspot lama sebagai cadangan"],
    ota_peer: ["Partner address (empty = keep)", "Alamat pasangan (kosong = tetap)"],
    ota_unpair: ["Forget the partner instead", "Lupakan pasangan saja"],

    // what is wrong with what is typed
    ota_badWait: ["The wait must be 0.5 to 8 seconds, the shortest not above the longest.", "Jeda harus 0,5 sampai 8 detik, yang tersingkat tidak lebih dari yang terlama."],
    ota_badRange: ["Range: 10 to 250 cm, the first smaller than the second; trigger automatic, or 10 to 95 %.", "Jangkauan: 10 sampai 250 cm, yang pertama lebih kecil dari yang kedua; pemicu otomatis, atau 10 sampai 95 %."],
    ota_autoOld: ["Automatic needs a detbmx-checkpoint already on this version. Older one? Untick it and type a percentage.", "Otomatis butuh detbmx-checkpoint yang sudah memakai versi ini. Yang lebih lama? Hilangkan centang dan ketik persentase."],
    ota_passNoSsid: ["A password needs a hotspot name.", "Kata sandi butuh nama hotspot."],
    ota_badPeer: ["That is not a microcontroller address (example: A4:CF:12:9B:7E:02).", "Itu bukan alamat mikrokontroler (contoh: A4:CF:12:9B:7E:02)."],

    // the file
    ota_download: ["Download the update file", "Unduh file update"],
    ota_working: ["Preparing the file…", "Menyiapkan file…"],
    ota_badSize: ["the file on the website is not the size it says: reload the page and try again, and tell whoever runs the website", "file di website tidak sebesar yang dikatakan: muat ulang halaman, coba lagi, dan beri tahu pengelola website"],
    ota_badSum: ["the file on the website does not match its checksum: try again, and tell whoever runs the website", "file di website tidak cocok dengan checksum-nya: coba lagi, dan beri tahu pengelola website"],
    ota_dlFail: ["The program could not be downloaded: {why}", "Program tidak bisa diunduh: {why}"],
    ota_made: ["File ready: {name}. In it: {list}.", "File siap: {name}. Isinya: {list}."],
    ota_madeNone: ["only the program: every setting of the microcontroller stays", "hanya program: semua pengaturan mikrokontroler tetap"],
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
    ota_open: ["Open the microcontroller's page", "Buka halaman mikrokontroler"],
    ota_address: ["Opens http://{name}.local (on the hotspot, with the microcontroller in update mode)", "Membuka http://{name}.local (di hotspot, dengan mikrokontroler dalam mode update)"],

    ota_goodTitle: ["Good to know", "Perlu diketahui"],
    ota_good2: ["A wrong or damaged file is refused. Nothing is written.", "File yang salah atau rusak ditolak. Tidak ada yang ditulis."],
    ota_good3: ["If the new program fails within 6 seconds, the old one returns at the next power-on.", "Kalau program baru gagal dalam 6 detik, program lama kembali saat dinyalakan berikutnya."],
    ota_good4: ["A new hotspot password is in the file as plain text: keep the file private. Anyone on your hotspot can update a microcontroller.", "Kata sandi hotspot baru ada di file sebagai teks biasa: simpan file sendiri. Siapa pun di hotspotmu bisa meng-update mikrokontroler."],
    ota_good5: ["A new name or hotspot is used from the next start: switch the new hotspot on first.", "Nama atau hotspot baru dipakai mulai start berikutnya: nyalakan hotspot baru dulu."],
    ota_good6: ["detbmx-gate and detbmx-display: hold the pedal (or button) 0.7 s to leave update mode (or at power-on, to skip it). detbmx-light and detbmx-checkpoint have no button.", "detbmx-gate dan detbmx-display: tahan pedal (atau tombol) 0,7 dtk untuk keluar dari mode update (atau saat dinyalakan, untuk melewatinya). detbmx-light dan detbmx-checkpoint tak punya tombol."]
  };

  for (var k in N) App.T[k] = N[k];
})();
