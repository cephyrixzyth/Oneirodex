/**
 * Lets friends play along in a browser game from a link.
 *
 * This tab sends the game's picture and sound straight to their browsers and
 * hands their buttons to the emulator as player 2, 3 or 4. The server only
 * introduces the browsers to each other (/api/me/play-rooms). Load it before
 * the emulator, in the page that holds the canvas, and after od_clip.js.
 *
 *   odInvite.button(node, { gameUuid, canvas: () => canvas, say: (text) => {} });
 *
 * RetroArch reads gamepads by itself, so a friend's buttons arrive as one more
 * gamepad. A player that takes buttons another way passes `press(player,
 * control, value)` with RetroArch's control numbers. A page around the one with
 * the canvas passes `win: () => frame.contentWindow`.
 */
(function () {
  'use strict';

  var ASK_MS = 3000;
  var MOST_PLAYERS = 4;
  var MOST_GUESTS = 8;
  var FPS = 60;
  var BITS = 5000000;
  var BUTTONS = 17;

  // -- buttons as one more gamepad ------------------------------------------------

  var made = [];
  var real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : function () { return []; };

  function around() {
    var list = Array.prototype.slice.call(real() || []);
    made.forEach(function (pad) {
      while (list.length < pad.index) list.push(null);
      list[pad.index] = pad;
    });
    return list;
  }

  function tell(name, pad) {
    var event = new Event(name);
    event.gamepad = pad;
    window.dispatchEvent(event);
  }

  var pads = {
    /** A free place that is not the first: that one stays with whoever sits here. Its player number, or 0. */
    take: function () {
      if (!made.length) navigator.getGamepads = around;
      var taken = around();
      for (var index = 1; index < MOST_PLAYERS; index += 1) {
        if (taken[index]) continue;
        var pad = {
          id: 'Friend (STANDARD GAMEPAD)', index: index, connected: true, mapping: 'standard',
          timestamp: performance.now(), axes: [0, 0, 0, 0],
          buttons: Array.from({ length: BUTTONS }, function () { return { pressed: false, touched: false, value: 0 }; }),
        };
        made.push(pad);
        tell('gamepadconnected', pad);
        return index + 1;
      }
      return 0;
    },
    set: function (player, bits, axes) {
      var pad = made.filter(function (row) { return row.index === player - 1; })[0];
      if (!pad) return;
      pad.buttons.forEach(function (button, index) {
        var down = Boolean(bits & (1 << index));
        button.pressed = down;
        button.touched = down;
        button.value = down ? 1 : 0;
      });
      pad.axes = axes;
      pad.timestamp = performance.now();
    },
    drop: function (player) {
      var pad = made.filter(function (row) { return row.index === player - 1; })[0];
      if (!pad) return;
      made = made.filter(function (row) { return row !== pad; });
      pad.connected = false;
      tell('gamepaddisconnected', pad);
    },
  };

  // The places of a gamepad's buttons in RetroArch's own list of controls.
  var CONTROLS = [0, 8, 1, 9, 10, 11, 12, 13, 2, 3, 14, 15, 4, 5, 6, 7];
  var STICKS = [[16, 17], [18, 19], [20, 21], [22, 23]];

  /** The same three calls for a player that takes buttons one at a time. */
  function pressing(press) {
    var players = {};
    function set(player, bits, axes) {
      var before = players[player];
      if (!before) return;
      CONTROLS.forEach(function (control, index) {
        var bit = 1 << index;
        if ((bits & bit) !== (before.bits & bit)) press(player, control, bits & bit ? 1 : 0);
      });
      axes.forEach(function (value, index) {
        if (value === before.axes[index]) return;
        press(player, STICKS[index][0], value > 0 ? Math.round(value * 0x7fff) : 0);
        press(player, STICKS[index][1], value < 0 ? Math.round(-value * 0x7fff) : 0);
      });
      players[player] = { bits: bits, axes: axes };
    }
    return {
      take: function () {
        for (var player = 2; player <= MOST_PLAYERS; player += 1) {
          if (!players[player]) {
            players[player] = { bits: 0, axes: [0, 0, 0, 0] };
            return player;
          }
        }
        return 0;
      },
      set: set,
      drop: function (player) {
        set(player, 0, [0, 0, 0, 0]);
        delete players[player];
      },
    };
  }

  // -- talking to the server ---------------------------------------------------------

  var token = '';
  function ask(url, options) {
    options = options || {};
    return fetch(url, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      keepalive: Boolean(options.last),
      headers: Object.assign({ 'X-CSRFToken': token }, options.body ? { 'Content-Type': 'application/json' } : {}),
      body: options.body ? JSON.stringify(options.body) : undefined,
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        if (response.ok) return body.data || body;
        var error = new Error((body && body.error) || 'The server did not answer.');
        error.status = response.status;
        throw error;
      });
    });
  }

  function gathered(peer) {
    return new Promise(function (resolve) {
      if (peer.iceGatheringState === 'complete') { resolve(); return; }
      // A helper that does not answer must not keep everybody waiting.
      window.setTimeout(resolve, 4000);
      peer.addEventListener('icegatheringstatechange', function () {
        if (peer.iceGatheringState === 'complete') resolve();
      });
    });
  }

  // -- the host ----------------------------------------------------------------------

  function clean(message) {
    var axes = Array.isArray(message.a) ? message.a.slice(0, 4) : [];
    while (axes.length < 4) axes.push(0);
    return {
      bits: Number(message.b) & 0x1ffff,
      axes: axes.map(function (value) { return Math.max(-1, Math.min(1, Number(value) || 0)); }),
    };
  }

  function host(options) {
    var win = options.win || function () { return window; };
    var control = options.press ? pressing(options.press) : null;
    var room = null;
    var timer = 0;
    var stream = null;
    var guests = [];

    function changed() { if (options.changed) options.changed(); }

    function leave(guest) {
      if (guests.indexOf(guest) < 0) return;
      guests = guests.filter(function (row) { return row !== guest; });
      if (guest.player) control.drop(guest.player);
      guest.peer.close();
      changed();
    }

    function hear(guest, channel) {
      channel.onmessage = function (event) {
        var message;
        try { message = JSON.parse(event.data); } catch (_error) { return; }
        if (!message || typeof message !== 'object') return;
        if (message.play && !guest.player) {
          guest.player = control.take();
          channel.send(JSON.stringify({ player: guest.player }));
          changed();
        }
        if (guest.player && 'b' in message) {
          var state = clean(message);
          control.set(guest.player, state.bits, state.axes);
        }
      };
      channel.onclose = function () { leave(guest); };
    }

    async function welcome(row) {
      var peer = new RTCPeerConnection({ iceServers: room.ice_servers });
      var guest = { id: row.id, name: row.name, peer: peer, player: 0, here: false };
      guests.push(guest);
      peer.ondatachannel = function (event) { hear(guest, event.channel); };
      peer.onconnectionstatechange = function () {
        guest.here = peer.connectionState === 'connected';
        if (peer.connectionState === 'failed' || peer.connectionState === 'closed') leave(guest);
        changed();
      };
      try {
        await peer.setRemoteDescription({ type: 'offer', sdp: row.offer });
        // Someone who only wants the buttons sits in front of this screen.
        if (/m=video/.test(row.offer)) {
          stream.getTracks().forEach(function (track) {
            var sender = peer.addTrack(track, stream);
            if (track.kind !== 'video') return;
            track.contentHint = 'motion';
            var how = sender.getParameters();
            (how.encodings || []).forEach(function (coding) { coding.maxBitrate = BITS; });
            sender.setParameters(how).catch(function () {});
          });
        }
        await peer.setLocalDescription(await peer.createAnswer());
        await gathered(peer);
        await ask('/api/me/play-rooms/' + room.id + '/guests/' + row.id, {
          method: 'POST', body: { answer: peer.localDescription.sdp },
        });
      } catch (_error) {
        leave(guest);
      }
    }

    function look() {
      if (!room) return;
      ask('/api/me/play-rooms/' + room.id).then(function (body) {
        body.waiting.forEach(function (row) {
          if (guests.length >= MOST_GUESTS || guests.some(function (guest) { return guest.id === row.id; })) return;
          welcome(row);
        });
      }).catch(function (error) {
        // The connections stand without the server. Only a link it has dropped is over.
        if (error.status === 404) end();
      });
    }

    async function start() {
      if (room) return room;
      var inner = win();
      var canvas = options.canvas();
      if (!control) control = inner.odInvite.pads;
      if (!canvas || !canvas.width) throw new Error('Start the game first.');
      var saves = await ask('/api/games/' + encodeURIComponent(options.gameUuid) + '/saves');
      token = saves.csrf_token;
      var opened = await ask('/api/games/' + encodeURIComponent(options.gameUuid) + '/play-room', { method: 'POST', body: {} });
      stream = inner.odClip.stream(canvas, FPS);
      room = opened;
      room.link = window.location.origin + '/static/together.html#' + room.token;
      room.code = (await ask('/api/me/play-rooms/code', { method: 'POST', body: { link: room.link } })).svg;
      timer = window.setInterval(look, ASK_MS);
      look();
      changed();
      return room;
    }

    function end() {
      if (!room) return;
      var id = room.id;
      room = null;
      window.clearInterval(timer);
      guests.slice().forEach(leave);
      stream.getVideoTracks().forEach(function (track) { track.stop(); });
      ask('/api/me/play-rooms/' + id, { method: 'DELETE', last: true }).catch(function () {});
      changed();
    }

    window.addEventListener('pagehide', end);
    return {
      start: start, end: end, leave: leave,
      room: function () { return room; },
      guests: function () { return guests.slice(); },
    };
  }

  // -- the button and its window ---------------------------------------------------------

  function node(name, text, css) {
    var made = document.createElement(name);
    if (text) made.textContent = text;
    if (css) made.style.cssText = css;
    return made;
  }

  function push(text, action) {
    var made = node('button', text, 'padding:8px 14px;border:1px solid #fff;border-radius:6px;background:none;' +
      'color:#fff;font:inherit;cursor:pointer');
    made.type = 'button';
    made.addEventListener('click', action);
    return made;
  }

  function open(options, party) {
    var box = node('dialog', '', 'width:min(520px,92vw);padding:16px;border:1px solid #556;border-radius:12px;' +
      'background:#0b0f14;color:#e8edf5;font:15px/1.4 system-ui,sans-serif');
    box.setAttribute('aria-label', 'Play together');
    var note = node('p', 'Making a link…');
    note.setAttribute('role', 'status');
    var link = node('input', '', 'width:100%;box-sizing:border-box;padding:8px;border:1px solid #556;border-radius:6px;' +
      'background:#111823;color:#e8edf5;font:inherit');
    link.readOnly = true;
    link.setAttribute('aria-label', 'Link for your friends');
    var code = node('div', '', 'width:180px;margin:12px 0');
    var list = node('ul', '', 'margin:12px 0;padding-left:20px');
    var row = node('div', '', 'display:flex;flex-wrap:wrap;gap:10px');
    link.hidden = true;

    box.draw = function () {
      list.replaceChildren.apply(list, party.guests().map(function (guest) {
        var line = node('li', guest.name + ': ' + (!guest.here ? 'coming in… ' : guest.player
          ? 'player ' + guest.player + ' ' : 'watching '));
        var away = push('Send away', function () { party.leave(guest); });
        away.style.padding = '2px 8px';
        away.setAttribute('aria-label', 'Send ' + guest.name + ' away');
        line.appendChild(away);
        return line;
      }));
    };
    var copy = push('Copy link', function () {
      link.select();
      var copied = navigator.clipboard ? navigator.clipboard.writeText(link.value) : Promise.reject(new Error());
      copied.catch(function () { if (!document.execCommand('copy')) throw new Error(); })
        .then(function () { note.textContent = 'Copied.'; }, function () { note.textContent = 'Copy it by hand.'; });
    });
    copy.hidden = true;
    var over = push('End the link', function () { party.end(); box.close(); });
    over.hidden = true;
    row.append(copy, over, push('Back to the game', function () { box.close(); }));
    box.append(node('h2', 'Play together', 'margin:0 0 8px;font-size:20px'), note, link, code, list, row);
    box.addEventListener('close', function () { box.remove(); });
    document.body.appendChild(box);
    box.showModal();

    party.start().then(function (room) {
      note.textContent = 'Send this link to a friend, or let them scan the code. They see and hear your game and play ' +
        'as player 2, 3 or 4, without an account. It ends when you close this tab.';
      link.value = room.link;
      link.hidden = copy.hidden = over.hidden = false;
      // The server draws this code, and an image cannot run anything.
      var image = node('img', '', 'display:block;width:100%');
      image.alt = 'Code with the link';
      image.src = 'data:image/svg+xml,' + encodeURIComponent(room.code);
      code.replaceChildren(image);
      box.draw();
    }, function (error) { note.textContent = error.message; });
    return box;
  }

  function button(place, options) {
    if (typeof RTCPeerConnection === 'undefined' || !window.odClip || !window.odClip.supported()) return;
    ask('/api/games/' + encodeURIComponent(options.gameUuid) + '/play-room').then(function (body) {
      if (!body.enabled) return;
      var box = null;
      var party = host(Object.assign({}, options, {
        changed: function () {
          var here = party.guests().filter(function (guest) { return guest.here; }).length;
          place.textContent = here ? 'Together: ' + (here + 1) : 'Invite';
          if (box && box.isConnected) box.draw();
          if (options.say) options.say('');
        },
      }));
      place.hidden = false;
      place.addEventListener('click', function () { box = open(options, party); });
    }).catch(function () {});
  }

  window.odInvite = { button: button, pads: pads, pressing: pressing, gathered: gathered };
})();
