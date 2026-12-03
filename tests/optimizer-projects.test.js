/**
 * optimizer-projects.test.js
 * Target Optimizer cards show a target's existing Imaging Log projects
 * (Issue #456): matched as Manual List programs match (Issue #394), every
 * status counted, one line per project with its dates and imaging time,
 * on Individual Targets cards and on each Best Combinations target line.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/utils-html.js',
    'js/utils-time.js',
    'js/settings-manager.js',
    'js/data-manager.js',
    'js/astro-core.js',
    'js/astro-sun.js',
    'js/utils-csv.js',
    'js/imaging-log-manager.js',
    'js/imaging-log-view.js',
    'js/optimizer-view.js',
]);
const { DataManager, ImagingLogManager, ImagingLogView, OptimizerView, CSVUtils, TimeUtils } =
    get(context, '({ DataManager, ImagingLogManager, ImagingLogView, OptimizerView, CSVUtils, TimeUtils })');

// The real catalogue, as the app loads it
const DATA_DIR = path.join(__dirname, '..', 'src', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'targets-meta.json'), 'utf8'));
DataManager.targetDatabase = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(DATA_DIR, meta.filename), 'utf8')).targets;

const projects = [
    { id: 1, name: 'Orion as NGC 1976', status: 'Completed', targetDesignations: ['NGC 1976'] },
    { id: 2, name: 'Orion again', status: 'Acquiring Data', targetDesignations: ['M 42'] },
    { id: 3, name: 'Andromeda plan', status: 'Planning', targetDesignations: ['M 31'] },
];
const sessions = [
    { projectId: 1, date: '2026-11-28', subLength: 300, numExposures: 40, usedExposures: 30 },
    { projectId: 1, date: '2026-10-03', subLength: 300, numExposures: 50, usedExposures: 0 },
    { projectId: 1, date: '2026-10-20', subLength: 120, numExposures: 10, usedExposures: '' },
    { projectId: 2, date: '2026-12-01', subLength: 60, numExposures: 30, usedExposures: 20 },
];

test('A target shows every project that names it or one of its other designations, any status (Issue #456)', () => {
    const lookup = ImagingLogManager.existingProjectsLookup(projects, sessions);
    // NGC 1976 is M 42's Other designation: both projects show on M 42 and on NGC 1976
    const ids = designation => [...lookup(designation).map(p => p.id)];
    assert.deepStrictEqual(ids('M 42'), [1, 2], 'earliest first');
    assert.deepStrictEqual(ids('NGC 1976'), [1, 2]);
    assert.deepStrictEqual(ids('M 31'), [3]);
    assert.deepStrictEqual(ids('M 33'), []);
});

test("A project's line gives its first and last session dates and the imaging time, Original where Used is 0 or blank (Issue #456)", () => {
    const [completed, acquiring] = ImagingLogManager.existingProjectsLookup(projects, sessions)('M 42');
    assert.strictEqual(completed.completed, true);
    assert.strictEqual(completed.firstDate, '2026-10-03');
    assert.strictEqual(completed.lastDate, '2026-11-28');
    // 300 × 30 used + 300 × 50 original (Used 0) + 120 × 10 original (Used blank)
    assert.strictEqual(completed.seconds, 300 * 30 + 300 * 50 + 120 * 10);
    assert.strictEqual(acquiring.completed, false);
    assert.strictEqual(acquiring.seconds, 60 * 20, 'Used when it is set');
    // The project cards keep counting Used exposures only
    const cardSeconds = Object.values(ImagingLogManager.integrationTimeByFilter(sessions.filter(s => s.projectId === 1)))
        .reduce((a, b) => a + b, 0);
    assert.strictEqual(cardSeconds, 300 * 30);
});

test('Manual List progress still counts targets imaged under another designation (Issue #394)', () => {
    const isImaged = ImagingLogManager.imagedTest([{ id: 1, status: 'Completed', targetDesignations: ['IC 703'] }]);
    assert.strictEqual(isImaged('NGC 3704'), true);
    assert.strictEqual(isImaged('IC 704'), false);
});

// A page whose results container keeps the HTML written into it
const container = { innerHTML: '', querySelectorAll: () => [] };
context.document = { getElementById: id => (id === 'optimizer-results' ? container : null) };

const candidate = (id, start) => ({
    id, name: id, type: 'GX', common: '', sizeMin: 0, sizeMax: 0,
    windowStartJD: start, windowEndJD: start + 0.1, peakJD: start + 0.05, windowHours: 2.4,
    peakAltitude: 60, moonSeparation: 90, otherStretches: [],
    scores: { window: 80, altitude: 70, centering: 60, moon: 90, composite: 75 },
});

function setUpRun() {
    OptimizerView._existingProjects = ImagingLogManager.existingProjectsLookup(projects, sessions);
    Object.assign(OptimizerView, {
        totalEvaluated: 2, scoredCount: 2, displayMode: 'individual', eliminationCounts: {},
        currentSession: {
            darkness: 'astronomical', sessionStartJD: 2461000.5, sessionEndJD: 2461000.9,
            location: { latitude: 51.5, longitude: -0.1, timezone: 0, timeZone: 'Europe/London' },
        },
    });
}

/** The part of the HTML from a card's or line's start to the next one */
const section = (html, marker, next) => html.slice(html.indexOf(marker), next ? html.indexOf(next, html.indexOf(marker) + 1) : undefined);

