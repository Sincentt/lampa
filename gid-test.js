// Lampa — Gid, test build 0.1. Two manually matched titles.
// Navigates to an external web player only when the user presses OK.
(function (w) {
  'use strict';
  if (w.gidTestInstalled) return;

  function match(m) {
    var year = String(m.first_air_date || m.release_date || m.year || '').slice(0, 4);
    var names = [m.original_name, m.original_title, m.name, m.title];
    for (var i = 0; i < names.length; i++) {
      var title = String(names[i] || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (year === '2022' && /^(from|извне|ззовні)$/.test(title)) return '54781';
      if (year === '2016' && /^(allegiant|the divergent series: allegiant|дивергент,? глава 3: за стеной)$/.test(title)) return '15984';
    }
    return '';
  }

  function init() {
    var L = w.Lampa, $ = w.jQuery || w.$;
    if (!L || !L.Listener || !$ || w.gidTestInstalled) return;
    L.Listener.follow('full', function (e) {
      if (!e || (e.type !== 'complite' && e.type !== 'complete')) return;
      var activity = e.object && e.object.activity;
      if (!activity || typeof activity.render !== 'function') return;
      var root = $(activity.render());
      var id = match((e.data && e.data.movie) || {}) || match(e.object.card || {});
      var old = root.find('.view--gidtest');
      if (id && old.length && old.attr('data-gid') === id) return;
      old.remove();
      if (!id) return;

      var box = root.find('.full-start-new__buttons, .full-start__buttons').eq(0);
      if (!box.length) box = root.find('.view--torrent').eq(0).parent();
      if (!box.length) return;
      var button = $('<div class="full-start__button selector view--gidtest">' +
        '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">' +
        '<path fill="currentColor" d="M6 3L21 12L6 21Z"/></svg>' +
        '<span>Gid · открыть плеер</span></div>');
      button.attr('data-gid', id);
      button.on('hover:enter', function () {
        w.location.assign('https://api.synchroncode.com/embed/movie/' + id);
      });
      box.append(button);
    });
    w.gidTestInstalled = true;
  }

  init();
  if (!w.gidTestInstalled) {
    var tries = 0;
    var timer = w.setInterval(function () {
      init();
      if (w.gidTestInstalled || ++tries >= 60) w.clearInterval(timer);
    }, 500);
  }
})(window);
