/**
 * Regression harness for filesystem and metadata strings reaching innerHTML.
 *
 * Folder names, game paths, proposal candidates, local/remote version strings
 * and request errors are data from the disk or from a store API. The classic
 * admin/member scripts below used to interpolate them straight into markup, so
 * a folder named `<img src=x onerror=...>` ran script in the admin's session.
 * Each scenario feeds a hostile string through the real script and asserts it
 * comes out as text, and that a normal name renders exactly as before.
 *
 * Covers:
 *   static/js/od_admin_library_tools.js           proposals, rename search, rename plan
 *   static/js/od_admin_scanjobs_inline.js         image queue action IDs
 *
 * Runs on hand-rolled stubs (no jsdom, no jQuery): an element that records the
 * markup assigned to it, and a minimal jQuery that tells .text() from .html().
 *
 * Run with: node tests/js/admin_html_injection.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', 'oneirodex');
// Overridable so the harness can be pointed at an older revision of a file to
// confirm it really does catch the bug it is guarding against.
const LIBRARY_TOOLS = process.env.OD_LIBRARY_TOOLS_JS || path.join(ROOT, 'static', 'js', 'od_admin_library_tools.js');
const IMAGE_QUEUE = process.env.OD_IMAGE_QUEUE_JS || path.join(ROOT, 'static', 'js', 'od_admin_scanjobs_inline.js');

const PAYLOADS = [
    '<img src=x onerror=alert(1)>',
    '"><script>alert(2)</script>',
    '<svg onload=alert(3)>',
    "'><b>x</b>",
];

/** Fails when a payload tag reached the markup unescaped. */
function assertInert(markup, label) {
    for (const needle of ['<img', '<script', '<svg', '<b>']) {
        assert.ok(!markup.includes(needle), `${label}: raw "${needle}" reached markup:\n${markup}`);
    }
}

function decodeEntities(text) {
    return text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function settle() { for (let i = 0; i < 5; i += 1) { await tick(); } }

function stubElement(id) {
    const listeners = {};
    return {
        id,
        value: '',
        checked: false,
        disabled: false,
        hidden: false,
        textContent: '',
        dataset: {},
        _html: '',
        _listeners: listeners,
        set innerHTML(value) { this._html = String(value); },
        get innerHTML() { return this._html; },
        addEventListener(type, handler) { (listeners[type] = listeners[type] || []).push(handler); },
        async fire(type, event = {}) {
            for (const handler of listeners[type] || []) { await handler(event); }
        },
    };
}

function jsonResponse(body, { ok = true, status = 200 } = {}) {
    return { ok, status, statusText: 'x', json: async () => body };
}

// ---------------------------------------------------------------------------
// od_admin_library_tools.js
// ---------------------------------------------------------------------------

function loadLibraryTools(fetchImpl) {
    const elements = {};
    const document = {
        getElementById(id) { return (elements[id] = elements[id] || stubElement(id)); },
        querySelectorAll() { return []; },
    };
    const sandbox = { document, fetch: fetchImpl, confirm: () => true, console, parseInt, JSON, encodeURIComponent };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(LIBRARY_TOOLS, 'utf8'), sandbox, { filename: LIBRARY_TOOLS });
    return elements;
}

// Proposal sidecars: hostile name, path, uuid and candidate.
for (const payload of PAYLOADS) {
    const els = loadLibraryTools(async () => jsonResponse({
        proposals: [{
            game_name: payload,
            path: payload,
            game_uuid: payload,
            proposal: { candidates: [{ name: payload, score: payload }] },
        }],
    }));
    await els.loadProposalsBtn.fire('click');
    const markup = els.proposalsList.innerHTML;
    assertInert(markup, 'proposal sidecar');
    assert.ok(markup.includes(`<strong>${payload.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</strong>`),
        'the hostile name is shown as text');
    // The attribute must not be breakable either.
    assert.match(markup, /data-path="[^"]*"/);
    assert.equal(decodeEntities(/data-path="([^"]*)"/.exec(markup)[1]), payload);
}

