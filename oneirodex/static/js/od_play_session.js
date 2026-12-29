/**
 * Records playtime for a game running in one of the browser players.
 *
 * Starts a session when the game is running, keeps it alive once a minute and
 * stops it when the page is left. Playing never depends on it: any failure is
 * ignored, and a session the server closed meanwhile (a laptop that slept) is
 * replaced by a new one.
 *
 * The one exception is a child whose play time is up: the game pauses behind a
 * notice until a parent gives more time or the next day begins. The page hands
 * over how to pause its emulator with `start({ pause: function (paused) {} })`.
 */
(function () {
  'use strict';

  var HEARTBEAT_MS = 60000;
  var WAITING_MS = 15000;
  // Seconds left at which the player says so.
  var WARNINGS = [120, 600];
  var gameUuid = '';
  var clientName = 'browser';
  var csrf = '';
  var sessionId = null;
  var running = false;
  var timer = null;
  var pauseGame = null;
  var warnedAt = Infinity;
  var endTimer = null;
  var waiting = null;
  var notice = null;

  function send(url, body, leaving) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: Boolean(leaving),
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf },
      body: JSON.stringify(body || {}),
    });
  }

  function post(path, body, leaving) {
    return send('/api/playtime/sessions' + path, body, leaving);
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
        return response.json();
      }).then(function (row) {
        sessionId = row.id || null;
        // Left while the request was on its way.
        if (!running) close(true);
        else follow(row.play_time || (row.detail && row.detail.play_time));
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
    if (waiting) return;
    if (sessionId === null) {
      open();
      return;
    }
    post('/' + sessionId + '/heartbeat').then(function (response) {
      if (response.status === 400 || response.status === 404) {
        sessionId = null;
        open();
        return null;
      }
      return response.ok ? response.json() : null;
    }).then(function (row) {
      if (row && running) follow(row.play_time);
    }).catch(function () {});
  }

  // -- play-time limits of a child account ------------------------------------

  function follow(state) {
    window.clearTimeout(endTimer);
    if (!state) return;
    if (!state.allowed) {
      timeUp(state);
      return;
    }
    if (waiting) carryOn();
    if (state.seconds_left === null) return;
    WARNINGS.some(function (mark) {
      if (state.seconds_left > mark) return false;
      if (warnedAt > mark) {
        warnedAt = mark;
        warn(state);
      }
      return true;
    });
    if (state.seconds_left > WARNINGS[1]) warnedAt = Infinity;
    // Heartbeats are a minute apart, so the end gets a check of its own.
    if (state.seconds_left <= HEARTBEAT_MS / 1000) {
      endTimer = window.setTimeout(check, (state.seconds_left + 1) * 1000);
    }
  }

  function check() {
    return fetch('/api/me/play-time', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (body) {
        if (!body || !running) return;
        // Null: the limits were taken away while the game waited.
        follow(body.play_time || { allowed: true, seconds_left: null });
      }).catch(function () {});
  }

  function pause(paused) {
    try {
      if (pauseGame) pauseGame(paused);
    } catch (err) {
      // The notice still covers the game.
    }
  }

  function timeUp(state) {
    if (waiting) {
      drawTimeUp(state);
      return;
    }
    pause(true);
    close();
    waiting = window.setInterval(check, WAITING_MS);
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    drawTimeUp(state);
  }

  function carryOn() {
    window.clearInterval(waiting);
    waiting = null;
    warnedAt = Infinity;
    hide();
    pause(false);
    open();
  }

  function hide() {
    if (notice) notice.remove();
    notice = null;
  }

  function element(tag, text, style) {
    var node = document.createElement(tag);
    node.textContent = text;
    node.style.cssText = style || '';
    return node;
  }

  function show(style) {
    hide();
    notice = element('div', '', 'position:fixed;z-index:2147483000;color:#fff;' +
      'font:16px/1.5 system-ui,sans-serif;text-align:center;' + style);
    document.body.appendChild(notice);
    return notice;
  }

  function warn(state) {
    var minutes = Math.max(1, Math.round(state.seconds_left / 60));
    var box = show('top:12px;left:50%;transform:translateX(-50%);padding:10px 18px;' +
      'border-radius:8px;background:rgba(0,0,0,.85);pointer-events:none');
    box.setAttribute('role', 'status');
    box.textContent = minutes + (minutes === 1 ? ' minute' : ' minutes') + ' left' +
      (state.reason === 'bedtime' ? ' until bedtime' : '') + '. Save your game.';
    window.setTimeout(function () { if (notice === box) hide(); }, 10000);
  }

  function drawTimeUp(state) {
    var key = state.reason + state.asked;
    // Redrawing every poll would take the focus off the button.
    if (notice && notice.odKey === key) return;
    var box = show('inset:0;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:14px;padding:24px;background:rgba(5,8,12,.94)');
    box.odKey = key;
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', 'Time is up');
    box.appendChild(element('strong', state.reason === 'bedtime' ? 'It is bedtime' : 'Time is up for today',
      'font-size:28px'));
    var text = element('p', state.asked
      ? 'You asked for more time. The game carries on as soon as somebody says yes.'
      : 'The game is paused. You can ask for more time.', 'margin:0;max-width:32em');
    text.setAttribute('role', 'status');
    box.appendChild(text);
    var button = 'padding:10px 20px;border:1px solid #fff;border-radius:8px;background:none;' +
      'color:#fff;font:inherit;cursor:pointer;text-decoration:none';
    if (!state.asked) {
      var ask = element('button', 'Ask for 30 more minutes', button);
      ask.type = 'button';
      ask.addEventListener('click', function () {
        ask.disabled = true;
        send('/api/me/play-time', { minutes: 30 }).then(function (response) {
          if (!response.ok) throw new Error('refused');
          return response.json();
        }).then(function (body) {
          follow(body.play_time);
        }).catch(function () {
          ask.disabled = false;
          text.textContent = 'That did not work. Try again in a moment.';
        });
      });
      box.appendChild(ask);
      ask.focus();
    }
    var leave = element('a', 'Leave the game', button);
    leave.href = '/';
    leave.target = '_top';
    box.appendChild(leave);
  }

  function start(options) {
    if (running || !options || !options.gameUuid) return;
    running = true;
    gameUuid = options.gameUuid;
    clientName = options.client || 'browser';
    pauseGame = options.pause || null;
    warnedAt = Infinity;
    open();
    timer = window.setInterval(beat, HEARTBEAT_MS);
  }

  function stop() {
    if (!running) return;
    running = false;
    window.clearInterval(timer);
    window.clearTimeout(endTimer);
    window.clearInterval(waiting);
    waiting = null;
    close(true);
  }

  window.addEventListener('pagehide', stop);
  // Back from the browser's page cache: the game carries on, so count it again.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && gameUuid) start({ gameUuid: gameUuid, client: clientName, pause: pauseGame });
  });

  window.odPlaySession = { start: start, stop: stop };
})();
