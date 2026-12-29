/**
 * The friend's side of od_invite.js: a page anybody with a link can open.
 *
 * The link's secret sits behind the # so that no server log and no other page
 * learns it. Picture and sound come straight from the host's browser, and the
 * buttons of a keyboard, a gamepad or this screen go straight back.
 */
(function () {
  'use strict';

  var token = decodeURIComponent(window.location.hash.slice(1));
  var api = '/api/play-links/' + encodeURIComponent(token);
  // A gamepad's button numbers, by the key that stands for them.
  var KEYS = {
    KeyZ: 0, KeyX: 1, KeyA: 2, KeyS: 3, KeyQ: 4, KeyW: 5, KeyE: 6, KeyR: 7, ShiftLeft: 8, ShiftRight: 8, Space: 8,
    Enter: 9, ArrowUp: 12, ArrowDown: 13, ArrowLeft: 14, ArrowRight: 15,
  };
  function el(id) { return document.getElementById(id); }
  function say(text) { el('note').textContent = text; }

  function ask(path, options) {
    options = options || {};
    return fetch(api + path, {
      method: options.body ? 'POST' : 'GET', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: Object.assign(options.body ? { 'Content-Type': 'application/json' } : {},
        options.key ? { 'X-Guest-Key': options.key } : {}),
      body: options.body ? JSON.stringify(options.body) : undefined,
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        if (!response.ok) throw new Error((body && body.error) || 'The server did not answer.');
        return body.data || body;
      });
    });
  }

  function wait(ms) { return new Promise(function (resolve) { window.setTimeout(resolve, ms); }); }

  function gathered(peer) {
    return Promise.race([wait(4000), new Promise(function (resolve) {
      peer.addEventListener('icegatheringstatechange', function () {
        if (peer.iceGatheringState === 'complete') resolve();
      });
      if (peer.iceGatheringState === 'complete') resolve();
    })]);
  }

  // -- the buttons ----------------------------------------------------------------------

  var held = { keys: 0, touch: 0 };

  function readPads() {
    var bits = 0;
    var axes = [0, 0, 0, 0];
    Array.prototype.forEach.call(navigator.getGamepads ? navigator.getGamepads() : [], function (pad) {
      if (!pad) return;
      pad.buttons.forEach(function (button, index) { if (button.pressed && index < 17) bits |= 1 << index; });
      pad.axes.slice(0, 4).forEach(function (value, index) {
        if (Math.abs(value) > 0.15 && Math.abs(value) > Math.abs(axes[index])) axes[index] = Math.round(value * 100) / 100;
      });
    });
    return { bits: bits, axes: axes };
  }

  function sendButtons(channel) {
    var before = '';
    var at = 0;
    function look() {
      if (channel.readyState !== 'open') return;
      var pad = readPads();
      var message = JSON.stringify({ b: pad.bits | held.keys | held.touch, a: pad.axes });
      var now = Date.now();
      // Said again now and then, in case one went missing.
      if (message !== before || now - at > 250) {
        channel.send(message);
        before = message;
        at = now;
      }
    }
    var timer = window.setInterval(look, 8);
    channel.addEventListener('close', function () { window.clearInterval(timer); });
  }

  function wireKeys() {
    function turn(event) {
      if (!(event.code in KEYS) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLButtonElement && (event.code === 'Enter' || event.code === 'Space')) return;
      event.preventDefault();
      var bit = 1 << KEYS[event.code];
      held.keys = event.type === 'keydown' ? held.keys | bit : held.keys & ~bit;
    }
    window.addEventListener('keydown', turn);
    window.addEventListener('keyup', turn);
    window.addEventListener('blur', function () { held.keys = 0; held.touch = 0; });
  }

  function wireTouch() {
    var cross = el('cross');
    var fingers = {};
    function redraw() {
      held.touch = Object.keys(fingers).reduce(function (bits, id) { return bits | fingers[id]; }, 0);
      document.querySelectorAll('#pad [data-bit]').forEach(function (button) {
        button.classList.toggle('down', Boolean(held.touch & (1 << button.dataset.bit)));
      });
    }
    function directions(event) {
      var box = cross.getBoundingClientRect();
      var x = (event.clientX - box.left) / box.width - 0.5;
      var y = (event.clientY - box.top) / box.height - 0.5;
      if (Math.hypot(x, y) < 0.1) return 0;
      return (y < -0.13 ? 1 << 12 : 0) | (y > 0.13 ? 1 << 13 : 0) | (x < -0.13 ? 1 << 14 : 0) | (x > 0.13 ? 1 << 15 : 0);
    }
    /* A thumb slides from one button to the next, so what is under it counts, not where it went down. */
    function under(event) {
      if (fingers['on' + event.pointerId]) return directions(event);
      var node = document.elementFromPoint(event.clientX, event.clientY);
      node = node && node.closest('#pad [data-bit]');
      return node ? 1 << node.dataset.bit : 0;
    }
    el('pad').addEventListener('pointerdown', function (event) {
      event.preventDefault();
      if (cross.contains(event.target)) fingers['on' + event.pointerId] = 1 << 30;
      if (event.target.hasPointerCapture && event.target.hasPointerCapture(event.pointerId)) {
        event.target.releasePointerCapture(event.pointerId);
      }
      fingers[event.pointerId] = under(event);
      if (navigator.vibrate) navigator.vibrate(8);
      redraw();
    });
    window.addEventListener('pointermove', function (event) {
      if (!(event.pointerId in fingers)) return;
      fingers[event.pointerId] = under(event);
      redraw();
    });
    ['pointerup', 'pointercancel'].forEach(function (name) {
      window.addEventListener(name, function (event) {
        delete fingers[event.pointerId];
        delete fingers['on' + event.pointerId];
        redraw();
      });
    });
    el('pad').addEventListener('contextmenu', function (event) { event.preventDefault(); });
    // For a keyboard or a screen reader, a click is a short press.
    el('pad').addEventListener('click', function (event) {
      var button = event.target.closest('[data-bit]');
      if (!button || event.detail !== 0) return;
      fingers.click = 1 << button.dataset.bit;
      redraw();
      window.setTimeout(function () { delete fingers.click; redraw(); }, 120);
    });
  }

  // -- coming in -------------------------------------------------------------------------

  async function enter(name, how, ice) {
    var peer = new RTCPeerConnection({ iceServers: ice });
    var video = el('screen');
    var media = new MediaStream();
    var channel = peer.createDataChannel('pad', { ordered: true, maxRetransmits: 2 });
    if (how !== 'pad') {
      peer.addTransceiver('video', { direction: 'recvonly' });
      peer.addTransceiver('audio', { direction: 'recvonly' });
      video.srcObject = media;
    }
    peer.ontrack = function (event) {
      // A game does not wait: show each picture as it comes.
      if ('jitterBufferTarget' in event.receiver) event.receiver.jitterBufferTarget = 0;
      media.addTrack(event.track);
      video.play().catch(function () { video.muted = true; sound(); video.play().catch(function () {}); });
    };
    channel.onopen = function () {
      if (how !== 'watch') channel.send(JSON.stringify({ play: true }));
      else el('who').textContent = 'You are watching.';
    };
    channel.onmessage = function (event) {
      var player = JSON.parse(event.data).player;
      el('who').textContent = player ? 'You are player ' + player + '.' : 'All places are taken. You can watch.';
      if (player) sendButtons(channel);
    };

    function over(text) {
      el('room').hidden = true;
      el('door').hidden = false;
      el('go').disabled = false;
      if (document.fullscreenElement) document.exitFullscreen();
      peer.close();
      say(text);
    }
    peer.onconnectionstatechange = function () {
      if (peer.connectionState === 'failed') over('The connection was lost. Come in again.');
    };
    channel.onclose = function () { if (!el('room').hidden) over('The game has ended, or you left.'); };
    el('leave').onclick = function () { over('You left. You can come in again while the game is open.'); };

    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer);
    var seat = await ask('/guests', { body: { name: name, offer: peer.localDescription.sdp } });
    var answer = null;
    for (var tries = 0; !answer && tries < 60; tries += 1) {
      await wait(1000);
      answer = (await ask('/guests/' + seat.id, { key: seat.key })).answer;
    }
    if (!answer) throw new Error('Nobody answered. Is the game still open?');
    await peer.setRemoteDescription({ type: 'answer', sdp: answer });
    for (tries = 0; peer.connectionState !== 'connected' && tries < 40; tries += 1) await wait(500);
    if (peer.connectionState !== 'connected') {
      peer.close();
      throw new Error('The two browsers cannot reach each other. Join the same network, or ask the person who runs this server to set up a helper for play from outside.');
    }
    el('door').hidden = true;
    el('room').hidden = false;
    el('room').classList.toggle('pad-only', how === 'pad');
    showPad(how === 'pad' || (how === 'play' && window.matchMedia('(pointer: coarse)').matches));
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(function () {});
  }

  function showPad(on) {
    el('pad').hidden = !on;
    el('touch').setAttribute('aria-pressed', String(on));
  }
  function sound() { el('sound').textContent = el('screen').muted ? 'Sound on' : 'Sound off'; }

  el('sound').addEventListener('click', function () { el('screen').muted = !el('screen').muted; sound(); });
  el('touch').addEventListener('click', function () { showPad(el('pad').hidden); });
  el('full').addEventListener('click', function () {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el('room').requestFullscreen) el('room').requestFullscreen().catch(function () {});
  });
  wireKeys();
  wireTouch();

  if (typeof RTCPeerConnection === 'undefined') {
    say('This browser cannot do this. Try a newer one.');
    return;
  }
  ask('').then(function (room) {
    el('what').textContent = room.game;
    document.title = room.game + ' · Play together';
    say('A friend is playing this and asks you to join.');
    el('ask').hidden = false;
    el('door').addEventListener('submit', function (event) {
      event.preventDefault();
      el('go').disabled = true;
      say('Coming in…');
      enter(el('name').value, document.querySelector('[name=how]:checked').value, room.ice_servers).catch(function (error) {
        el('go').disabled = false;
        say(error.message);
      });
    });
  }, function (error) { say(token ? error.message : 'This link is not complete. Copy all of it.'); });
})();
