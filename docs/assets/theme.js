/* Light or dark. The choice is kept in this browser (detbmx-theme); without a choice the page follows the device.
   This file loads in the <head>, before the page is drawn, so the page never flashes the wrong colours. */
(function () {
  var KEY = 'detbmx-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var COLOR = { light: '#f6f6f3', dark: '#0a0b0f' };            // the browser bar on a phone

  function stored() {
    try { var s = localStorage.getItem(KEY); return s === 'dark' || s === 'light' ? s : null; } catch (e) { return null; }
  }
  function wanted() { return stored() || (mq && mq.matches ? 'dark' : 'light'); }

  function paint(mode) {
    root.setAttribute('data-theme', mode);
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', COLOR[mode]);
    var btns = document.querySelectorAll ? document.querySelectorAll('[data-theme-btn]') : [];
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-pressed', mode === 'dark' ? 'true' : 'false');
  }

  function set(mode, remember) {
    mode = mode === 'dark' ? 'dark' : 'light';
    if (remember) { try { localStorage.setItem(KEY, mode); } catch (e) {} }
    // for a moment the colours glide instead of jumping
    root.classList.add('theme-glide');
    paint(mode);
    clearTimeout(set.t);
    set.t = setTimeout(function () { root.classList.remove('theme-glide'); }, 400);
  }

  window.DetBMX = window.DetBMX || {};
  window.DetBMX.theme = {
    get: function () { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; },
    set: set,
    toggle: function () { set(window.DetBMX.theme.get() === 'dark' ? 'light' : 'dark', true); }
  };

  paint(wanted());
  document.addEventListener('DOMContentLoaded', function () {
    paint(window.DetBMX.theme.get());                 // now the buttons exist: show the state on them
    var btns = document.querySelectorAll('[data-theme-btn]');
    for (var i = 0; i < btns.length; i++) btns[i].addEventListener('click', window.DetBMX.theme.toggle);
  });
  // the device switches between light and dark, and no choice was made here: follow it
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (!stored()) set(wanted(), false); });
})();
