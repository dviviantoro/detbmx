#pragma once
// The page a board in update mode serves at http://<name>.local and at its IP address (board_update.cpp).
// Plain HTML, no libraries, in English and Bahasa Indonesia. It shows what matters while updating (what the board is, its
// program, the battery, the hotspot) and one thing to do: choose the update file. It changes no setting by itself: name,
// hotspot, partner address and the technical settings all arrive in the update file that the website's Update page made.
// It talks to the board with three requests:
//   GET  /api/status         what the board is and what it is set to
//   POST /api/update         the update file (the raw file as the body): a program with the settings that go with it
//                            (lib/board_update/board_bundle.h), or a plain program with no settings
//   POST /api/leave          restart into normal work
// The person chooses the file here: the board has no internet of its own and does not speak https, so the website cannot
// send it.
// tools/mock-board.js serves this same page on a computer with a pretend board, to look at it and to test it.

#include <pgmspace.h>

static const char UPDATE_PAGE[] PROGMEM = R"HTML(<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>DetBMX</title>
<style>
:root{color-scheme:light}
*{box-sizing:border-box}
body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:#101318;margin:0 auto;padding:16px;max-width:640px;-webkit-font-smoothing:antialiased}
.top{display:flex;align-items:center;justify-content:space-between;margin:0 0 20px}
.brand{display:inline-flex;align-items:center;gap:10px;font-style:italic;font-weight:800;font-size:18px;letter-spacing:-.01em}.brand b{box-shadow:inset 0 -.3em 0 #ffd60a}
.logo{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;background:#ffd60a}
h1{font-style:italic;font-weight:800;font-size:26px;line-height:1.1;letter-spacing:-.02em;margin:0 0 10px;word-break:break-word}
h2{font-size:11.5px;letter-spacing:.12em;text-transform:uppercase;color:#596273;margin:0 0 10px}
.card{border:1px solid #e6e8ed;border-radius:18px;padding:16px 18px;margin:12px 0;background:#f6f7f9}
.sub{color:#596273;margin:0 0 6px}
.tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.08em;line-height:1;background:rgba(255,214,10,.22);color:#101318;padding:5px 9px;border-radius:999px;box-shadow:inset 0 0 0 1px #f0bf00;margin-right:6px}
dl{display:grid;grid-template-columns:7.5em 1fr;gap:6px 12px;margin:0}dt{color:#596273}dd{margin:0;overflow-wrap:anywhere}
a{color:#101318;text-decoration-color:#f0bf00;text-decoration-thickness:2px;text-underline-offset:3px}
button,.btn{font:inherit;font-weight:700;border:0;background:#fff;box-shadow:inset 0 0 0 1px #d2d6de;color:#101318;border-radius:12px;padding:12px 20px;cursor:pointer;display:inline-block}
button.pri,.btn.pri{background:#ffd60a;color:#0b0d11;box-shadow:none}button:disabled,.btn.off{opacity:.45;cursor:default}
button.lnk{background:#eceef2;box-shadow:none;color:#596273;padding:7px 13px;border-radius:999px;font-size:12.5px;letter-spacing:.06em}
.ok{color:#0b7a4a}.bad{color:#c2321d}.warn{color:#8f6500}p{margin:6px 0}
progress{-webkit-appearance:none;appearance:none;display:block;width:100%;height:8px;margin-top:12px;border:0;border-radius:99px;overflow:hidden;background:#e3e6eb;color:#ffd60a}
progress::-webkit-progress-bar{background:#e3e6eb}progress::-webkit-progress-value{background:#ffd60a}progress::-moz-progress-bar{background:#ffd60a}
.small{font-size:13px;color:#596273}
#upd-res{white-space:pre-line}
[hidden]{display:none!important}
</style></head><body>
<div class="top"><span class="brand"><span class="logo"><svg width="20" height="20" viewBox="0 0 64 64" aria-hidden="true"><path d="M12 46 27 18h8L20 46zm19 0 15-28h8L39 46z" fill="#0b0d11"/></svg></span><span>DET<b>BMX</b></span></span><button class="lnk" id="lang">ID</button></div>
<h1 id="nm">&hellip;</h1><p class="sub"><span class="tag" data-i="mode"></span> <span data-i="paused"></span></p>

<div class="card"><h2 data-i="board"></h2><dl id="info"></dl></div>

<div class="card" id="c-upd"><h2 data-i="updTitle"></h2>
<p id="upd-msg" class="small" data-i="pick"></p>
<label class="btn pri" id="b-file-l"><span data-i="chooseFile"></span><input type="file" id="file" hidden></label>
<progress id="prog" max="100" value="0" hidden></progress><p id="upd-res"></p></div>

<div class="card"><button id="b-leave" data-i="leave"></button><p id="leave-msg"></p></div>

<script>
(function(){
var D={en:{mode:"UPDATE MODE",paused:"This microcontroller is paused for updating. Finish below to go back to normal work.",board:"This microcontroller",
kind:"Kind",mac:"Address",prog:"Program",bat:"Battery",hot:"Hotspot",slot:"Slot",
updTitle:"Update program",chooseFile:"Choose the update file…",pick:"Choose the update file you downloaded from the DetBMX website (its Update page). It carries the program and the settings you chose there.",
sending:"Sending to the microcontroller…",updated:"Updated. It restarts and goes back to normal work. Settings are kept. You can close this page.",
updatedFile:"Updated. It restarts and goes back to normal work. You can close this page.",
fromFile:"Settings saved from the file: {l}.",keptRest:"All other settings are kept.",notFromFile:"NOT saved: {l}. The program is installed. Make a new update file with these settings and send it again.",
newAddr:"The microcontroller is at http://{n}.local from now on.",
w_sleep:"sleep time",w_wait:"random wait",w_range:"range",w_partner:"partner address",w_net:"name and hotspot",
lost:"The connection to the microcontroller was lost.",fileNote:"Plain program: it carries no settings and is not checked against a checksum.",fileBundle:"Update file: the program is checked against the checksum inside it.",
leave:"Finish and restart the microcontroller",left:"The microcontroller restarted and works as normal. Close this page.",busy:"Wait for the update to finish.",
rssi:"signal {q}",batLow:"too low to update"},
id:{mode:"MODE UPDATE",paused:"Mikrokontroler ini dijeda untuk update. Tekan Selesai di bawah untuk kembali bekerja biasa.",board:"Mikrokontroler ini",
kind:"Jenis",mac:"Alamat",prog:"Program",bat:"Baterai",hot:"Hotspot",slot:"Slot",
updTitle:"Update program",chooseFile:"Pilih file update…",pick:"Pilih file update yang kamu unduh dari website DetBMX (halaman Update). Isinya program dan pengaturan yang kamu pilih di sana.",
sending:"Mengirim ke mikrokontroler…",updated:"Selesai. Ia menyala ulang dan kembali bekerja biasa. Pengaturan tetap. Halaman ini boleh ditutup.",
updatedFile:"Selesai. Ia menyala ulang dan kembali bekerja biasa. Halaman ini boleh ditutup.",
fromFile:"Pengaturan dari file yang tersimpan: {l}.",keptRest:"Pengaturan lain tetap.",notFromFile:"TIDAK tersimpan: {l}. Program sudah terpasang. Buat file update baru dengan pengaturan ini dan kirim lagi.",
newAddr:"Mulai sekarang mikrokontroler ada di http://{n}.local.",
w_sleep:"waktu tidur",w_wait:"tunggu acak",w_range:"jangkauan",w_partner:"alamat pasangan",w_net:"nama dan hotspot",
lost:"Sambungan ke mikrokontroler terputus.",fileNote:"Program biasa: tanpa pengaturan dan tidak dicocokkan dengan checksum.",fileBundle:"File update: program dicocokkan dengan checksum di dalamnya.",
leave:"Selesai dan nyalakan ulang mikrokontroler",left:"Mikrokontroler sudah menyala ulang dan bekerja biasa. Tutup halaman ini.",busy:"Tunggu sampai update selesai.",
rssi:"sinyal {q}",batLow:"terlalu rendah untuk update"}};
var L=localStorage.getItem('lang')||(navigator.language||'en').slice(0,2);if(!D[L])L='en';
var S=null,busy=false,started=false,$=function(i){return document.getElementById(i)};
function t(k,v){var s=D[L][k]||D.en[k]||k;for(var x in v||{})s=s.replace('{'+x+'}',v[x]);return s}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function say(id,txt,cls){var e=$(id);e.textContent=txt;e.className=cls||''}
function fill(){var e=document.querySelectorAll('[data-i]');for(var i=0;i<e.length;i++)e[i].textContent=t(e[i].getAttribute('data-i'));$('lang').textContent=L=='en'?'ID':'EN';document.documentElement.lang=L}
function J(u,o){return fetch(u,o).then(function(r){return r.text().then(function(x){var j={};try{j=JSON.parse(x)}catch(e){}
if(!r.ok||j.ok===false)throw new Error(j.error||('HTTP '+r.status));return j})})}
function row(k,v){return '<dt>'+t(k)+'</dt><dd>'+v+'</dd>'}
function show(){
 $('nm').textContent=S.name;document.title=S.name;var b='';
 b+=row('kind',esc(S.label)+' · <a href="http://'+esc(S.name)+'.local">'+esc(S.name)+'.local</a> · '+esc(S.ip));
 b+=row('mac',esc(S.mac));b+=row('prog',esc(S.version)+' <span class="small">('+t('slot')+' '+esc(S.slot)+')</span>');
 if(S.battery&&S.battery.mv>0)b+=row('bat',(S.battery.mv/1000).toFixed(1)+' V · '+(S.battery.low?'<span class="bad">'+t('batLow')+'</span>':'<span class="ok">OK</span>'));
 b+=row('hot',esc(S.ssid)+' · '+t('rssi',{q:S.rssi+' dBm'}));
 $('info').innerHTML=b}
function lock(on){busy=on;var e=document.querySelectorAll('button,input');for(var i=0;i<e.length;i++)if(e[i].id!='lang')e[i].disabled=on;$('b-file-l').className='btn pri'+(on?' off':'')}
function send(blob){return new Promise(function(ok,no){var x=new XMLHttpRequest();
 x.open('POST','/api/update');x.setRequestHeader('Content-Type','application/octet-stream');
 x.upload.onprogress=function(e){if(e.lengthComputable)$('prog').value=100*e.loaded/e.total};
 x.onload=function(){var j={};try{j=JSON.parse(x.responseText)}catch(e){}if(x.status==200&&j.ok)ok(j);else no(new Error(j.error||('HTTP '+x.status)))};
 x.onerror=function(){no(new Error(t('lost')))};x.send(blob)})}
function words(l){return String(l||'').split(',').filter(Boolean).map(function(k){return t('w_'+k)}).join(', ')}
function result(j){
 if(j.applied===undefined)return t('updated');
 var m=t('updatedFile'),a=words(j.applied),f=words(j.failed);
 if(a)m+='\n'+t('fromFile',{l:a})+' '+t('keptRest');
 if(j.name)m+='\n'+t('newAddr',{n:j.name});
 if(f)m+='\n'+t('notFromFile',{l:f});
 return m}
function install(file,note){
 started=true;lock(true);$('prog').hidden=false;$('prog').value=0;say('upd-res','');say('upd-msg',t('sending')+' '+note);
 send(file).then(function(j){
  $('prog').value=100;say('upd-res',result(j),j.failed?'warn':'ok');load().catch(function(){});
  var e=document.querySelectorAll('button,input');for(var i=0;i<e.length;i++)if(e[i].id!='lang')e[i].disabled=true;busy=true;$('b-file-l').className='btn pri off'}).catch(function(e){
  lock(false);$('prog').hidden=true;say('upd-res',e.message,'bad')})}
$('file').onchange=function(){var f=this.files[0];this.value='';if(!f)return;
 var go=function(b){install(f,t(b?'fileBundle':'fileNote'))};
 if(f.slice&&f.slice(0,4).arrayBuffer)f.slice(0,4).arrayBuffer().then(function(a){go(new TextDecoder().decode(a)=='DBMU')},function(){go(false)});else go(false)};
$('b-leave').onclick=function(){if(busy){say('leave-msg',t('busy'),'warn');return}
 J('/api/leave',{method:'POST'}).then(function(){say('leave-msg',t('left'),'ok');lock(true);$('lang').disabled=false}).catch(function(e){say('leave-msg',e.message,'bad')})};
$('lang').onclick=function(){L=L=='en'?'id':'en';localStorage.setItem('lang',L);var m=started?$('upd-msg').textContent:'';fill();if(started)$('upd-msg').textContent=m;if(S)show()};
function load(){return J('/api/status').then(function(j){S=j;show()})}
fill();load().catch(function(e){say('upd-msg',e.message,'bad')});
})();
</script></body></html>)HTML";
