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

/** Just enough of a page to read the notice off and press its button. */
function fakeDocument() {
    const make = () => ({
        style: {}, children: [], attributes: {}, clicks: [],
        setAttribute(name, value) { this.attributes[name] = value; },
        appendChild(child) { child.parent = this; this.children.push(child); },
        addEventListener(name, fn) { this.clicks.push(fn); },
        remove() { this.parent.children = this.parent.children.filter((node) => node !== this); },
        focus() {},
    });
    return { fullscreenElement: null, body: make(), createElement: make };
}

function load({ heartbeatStatus = 200, startReply = null, heartbeatReply = {}, state = {} } = {}) {
    const calls = [];
    const listeners = {};
    let tick = null;
    let poll = null;
    const timeouts = [];
    let nextId = 7;
    const reply = (status, body) => Promise.resolve({
        ok: status < 400, status, json: () => Promise.resolve(body),
    });
    const window = {
        addEventListener: (name, fn) => { listeners[name] = fn; },
        setInterval: (fn, ms) => { if (ms === 60000) { tick = fn; return 1; } poll = fn; return 2; },
        clearInterval: (id) => { if (id === 1) tick = null; else poll = null; },
        setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
        clearTimeout: () => {},
    };
    const document = fakeDocument();
    const fetch = (target, options = {}) => {
        calls.push({ target, options });
        if (target.endsWith('/saves')) return reply(200, { csrf_token: 'tok' });
        if (target.endsWith('/heartbeat')) return reply(heartbeatStatus, heartbeatReply);
        if (target.endsWith('/stop')) return reply(200, {});
        if (target === '/api/me/play-time') return reply(200, { play_time: state.now });
        if (startReply) { const answer = startReply; startReply = null; return reply(...answer); }
        return reply(201, { id: nextId++ });
    };
    vm.runInNewContext(fs.readFileSync(SCRIPT, 'utf8'), { window, fetch, document });
    return { calls, listeners, window, beat: () => tick && tick(), poll: () => poll && poll(), timeouts, notice: () => document.body.children[0], posts: () => calls.filter((c) => c.options.method === 'POST').map((c) => c.target) };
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

const OUT = { allowed: false, seconds_left: 0, reason: 'limit', asked: false };

// A child's time runs out: warned first, then paused until somebody says yes.
{
    const state = {};
    const page = load({
        startReply: [201, { id: 3, play_time: { allowed: true, seconds_left: 50, reason: 'limit', asked: false } }],
        state,
    });
    const paused = [];
    page.window.odPlaySession.start({ gameUuid: 'g1', client: 'emulatorjs', pause: (value) => paused.push(value) });
    await settle();
    assert.equal(page.notice().textContent, '1 minute left. Save your game.');
    const end = page.timeouts.find((entry) => entry.ms === 51000);
    state.now = OUT;
    end.fn();
    await settle();
    assert.deepEqual(paused, [true]);
    assert.equal(page.posts().at(-1), '/api/playtime/sessions/3/stop');
    assert.equal(page.notice().attributes['aria-label'], 'Time is up');

    // Heartbeats rest while the game does.
    const before = page.calls.length;
    page.beat();
    assert.equal(page.calls.length, before);

    // Ask, wait, and carry on once there is time again.
    state.now = { ...OUT, asked: true };
    page.notice().children.find((node) => node.clicks.length).clicks[0]();
    await settle();
    assert.equal(page.notice().children.some((node) => node.clicks.length), false);
    state.now = { allowed: true, seconds_left: 1800, reason: 'limit', asked: false };
    page.poll();
    await settle();
    assert.deepEqual(paused, [true, false]);
    assert.equal(page.notice(), undefined);
    assert.equal(page.posts().at(-1), '/api/playtime/sessions');
}

// Refused at the start: paused at once, and nothing is recorded.
{
    const page = load({ startReply: [403, { detail: { play_time: { ...OUT, reason: 'bedtime' } } }] });
    const paused = [];
    page.window.odPlaySession.start({ gameUuid: 'g1', pause: (value) => paused.push(value) });
    await settle();
    assert.deepEqual(paused, [true]);
    assert.equal(page.notice().children[0].textContent, 'It is bedtime');
    page.window.odPlaySession.stop();
    assert.equal(page.posts().some((target) => target.endsWith('/stop')), false);
}

console.log('od_play_session: all assertions passed');
