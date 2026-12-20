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
:root{color-scheme:dark}
body{font:15px/1.45 system-ui,sans-serif;background:#0b0e13;color:#e8ecf2;margin:0 auto;padding:16px;max-width:660px}
h1{font-size:21px;margin:0 0 2px}h2{font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:#f5c400;margin:0 0 8px}
.card{border:1px solid #2a3140;border-radius:10px;padding:12px 14px;margin:12px 0;background:#121722}
.sub{color:#93a0b5;margin:0 0 8px}.tag{font-size:11px;background:#16365f;color:#7db7ff;padding:2px 7px;border-radius:5px;vertical-align:middle}
dl{display:grid;grid-template-columns:7.5em 1fr;gap:3px 10px;margin:0}dt{color:#93a0b5}dd{margin:0;word-break:break-all}
button,.btn{font:inherit;border:1px solid #394258;background:#1b2231;color:#e8ecf2;border-radius:8px;padding:8px 14px;cursor:pointer;display:inline-block}
button.pri,.btn.pri{background:#f5c400;color:#1b1500;border-color:#f5c400;font-weight:700}button:disabled,.btn.off{opacity:.45;cursor:default}
button.lnk{background:none;border:0;color:#7db7ff;padding:2px 6px}
.ok{color:#43d9a0}.bad{color:#ff7b72}.warn{color:#f5c400}p{margin:6px 0}
progress{width:100%;height:14px;margin-top:8px}.small{font-size:12.5px;color:#93a0b5}
#upd-res{white-space:pre-line}
[hidden]{display:none!important}
</style></head><body>
<div style="float:right"><button class="lnk" id="lang">ID</button></div>
<h1 id="nm">&hellip;</h1><p class="sub"><span class="tag" data-i="mode"></span> <span data-i="paused"></span></p>

<div class="card"><h2 data-i="board"></h2><dl id="info"></dl></div>

<div class="card" id="c-upd"><h2 data-i="updTitle"></h2>
<p id="upd-msg" class="small" data-i="pick"></p>
<label class="btn pri" id="b-file-l"><span data-i="chooseFile"></span><input type="file" id="file" hidden></label>
<progress id="prog" max="100" value="0" hidden></progress><p id="upd-res"></p></div>

<div class="card"><button class="pri" id="b-leave" data-i="leave"></button><p id="leave-msg"></p></div>

<script>
(function(){
var D={en:{mode:"UPDATE MODE",paused:"This board is paused for updating. Finish below to go back to normal work.",board:"This board",
kind:"Kind",mac:"Board",prog:"Program",bat:"Battery",hot:"Hotspot",slot:"Slot",
updTitle:"Update program",chooseFile:"Choose the update file…",pick:"Choose the update file you downloaded from the DetBMX website (its Update page). It carries the program and the settings you chose there.",
sending:"Sending to the board…",updated:"Updated. The board restarts and goes back to normal work. Settings are kept. You can close this page.",
updatedFile:"Updated. The board restarts and goes back to normal work. You can close this page.",
fromFile:"Settings saved from the file: {l}.",keptRest:"All other settings are kept.",notFromFile:"NOT saved: {l}. The program is installed. Make a new update file with these settings and send it again.",
newAddr:"The board is at http://{n}.local from now on.",
w_sleep:"sleep time",w_wait:"random wait",w_range:"range",w_partner:"partner address",w_net:"name and hotspot",
lost:"The connection to the board was lost.",fileNote:"Plain program: it carries no settings and is not checked against a checksum.",fileBundle:"Update file: the program is checked against the checksum inside it.",
leave:"Finish and restart the board",left:"The board restarted and works as normal. Close this page.",busy:"Wait for the update to finish.",
rssi:"signal {q}",batLow:"too low to update"},
id:{mode:"MODE UPDATE",paused:"Papan ini dijeda untuk update. Tekan Selesai di bawah untuk kembali bekerja biasa.",board:"Papan ini",
kind:"Jenis",mac:"Papan",prog:"Program",bat:"Baterai",hot:"Hotspot",slot:"Slot",
updTitle:"Update program",chooseFile:"Pilih file update…",pick:"Pilih file update yang kamu unduh dari website DetBMX (halaman Update). Isinya program dan pengaturan yang kamu pilih di sana.",
sending:"Mengirim ke papan…",updated:"Selesai. Papan menyala ulang dan kembali bekerja biasa. Pengaturan tetap. Halaman ini boleh ditutup.",
updatedFile:"Selesai. Papan menyala ulang dan kembali bekerja biasa. Halaman ini boleh ditutup.",
fromFile:"Pengaturan dari file yang tersimpan: {l}.",keptRest:"Pengaturan lain tetap.",notFromFile:"TIDAK tersimpan: {l}. Program sudah terpasang. Buat file update baru dengan pengaturan ini dan kirim lagi.",
newAddr:"Mulai sekarang papan ada di http://{n}.local.",
w_sleep:"waktu tidur",w_wait:"tunggu acak",w_range:"jangkauan",w_partner:"alamat pasangan",w_net:"nama dan hotspot",
lost:"Sambungan ke papan terputus.",fileNote:"Program biasa: tanpa pengaturan dan tidak dicocokkan dengan checksum.",fileBundle:"File update: program dicocokkan dengan checksum di dalamnya.",
leave:"Selesai dan nyalakan ulang papan",left:"Papan sudah menyala ulang dan bekerja biasa. Tutup halaman ini.",busy:"Tunggu sampai update selesai.",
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
 b+=row('kind',esc(S.label)+' · <a href="http://'+esc(S.name)+'.local" style="color:#7db7ff">'+esc(S.name)+'.local</a> · '+esc(S.ip));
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
