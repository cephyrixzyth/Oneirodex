/**
 * Records a clip of a browser game, picture and sound, in the browser itself.
 *
 * Load it in the page that holds the game's canvas, before the emulator: sound
 * is picked up by watching what gets connected to the speakers.
 *
 *   var clip = odClip.create({ canvas: () => canvas, gameUuid, say: (text) => {} });
 *   clip.toggle();        // start, or stop and ask what to do with it
 *   clip.replay(true);    // keep the last half minute at hand
 *   clip.last();          // ask what to do with that half minute
 *
 * A page around that one can pass `win: () => frame.contentWindow`. Nothing
 * leaves the browser until the member chooses "Keep it with the game".
 */
(function () {
  'use strict';

  var FPS = 30;
  var LONGEST_MS = 5 * 60 * 1000;
  var REPLAY_MS = 30 * 1000;
  var BITS = 4000000;
  var TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus',
    'video/webm'];

  // -- sound -------------------------------------------------------------------

  var speakers = []; // {node, output}: what stays connected to the speakers
  var taps = []; // {context, node}: one listener per audio context while recording
  var plainConnect = null;

  function tapFor(context) {
    return taps.filter(function (tap) { return tap.context === context; })[0];
  }

  function watchSound() {
    if (typeof AudioNode === 'undefined') return;
    plainConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, output) {
      var answer = plainConnect.apply(this, arguments);
      if (target && this.context && target === this.context.destination) {
        // Some players make a new source for every slice of sound. Those are
        // short-lived, so only the slices made while recording matter.
        var slice = typeof AudioScheduledSourceNode !== 'undefined' && this instanceof AudioScheduledSourceNode;
        if (!slice) speakers.push({ node: this, output: output || 0 });
        var tap = tapFor(this.context);
        if (tap) plainConnect.call(this, tap.node, output || 0);
      }
      return answer;
    };
  }

  function soundTracks(contexts) {
    var known = contexts.slice();
    speakers.forEach(function (row) {
      if (known.indexOf(row.node.context) < 0) known.push(row.node.context);
    });
    return known.map(function (context) {
      var tap = tapFor(context);
      if (!tap) {
        tap = { context: context, node: context.createMediaStreamDestination() };
        taps.push(tap);
        speakers.forEach(function (row) {
          if (row.node.context === context) plainConnect.call(row.node, tap.node, row.output);
        });
      }
      return tap.node.stream.getAudioTracks()[0];
    }).filter(Boolean);
  }

  var contexts = [];
  function watchContexts() {
    ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
      var Plain = window[name];
      if (!Plain) return;
      window[name] = new Proxy(Plain, {
        construct: function (Target, args) {
          var context = new Target(...args);
          contexts.push(context);
          return context;
        },
      });
    });
  }

  function liveContexts() {
    contexts = contexts.filter(function (context) { return context.state !== 'closed'; });
    return contexts;
  }

  function streamOf(canvas, rate) {
    var stream = canvas.captureStream(rate || FPS);
    // A recorder takes one sound track; the players use one context.
    var sound = soundTracks(liveContexts())[0];
    if (sound) stream.addTrack(sound);
    return stream;
  }

  function supported() {
    return typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
  }

  function typeOf() {
    return TYPES.filter(function (type) { return MediaRecorder.isTypeSupported(type); })[0] || '';
  }

  /** Starts recording. The answer's stop() resolves with the file. */
  function record(canvas) {
    var parts = [];
    var began = Date.now();
    var type = typeOf();
    var recorder = new MediaRecorder(streamOf(canvas), type
      ? { mimeType: type, videoBitsPerSecond: BITS } : { videoBitsPerSecond: BITS });
    recorder.ondataavailable = function (event) { if (event.data && event.data.size) parts.push(event.data); };
    recorder.start(1000);
    return {
      since: function () { return Date.now() - began; },
      stop: function () {
        return new Promise(function (resolve) {
          function finish() {
            recorder.stream.getVideoTracks().forEach(function (track) { track.stop(); });
            resolve(new Blob(parts, { type: (recorder.mimeType || type || 'video/webm').split(';')[0] }));
          }
          if (recorder.state === 'inactive') { finish(); return; }
          recorder.onstop = finish;
          recorder.stop();
        });
      },
    };
  }

  // -- what to do with it --------------------------------------------------------

  function button(text, action) {
    var node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.style.cssText = 'padding:8px 14px;border:1px solid #fff;border-radius:6px;background:none;color:#fff;' +
      'font:inherit;cursor:pointer';
    node.addEventListener('click', action);
    return node;
  }

  function fileName(blob) {
    var now = new Date();
    function two(value) { return String(value).padStart(2, '0'); }
    return 'Clip ' + now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate()) + ' ' +
      two(now.getHours()) + '-' + two(now.getMinutes()) + '-' + two(now.getSeconds()) +
      (blob.type === 'video/mp4' ? '.mp4' : '.webm');
  }

  function answer(response) {
    return response.json().catch(function () { return {}; }).then(function (body) {
      if (!response.ok) throw new Error((body && body.error) || 'It could not be kept.');
      return body.data || body;
    });
  }

  function keepUrl(gameUuid) {
    return '/api/games/' + encodeURIComponent(gameUuid) + '/captures';
  }

  async function keep(gameUuid, blob) {
    var saves = await fetch('/api/games/' + encodeURIComponent(gameUuid) + '/saves', { credentials: 'same-origin' });
    var token = (await answer(saves)).csrf_token;
    return answer(await fetch(keepUrl(gameUuid), {
      method: 'POST', credentials: 'same-origin', body: blob, headers: { 'X-CSRFToken': token },
    }));
  }

  function ask(options, blob) {
    var address = URL.createObjectURL(blob);
    var box = document.createElement('dialog');
    box.setAttribute('aria-label', 'Your clip');
    box.style.cssText = 'width:min(640px,92vw);padding:16px;border:1px solid #556;border-radius:12px;' +
      'background:#0b0f14;color:#e8edf5;font:15px/1.4 system-ui,sans-serif';
    var video = document.createElement('video');
    video.controls = true;
    video.src = address;
    video.style.cssText = 'display:block;width:100%;max-height:60vh;border-radius:8px;background:#000';
    var note = document.createElement('p');
    note.setAttribute('role', 'status');
    note.textContent = 'The clip is only in this tab until you choose.';
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px';
    var saved = false;

    function close() {
      box.close();
    }
    box.addEventListener('close', function () {
      URL.revokeObjectURL(address);
      box.remove();
      if (options.after) options.after();
    });
    // Escape must not throw a clip away by accident.
    box.addEventListener('cancel', function (event) { if (!saved) event.preventDefault(); });

    var away = button('Throw it away', close);
    function done(text) {
      saved = true;
      note.textContent = text;
      away.textContent = 'Close';
    }
    row.appendChild(button('Save to this device', function () {
      var link = document.createElement('a');
      link.href = address;
      link.download = fileName(blob);
      link.click();
      done('Saved to this device.');
    }));
    row.appendChild(away);
    box.append(video, note, row);
    document.body.appendChild(box);
    box.showModal();
    if (options.before) options.before();

    fetch(keepUrl(options.gameUuid), { credentials: 'same-origin' }).then(answer).then(function (body) {
      if (!body.can_keep) return;
      if (blob.size > body.max_bytes) {
        note.textContent = 'This clip is too big to keep with the game. Save it to this device.';
        return;
      }
      var put = button('Keep it with the game', function () {
        put.disabled = true;
        note.textContent = 'Keeping it…';
        keep(options.gameUuid, blob).then(function () {
          done('Kept. You find it on the game’s page under Captures. Only you see it until you share it.');
        }, function (err) {
          put.disabled = false;
          note.textContent = err.message;
        });
      });
      row.insertBefore(put, row.firstChild);
    }).catch(function () {});
  }

  // -- one per page ---------------------------------------------------------------

  function create(options) {
    var win = options.win || function () { return window; };
    var current = null;
    var limit = 0;
    var rolling = [];
    var turn = 0;

    function say(text) { if (options.say) options.say(text); }
    function changed() { if (options.changed) options.changed({ recording: !!current, replay: !!turn }); }

    function begin() {
      var recorder = win().odClip && win().odClip.record;
      var canvas = options.canvas();
      if (!recorder || !win().odClip.supported() || !canvas || !canvas.width) {
        throw new Error('This browser cannot record the game.');
      }
      return recorder(canvas);
    }

    function show(taken) {
      return taken.stop().then(function (blob) {
        if (!blob.size) { say('Nothing was recorded.'); return; }
        ask(options, blob);
      });
    }

    function toggle() {
      if (current) {
        var taken = current;
        current = null;
        window.clearTimeout(limit);
        say('');
        changed();
        return show(taken);
      }
      try {
        current = begin();
      } catch (err) {
        say(err.message);
        return Promise.resolve();
      }
      limit = window.setTimeout(toggle, LONGEST_MS);
      say('Recording. A clip is at most 5 minutes.');
      changed();
      return Promise.resolve();
    }

    /* Two recordings take turns, so one of them always reaches back at least
       half a minute: a recording can only be cut at its end. */
    function next() {
      while (rolling.length > 1) rolling.shift().stop();
      rolling.push(begin());
    }

    function stopRolling() {
      window.clearInterval(turn);
      turn = 0;
      rolling.splice(0).forEach(function (row) { row.stop(); });
    }

    function replay(on) {
      if (Boolean(turn) === Boolean(on)) return Boolean(turn);
      if (!on) {
        stopRolling();
      } else {
        try {
          next();
          turn = window.setInterval(next, REPLAY_MS);
        } catch (err) {
          stopRolling();
          say(err.message);
        }
      }
      changed();
      return Boolean(turn);
    }

    function last() {
      if (!rolling.length) return Promise.resolve();
      var oldest = rolling.shift();
      var on = Boolean(turn);
      stopRolling();
      return show(oldest).then(function () { if (on) replay(true); });
    }

    return {
      toggle: toggle,
      replay: replay,
      last: last,
      recording: function () { return Boolean(current); },
    };
  }

  /** Makes `node` the one clip button of a page. */
  function wire(node, options) {
    if (!supported()) return null;
    var clip = create(Object.assign({}, options, {
      changed: function (state) {
        node.setAttribute('aria-pressed', String(state.recording));
        node.textContent = state.recording ? 'Stop' : 'Clip';
        if (options.changed) options.changed(state);
      },
    }));
    node.hidden = false;
    node.addEventListener('click', clip.toggle);
    return clip;
  }

  watchContexts();
  watchSound();
  window.odClip = { create: create, button: wire, record: record, supported: supported, stream: streamOf };
})();
