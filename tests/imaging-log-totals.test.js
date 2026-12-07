/**
 * imaging-log-totals.test.js
 * Imaging Log totals over an in-memory database (Issue #435): integration
 * by filter from Used subs, the Activity calendar's nights, what deleting a
 * project or editing a session or status changes, and the Project Status
 * report's counts.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { catalogueForPrefix } = require('./lib/catalogues');

const context = loadApp(['js/config.js', 'js/imaging-log-manager.js', 'js/imaging-log-view.js']);
const { APP_CONFIG, ImagingLogManager, ImagingLogView } = get(context, '({ APP_CONFIG, ImagingLogManager, ImagingLogView })');

// An in-memory database, each store a Map of records by id
let stores;
let nextId;
context.DBManager = {
    put: async (store, record) => {
        const id = record.id ?? nextId++;
        stores[store] ??= new Map();
        stores[store].set(id, structuredClone({ ...record, id }));
        return id;
    },
    get: async (store, id) => structuredClone(stores[store]?.get(id)),
    getAll: async store => [...(stores[store]?.values() ?? [])].map(r => structuredClone(r)),
    delete: async (store, id) => { stores[store]?.delete(id); },
};
context.DataManager = { getTarget: () => null, getTargets: () => [], catalogueForPrefix };

const PROJECTS = APP_CONFIG.STORES.IMAGING_PROJECTS;

/** A fresh database with two projects and their sessions */
async function seed() {
    stores = {};
    nextId = 1;
    const m31 = await ImagingLogManager.createProject({ name: 'Andromeda', targetDesignations: ['M 31'], status: 'Completed' });
    const m42 = await ImagingLogManager.createProject({ name: 'Orion', targetDesignations: ['M 42', 'M 43'], status: 'Completed' });
    const session = (project, date, filter, subLength, numExposures, usedExposures) =>
        ImagingLogManager.createSession({ projectId: project.id, date, filter, subLength, numExposures, usedExposures });
    const sessions = [
        await session(m31, '2025-12-31', 'L', 120, 40, 30),
        await session(m31, '2026-01-01', 'Ha', 300, 20, 18),
        await session(m42, '2026-01-01', 'L', 60, 50, 0),
    ];
    return { m31, m42, sessions };
}

const plain = value => JSON.parse(JSON.stringify(value));

test('Integration by filter counts Used subs: blank, null and 0 count none, a string or a fractional sub counts (Issue #435)', () => {
    const totals = ImagingLogManager.integrationTimeByFilter([
        { filter: 'L', subLength: 120, usedExposures: '' },
        { filter: 'L', subLength: 120, usedExposures: null },
        { filter: 'L', subLength: 120 },
        { filter: 'R', subLength: 60, usedExposures: 0 },
        { filter: 'G', subLength: 60, usedExposures: '12' },
        // A fractional sub length (Issue #309)
        { filter: 'B', subLength: 0.5, usedExposures: 10 },
        { filter: 'B', subLength: 2.5, usedExposures: 4 },
    ]);
    assert.deepStrictEqual(plain(totals), { L: 0, R: 0, G: 720, B: 15 });
});

test('Activity counts Used subs, or subs taken before processing, adds a night\'s sessions and keeps to its year (Issue #435)', async () => {
    await seed();
    const y2026 = await ImagingLogManager.getActivityByYear('2026');
    assert.deepStrictEqual([...y2026.keys()], ['2026-01-01']);
    const night = y2026.get('2026-01-01');
    // 18 Used Ha subs of 300 s, plus 50 taken L subs of 60 s not yet processed (Issue #282)
    assert.strictEqual(night.totalSeconds, 18 * 300 + 50 * 60);
    assert.strictEqual(night.hasUnprocessedSession, true);
    assert.deepStrictEqual(plain(night.projects.map(p => [p.name, p.subs, p.taken, p.processed])),
        [['Andromeda', 18, 20, true], ['Orion', 0, 50, false]]);

    const y2025 = await ImagingLogManager.getActivityByYear('2025');
    assert.deepStrictEqual([...y2025.keys()], ['2025-12-31']);
    assert.strictEqual(y2025.get('2025-12-31').totalSeconds, 30 * 120);
    assert.strictEqual(y2025.get('2025-12-31').hasUnprocessedSession, false);
    assert.deepStrictEqual([...await ImagingLogManager.getActivityYears()], ['2026', '2025']);
});

