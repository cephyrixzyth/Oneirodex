/**
 * Runs first in every page of a web game. The game sits in a frame without an
 * origin, where the browser refuses localStorage, sessionStorage and cookies,
 * and most games stop there. This gives them a storage of their own: it starts
 * with what the page around the frame hands over in the frame's name, and
 * tells that page about each change, which keeps it as the member's save.
 */
(function () {
  'use strict';

  var MARK = 'od-web-game:';
  var start = {};
  if (window.name.indexOf(MARK) === 0) {
    try { start = JSON.parse(window.name.slice(MARK.length)); } catch (err) { start = {}; }
  }

  // Ruffle names a save after the movie's address, and that holds this visit's ticket.
  var ticket = (window.location.pathname.match(/\/web-games\/([^/]+)\//) || [])[1];
  function named(key) {
    return ticket ? String(key).split(ticket).join('-') : String(key);
  }

  function makeStorage(values, changed) {
    var items = new Map(Object.entries(values));
    var api = {
      getItem: function (key) { return items.has(named(key)) ? items.get(named(key)) : null; },
      setItem: function (key, value) { items.set(named(key), String(value)); changed(items); },
      removeItem: function (key) { if (items.delete(named(key))) changed(items); },
      clear: function () { items.clear(); changed(items); },
      key: function (index) { return Array.from(items.keys())[index] || null; },
    };
    // Games also write localStorage.name = value and count with Object.keys.
    return new Proxy(api, {
      get: function (target, key) {
        if (key === 'length') return items.size;
        if (typeof key !== 'string' || key in target) return target[key];
        return items.has(key) ? items.get(key) : undefined;
      },
      set: function (_target, key, value) { api.setItem(key, value); return true; },
      deleteProperty: function (_target, key) { api.removeItem(key); return true; },
      has: function (target, key) { return key in target || items.has(key); },
      ownKeys: function () { return Array.from(items.keys()); },
      getOwnPropertyDescriptor: function (_target, key) {
        return items.has(key)
          ? { value: items.get(key), writable: true, enumerable: true, configurable: true } : undefined;
      },
    });
  }

  function give(name, value) {
    try {
      Object.defineProperty(window, name, { configurable: true, get: function () { return value; } });
    } catch (err) { /* The browser's own stays. */ }
  }

  var waiting = null;
  function tell(items) {
    // The next page of the same game starts from the frame's name.
    window.clearTimeout(waiting);
    waiting = window.setTimeout(send, 200, items);
    latest = items;
  }
  var latest = null;
  function send(items) {
    latest = null;
    var values = Object.fromEntries(items);
    window.name = MARK + JSON.stringify(values);
    window.parent.postMessage({ odWebGame: 'storage', values: values }, '*');
  }
  window.addEventListener('pagehide', function () { if (latest) send(latest); });

  give('localStorage', makeStorage(start, tell));
  give('sessionStorage', makeStorage({}, function () {}));

  var cookies = new Map();
  try {
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: function () { return Array.from(cookies, function (pair) { return pair.join('='); }).join('; '); },
      set: function (text) {
        var pair = String(text).split(';')[0].split('=');
        cookies.set(pair.shift().trim(), pair.join('='));
      },
    });
  } catch (err) { /* The browser's own stays. */ }

  // Reading navigator.serviceWorker throws in such a frame. Games ask whether it is there first.
  try {
    delete Navigator.prototype.serviceWorker;
  } catch (err) { /* Nothing to take away. */ }

  // A worker's file must come from the page's own origin, which this page has not.
  if (window.Worker) {
    var Plain = window.Worker;
    window.Worker = function (address, options) {
      var full = new URL(address, document.baseURI).href;
      if (full.indexOf('blob:') === 0 || full.indexOf('data:') === 0) return new Plain(address, options);
      var isModule = options && options.type === 'module';
      var line = isModule ? 'import ' + JSON.stringify(full) + ';' : 'importScripts(' + JSON.stringify(full) + ');';
      return new Plain(URL.createObjectURL(new Blob([line], { type: 'text/javascript' })), options);
    };
    window.Worker.prototype = Plain.prototype;
  }

  // The keyboard belongs to the game once it is touched, and the page around
  // the frame learns that the game runs.
  window.addEventListener('pointerdown', function () { window.focus(); });
  window.addEventListener('load', function () { window.parent.postMessage({ odWebGame: 'ready' }, '*'); });
})();
