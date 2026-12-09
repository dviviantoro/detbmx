/* Navigation, copy buttons, saved checklists. */
(function () {
  'use strict';

  // ---------- active section in the rail ----------
  var links = Array.prototype.slice.call(document.querySelectorAll('#nav a'));
  var byId = {};
  links.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
  var sections = Array.prototype.slice.call(document.querySelectorAll('section[data-nav]'));

  function setActive(id) {
    links.forEach(function (a) { a.classList.remove('active'); });
    if (byId[id]) {
      byId[id].classList.add('active');
      // keep the active link visible in the horizontal mobile nav
      if (window.innerWidth <= 960) byId[id].scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  }
  function onScroll() {
    var y = window.scrollY + window.innerHeight * 0.3, cur = null;
    sections.forEach(function (s) { if (s.offsetTop <= y) cur = s.id; });
    setActive(cur);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---------- copy buttons ----------
  document.querySelectorAll('pre.code').forEach(function (pre) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'copy'; b.textContent = 'copy';
    b.addEventListener('click', function () {
      var text = pre.querySelector('code').innerText;
      function done() { b.textContent = 'copied'; b.classList.add('done'); setTimeout(function () { b.textContent = 'copy'; b.classList.remove('done'); }, 1400); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else fallback();
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); done(); } catch (e) {}
        document.body.removeChild(ta);
      }
    });
    pre.appendChild(b);
  });

  // ---------- saved checklists ----------
  var boxes = Array.prototype.slice.call(document.querySelectorAll('.chk input[data-key]'));
  var KEY = 'racetimer-guide:';
  function store(k, v) { try { if (v === null) localStorage.removeItem(KEY + k); else localStorage.setItem(KEY + k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(KEY + k); } catch (e) { return null; } }
  var count = document.getElementById('chk-count'), bar = document.getElementById('chk-bar');
  function updateCount() {
    var n = boxes.filter(function (b) { return b.checked; }).length;
    count.textContent = n + '/' + boxes.length;
    bar.style.width = (boxes.length ? (100 * n / boxes.length) : 0) + '%';
  }
  boxes.forEach(function (b) {
    b.checked = load(b.getAttribute('data-key')) === '1';
    b.addEventListener('change', function () { store(b.getAttribute('data-key'), b.checked ? '1' : null); updateCount(); });
  });
  updateCount();
})();