test('Deleting a project removes its sessions, its nights and its targets from progress and coverage (Issue #435)', async () => {
    const { m42 } = await seed();
    const program = { name: 'Messier', catalogPrefix: 'M', maxNumber: 110 };
    const completed = async () => (await ImagingLogManager.getAllProjects()).filter(p => p.status === 'Completed');
    assert.strictEqual(ImagingLogManager.programProgress(program, await completed()).imaged, 3);

    await ImagingLogManager.deleteProject(m42.id);
    assert.deepStrictEqual([...(await ImagingLogManager.getAllSessions()).map(s => s.projectId)], [1, 1]);
    assert.strictEqual(ImagingLogManager.programProgress(program, await completed()).imaged, 1);
    assert.deepStrictEqual(Object.fromEntries(ImagingLogManager.catalogCoverage(await completed())), { Messier: 1 });
    const night = (await ImagingLogManager.getActivityByYear('2026')).get('2026-01-01');
    assert.deepStrictEqual([...night.projects.map(p => p.name)], ['Andromeda']);
    assert.strictEqual(night.hasUnprocessedSession, false);
});

test('Editing a session\'s filter moves its time to the new filter (Issue #435)', async () => {
    const { m31, sessions } = await seed();
    const before = ImagingLogManager.integrationTimeByFilter(await ImagingLogManager.getSessionsForProject(m31.id));
    assert.deepStrictEqual(plain(before), { L: 3600, Ha: 5400 });
    await ImagingLogManager.updateSession(sessions[0].id, { filter: 'Ha' });
    const after = ImagingLogManager.integrationTimeByFilter(await ImagingLogManager.getSessionsForProject(m31.id));
    assert.deepStrictEqual(plain(after), { Ha: 9000 });
});

test('Setting a project back from Completed lowers program progress (Issue #435)', async () => {
    const { m42 } = await seed();
    const program = { name: 'Orion', targetDesignations: ['M 42', 'M 43', 'M 78'] };
    const progress = async () => ImagingLogManager.programProgress(program,
        (await ImagingLogManager.getAllProjects()).filter(p => p.status === 'Completed'));
    assert.strictEqual((await progress()).imaged, 2);
    await ImagingLogManager.updateProject(m42.id, { ...m42, status: 'Processing' });
    assert.strictEqual((await progress()).imaged, 0);
    assert.strictEqual((await progress()).total, 3);
});

test('The Project Status report counts projects, targets and sessions per status (Issue #435)', async () => {
    const { m42 } = await seed();
    await ImagingLogManager.updateProject(m42.id, { ...m42, status: 'Processing' });
    await ImagingLogManager.createProject({ name: 'Empty', targetDesignations: [], status: 'Planning' });
    const container = { innerHTML: '' };
    context.document = { getElementById: id => (id === 'report-project-status' ? container : null) };
    ImagingLogView.renderProjectStatusReport(await ImagingLogManager.getAllProjects(), await ImagingLogManager.getAllSessions());
    const rows = [...container.innerHTML.matchAll(/<tr>\s*<td><span[^>]*>([^<]+)<\/span><\/td>\s*<td>(\d+)<\/td>\s*<td>(\d+)<\/td>\s*<td>(\d+)<\/td>/g)]
        .map(m => [m[1], Number(m[2]), Number(m[3]), Number(m[4])]);
    // Status, projects, targets, sessions; statuses without projects are left out
    assert.deepStrictEqual(rows, [['Planning', 1, 0, 0], ['Processing', 1, 2, 1], ['Completed', 1, 1, 2]]);
});
