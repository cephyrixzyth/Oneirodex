/**
 * Reads the text on a browser game's screen in the member's language.
 *
 *   odTranslate.button(node, { gameUuid, canvas: () => canvas, pause: (on) => {} });
 *
 * The button stays hidden unless the server has a model that can read pictures.
 * The picture goes to this server and from there to the household's own Ollama.
 */
(function () {
  'use strict';

  var KEY = 'od-play-language';
  var CODES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'da', 'sv', 'nb', 'fi', 'pl', 'cs', 'hu', 'ro', 'el', 'tr',
    'ru', 'uk', 'ar', 'he', 'hi', 'id', 'vi', 'th', 'ja', 'ko', 'zh'];

  function kept() {
    var code = '';
    try { code = window.localStorage.getItem(KEY) || ''; } catch (err) { /* private window */ }
    if (CODES.indexOf(code) < 0) code = String(navigator.language || 'en').slice(0, 2).toLowerCase();
    return CODES.indexOf(code) < 0 ? 'en' : code;
  }

  function nameOf(code, reader) {
    try {
      return new Intl.DisplayNames([reader], { type: 'language' }).of(code);
    } catch (err) {
      return code;
    }
  }

  function button(text, action) {
    var node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.style.cssText = 'padding:6px 12px;border:1px solid #fff;border-radius:6px;background:none;color:#fff;' +
      'font:inherit;cursor:pointer';
    node.addEventListener('click', action);
    return node;
  }

  /* The drawing buffer is only readable in the frame that drew it. */
  function pictureOf(canvas) {
    return new Promise(function (resolve, reject) {
      var view = canvas.ownerDocument.defaultView;
      var late = window.setTimeout(function () { reject(new Error('The screen could not be read.')); }, 8000);
      view.requestAnimationFrame(function () {
        var copy = document.createElement('canvas');
        // Large pictures only make the model slower.
        var scale = Math.min(1, 1280 / canvas.width);
        copy.width = Math.round(canvas.width * scale);
        copy.height = Math.round(canvas.height * scale);
        copy.getContext('2d').drawImage(canvas, 0, 0, copy.width, copy.height);
        copy.toBlob(function (blob) {
          window.clearTimeout(late);
          if (blob) resolve(blob); else reject(new Error('The screen could not be read.'));
        }, 'image/png');
      });
    });
  }

  function body(response) {
    return response.json().catch(function () { return {}; }).then(function (answer) {
      if (!response.ok) throw new Error(answer.error || 'The screen could not be translated.');
      return answer;
    });
  }

  function wire(node, options) {
    var url = '/api/games/' + encodeURIComponent(options.gameUuid) + '/screen-text';
    var box = null;
    var picture = null;
    var turn = 0;

    function pause(on) { if (options.pause) options.pause(on); }

    function close() {
      turn += 1;
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      if (box) box.remove();
      box = null;
      picture = null;
      pause(false);
      var canvas = options.canvas();
      canvas.ownerDocument.defaultView.focus();
      canvas.focus();
    }

    function speak(text, code) {
      var words = new SpeechSynthesisUtterance(text);
      words.lang = code;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(words);
    }

    async function ask(parts) {
      var mine = turn += 1;
      var code = parts.language.value;
      parts.text.textContent = 'Reading the screen…';
      parts.original.hidden = true;
      parts.aloud.hidden = true;
      try {
        var saves = await fetch('/api/games/' + encodeURIComponent(options.gameUuid) + '/saves', {
          credentials: 'same-origin',
        }).then(body);
        var answer = await fetch(url + '?language=' + encodeURIComponent(nameOf(code, 'en')), {
          method: 'POST', credentials: 'same-origin', body: picture, headers: { 'X-CSRFToken': saves.csrf_token },
        }).then(body);
        if (mine !== turn) return;
        parts.text.textContent = answer.translation || 'No text was found on this screen.';
        parts.text.lang = code;
        parts.original.hidden = !answer.original;
        parts.originalText.textContent = answer.original;
        parts.aloud.hidden = !answer.translation || !window.speechSynthesis;
        parts.aloud.onclick = function () { speak(answer.translation, code); };
      } catch (err) {
        if (mine === turn) parts.text.textContent = err.message;
      }
    }

    function show() {
      box = document.createElement('section');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'What the screen says');
      box.style.cssText = 'position:fixed;z-index:2147482000;left:50%;bottom:16px;transform:translateX(-50%);' +
        'width:min(760px,94vw);max-height:50vh;overflow:auto;box-sizing:border-box;padding:14px 16px;' +
        'border-radius:12px;background:rgba(10,14,20,.96);color:#fff;font:17px/1.45 system-ui,sans-serif';
      var parts = { text: document.createElement('p'), original: document.createElement('details'),
        originalText: document.createElement('p'), language: document.createElement('select') };
      parts.text.setAttribute('role', 'status');
      parts.text.style.cssText = 'margin:0 0 10px;white-space:pre-line';
      var summary = document.createElement('summary');
      summary.textContent = 'As it is written';
      parts.originalText.style.cssText = 'margin:6px 0;white-space:pre-line';
      parts.original.append(summary, parts.originalText);
      parts.language.setAttribute('aria-label', 'Language');
      parts.language.style.cssText = 'font:inherit;padding:4px';
      CODES.map(function (code) { return [code, nameOf(code, code)]; }).forEach(function (row) {
        parts.language.add(new Option(row[1], row[0]));
      });
      parts.language.value = kept();
      parts.language.addEventListener('change', function () {
        try { window.localStorage.setItem(KEY, parts.language.value); } catch (err) { /* private window */ }
        ask(parts);
      });
      parts.aloud = button('Read aloud', function () {});
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px';
      var note = document.createElement('small');
      note.textContent = 'Translated by a model on your own network. It can be wrong.';
      var back = button('Back to the game', close);
      back.setAttribute('data-close', '');
      row.append(parts.language, parts.aloud, back, note);
      box.append(parts.text, parts.original, row);
      box.addEventListener('keydown', function (event) {
        // The players listen for keys on the whole page.
        event.stopPropagation();
        if (event.key === 'Escape') close();
      });
      document.body.appendChild(box);
      back.focus();
      ask(parts);
    }

    node.addEventListener('click', function () {
      if (box) { close(); return; }
      var canvas = options.canvas();
      if (!canvas || !canvas.width) return;
      pictureOf(canvas).then(function (blob) {
        picture = blob;
        pause(true);
        show();
      }).catch(function (err) { if (options.say) options.say(err.message); });
    });

    fetch(url, { credentials: 'same-origin' }).then(body).then(function (answer) {
      node.hidden = !answer.available;
    }).catch(function () {});
  }

  window.odTranslate = { button: wire };
})();
