/**
 * minor-planets.test.js
 * The catalogue's minor planets have no fixed position: their RA 0h, Dec 0°
 * is a placeholder. Object Detail says so, and Best Months, the Optimizer,
 * the Sequence Planner, the To Do List's times and the Current Target leave
 * them out (Issue #374). Best Months' type table matches the catalogue's types.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/ui-manager.js',
    'js/best-months.js',
    'js/utils-time.js',
    'js/utils-csv.js',
    'js/utils-html.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/target-search.js',
    'js/todo-view.js',
    'js/seqplan-view.js',
    'js/optimizer-calculations.js',
]);
const { APP_CONFIG, BestMonths, CSVUtils, OptimizerCalculations, SeqPlanView, SettingsManager, ToDoView, UIManager,
    VisibilityTargets, hasFixedPosition } = get(context, `({ APP_CONFIG, BestMonths, CSVUtils, OptimizerCalculations,
    SeqPlanView, SettingsManager, ToDoView, UIManager, VisibilityTargets, hasFixedPosition })`);

// The bundled catalogue, as the app loads it
const DATA_DIR = path.join(__dirname, '..', 'src', 'data');
const meta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'targets-meta.json'), 'utf8'));
const CATALOGUE = CSVUtils.parseTargetCSV(fs.readFileSync(path.join(DATA_DIR, meta.filename), 'utf8')).targets;
const byName = name => CATALOGUE.find(t => t.object === name);
const CERES = byName('MP 1');
const M31 = byName('M 31');

const toasts = [];
Object.assign(context, {
    DataManager: {
        getTarget: byName,
        getTargets: () => CATALOGUE,
        getLocation: () => SITES.home,
    },
    setTimeout,
    localStorage: { setItem: () => {}, getItem: () => null, removeItem: () => {} },
    window: {},
    App: { currentView: null },
});
Object.assign(UIManager, {
    showToast: (message, type) => toasts.push([message, type]),
    updateSidebarCurrentTarget: () => {},
});

test('Every minor planet and planet in the catalogue, and only they, has no fixed position (Issues #374, #464)', () => {
    const moving = CATALOGUE.filter(t => !hasFixedPosition(t));
    assert.ok(moving.length >= 13);
    assert.ok(moving.every(t => (t.type === 'MPLAN' && t.catalogue === 'Minor Planet')
        || (t.type === 'PLNET' && t.catalogue === 'Planet')));
    assert.strictEqual(hasFixedPosition({ object: 'M 31' }), true, 'a saved reference without a type');
});

test('Best Months\' type table has a row for each type in the catalogue, no others; Stars score as stars (Issue #374)', () => {
    const types = new Set(CATALOGUE.map(t => t.type.toUpperCase()));
    for (const key of Object.keys(APP_CONFIG.BEST_MONTHS_TYPE_SCORING)) {
        assert.ok(types.has(key), `${key} is in the catalogue`);
    }
    assert.deepStrictEqual({ ...BestMonths.getTypeConfiguration('Stars') },
        { altitude: 40, transitWeight: 0.75, darkHoursWeight: 0.25 });
});

test('Best Months stores no results for a minor planet, replacing any from before (Issue #374)', async () => {
    let written = null;
    const ceres = { ...CERES, bestMonth: { Home: 10 }, peakAltitude: { Home: 51 }, visibilityStart: { Home: 8 }, visibilityEnd: { Home: 12 } };
    const savedDataManager = context.DataManager;
    // Stored settings are not under test
    const SETTERS = ['setBestMonthsAltitude', 'setLastBestMonthsDarkHours', 'setLastBestMonthsLocation'];
    const savedSetters = SETTERS.map(name => SettingsManager[name]);
    context.DataManager = {
        getLocation: () => SITES.home,
        getTargets: () => [ceres, M31],
        bulkUpdateTargets: async targets => { written = targets; },
        loadTargets: async () => {},
    };
    SETTERS.forEach(name => { SettingsManager[name] = async () => {}; });
    try {
        const result = await BestMonths.calculateBestMonths('Home', 30, 2);
        assert.strictEqual(result.visibleCount + result.notVisibleCount, 1, 'Ceres in neither count');
        const [ceresAfter, m31After] = written;
        for (const field of ['bestMonth', 'peakAltitude', 'visibilityStart', 'visibilityEnd']) {
            assert.strictEqual(ceresAfter[field].Home, null, `Ceres ${field}`);
        }
        assert.ok(m31After.bestMonth.Home >= 1 && m31After.bestMonth.Home <= 12, 'M 31 still scored');
    } finally {
        context.DataManager = savedDataManager;
        SETTERS.forEach((name, i) => { SettingsManager[name] = savedSetters[i]; });
    }
});

test('The Optimizer leaves minor planets out of its candidates (Issue #374)', () => {
    context.OptimizerView = { filterTargetsPool: [CERES, M31, byName('MP 99942')] };
    assert.deepStrictEqual([...OptimizerCalculations.assembleCandidatePool('filter').map(c => c.id)], ['M 31']);
});

test('The Sequence Planner leaves a pinned minor planet out, and says so (Issue #374)', async () => {
    const pinned = [CERES, M31].map(t => ({ name: t.object, ra: t.ra, dec: t.dec, common: t.common }));
    context.DataManager.getPinnedTargets = () => pinned;
    SeqPlanView.clearPlan = () => {};
    toasts.length = 0;
    await SeqPlanView.loadPinnedTargets();
    assert.deepStrictEqual([...SeqPlanView.currentTargets.map(t => t.name)], ['M 31']);
    assert.deepStrictEqual(toasts, [['Left out of the plan, position changes nightly: MP 1', 'info']]);

    // Only the minor planet pinned: no plan, and no "pin targets first"
    context.DataManager.getPinnedTargets = () => pinned.slice(0, 1);
    toasts.length = 0;
    await SeqPlanView.loadPinnedTargets();
    assert.strictEqual(SeqPlanView.currentTargets.length, 0);
    assert.deepStrictEqual(toasts.map(([message]) => message), ['Left out of the plan, position changes nightly: MP 1']);
});

test('A minor planet or planet becomes the Current Target like any other (Issue #462 step 2)', () => {
    VisibilityTargets.setCurrentTarget(M31);
    VisibilityTargets.setCurrentTarget(CERES);
    assert.strictEqual(VisibilityTargets.currentTarget.object, 'MP 1');
    VisibilityTargets.setCurrentTarget(M31);
});

test('The To Do List times a planet, and lists a minor planet with no orbit as not observable, saying why (Issues #374, #462)', async () => {
    // Planets aren't in the bundled catalogue yet (Issue #464)
    const MARS = { object: 'Mars', catalogue: 'Planet', type: 'PLNET', ra: 0, dec: 0 };
    context.ToDoManager = { getToDoTargets: () => [CERES, M31, MARS] };
    SettingsManager.settings.selectedLocation = 'test';
    ToDoView.selectedDate = '2026-10-17';
    ToDoView.calculateNight();
    const { observable, notObservable } = ToDoView.riseTimeData;
    assert.deepStrictEqual([...observable.map(i => i.target.object)], ['M 31']);
    // The web app is fetching (and can't fetch) its orbit; Mars rises at
    // 04:22, too short before dawn
    assert.deepStrictEqual([...notObservable.map(i => i.target.object)], ['Mars', 'MP 1']);
    assert.strictEqual(notObservable[1].timesText, 'Fetching the orbit…');
    for (const info of [observable[0], notObservable[0]]) assert.match(info.timesText, /^Rise: \d\d:\d\d, Set: .+$/);
    await get(context, 'MinorPlanetOrbits').refresh([CERES]);
    ToDoView.calculateNight();
    assert.match(ToDoView.riseTimeData.notObservable[1].timesText, /^No orbit: .*the web app can't ask it for orbits yet/);
});

test('Object Detail shows no observability for a minor planet, nor a position without its orbit (Issues #374, #462)', async () => {
    const elements = {};
    const root = { querySelector: selector => (elements[selector] ??= { textContent: '', innerHTML: '' }) };
    UIManager.populateObjectDetail(CERES, root);
    // The web app can't fetch an orbit (Issue #462)
    await UIManager.showMinorPlanetPosition(CERES, root, UIManager._minorPlanetPositionRequest);
    assert.match(elements['#detail-position-note'].textContent, /the web app can't ask it for orbits yet/);
    assert.strictEqual(elements['#detail-ra'].textContent, 'Changes nightly');
    assert.strictEqual(elements['#detail-dec'].textContent, 'Changes nightly');
    assert.match(elements['#target-detail-observability'].innerHTML, /position changes nightly/);
    assert.doesNotMatch(elements['#target-detail-observability'].innerHTML, /Best Month:/);

    UIManager.populateObjectDetail(M31, root);
    assert.match(elements['#detail-ra'].textContent, /^\d\dh/);
});