test('An Individual Targets card shows each project on the right; a card without one is unchanged (Issue #456)', () => {
    setUpRun();
    OptimizerView.renderResults([candidate('M 42', 2461000.55), candidate('M 33', 2461000.6)]);
    const m42 = section(container.innerHTML, 'id="optimizer-card-0"', 'id="optimizer-card-1"');
    const m33 = section(container.innerHTML, 'id="optimizer-card-1"');
    assert.match(m42, /<div class="optimizer-projects">/);
    const lines = m42.match(/<div class="optimizer-project-line">.*?<\/div>/g);
    assert.strictEqual(lines.length, 2, 'one line per project');
    assert.match(lines[0], /data-project-id="1" title="Orion as NGC 1976">Existing Project<\/span> \(Completed\)/);
    const shown = TimeUtils.formatDisplayDate;
    assert.ok(lines[0].includes(`<span>${shown('2026-10-03')} – ${shown('2026-11-28')}</span>`), 'first to last session, in the Date Format');
    assert.match(lines[0], /Imaging: 7\.0h/);
    assert.doesNotMatch(lines[1], /Completed/);
    assert.ok(lines[1].includes(`<span>${shown('2026-12-01')}</span>`), 'one date for one session');
    assert.match(lines[1], /Imaging: 20m/);
    assert.doesNotMatch(m33, /optimizer-projects/);
});

test('A project with no sessions shows "No imaging yet", and a project name is escaped (Issue #456)', () => {
    const named = [{ id: 7, name: '<b>"x"</b>', status: 'Planning', targetDesignations: ['M 33'] }];
    OptimizerView._existingProjects = ImagingLogManager.existingProjectsLookup(named, []);
    const html = OptimizerView._existingProjectsHtml('M 33');
    assert.match(html, /title="&lt;b&gt;&quot;x&quot;&lt;\/b&gt;">Existing Project<\/span><span class="opt-sep">·<\/span><span>No imaging yet<\/span>/);
});

test('Each Best Combinations target line shows its own projects on the right (Issue #456)', () => {
    setUpRun();
    const m42 = candidate('M 42', 2461000.55);
    const m33 = candidate('M 33', 2461000.6);
    OptimizerView.renderCombinations({ singles: [], pairs: [{ targets: [m42, m33], comboScore: 80 }], triplets: [] });
    const lines = container.innerHTML.split('<div class="optimizer-combo-target">').slice(1);
    assert.strictEqual(lines.length, 2);
    assert.strictEqual((lines[0].match(/optimizer-project-line/g) ?? []).length, 2, 'M 42: both projects');
    assert.doesNotMatch(lines[1], /optimizer-projects/, 'M 33: none');
});

test('Existing Project opens the project in the Imaging Log (Issue #456)', () => {
    context.window = { location: { hash: '#optimizer' } };
    ImagingLogView.openProject(1);
    assert.strictEqual(context.window.location.hash, '#imaging-log');
    assert.strictEqual(ImagingLogView._projectToOpen, 1, 'init opens it once the view is up');
});
