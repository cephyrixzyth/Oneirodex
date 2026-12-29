/**
 * od_web_storage.js: the storage a sandboxed web game gets instead of the browser's own.
 *
 * Run with: node tests/js/od_web_storage.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'oneirodex', 'static', 'js', 'od_web_storage.js');

const sent = [];
const listeners = {};
const window = {
    name: 'od-web-game:{"best":"10"}',
    location: { pathname: '/api/web-games/tABC/index.html' },
    parent: { postMessage: (message) => sent.push(message) },
    setTimeout: () => 1,
    clearTimeout: () => {},
    addEventListener: (type, run) => { listeners[type] = run; },
};
const context = { window, document: {}, Navigator: class {} };
vm.runInNewContext(fs.readFileSync(SCRIPT, 'utf8'), context);
const { localStorage, sessionStorage } = window;

// It starts with what was kept, and reads like the browser's own.
assert.equal(localStorage.getItem('best'), '10');
assert.equal(localStorage.best, '10');
assert.equal(localStorage.getItem('none'), null);
assert.equal(localStorage.none, undefined);

localStorage.level = 3;
localStorage.setItem('gone', 'x');
delete localStorage.gone;
assert.equal(localStorage.getItem('level'), '3');
assert.equal(localStorage.length, 2);
assert.deepEqual(Object.keys(localStorage), ['best', 'level']);
assert.equal(localStorage.key(1), 'level');
assert.equal('level' in localStorage, true);

// A name with this visit's ticket in it is the same name on the next visit.
localStorage.setItem('host/api/web-games/tABC/a.swf/s', 'save');
assert.equal(localStorage['host/api/web-games/-/a.swf/s'], 'save');
assert.equal(localStorage.getItem('host/api/web-games/tABC/a.swf/s'), 'save');

// Leaving the page hands over the last change, to the page around it and to the next page.
sessionStorage.setItem('only', 'here');
listeners.pagehide();
assert.equal(sent.length, 1);
assert.deepEqual(Object.keys(sent[0].values), ['best', 'level', 'host/api/web-games/-/a.swf/s']);
assert.deepEqual(JSON.parse(window.name.slice('od-web-game:'.length)).level, '3');

context.document.cookie = 'seen=1; path=/';
assert.equal(context.document.cookie, 'seen=1');

console.log('od_web_storage: ok');
