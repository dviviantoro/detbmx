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
    net_help: ["Only about later. A board that has a program can be updated over Wi-Fi, without a cable (see Update). For that it must know the hotspot of your phone, the one you will switch on at that time, and have a name. The fields start with the default hotspot, detbmx and detbmx123: set the hotspot of your phone to that, or type your own. Every board loaded on this page remembers the hotspot. Empty the hotspot name if you will only ever use a cable.",
               "Hanya untuk nanti. Papan yang sudah berisi program bisa di-update lewat Wi-Fi, tanpa kabel (lihat Update). Untuk itu papan harus tahu hotspot HP-mu, yang akan kamu nyalakan saat itu, dan punya nama. Isian dimulai dengan hotspot bawaan, detbmx dan detbmx123: atur hotspot HP-mu ke itu, atau ketik hotspotmu sendiri. Setiap papan yang diisi di halaman ini mengingat hotspotnya. Kosongkan nama hotspot kalau kamu hanya akan memakai kabel."],
    net_ssid: ["Hotspot name", "Nama hotspot"],
    net_pass: ["Hotspot password", "Kata sandi hotspot"],
    net_showPass: ["Show the password", "Tampilkan kata sandi"],
    net_hidePass: ["Hide the password", "Sembunyikan kata sandi"],
    net_passNote: ["The password is written into the memory of each board, not protected. The default password is public (it is written on this page): anyone who starts a hotspot with that name and password while a board is switched on near it can update that board, so type your own if others may be around, and use one you do not use anywhere else. This page keeps a password you type only until you close the tab. The phone hotspot must use the 2.4 GHz band (on an iPhone: Maximise Compatibility).",
                   "Kata sandi ditulis ke memori tiap papan, tidak terlindungi. Kata sandi bawaan bersifat publik (tertulis di halaman ini): siapa pun yang membuat hotspot dengan nama dan kata sandi itu saat papan dinyalakan di dekatnya bisa meng-update papan itu, jadi ketik milikmu sendiri kalau ada orang lain di sekitar, dan pakai yang tidak kamu pakai di tempat lain. Halaman ini menyimpan kata sandi yang kamu ketik hanya sampai tab ditutup. Hotspot HP harus memakai pita 2,4 GHz (di iPhone: Maximise Compatibility)."],
    net_badSsid: ["The hotspot name must be 1 to 32 characters.", "Nama hotspot harus 1 sampai 32 karakter."],
    net_badPass: ["The hotspot password must be 8 to 63 characters (or empty, for an open hotspot).", "Kata sandi hotspot harus 8 sampai 63 karakter (atau kosong, untuk hotspot terbuka)."],
    net_badName: ["Fix the board name below first.", "Perbaiki dulu nama papan di bawah."],
    net_nameLabel: ["Name of this board", "Nama papan ini"],
    net_nameBad: ["Type 1 to 8 letters a to z, digits or -, for example 001.", "Ketik 1 sampai 8 huruf a sampai z, angka atau -, misalnya 001."],
    net_nameOk: ["Address on the hotspot: http://{name}.local", "Alamat di hotspot: http://{name}.local"],
    net_nameUsed: ["This number was already loaded in this browser. Two boards with the same name get in each other's way: use another number.",
                   "Nomor ini sudah dipakai di browser ini. Dua papan dengan nama sama saling mengganggu: pakai nomor lain."],
    net_nameOff: ["Type a hotspot name above to give this board a name for later updates.", "Ketik nama hotspot di atas untuk memberi papan ini nama untuk update nanti."],

    // ---- the pointer on Load programs ----
    ota_usbOnly: ["This page is for a board that has never had a program: the first load, by USB cable. A board that already has one is updated over Wi-Fi, no cable.",
                  "Halaman ini untuk papan yang belum pernah berisi program: pengisian pertama, lewat kabel USB. Papan yang sudah berisi program di-update lewat Wi-Fi, tanpa kabel."],
    ota_goUpdate: ["Update a board over Wi-Fi →", "Update papan lewat Wi-Fi →"],

    // ---- the Update pages ----
    navUpdate: ["Update", "Update"],
    ota_title: ["Update a board, no cable", "Update papan, tanpa kabel"],
    ota_intro: ["For a board that already has a program and was given your hotspot when it was loaded. Choose its settings here and download one update file: the program and the settings together. Then send that file to the board from the board's own page.",
                "Untuk papan yang sudah berisi program dan sudah diberi hotspotmu saat diisi. Pilih pengaturannya di sini dan unduh satu file update: program dan pengaturan sekaligus. Lalu kirim file itu ke papan dari halaman milik papan itu sendiri."],
    ota_newBoard: ["A new board, or one loaded before Wi-Fi updates existed, has to be loaded over USB first.", "Papan baru, atau papan yang diisi sebelum update Wi-Fi ada, harus diisi lewat USB dulu."],
    ota_goUsb: ["← Load over USB (first time)", "← Isi lewat USB (pertama kali)"],
    ota_back: ["Back to the start", "Kembali ke awal"],
    ota_step1: ["In the card of a board, check its technical settings: sleep time, and the wait (gate controller) or the range (checkpoint). They go into the file, and the board changes to them together with the program. The first values are the ones you chose on the USB page.",
                "Di kartu papan, periksa pengaturan teknisnya: waktu tidur, dan jeda (pengendali gerbang) atau jangkauan (checkpoint). Semua masuk ke file, dan papan berganti ke nilai itu bersama programnya. Nilai awalnya yang kamu pilih di halaman USB."],
    ota_step2: ["Only if you need it, open the basic settings: the board's name, its hotspot and its partner's address. They are hidden because they are the dangerous ones: a pop-up warns you first. Leave a field empty and the board keeps its own.",
                "Hanya kalau perlu, buka pengaturan dasar: nama papan, hotspot, dan alamat pasangannya. Disembunyikan karena ini yang berbahaya: sebuah pop-up memperingatkanmu dulu. Biarkan isian kosong dan papan memakai miliknya."],
    ota_step3: ["Press “Download the update file”. You can do it in advance, at home: at the track the laptop only needs the hotspot, not the internet.",
                "Tekan “Unduh file update”. Bisa dilakukan lebih dulu, di rumah: di lintasan laptop hanya butuh hotspot, tidak perlu internet."],
    ota_step4: ["At the track, switch your phone's hotspot on (2.4 GHz), then the board. For about two seconds the board looks for the hotspot, then it shows that it is waiting for you (see its card).",
                "Di lintasan, nyalakan hotspot HP-mu (2,4 GHz), lalu papannya. Sekitar dua detik papan mencari hotspot, lalu menunjukkan bahwa ia menunggumu (lihat kartunya)."],
    ota_step5: ["On a laptop or another phone on the same hotspot, open the board's address: press Open (it uses the board's number, 001 at first; if the board has another, type it under the basic settings, “Its number now”). If it does not open, use the address that the hotspot lists for the board.",
                "Di laptop atau HP lain pada hotspot yang sama, buka alamat papan: tekan Buka (memakai nomor papan, awalnya 001; kalau papan punya nomor lain, ketik di pengaturan dasar, “Nomornya sekarang”). Kalau tidak terbuka, pakai alamat yang ditampilkan hotspot untuk papan itu."],
    ota_step6: ["On the board's page press “Choose the update file…” and pick the file you downloaded. The board takes the program and the settings, says what it saved, and restarts by itself. “Finish and restart the board” leaves without updating.",
                "Di halaman papan tekan “Pilih file update…” dan pilih file yang kamu unduh. Papan mengambil program dan pengaturannya, menyebutkan apa yang tersimpan, lalu restart sendiri. “Selesai dan nyalakan ulang papan” keluar tanpa meng-update."],
    ota_k_gate: ["Gate controller", "Pengendali gerbang"],
    ota_k_light: ["Light indicator", "Indikator lampu"],
    ota_k_display: ["Display", "Display"],
    ota_k_checkpoint: ["Checkpoint", "Checkpoint"],
    ota_sig_gate: ["Waiting for you: it beeps once when it has joined the hotspot, and its magnet stays held.", "Menunggumu: berbunyi sekali setelah tersambung ke hotspot, dan magnetnya tetap menahan."],
    ota_sig_light: ["Waiting for you: one cyan ring.", "Menunggumu: satu cincin cyan."],
    ota_sig_display: ["Waiting for you: it shows UPd.", "Menunggumu: menampilkan UPd."],
    ota_sig_checkpoint: ["Waiting for you: it has no indicator (its serial port prints [UPDATE]).", "Menunggumu: tidak punya indikator (port serialnya menulis [UPDATE])."],
    ota_info: ["Version {version} · build {build} · {mb} MB", "Versi {version} · build {build} · {mb} MB"],
    ota_infoNone: ["The newest version could not be read: open this page from the website.", "Versi terbaru tidak terbaca: buka halaman ini dari website."],

    // technical settings: in every update file
    ota_techTitle: ["Technical settings", "Pengaturan teknis"],
    ota_techOn: ["Put these in the file: the board changes to them with the program", "Masukkan ke file: papan berganti ke nilai ini bersama programnya"],

    // basic settings: hidden until the person has read the warning; an empty field changes nothing
    ota_basicTitle: ["Basic settings (dangerous)", "Pengaturan dasar (berbahaya)"],
    ota_alertTitle: ["Careful: these change who the board is.", "Hati-hati: ini mengubah siapa papan itu."],
    ota_alertBody: ["A new number changes the board's address. A new hotspot name or password is what the board looks for from its next start: with a typo it never joins and, unless you keep the old hotspot as a backup (below), only a USB cable brings it back. A new partner address changes which board it talks to. Leave a field empty to keep what the board has.",
                    "Nomor baru mengubah alamat papan. Nama atau kata sandi hotspot baru adalah yang dicari papan sejak start berikutnya: kalau salah ketik, papan tidak pernah tersambung dan, kecuali hotspot lama kamu simpan sebagai cadangan (di bawah), hanya kabel USB yang bisa menolong. Alamat pasangan baru mengubah papan mana yang diajak bicara. Kosongkan isian untuk memakai yang ada di papan."],
    ota_willChange: ["This file will change: {list}.", "File ini akan mengubah: {list}."],
    ota_basicOpen: ["Change the basic settings…", "Ubah pengaturan dasar…"],
    ota_openConfirm: ["Careful: the basic settings change who the board is.\n\n- A new number changes the board's address.\n- A new hotspot name or password is what the board looks for from its next start. With a typo it never joins, and only a USB cable brings it back (unless you keep the old hotspot as a backup).\n- A new partner address changes which board it talks to.\n\nOpen the basic settings?",
                      "Hati-hati: pengaturan dasar mengubah siapa papan itu.\n\n- Nomor baru mengubah alamat papan.\n- Nama atau kata sandi hotspot baru adalah yang dicari papan sejak start berikutnya. Kalau salah ketik, papan tidak pernah tersambung, dan hanya kabel USB yang bisa menolong (kecuali hotspot lama kamu simpan sebagai cadangan).\n- Alamat pasangan baru mengubah papan mana yang diajak bicara.\n\nBuka pengaturan dasar?"],
    ota_newNum: ["New number (empty = keep the name)", "Nomor baru (kosong = nama tetap)"],
    ota_newSsid: ["New hotspot name (empty = keep)", "Nama hotspot baru (kosong = tetap)"],
    ota_newPass: ["Its password (empty = open hotspot)", "Kata sandinya (kosong = hotspot terbuka)"],
    ota_backup: ["Keep the old hotspot as a backup: if the new one has a typo, the board can still join the old one", "Simpan hotspot lama sebagai cadangan: kalau yang baru salah ketik, papan masih bisa masuk ke yang lama"],
    ota_peer: ["Partner address (empty = keep)", "Alamat pasangan (kosong = tetap)"],
    ota_unpair: ["Forget the partner instead", "Lupakan pasangan saja"],

    // what is wrong with what is typed
    ota_badWait: ["The wait must be 0.5 to 8 seconds, the shortest not above the longest.", "Jeda harus 0,5 sampai 8 detik, yang tersingkat tidak lebih dari yang terlama."],
    ota_badRange: ["Range: 10 to 250 cm, the first smaller than the second; trigger automatic, or 10 to 95 %.", "Jangkauan: 10 sampai 250 cm, yang pertama lebih kecil dari yang kedua; pemicu otomatis, atau 10 sampai 95 %."],
    ota_autoOld: ["Automatic needs a checkpoint that already runs this version: a board with an older program refuses a file that has Automatic in it. For the first update of such a board untick the box above and type a percentage, or untick the technical settings.", "Otomatis memerlukan pos yang sudah memakai versi ini: papan dengan program lama menolak file yang berisi Otomatis. Untuk pembaruan pertama papan seperti itu, hilangkan centang di atas lalu isi persentase, atau hilangkan centang pengaturan teknis."],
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
    ota_good1: ["The technical settings go with every update file (untick them in a card to send only the program). The basic settings (name, hotspot, partner address) only go when you fill them in: an empty field means the board keeps its own, always.",
                "Pengaturan teknis ikut di setiap file update (hilangkan centangnya di kartu untuk mengirim program saja). Pengaturan dasar (nama, hotspot, alamat pasangan) hanya ikut kalau kamu mengisinya: isian kosong berarti papan selalu memakai miliknya."],
    ota_good2: ["The board checks the whole file before it changes anything: the kind of board, the program against its checksum, every setting. A file for another kind of board, a damaged or cut one, or one that does not fit is refused, and nothing is written.",
                "Papan memeriksa seluruh file sebelum mengubah apa pun: jenis papan, program terhadap checksum-nya, tiap pengaturan. File untuk jenis papan lain, yang rusak atau terpotong, atau yang tidak muat ditolak, dan tidak ada yang ditulis."],
    ota_good3: ["A new program that stops working before it has run for 6 seconds is replaced by the old one at the next power-on.",
                "Program baru yang berhenti sebelum berjalan 6 detik diganti program lama saat dinyalakan berikutnya."],
    ota_good4: ["If you change the hotspot, the file holds its password in plain text: keep the file to yourself and delete it after use. Anyone on your hotspot can open a board's page and update it: use a hotspot password you do not share. The page is plain http: a small board cannot hold a certificate.",
                "Kalau kamu mengubah hotspot, file berisi kata sandinya apa adanya: simpan file itu sendiri dan hapus setelah dipakai. Siapa pun di hotspot-mu bisa membuka halaman papan dan meng-update-nya: pakai kata sandi hotspot yang tidak kamu bagikan. Halamannya http biasa: papan kecil tidak bisa menyimpan sertifikat."],
    ota_good5: ["A new name is the board's address from the next restart on, and a new hotspot is where it looks from the next start on: switch that hotspot on before you switch the board on.",
                "Nama baru jadi alamat papan mulai restart berikutnya, dan hotspot baru jadi tempat papan mencari mulai start berikutnya: nyalakan hotspot itu sebelum menyalakan papan."],
    ota_good6: ["The gate controller and the pedal: holding the pedal for 0.7 seconds leaves update mode, and holding it at power-on skips it. The display has the same with its button. The light and the checkpoint have no button.",
                "Pengendali gerbang dan pedal: menahan pedal 0,7 detik keluar dari mode update, dan menahannya saat dinyalakan melewatinya. Display sama dengan tombolnya. Lampu dan checkpoint tidak punya tombol."]
  };

  for (var k in N) App.T[k] = N[k];
})();
