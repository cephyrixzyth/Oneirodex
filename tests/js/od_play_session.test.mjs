/**
 * od_play_session.js: the browser players' playtime recorder.
 *
 * Run with: node tests/js/od_play_session.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'oneirodex', 'static', 'js', 'od_play_session.js');

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function load({ heartbeatStatus = 200 } = {}) {
    const calls = [];
    const listeners = {};
    let tick = null;
    let nextId = 7;
    const reply = (status, body) => Promise.resolve({
        ok: status < 400, status, json: () => Promise.resolve(body),
    });
    const window = {
        addEventListener: (name, fn) => { listeners[name] = fn; },
        setInterval: (fn) => { tick = fn; return 1; },
        clearInterval: () => { tick = null; },
    };
    const fetch = (target, options = {}) => {
        calls.push({ target, options });
        if (target.endsWith('/saves')) return reply(200, { csrf_token: 'tok' });
        if (target.endsWith('/heartbeat')) return reply(heartbeatStatus, {});
        if (target.endsWith('/stop')) return reply(200, {});
        return reply(201, { id: nextId++ });
    };
    vm.runInNewContext(fs.readFileSync(SCRIPT, 'utf8'), { window, fetch });
    return { calls, listeners, window, beat: () => tick && tick(), posts: () => calls.filter((c) => c.options.method === 'POST').map((c) => c.target) };
}

// Start, heartbeat, leave.
{
    const page = load();
    page.window.odPlaySession.start({ gameUuid: 'g1', client: 'webretro' });
    page.window.odPlaySession.start({ gameUuid: 'g1', client: 'webretro' });
    await settle();
    page.beat();
    await settle();
    page.listeners.pagehide();
    await settle();
    assert.deepEqual(page.posts(), [
        '/api/playtime/sessions', '/api/playtime/sessions/7/heartbeat', '/api/playtime/sessions/7/stop',
    ]);
    const [start, , stop] = page.calls.filter((c) => c.options.method === 'POST');
    assert.equal(start.options.headers['X-CSRFToken'], 'tok');
    assert.deepEqual(JSON.parse(start.options.body), { game_uuid: 'g1', client: 'webretro' });
    assert.equal(stop.options.keepalive, true);
}

// A session the server closed (the computer slept) is replaced.
{
    const page = load({ heartbeatStatus: 400 });
    page.window.odPlaySession.start({ gameUuid: 'g1' });
    await settle();
    page.beat();
    await settle();
    page.window.odPlaySession.stop();
    await settle();
    assert.equal(page.posts().at(-1), '/api/playtime/sessions/8/stop');
}

// Leaving while the start request is still running closes that session.
{
    const page = load();
    page.window.odPlaySession.start({ gameUuid: 'g1' });
    page.listeners.pagehide();
    await settle();
    assert.ok(!page.posts().some((target) => target.endsWith('/heartbeat')));
    assert.ok(page.posts().length === 0 || page.posts().at(-1).endsWith('/stop'));
}

console.log('od_play_session: all assertions passed');
