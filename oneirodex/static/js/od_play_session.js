/**
 * Records playtime for a game running in one of the browser players.
 *
 * Starts a session when the game is running, keeps it alive once a minute and
 * stops it when the page is left. Playing never depends on it: any failure is
 * ignored, and a session the server closed meanwhile (a laptop that slept) is
 * replaced by a new one.
 */
(function () {
  'use strict';

  var HEARTBEAT_MS = 60000;
  var gameUuid = '';
  var clientName = 'browser';
  var csrf = '';
  var sessionId = null;
  var running = false;
  var timer = null;

  function post(path, body, leaving) {
    return fetch('/api/playtime/sessions' + path, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: Boolean(leaving),
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf },
      body: JSON.stringify(body || {}),
    });
  }

  // The player pages are static files, so the token comes with the saves list.
  function loadCsrf() {
    return fetch('/api/games/' + encodeURIComponent(gameUuid) + '/saves', {
      credentials: 'same-origin', cache: 'no-store',
    }).then(function (response) {
      return response.ok ? response.json() : null;
    }).then(function (body) {
      csrf = (body && body.csrf_token) || '';
      return csrf;
    });
  }

  function open() {
    return loadCsrf().then(function (token) {
      if (!token || !running) return null;
      return post('', { game_uuid: gameUuid, client: clientName }).then(function (response) {
        return response.ok ? response.json() : null;
      }).then(function (row) {
        sessionId = row ? row.id : null;
        // Left while the request was on its way.
        if (!running) close(true);
      });
    }).catch(function () {});
  }

  function close(leaving) {
    if (sessionId === null) return;
    var id = sessionId;
    sessionId = null;
    post('/' + id + '/stop', {}, leaving).catch(function () {});
  }

  function beat() {
    if (sessionId === null) {
      open();
      return;
    }
    post('/' + sessionId + '/heartbeat').then(function (response) {
      if (response.status !== 400 && response.status !== 404) return;
      sessionId = null;
      open();
    }).catch(function () {});
  }

  function start(options) {
    if (running || !options || !options.gameUuid) return;
    running = true;
    gameUuid = options.gameUuid;
    clientName = options.client || 'browser';
    open();
    timer = window.setInterval(beat, HEARTBEAT_MS);
  }

  function stop() {
    if (!running) return;
    running = false;
    window.clearInterval(timer);
    close(true);
  }

  window.addEventListener('pagehide', stop);
  // Back from the browser's page cache: the game carries on, so count it again.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && gameUuid) start({ gameUuid: gameUuid, client: clientName });
  });

  window.odPlaySession = { start: start, stop: stop };
})();
