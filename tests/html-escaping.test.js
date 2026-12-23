/**
 * html-escaping.test.js
 * HTML the app builds from stored or restored text, given records whose
 * every string is markup (Issue #454 item 2): a project card, the restore
 * file details, the newer-backup message and Catalog Coverage never put the
 * markup into the page.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/utils-html.js',
    'js/utils-time.js',
    'js/settings-manager.js',
    'js/imaging-log-manager.js',
    'js/imaging-log-view.js',
    'js/backup-manager-web.js',
]);
const { ImagingLogView, BackupManagerWeb } = get(context, '({ ImagingLogView, BackupManagerWeb })');

const CANARY = '<b class="canary">"\'&';
const ESCAPED = '&lt;b class=&quot;canary&quot;&gt;&quot;&#39;&amp;';

// A page whose elements keep the HTML written into them
let elements;
context.document = { getElementById: id => (elements[id] ??= { id, innerHTML: '' }) };
context.UIManager = { openModal: () => {} };
context.setTimeout = fn => fn();

/** The HTML holds no markup from the canary, and shows it escaped */
function assertEscaped(html, where) {
    assert.ok(!html.includes('<b class="canary">'), `${where} holds the canary's markup`);
    assert.ok(!html.includes('class="canary"'), `${where} holds the canary as an attribute`);
    assert.ok(html.includes(ESCAPED), `${where} shows the canary as text`);
}

test('A project card escapes every stored string of the project and its sessions (Issue #454)', () => {
    elements = {};
    // Every name one object, so the card's twins note names them too (Issue #498)
    context.DataManager = { getTarget: designation => ({ object: designation }), twinKey: () => 'one object' };
    const project = {
        id: CANARY, name: CANARY, status: CANARY, publishedLink: `https://example.com/${CANARY}`,
        targetDesignations: [CANARY, `${CANARY} 2`], modified: '2026-11-20T12:00:00Z',
    };
    const session = { id: CANARY, date: '2026-11-19', filter: CANARY, location: CANARY, subLength: 300, usedExposures: 12 };
    const html = ImagingLogView.renderProjectCard(project, [session]);
    assertEscaped(html, 'the project card');
    assert.ok(html.includes(`${ESCAPED} and ${ESCAPED} 2 are the same object`), 'the twins note, escaped');
});

test('A project card links a published image only by its web address (Issue #521)', () => {
    const card = publishedLink => ImagingLogView.renderProjectCard(
        { id: 'p', name: 'M 31', status: 'Completed', targetDesignations: [], modified: '2026-11-20T12:00:00Z', publishedLink }, []);
    assert.match(card('https://example.com/m31.jpg'), /<a href="https:\/\/example\.com\/m31\.jpg"/);
    for (const link of ['javascript:alert(1)', 'data:text/html,x', ' https://example.com', '', null, undefined]) {
        assert.doesNotMatch(card(link), /<a /, `${link}`);
        assert.match(card(link), /project-published-link-inactive/);
    }
});

test('Catalog Coverage escapes a catalogue name from the data (Issue #454)', () => {
    elements = {};
    context.DataManager = { getTarget: () => ({ object: CANARY, catalogue: CANARY, other: '' }) };
    ImagingLogView.renderCatalogCoverageReport([{ id: 'p', status: 'Completed', targetDesignations: [CANARY] }]);
    assertEscaped(elements['report-catalog-coverage'].innerHTML, 'Catalog Coverage');
});

test('The restore file details and the newer-backup message escape the file name and version fields (Issue #454)', () => {
    elements = {};
    const backupData = { exportDate: '2026-11-01T12:00:00Z', version: CANARY, dbVersion: CANARY, platform: CANARY, targetVersion: CANARY };
    const manager = Object.assign(Object.create(BackupManagerWeb), { restoreFile: { name: CANARY, size: 1024 } });
    for (const comparison of [null, { verdict: 'older', backupChange: 1, currentChange: 2 }, { verdict: 'newer', backupChange: 2, currentChange: 1 }]) {
        manager.populateRestoreFileInfo(backupData, comparison);
        assertEscaped(elements['restore-file-info'].innerHTML, `the restore details (${comparison?.verdict ?? 'no comparison'})`);
    }

    BackupManagerWeb.showNewerBackupModal({ version: CANARY, backupFormat: CANARY });
    assertEscaped(elements['newer-backup-message'].innerHTML, 'the newer-backup message');
});
