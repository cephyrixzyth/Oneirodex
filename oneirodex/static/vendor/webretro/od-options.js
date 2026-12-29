/**
 * The Options panel and the Clip button of the WebRetro play bar: speed, less
 * button delay, clips, and the Translate button. What a member picks here is kept on this device.
 */
(function () {
  'use strict';

  var QUICK_KEY = 'od-play-quick';
  var REPLAY_KEY = 'od-play-replay';

  function kept(key) {
    try { return window.localStorage.getItem(key) === '1'; } catch (err) { return false; }
  }

  function keep(key, on) {
    try { window.localStorage.setItem(key, on ? '1' : '0'); } catch (err) { /* private window */ }
  }

  window.odPlayOptions = function (options) {
    function el(id) { return document.getElementById(id); }
    var panel = el('od-options-panel');
    var toggle = el('od-options-toggle');
    var speed = el('od-speed');
    var quick = el('od-quick');
    var replay = el('od-replay');
    var last = el('od-clip-last');

    function open(on) {
      panel.hidden = !on;
      toggle.setAttribute('aria-expanded', String(on));
    }
    toggle.addEventListener('click', function () { open(panel.hidden); });
    panel.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      open(false);
      toggle.focus();
    });

    speed.addEventListener('change', function () {
      options.run('od-speed', { speed: Number(speed.value) });
    });
    // The play bar's own fast-forward button ends a chosen speed.
    document.querySelectorAll('[data-od-play="ff"]').forEach(function (node) {
      node.addEventListener('click', function () {
        if (speed.value === '1') return;
        speed.value = '1';
      });
    });

    function askQuick(on) {
      return options.run('od-quick', { on: on }).then(function (state) {
        if (!state) return;
        quick.checked = Boolean(state.quick);
        quick.disabled = !state.quickPossible;
        if (!state.quickPossible) {
          el('od-quick-hint').textContent = 'Not for this system: it is too heavy to run a frame ahead in the browser.';
        }
      });
    }
    quick.addEventListener('change', function () {
      keep(QUICK_KEY, quick.checked);
      askQuick(quick.checked);
    });

    function canvas() {
      var frame = options.frame();
      return frame && frame.contentDocument.getElementById('canvas');
    }
    function pause(on) { options.run('od-pause', { paused: on }); }

    window.odTranslate.button(el('od-translate'), {
      gameUuid: options.gameUuid, canvas: canvas, pause: pause, say: options.say,
    });

    window.odInvite.button(el('od-invite'), {
      gameUuid: options.gameUuid,
      win: function () { var frame = options.frame(); return frame && frame.contentWindow; },
      canvas: canvas,
      say: options.say,
    });

    var clip = window.odClip.button(el('od-clip'), {
      gameUuid: options.gameUuid,
      win: function () { var frame = options.frame(); return frame && frame.contentWindow; },
      canvas: canvas,
      say: options.say,
      before: function () { pause(true); },
      after: function () { pause(false); },
      changed: function (state) { last.hidden = !state.replay; },
    });
    if (clip) {
      el('od-replay-label').hidden = false;
      replay.addEventListener('change', function () {
        replay.checked = clip.replay(replay.checked);
        keep(REPLAY_KEY, replay.checked);
      });
      last.addEventListener('click', function () { clip.last(); });
    }

    return {
      /** The game is running: put back what this device had. */
      ready: function () {
        askQuick(kept(QUICK_KEY));
        if (clip && kept(REPLAY_KEY)) replay.checked = clip.replay(true);
      },
    };
  };
})();