// Normal sidecar renders exactly as before.
{
    const els = loadLibraryTools(async () => jsonResponse({
        proposals: [{
            game_name: 'Half-Life 2',
            path: '/games/Half-Life 2',
            game_uuid: 'abc-123',
            proposal: { candidates: [{ name: 'Half-Life 2', score: 0.93 }] },
        }],
    }));
    await els.loadProposalsBtn.fire('click');
    const markup = els.proposalsList.innerHTML;
    assert.ok(markup.includes('data-path="/games/Half-Life 2"'));
    assert.ok(markup.includes('<strong>Half-Life 2</strong> <code>abc-123</code>'));
    assert.ok(markup.includes('<code>/games/Half-Life 2</code><br>Half-Life 2 (0.93)'));
}

// scan_roots failing falls back to the plain scan and shows the error text.
{
    let call = 0;
    const els = loadLibraryTools(async () => {
        call += 1;
        if (call === 1) { throw new Error(PAYLOADS[0]); }
        return jsonResponse({ proposals: [] });
    });
    await els.loadProposalsBtn.fire('click');
    assertInert(els.proposalsList.innerHTML, 'proposal scan error');
    assert.ok(els.proposalsList.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
}

// Rename search hits: name, uuid and path land in both text and attributes.
for (const payload of PAYLOADS) {
    const name = `Tom "${payload}" & Jerry`;
    const els = loadLibraryTools(async () => jsonResponse({
        games: [{ uuid: payload, name, full_disk_path: payload }],
    }));
    els.renameSearch.value = 'tom';
    await els.renameSearchBtn.fire('click');
    await settle();
    const markup = els.renameSearchHits.innerHTML;
    assertInert(markup, 'rename search hit');
    assert.equal(decodeEntities(/data-name="([^"]*)"/.exec(markup)[1]), name,
        'data-name round-trips through the attribute');
    assert.equal(decodeEntities(/data-uuid="([^"]*)"/.exec(markup)[1]), payload);
}

{
    const els = loadLibraryTools(async () => jsonResponse({
        games: [{ uuid: 'u-1', name: 'Doom', full_disk_path: '/games/Doom' }],
    }));
    els.renameSearch.value = 'doom';
    await els.renameSearchBtn.fire('click');
    await settle();
    const markup = els.renameSearchHits.innerHTML;
    assert.ok(markup.includes('data-uuid="u-1" data-name="Doom"'));
    assert.ok(markup.includes('<strong>Doom</strong><br><code class="small">u-1</code>'));
    assert.ok(markup.includes('<br><span class="small text-muted">/games/Doom</span>'));
}

{
    const els = loadLibraryTools(async () => { throw new Error(PAYLOADS[0]); });
    els.renameSearch.value = 'q';
    await els.renameSearchBtn.fire('click');
    await settle();
    assertInert(els.renameSearchHits.innerHTML, 'rename search error');
}

// Rename plan: kind and both paths.
for (const payload of PAYLOADS) {
    const els = loadLibraryTools(async () => jsonResponse({
        plan: [{ kind: payload, from_path: payload, to_path: payload }],
    }));
    await els.renamePreviewBtn.fire('click');
    assertInert(els.renamePlan.innerHTML, 'rename plan');
}

{
    const els = loadLibraryTools(async () => jsonResponse({
        plan: [{ kind: 'rename_root', from_path: '/a/Old', to_path: '/a/New' }],
    }));
    await els.renamePreviewBtn.fire('click');
    assert.ok(els.renamePlan.innerHTML.includes('<code>rename_root</code>: /a/Old → /a/New</label>'));
}

// The admin image queue puts database IDs into data attributes used by actions.
// Keep those values escaped at the HTML sink, even though the current model uses
// integer primary keys.
{
    const source = fs.readFileSync(IMAGE_QUEUE, 'utf8');
    const sandbox = {
        document: { getElementById() { return null; }, addEventListener() {} },
        window: null,
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: IMAGE_QUEUE });

    for (const payload of PAYLOADS) {
        const markup = sandbox.imageRowHtml({ id: payload, status: 'failed' });
        assertInert(markup, 'image queue action ID');
        const args = [...markup.matchAll(/data-od-arg="([^"]*)"/g)].map((match) => decodeEntities(match[1]));
        assert.equal(args.length, 2, 'retry and delete actions both carry their ID');
        assert.ok(args.every((value) => value === payload), 'action ID round-trips through an escaped attribute');
    }

    assert.ok(sandbox.imageRowHtml({ id: 42, status: 'failed' }).includes('data-od-arg="42"'));
}

console.log('admin_html_injection: all assertions passed');
