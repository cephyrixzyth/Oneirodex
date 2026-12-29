/**
 * Keeps a member's place in the browser players that have no save panel of
 * their own (EmulatorJS and Nostalgist): takes a state every two minutes, when
 * the tab is hidden and when the game is left, and offers the newest one, with
 * a picture of the screen, the next time the game is opened.
 *
 *   odKeepPlace.start({
 *     gameUuid, slot,                 // the slot is this player's own: states
 *                                     // do not open in another player
 *     save: async () => Uint8Array,   // the state now
 *     load: async (bytes) => {},
 *     canvas: () => canvas,           // what the game draws on
 *     playing: () => boolean,         // optional; false while paused
 *     say: (text) => {},              // status line
 *     resume: true,                   // optional; open the newest one unasked
 *   })
 *
 * Playing never depends on it. States are gzip-compressed, because the server
 * takes 2 MB and most states are far emptier than that.
 */
(function () {
  'use strict';

  var EVERY_MS = 120000;
  var AT_LEAST_MS = 15000;
  var PICTURE_WIDTH = 320;
  var MAX_BYTES = 2 * 1024 * 1024;
  var options = null;
  var listing = null; // {csrf, member, writable}
  var revision = 0;
  var savedHere = false;
  var lastSave = 0;
  var saving = null;
  var offering = false;
  var bar = null;
  var tooBig = false;

  function savesUrl(rest) {
    return '/api/games/' + encodeURIComponent(options.gameUuid) + '/saves' + (rest || '');
  }

  function say(text) {
    if (options.say) options.say(text);
  }

  async function squeeze(bytes, Stream) {
    var stream = new Blob([bytes]).stream().pipeThrough(new Stream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readListing() {
    var response = await fetch(savesUrl(), { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('No saves');
    var body = await response.json();
    if (listing && listing.member !== body.member_id) throw new Error('Somebody else signed in');
    listing = {
      csrf: body.csrf_token,
      member: body.member_id,
      writable: Boolean(body.enabled && body.can_write_own_save),
    };
    var mine = body.saves.filter(function (row) { return row.slot_name === options.slot; })[0];
    revision = mine ? mine.revision : 0;
    return mine || null;
  }

  function toBlob(canvas) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.8); });
  }

  /* The drawing buffer is only readable in the frame that drew it, and a
     hidden tab draws no frames. */
  function smallPicture() {
    if (document.visibilityState === 'hidden') return Promise.resolve(null);
    return new Promise(function (resolve) {
      window.setTimeout(resolve, 1000, null);
      window.requestAnimationFrame(function () {
        try {
          var source = options.canvas();
          var small = document.createElement('canvas');
          small.width = Math.min(PICTURE_WIDTH, source.width);
          small.height = Math.max(1, Math.round(source.height * small.width / source.width));
          small.getContext('2d').drawImage(source, 0, 0, small.width, small.height);
          resolve(toBlob(small));
        } catch (err) {
          resolve(null);
        }
      });
    });
  }

  async function upload(packed, picture) {
    var form = new FormData();
    form.append('file', new Blob([packed]), 'auto.state.gz');
    form.append('slot', options.slot);
    form.append('expected_revision', String(revision));
    form.append('expected_member', listing.member);
    if (picture) form.append('picture', picture, 'screen.jpg');
    // The first save of a sitting keeps what it replaces as an earlier version.
    if (savedHere) form.append('checkpoint', '1');
    return fetch(savesUrl(), {
      method: 'POST', credentials: 'same-origin', body: form, headers: { 'X-CSRFToken': listing.csrf },
    });
  }

  async function saveNow() {
    var picture = await smallPicture();
    var packed = await squeeze(await options.save(), CompressionStream);
    if (packed.length > MAX_BYTES) {
      tooBig = true;
      say('This game is too big to keep your place. Save in the game.');
      return;
    }
    var response = await upload(packed, picture);
    if (response.status === 409) {
      // Played on another device meanwhile: that save becomes an earlier version.
      savedHere = false;
      await readListing();
      response = await upload(packed, picture);
    }
    if (!response.ok) throw new Error('Not saved');
    revision = (await response.json()).revision;
    savedHere = true;
    lastSave = Date.now();
  }

  function save() {
    if (saving) return saving;
    if (!listing || !listing.writable || offering || tooBig || Date.now() - lastSave < AT_LEAST_MS) {
      return Promise.resolve();
    }
    saving = saveNow().catch(function () {
      say('Your place could not be kept just now.');
    }).then(function () { saving = null; });
    return saving;
  }

  function closeBar() {
    offering = false;
    if (bar) bar.remove();
    bar = null;
  }

  function button(text, action) {
    var node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.style.cssText = 'padding:6px 14px;border:1px solid #fff;border-radius:6px;background:none;' +
      'color:#fff;font:inherit;cursor:pointer';
    node.addEventListener('click', action);
    bar.appendChild(node);
    return node;
  }

  async function resume() {
    closeBar();
    try {
      var response = await fetch(savesUrl('/' + encodeURIComponent(options.slot)), {
        credentials: 'same-origin', cache: 'no-store',
        headers: { 'X-Oneirodex-Save-Member': listing.member },
      });
      if (!response.ok) throw new Error('gone');
      await options.load(await squeeze(await response.arrayBuffer(), DecompressionStream));
      say('Back where you left off');
    } catch (err) {
      say('That save could not be opened.');
    }
  }

  function offer(row) {
    offering = true;
    bar = document.createElement('div');
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Resume where you left off?');
    bar.style.cssText = 'position:fixed;z-index:2147482000;left:50%;top:60px;transform:translateX(-50%);' +
      'display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 16px;border-radius:10px;' +
      'background:rgba(10,14,20,.95);color:#fff;font:15px/1.4 system-ui,sans-serif;max-width:92vw';
    if (row.has_picture) {
      var picture = document.createElement('img');
      picture.alt = '';
      picture.src = savesUrl('/' + encodeURIComponent(options.slot) + '/picture?v=' + row.revision);
      picture.style.cssText = 'width:128px;border-radius:6px';
      bar.appendChild(picture);
    }
    var text = document.createElement('span');
    text.textContent = 'You were here ' + new Date(row.updated_at).toLocaleString() + '. Resume?';
    bar.appendChild(text);
    document.body.appendChild(bar);
    var yes = button('Resume', resume);
    button('Start fresh', closeBar);
    yes.focus();
  }

  function playing() {
    return !options.playing || options.playing();
  }

  function start(given) {
    if (options || typeof CompressionStream === 'undefined') return;
    options = given;
    readListing().then(function (row) {
      if (row && options.resume) resume();
      else if (row) offer(row);
      window.setInterval(function () {
        if (document.visibilityState !== 'hidden' && playing()) save();
      }, EVERY_MS);
    }).catch(function () {});
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && playing()) save();
    });
  }

  /** Saves now; a stuck save holds nobody for more than a few seconds. */
  function keep() {
    var wait = new Promise(function (resolve) { window.setTimeout(resolve, 4000); });
    say('Keeping your place…');
    lastSave = 0;
    return Promise.race([options ? save() : null, wait]);
  }

  /** Saves, then goes to `href`. */
  function leave(href) {
    keep().then(function () { window.location.assign(href); });
  }

  window.odKeepPlace = { start: start, leave: leave, keep: keep };
})();
