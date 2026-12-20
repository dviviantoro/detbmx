/* The step cards of the "Load programs" pages (timer set and gate controller).
   Every card gets a tick box. A card stays locked until the cards before it are ticked, so nobody can
   load the second program before the first one is done. A card is ticked by hand, or by itself when
   its action succeeds (a program finished loading, the address was read, the pairing worked).
   The ticks are kept in this browser, one set per product. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App) return;
  var t = App.t;
  var KEY = 'detbmx-steps';

  var store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { store = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }

  var groups = {}, hooks = {};
  function tell(name, event, value) { (hooks[name] || []).forEach(function (h) { if (h[event]) h[event](value); }); }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;
    return n;
  }

  function Group(name, list, scope) {
    var g = this;
    g.name = name;
    g.scope = scope;
    g.list = list;
    g.cards = [];

    g.bar = el('div', 'stepbar');
    g.count = el('p', 'steps-count');
    g.count.setAttribute('aria-live', 'polite');
    g.reset = el('button', 'linkbtn');
    g.reset.type = 'button';
    g.bar.appendChild(g.count);
    g.bar.appendChild(g.reset);
    list.parentNode.insertBefore(g.bar, list);

    [].slice.call(list.children).forEach(function (li) {
      if (!li.classList.contains('stage')) return;
      var plate = li.querySelector('.s-head .plate');
      var c = {
        li: li,
        letter: plate ? plate.textContent.trim() : String(g.cards.length + 1),
        need: Number(li.getAttribute('data-installs')) || 1
      };
      c.lock = el('p', 'locknote');
      li.insertBefore(c.lock, li.firstChild);
      c.row = el('label', 'stepdone', '<input type="checkbox"><span class="cb" aria-hidden="true"></span><span class="st"></span><span class="sn"></span>');
      c.box = c.row.querySelector('input');
      c.st = c.row.querySelector('.st');
      c.sn = c.row.querySelector('.sn');
      li.appendChild(el('div', 'stepgap'));
      li.appendChild(c.row);
      c.box.addEventListener('change', function () { g.set(c.letter, c.box.checked, true); });
      g.cards.push(c);
    });

    g.reset.addEventListener('click', function () {
      g.cards.forEach(function (c) { delete store[g.key(c.letter)]; delete store[g.key(c.letter) + '#']; });
      save();
      g.render();
      tell(g.name, 'reset');
    });
    g.render();
  }

  Group.prototype.key = function (letter) { return this.scope + '-' + letter; };
  Group.prototype.find = function (letter) {
    for (var i = 0; i < this.cards.length; i++) if (this.cards[i].letter === letter) return this.cards[i];
    return null;
  };
  Group.prototype.done = function (letter) { return !!store[this.key(letter)]; };

  // A manual tick or untick also resets the install counter of that card.
  Group.prototype.set = function (letter, on, byHand) {
    var c = this.find(letter);
    if (!c || (!on && !store[this.key(letter)])) return;
    if (on === !!store[this.key(letter)]) return;
    if (on) store[this.key(letter)] = true; else delete store[this.key(letter)];
    if (!on || byHand) delete store[this.key(letter) + '#'];
    save();
    this.render();
  };

  // One more program finished loading on this card; it is ticked when it has had as many as it needs.
  Group.prototype.loaded = function (letter) {
    var c = this.find(letter);
    if (!c || this.locked(c)) return;
    var k = this.key(letter) + '#';
    store[k] = (store[k] || 0) + 1;
    if (store[k] >= c.need) store[this.key(letter)] = true;
    save();
    this.render();
    tell(this.name, 'loaded', letter);
  };

  // A card is locked while any card before it is not ticked.
  Group.prototype.locked = function (card) {
    for (var i = 0; i < this.cards.length && this.cards[i] !== card; i++) {
      if (!store[this.key(this.cards[i].letter)]) return true;
    }
    return false;
  };

  Group.prototype.render = function () {
    var g = this, n = 0, firstOpen = null;
    g.cards.forEach(function (c) {
      var done = !!store[g.key(c.letter)], locked = g.locked(c);
      if (done) n++;
      if (!done && !locked && !firstOpen) firstOpen = c;
      c.li.classList.toggle('locked', locked);
      c.li.classList.toggle('done', done);
      c.li.classList.toggle('current', !done && !locked);
      c.li.setAttribute('aria-disabled', locked ? 'true' : 'false');
      if (locked) c.li.setAttribute('inert', ''); else c.li.removeAttribute('inert');
      c.box.checked = done;
      var prev = null;
      for (var i = 0; i < g.cards.length && g.cards[i] !== c; i++) if (!store[g.key(g.cards[i].letter)]) { prev = g.cards[i]; break; }
      c.lock.textContent = prev ? t('stepLocked', { l: prev.letter }) : '';
      c.st.textContent = t('stepDone');
      var loaded = store[g.key(c.letter) + '#'] || 0;
      c.sn.textContent = c.need > 1 ? t('stepLoaded', { n: Math.min(loaded, c.need), total: c.need }) : '';
    });
    var all = n === g.cards.length;
    g.count.textContent = (all ? '★ ' : '') + t('stepsCount', { n: n, total: g.cards.length });
    g.count.style.color = all ? 'var(--ok)' : '';
    g.reset.textContent = t('stepsReset');
    g.reset.hidden = n === 0;
  };

  function renderAll() { Object.keys(groups).forEach(function (k) { groups[k].render(); }); }

  // ---------- noticing that a program finished loading ----------
  // ESP Web Tools opens a dialog for every install and tells the page nothing when it is done. The dialog
  // keeps its install state in a property, so the page looks at it while the dialog is open. If a later
  // version of the tool changes that, nothing breaks: the cards just have to be ticked by hand.
  var lastButton = null;
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('esp-web-install-button');
    if (b) lastButton = b;
  }, true);

  function cardOf(node) {
    for (var k in groups) {
      var g = groups[k];
      for (var i = 0; i < g.cards.length; i++) if (g.cards[i].li.contains(node)) return { g: g, c: g.cards[i] };
    }
    return null;
  }

  function watch(dialog) {
    var button = lastButton, counted = false;
    var timer = setInterval(function () {
      if (!dialog.isConnected) { clearInterval(timer); return; }
      var s = dialog._installState;
      if (!counted && s && s.state === 'finished') {
        counted = true;
        var hit = button && cardOf(button);
        if (hit) hit.g.loaded(hit.c.letter);
      }
    }, 400);
  }

  if (window.MutationObserver) {
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        [].forEach.call(m.addedNodes, function (n) {
          if (n.nodeType === 1 && n.tagName === 'EWT-INSTALL-DIALOG') watch(n);
        });
      });
    }).observe(document.body, { childList: true });
  }

  App.Steps = {
    group: function (name, list, scope) {
      if (!list) return null;
      groups[name] = new Group(name, list, scope);
      return groups[name];
    },
    // { loaded: fn(letter), reset: fn() }: a program finished loading on a card, or "Start over" was pressed
    on: function (name, handlers) { (hooks[name] = hooks[name] || []).push(handlers); },   // any number of listeners per group
    mark: function (name, letter, on) { if (groups[name]) groups[name].set(letter, on !== false, false); },
    loaded: function (name, letter) { if (groups[name]) groups[name].loaded(letter); },
    done: function (name, letter) { return groups[name] ? groups[name].done(letter) : false; },
    count: function (name) { var g = groups[name]; return g ? g.cards.filter(function (c) { return g.done(c.letter); }).length : 0; },
    locked: function (name, letter) { var g = groups[name], c = g && g.find(letter); return c ? g.locked(c) : false; }
  };

  App.onLang(renderAll);
  App.Steps.group('timer', document.querySelector('#step-install ol.flow'), 'timer');
  App.Steps.group('gate', document.querySelector('#step-gate-install ol.flow'), 'gate');
})();
