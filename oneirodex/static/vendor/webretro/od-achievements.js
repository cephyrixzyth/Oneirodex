/*
 * In-game achievements panel for browser play (INSP-2).
 *
 * Shows the game's RetroAchievements set with this member's progress while
 * they play, refreshed every few minutes, and announces achievements that
 * became earned since the panel last looked. Browser play cannot unlock
 * anything itself: the WebRetro and EmulatorJS cores are built without the
 * rcheevos runtime and expose no core memory to the page, so unlocks come
 * from RetroArch or another RetroAchievements emulator. The panel says so.
 */
(function (root) {
  'use strict';

  var REFRESH_MS = 5 * 60 * 1000;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeBadge(url) {
    return /^https:\/\/media\.retroachievements\.org\//.test(String(url || '')) ? String(url) : '';
  }

  /** Summary line and list markup for a /api/games/<id>/achievements payload. */
  function render(data) {
    if (!data || !data.supports_achievements) {
      return { summary: 'No RetroAchievements set matches this ROM.', html: '' };
    }
    var me = data.me;
    if (!me) {
      return {
        summary: data.ra_username
          ? 'Achievements set found. Your progress is not available right now.'
          : 'Achievements set found. Add your RetroAchievements username in Settings to see your progress.',
        html: '',
      };
    }
    var rows = (me.achievements || []).map(function (a) {
      var badge = safeBadge(a.badge_url);
      var state = a.earned_hardcore ? 'Earned (hardcore)' : a.earned ? 'Earned' : 'Locked';
      return (
        '<li class="od-ach-row' + (a.earned ? ' od-ach-row--earned' : '') + '">' +
        (badge ? '<img class="od-ach-badge" alt="" width="32" height="32" loading="lazy" src="' + escapeHtml(badge) + '">' : '') +
        '<span class="od-ach-text"><strong>' + escapeHtml(a.title) + '</strong> · ' +
        escapeHtml(a.points) + ' pts<br><span class="od-ach-desc">' + escapeHtml(a.description) +
        '</span></span><span class="od-ach-state">' + state + '</span></li>'
      );
    });
    return {
      summary: me.earned + ' of ' + me.total + ' earned' +
        (me.earned_hardcore ? ' (' + me.earned_hardcore + ' hardcore)' : '') + ' as ' + me.username + '.',
      html: rows.join(''),
    };
  }

  /** Titles earned in `next` that were not earned in `prev`. */
  function newlyEarned(prev, next) {
    if (!prev || !prev.me || !next || !next.me) return [];
    var before = {};
    (prev.me.achievements || []).forEach(function (a) {
      if (a.earned) before[a.id] = true;
    });
    return (next.me.achievements || [])
      .filter(function (a) { return a.earned && !before[a.id]; })
      .map(function (a) { return a.title; });
  }

  function init(options) {
    var guid = options.guid;
    var toggle = options.toggle;
    var panel = options.panel;
    var summary = options.summary;
    var list = options.list;
    var announce = options.announce || function () {};
    var fetchImpl = options.fetch || root.fetch.bind(root);
    if (!guid || !toggle || !panel) return null;
    var last = null;
    var timer = null;

    function load() {
      return fetchImpl('/api/games/' + encodeURIComponent(guid) + '/achievements', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (body) {
          var data = body && body.data ? body.data : body;
          if (!data) return;
          if (!data.supports_achievements && !last) {
            toggle.hidden = true;
            return;
          }
          toggle.hidden = false;
          var earned = newlyEarned(last, data);
          if (earned.length) announce('Achievement earned: ' + earned.join(', '));
          last = data;
          var view = render(data);
          if (summary) summary.textContent = view.summary;
          if (list) list.innerHTML = view.html;
        })
        .catch(function () {});
    }

    toggle.addEventListener('click', function () {
      var open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) load();
    });
    load();
    timer = root.setInterval(load, REFRESH_MS);
    return { load: load, stop: function () { root.clearInterval(timer); } };
  }

  root.OneirodexAchievements = { render: render, newlyEarned: newlyEarned, init: init };
})(typeof window !== 'undefined' ? window : this);
