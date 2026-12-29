/**
 * The page around a web page or Flash game: opens it in a sandboxed frame,
 * counts play time, and keeps what the game stores as the member's save "web",
 * so it is there on the next device too.
 */
(function () {
  'use strict';

  var SLOT = 'web';
  var MARK = 'od-web-game:';
  var EVERY_MS = 20000;
  var MOST = 2 * 1024 * 1024;
  var guid = new URLSearchParams(window.location.search).get('guid') || '';
  var game = '/api/games/' + encodeURIComponent(guid);
  var statusEl = document.getElementById('status');
  var frame = null;
  var saves = null; // {csrf, member, revision}
  var values = null; // what the game stored since the last save
  var latest = null;
  var sending = null;
  var savedHere = false;
  var paused = null;

  function say(text) {
    statusEl.textContent = text;
  }

  async function read(url, headers) {
    var response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: headers || {} });
    if (!response.ok) {
      var body = await response.json().catch(function () { return {}; });
      throw new Error(body.error || 'This game could not be opened.');
    }
    return response;
  }

  async function lookUpSaves() {
    var body = await (await read(game + '/saves')).json();
    if (saves && saves.member !== body.member_id) throw new Error('Somebody else signed in');
    var mine = body.saves.filter(function (row) { return row.slot_name === SLOT; })[0];
    saves = {
      csrf: body.csrf_token, member: body.member_id, revision: mine ? mine.revision : 0,
      writable: Boolean(body.enabled && body.can_write_own_save),
    };
    return mine;
  }

  async function earlier() {
    if (!(await lookUpSaves())) return {};
    var response = await read(game + '/saves/' + SLOT, { 'X-Oneirodex-Save-Member': saves.member });
    var kept = JSON.parse(await response.text());
    return kept && typeof kept === 'object' ? kept : {};
  }

  function upload(text, leaving) {
    var form = new FormData();
    form.append('file', new Blob([text], { type: 'application/json' }), 'web.json');
    form.append('slot', SLOT);
    form.append('expected_revision', String(saves.revision));
    form.append('expected_member', saves.member);
    // The first save of a sitting keeps what it replaces as an earlier version.
    if (savedHere) form.append('checkpoint', '1');
    return fetch(game + '/saves', {
      method: 'POST', credentials: 'same-origin', body: form, headers: { 'X-CSRFToken': saves.csrf },
      keepalive: Boolean(leaving && text.length < 60000),
    });
  }

  async function saveNow(leaving) {
    var text = JSON.stringify(values);
    values = null;
    if (text.length > MOST) {
      say('What this game stores is too big to keep.');
      return;
    }
    var response = await upload(text, leaving);
    if (response.status === 409) {
      savedHere = false;
      await lookUpSaves();
      response = await upload(text, leaving);
    }
    if (!response.ok) throw new Error('Not saved');
    saves.revision = (await response.json()).revision;
    savedHere = true;
  }

  function save(leaving) {
    if (sending || !values || !saves || !saves.writable) return sending || Promise.resolve();
    var kept = values;
    sending = saveNow(leaving).catch(function () {
      values = values || kept;
      say('Your progress could not be kept just now.');
    }).then(function () { sending = null; });
    return sending;
  }

  window.addEventListener('message', function (event) {
    if (!frame || event.source !== frame.contentWindow || !event.data) return;
    if (event.data.odWebGame === 'ready') say('');
    if (event.data.odWebGame === 'storage' && event.data.values && typeof event.data.values === 'object') {
      values = event.data.values;
      latest = values;
    }
  });

  // A game in a frame cannot be paused from outside: it is taken away and
  // starts again from its own save.
  function pause(on) {
    if (on && frame.src !== 'about:blank') {
      paused = frame.src;
      save();
      frame.src = 'about:blank';
    } else if (!on && paused) {
      if (latest) frame.name = MARK + JSON.stringify(latest);
      frame.src = paused;
      paused = null;
    }
  }

  async function start() {
    if (!guid) throw new Error('No game was named.');
    var opened = await (await read(game + '/web-game')).json();
    document.title = opened.name;
    document.getElementById('name').textContent = opened.name;
    var kept = await earlier().catch(function () { return {}; });
    frame = document.createElement('iframe');
    frame.title = opened.name;
    frame.name = MARK + JSON.stringify(kept);
    frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock allow-forms allow-modals');
    frame.setAttribute('allow', 'autoplay *; fullscreen *; gamepad *');
    frame.src = opened.url;
    document.getElementById('stage').appendChild(frame);
    frame.focus();
    window.odPlaySession.start({ gameUuid: guid, client: 'web', pause: pause });
    window.setInterval(save, EVERY_MS);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') save(true);
  });
  document.getElementById('full').addEventListener('click', function () {
    document.getElementById('stage').requestFullscreen().then(function () { frame.focus(); }, function () {});
  });
  document.getElementById('back').addEventListener('click', function (event) {
    event.preventDefault();
    var href = this.href;
    // The frame hands over its last changes within a fifth of a second.
    window.setTimeout(function () {
      Promise.race([save(), new Promise(function (resolve) { window.setTimeout(resolve, 3000); })])
        .then(function () { window.location.assign(href); });
    }, 250);
  });

  start().catch(function (err) { say(err.message); });
})();
