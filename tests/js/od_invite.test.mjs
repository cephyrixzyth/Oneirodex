/**
 * od_invite.js: a friend's buttons, as a gamepad and one at a time.
 *
 * Run with: node tests/js/od_invite.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'oneirodex', 'static', 'js', 'od_invite.js');

function open(real) {
    const events = [];
    const navigator = { getGamepads: () => real };
    const window = { dispatchEvent: (event) => events.push([event.type, event.gamepad.index]) };
    vm.runInNewContext(fs.readFileSync(SCRIPT, 'utf8'), { window, navigator, performance, Event });
    return { odInvite: window.odInvite, navigator, events };
}

{
    // The host has one gamepad: friends are players 2, 3 and 4, and then it is full.
    const mine = { index: 0, id: 'mine' };
    const { odInvite: { pads }, navigator, events } = open([mine, null, null, null]);
    assert.deepEqual([pads.take(), pads.take(), pads.take(), pads.take()], [2, 3, 4, 0]);
    pads.set(3, 0b10, [0, -1, 0, 0]);
    const seen = navigator.getGamepads();
    assert.equal(seen[0], mine);
    assert.equal(seen[2].buttons[1].pressed, true);
    assert.equal(seen[1].buttons[1].pressed, false);
    assert.equal(seen[2].axes[1], -1);
    pads.drop(3);
    assert.equal(navigator.getGamepads()[2], null);
    assert.equal(pads.take(), 3);
    assert.deepEqual(events.map(([type]) => type).slice(3), ['gamepaddisconnected', 'gamepadconnected']);
}

{
    // Without a gamepad the first place stays free: the host plays on the keyboard as player 1.
    const { odInvite: { pads }, navigator } = open([]);
    assert.equal(pads.take(), 2);
    assert.equal(navigator.getGamepads()[0], null);
}

{
    // A player that takes single buttons hears only what changed, and everything is let go at the end.
    const heard = [];
    const control = open([]).odInvite.pressing((...what) => heard.push(what));
    assert.equal(control.take(), 2);
    control.set(2, 1 << 1, [0, 0, 0, 0]);
    control.set(2, 1 << 1, [0, 0, 0, 0]);
    control.set(2, 1 << 12, [-1, 0, 0, 0]);
    assert.deepEqual(heard, [[2, 8, 1], [2, 8, 0], [2, 4, 1], [2, 16, 0], [2, 17, 0x7fff]]);
    control.drop(2);
    assert.deepEqual(heard.slice(5), [[2, 4, 0], [2, 16, 0], [2, 17, 0]]);
}

console.log('od_invite: ok');
