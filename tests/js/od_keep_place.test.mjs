/**
 * od_keep_place.js: keeping a member's place in EmulatorJS and Nostalgist.
 *
 * Run with: node tests/js/od_keep_place.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
import { gunzipSync, gzipSync } from 'node:zlib';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'oneirodex', 'static', 'js', 'od_keep_place.js');
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

function node() {
    return {
        style: {}, children: [], listeners: {},
        setAttribute() {}, focus() {},
        appendChild(child) { child.parent = this; this.children.push(child); },
        addEventListener(name, fn) { this.listeners[name] = fn; },
        remove() { this.parent.children = this.parent.children.filter((row) => row !== this); },
    };
}

async function open({ saves = [], writable = true, replies = [], state = new Uint8Array([1, 2, 3]), resume } = {}) {
    const posts = [];
    const said = [];
    const loaded = [];
    let tick = null;
    let now = 1_000_000;
    const page = { ...node(), visibilityState: 'visible', body: node(), createElement: node };
    const where = { href: null, assign(href) { this.href = href; } };
    const window = {
        location: where,
        setInterval: (fn) => { tick = fn; },
        setTimeout: (fn, ms, ...rest) => setTimeout(fn, Math.min(ms, 10), ...rest),
        requestAnimationFrame: () => {},
    };
    const fetch = async (target, options = {}) => {
        if (options.method === 'POST') {
            posts.push(options.body);
            const status = replies.shift() ?? 201;
            return { ok: status < 400, status, json: async () => ({ revision: 9 }) };
        }
        if (target.endsWith('/saves')) {
            return { ok: true, json: async () => ({ csrf_token: 't', member_id: 'm', enabled: true, can_write_own_save: writable, saves }) };
        }
        return { ok: true, arrayBuffer: async () => gzipSync(Buffer.from([7, 8, 9])) };
    };
    class Clock extends Date { static now() { return now; } }
    vm.runInNewContext(fs.readFileSync(SCRIPT, 'utf8'), {
        window, document: page, fetch, Blob, Response, FormData, CompressionStream, DecompressionStream, Date: Clock,
        Uint8Array, Promise,
    });
    window.odKeepPlace.start({
        gameUuid: 'g', slot: 'auto-nostalgist', canvas: () => null, say: (text) => said.push(text),
        save: async () => state, load: async (bytes) => loaded.push([...bytes]), resume,
    });
    await settle();
    return {
        posts, said, loaded, page, where, window,
        later: async (ms = 120000) => { now += ms; tick(); await settle(); },
        bar: () => page.body.children[0],
    };
}

const mine = { slot_name: 'auto-nostalgist', revision: 4, updated_at: '2026-03-01T10:00:00Z', has_picture: true };

// A cabinet opens the kept place unasked, and keeps it when you step away.
{
    const game = await open({ saves: [mine], resume: true });
    assert.deepEqual(game.loaded, [[7, 8, 9]]);
    assert.equal(game.bar(), undefined, 'nothing to answer');
    await game.window.odKeepPlace.keep();
    await settle();
    assert.equal(game.posts.length, 1);
    assert.equal(game.where.href, null, 'the page stays');
}

// Saves every few minutes; only the first of a sitting keeps what it replaces.
{
    const game = await open();
    await game.later();
    await game.later(5000);
    await game.later();
    assert.equal(game.posts.length, 2, 'two saves close together are one');
    assert.equal(game.posts[0].get('checkpoint'), null);
    assert.equal(game.posts[0].get('expected_revision'), '0');
    assert.equal(game.posts[1].get('checkpoint'), '1');
    assert.equal(game.posts[1].get('expected_revision'), '9');
    const sent = Buffer.from(await game.posts[0].get('file').arrayBuffer());
    assert.deepEqual([...gunzipSync(sent)], [1, 2, 3]);
}

// The kept place is safe until the member has answered.
{
    const game = await open({ saves: [mine] });
    await game.later();
    assert.equal(game.posts.length, 0, 'the title screen must not replace the kept place');
    const [picture, , resume] = game.bar().children;
    assert.match(picture.src, /auto-nostalgist\/picture\?v=4$/);
    resume.listeners.click();
    await settle();
    assert.deepEqual(game.loaded, [[7, 8, 9]]);
    assert.equal(game.bar(), undefined);
    await game.later();
    assert.equal(game.posts.length, 1);
}

// Another player's state is never offered.
{
    const game = await open({ saves: [{ ...mine, slot_name: 'auto' }] });
    assert.equal(game.bar(), undefined);
}

// Played elsewhere meanwhile: saved anyway, with the other one kept as a version.
{
    const game = await open({ replies: [201, 409, 201] });
    await game.later();
    await game.later();
    assert.equal(game.posts.length, 3);
    assert.equal(game.posts[1].get('checkpoint'), '1');
    assert.equal(game.posts[2].get('checkpoint'), null);
}

// Nobody who may not write, and nothing too large, is sent. Leaving always works.
{
    const reader = await open({ writable: false });
    await reader.later();
    assert.equal(reader.posts.length, 0);
    const noise = new Uint8Array(3 * 1024 * 1024).map(() => Math.random() * 256);
    const big = await open({ state: noise });
    await big.later();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(big.posts.length, 0);
    assert.match(big.said.at(-1), /too big/);
    big.window.odKeepPlace.leave('/library');
    await settle();
    assert.equal(big.where.href, '/library');
}

console.log('od_keep_place: ok');
