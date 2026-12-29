/**
 * What somebody plays now, on a screen that cannot sign in: /static/screen.html#<look>/<secret>[/<options>]
 *
 * The secret stays behind the #, so no log keeps it. Looks: overlay, marquee,
 * panel. Options for the overlay: right, top, plain (no times).
 */
(function () {
  'use strict';

  var LOOK_MS = 10000;
  var parts = decodeURIComponent(window.location.hash.slice(1)).split('/');
  var look = ['overlay', 'marquee', 'panel'].indexOf(parts[0]) < 0 ? 'panel' : parts[0];
  var token = parts[1] || '';
  var options = (parts[2] || '').split(',');
  var since = null;
  var total = 0;
  function el(id) { return document.getElementById(id); }

  document.body.className = look + options.filter(function (name) { return name === 'right' || name === 'top'; })
    .map(function (name) { return ' ' + name; }).join('');

  function clock() {
    if (!since || options.indexOf('plain') >= 0) { el('time').textContent = ''; return; }
    var seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
    var minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
    var hours = Math.floor(total / 3600);
    el('time').textContent = Math.floor(seconds / 3600) + ':' + minutes + ' now' + (hours ? ' · ' + hours + ' h in all' : '');
  }

  function idle(text) {
    el('now').hidden = true;
    el('idle').hidden = false;
    el('idle').textContent = text;
    since = null;
  }

  function show(state) {
    var game = state.game;
    if (!game) { idle('Nothing is playing'); return; }
    el('idle').hidden = true;
    el('now').hidden = false;
    el('name').textContent = game.name;
    el('system').textContent = [game.system, game.year].filter(Boolean).join(' · ');
    el('run').textContent = game.run ? game.run.title + ': ' + game.run.deaths + (game.run.deaths === 1 ? ' death' : ' deaths') : '';
    ['cover', 'glow'].forEach(function (id) {
      var image = el(id);
      image.hidden = !game.cover_url;
      if (game.cover_url && image.getAttribute('src') !== game.cover_url) image.src = game.cover_url;
    });
    since = game.since ? Date.parse(game.since) : null;
    total = game.total_seconds;
    clock();
  }

  function ask() {
    fetch('/api/screens/' + encodeURIComponent(token), { credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (response) {
        if (response.status === 404) {
          window.clearInterval(timer);
          idle('This address was taken back. Make a new one in Oneirodex under Ways to play.');
          return null;
        }
        return response.ok ? response.json() : null;
      })
      .then(function (body) { if (body) show(body.data || body); })
      // A screen hangs on the wall for months. One missed answer changes nothing on it.
      .catch(function () {});
  }

  var timer = window.setInterval(ask, LOOK_MS);
  window.setInterval(clock, 5000);
  if ('wakeLock' in navigator && look !== 'overlay') {
    var stay = function () {
      if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(function () {});
    };
    stay();
    document.addEventListener('visibilitychange', stay);
  }
  ask();
})();
