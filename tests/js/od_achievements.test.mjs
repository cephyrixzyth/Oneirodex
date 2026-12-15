/**
 * Browser-play achievements panel (INSP-2): rendering, escaping and the
 * "newly earned" announcement. Run with: node tests/js/od_achievements.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = fs.readFileSync(path.join(root, 'oneirodex/static/vendor/webretro/od-achievements.js'), 'utf8');
const listeners = [];
const sandbox = { window: { setInterval: () => 1, clearInterval: () => {} } };
vm.runInNewContext(src, sandbox);
const ach = sandbox.window.OneirodexAchievements;

function payload(earned) {
  return {
    supports_achievements: true,
    ra_username: 'player',
    me: {
      username: 'player',
      total: 2,
      earned: earned.length,
      earned_hardcore: 0,
      achievements: [
        { id: 1, title: 'First <b>steps</b>', description: 'Start', points: 5,
          badge_url: 'https://media.retroachievements.org/Badge/1.png', earned: earned.includes(1) },
        { id: 2, title: 'Boss', description: 'Win', points: 10,
          badge_url: 'javascript:alert(1)', earned: earned.includes(2) },
      ],
    },
  };
}

const view = ach.render(payload([1]));
assert.equal(view.summary, '1 of 2 earned as player.');
assert.ok(view.html.includes('First &lt;b&gt;steps&lt;/b&gt;'));
assert.ok(view.html.includes('src="https://media.retroachievements.org/Badge/1.png"'));
assert.ok(!view.html.includes('javascript:'));
assert.ok(view.html.includes('od-ach-row--earned'));

assert.match(ach.render({ supports_achievements: false }).summary, /No RetroAchievements set/);
assert.match(ach.render({ supports_achievements: true, me: null, ra_username: null }).summary, /username in Settings/);

assert.deepEqual([...ach.newlyEarned(payload([1]), payload([1, 2]))], ['Boss']);
assert.deepEqual([...ach.newlyEarned(null, payload([1, 2]))], []);

// init: hides the button without a set, announces a new unlock on refresh.
function el() {
  return { hidden: true, textContent: '', innerHTML: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { listeners.push(fn); } };
}
const toggle = el();
const panel = el();
const announced = [];
let next = payload([1]);
const controller = ach.init({
  guid: 'g-1', toggle, panel, summary: el(), list: el(),
  announce: (msg) => announced.push(msg),
  fetch: async (url) => {
    assert.equal(url, '/api/games/g-1/achievements');
    return { ok: true, json: async () => ({ ok: true, ...next }) };
  },
});
await controller.load();
assert.equal(toggle.hidden, false);
next = payload([1, 2]);
await controller.load();
assert.deepEqual(announced, ['Achievement earned: Boss']);
console.log('od-achievements ok');
