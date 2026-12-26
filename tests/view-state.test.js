/**
 * view-state.test.js
 * Stale or inconsistent view state: the Daily Visibility forecast request
 * (Issue #308), the Optimizer's reuse of its last run and its pins
 * (Issue #332), the Sequence Planner after a failed plan and in its PDF
 * (Issue #330), the saved current target (Issue #333), and attribute
 * escaping (Issue #337). What needs a real page is in tests/ui/checks.mjs.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/utils-html.js',
    'js/settings-manager.js',
    'js/data-manager.js',
    'js/utils-time.js',
    'js/astro-core.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/target-search.js',
    'js/daily-visibility-view.js',
    'js/seqplan-view.js',
    'js/optimizer-view.js',
], [], { now: '2026-10-17T16:00:00Z' });
const { HtmlUtils, DataManager, SettingsManager, VisibilityTargets, DailyVisibilityView, SeqPlanView, OptimizerView } =
    get(context, '({ HtmlUtils, DataManager, SettingsManager, VisibilityTargets, DailyVisibilityView, SeqPlanView, OptimizerView })');

// A page with none of the view's elements, and a localStorage
context.document = { getElementById: () => null };
const storage = new Map();
context.localStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
};
context.UIManager = { showToast: () => {}, updateSidebarCurrentTarget: () => {} };

test('escapeHtml escapes every character that can end or change text or an attribute (Issues #337, #362)', () => {
    assert.strictEqual(HtmlUtils.escapeHtml(`Bob's "Back" <Yard> & Co`), 'Bob&#39;s &quot;Back&quot; &lt;Yard&gt; &amp; Co');
    assert.strictEqual(HtmlUtils.escapeHtml(null), '');
    assert.strictEqual(HtmlUtils.escapeHtml(0), '0');
});

test('Quick date steps share one forecast request per location (Issue #308)', async () => {
    const urls = [];
    let respond;
    context.fetch = url => {
        urls.push(url);
        return new Promise(resolve => { respond = resolve; });
    };
    DailyVisibilityView._openMeteoCache = null;
    const days = ['2026-10-17', '2026-10-18', '2026-10-19'].map(d => DailyVisibilityView.fetchCloudData(39.3, -78.2, d));
    assert.strictEqual(urls.length, 1, 'one request while it is in flight');
    respond({ ok: true, json: async () => ({ hourly: { time: [] } }) });
    await Promise.all(days);
    await DailyVisibilityView.fetchCloudData(39.3, -78.2, '2026-10-20');
    assert.strictEqual(urls.length, 1, 'the next step reads the cache');

    // Another location makes its own request
    const other = DailyVisibilityView.fetchCloudData(-30.17, -70.81, '2026-10-17');
    assert.strictEqual(urls.length, 2);
    respond({ ok: false });
    assert.strictEqual(await other, null);
});

// Issue #500
test('The Jet Stream row asks for the upper winds in the same request and names each hour\'s level', async () => {
    const hours = Array.from({ length: 24 * 3 }, (_, i) => `2026-10-${17 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`);
    const flat = value => hours.map(() => value);
    // mph: about 11, 22, 36 and 56 m/s, by the hour, at 250 hPa; the other levels calmer
    const at250 = hours.map((_, i) => [25, 50, 80, 125][Math.floor(i / 6) % 4]);
    const hourly = { time: hours, cloudcover: flat(0), cloudcover_low: flat(0), cloudcover_mid: flat(0), cloudcover_high: flat(0),
        windspeed_10m: flat(5), temperature_2m: flat(10), dewpoint_2m: flat(2),
        wind_speed_300hPa: flat(10), wind_speed_250hPa: at250, wind_speed_200hPa: flat(20) };
    const urls = [];
    context.fetch = async url => { urls.push(url); return { ok: true, json: async () => ({ hourly }) }; };
    DailyVisibilityView._openMeteoCache = null;
    const data = await DailyVisibilityView.fetchCloudData(39.3, -78.2, '2026-10-17');
    assert.match(urls[0], /windspeed_10m,temperature_2m,dewpoint_2m,wind_speed_300hPa,wind_speed_250hPa,wind_speed_200hPa&/);
    assert.strictEqual(data.jet.length, 25);
    assert.deepStrictEqual([...data.jet.slice(0, 4)], [80, 80, 80, 80], 'the strongest level each hour, from noon');

    const segments = DailyVisibilityView.jetSegments(data.jet);
    assert.deepStrictEqual([...segments.map(s => s.level.label)], ['Strong', 'Jet overhead', 'Calm', 'Moderate']);
    assert.strictEqual(segments[0].start, 0);
    assert.strictEqual(segments.at(-1).end, 1);
    assert.strictEqual(segments[1].start, segments[0].end, 'runs meet');
    const gradient = DailyVisibilityView.jetGradient(segments, 24);
    const stops = [...gradient.matchAll(/var\(--jet-(\w+)\) ([\d.]+)%/g)].map(m => [m[1], parseFloat(m[2])]);
    assert.deepStrictEqual(stops.map(s => s[0]), ['strong', 'strong', 'jet', 'jet', 'calm', 'calm', 'moderate', 'moderate']);
    assert.strictEqual(stops[0][1], 0);
    assert.strictEqual(stops.at(-1)[1], 100);
    const boundary = segments[0].end * 100;
    assert.ok(stops[1][1] < boundary && stops[2][1] > boundary, 'the first two shades blend across their boundary');
    assert.ok(Math.abs((boundary - stops[1][1]) - (stops[2][1] - boundary)) < 0.001, 'centered on it');
    assert.strictEqual(DailyVisibilityView.jetLevel(33.5).id, 'calm', 'just under 15 m/s');
    assert.strictEqual(DailyVisibilityView.jetLevel(33.6).id, 'moderate', 'just over 15 m/s');

    // Without the upper winds the other strips still show
    for (const hPa of [300, 250, 200]) delete hourly[`wind_speed_${hPa}hPa`];
    DailyVisibilityView._openMeteoCache = null;
    const without = await DailyVisibilityView.fetchCloudData(39.3, -78.2, '2026-10-17');
    assert.strictEqual(without.jet, null);
    assert.strictEqual(without.cloud.length, 25);
});

test('The Optimizer reuses its last run only for the same location, Min Altitude, Filter, location record and candidates (Issues #332, #382, #527)', () => {
    const home = { latitude: 39.3, longitude: -78.2, timezone: -5, timeZone: 'America/New_York', horizon: [] };
    const locations = { Home: home, 'Dark Site': { ...home, latitude: 38 } };
    let pool = [{ id: 'M 31', ra: 0.71, dec: 41.27 }, { id: 'M 33', ra: 1.56, dec: 30.66 }];
    const savedLocations = DataManager.getLocations;
    DataManager.getLocations = () => locations;
    context.OptimizerCalculations = { assembleCandidatePool: () => pool, countNoFixedPosition: () => 0 };
    try {
        SettingsManager.settings.selectedLocation = 'Home';
        SettingsManager.settings.globalMinAltitude = 30;
        OptimizerView.resultsInputs = {
            date: '2026-10-17', sourceLabel: 'To Do List', locationName: 'Home', minAltitude: 30, moonFilter: 'broadband',
            locationKey: JSON.stringify(home), poolKey: JSON.stringify(pool)
        };
        assert.strictEqual(OptimizerView.resultsCurrent(), true);
        SettingsManager.settings.selectedLocation = 'Dark Site';
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'another location');
        SettingsManager.settings.selectedLocation = 'Home';
        SettingsManager.settings.globalMinAltitude = 40;
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'another Min Altitude');
        SettingsManager.settings.globalMinAltitude = 30;
        SettingsManager.settings.moonFilter = 'narrowband';
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'another Filter, chosen in Yearly Observability (Issue #527)');
        SettingsManager.settings.moonFilter = 'broadband';

        locations.Home = { ...home, horizon: [{ az: 180, alt: 45 }] };
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'a horizon edit under the same name');
        locations.Home = home;
        assert.strictEqual(OptimizerView.resultsCurrent(), true);

        pool = pool.slice(1);
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'a target removed from the To Do List');
        pool = [{ id: 'M 31', ra: 0.71, dec: 41.27 }, { id: 'M 33', ra: 1.57, dec: 30.66 }];
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'new coordinates from a target database');

        OptimizerView.resultsInputs = null;
        assert.strictEqual(OptimizerView.resultsCurrent(), false, 'no run yet');
    } finally {
        DataManager.getLocations = savedLocations;
    }
});

test('An Optimizer run for tonight follows tonight to a new location or a new day; a picked date stays (Issue #367)', () => {
    const TimeUtils = get(context, 'TimeUtils');
    const savedTonight = TimeUtils.getTonightString;
    const listeners = new Map();
    const savedDocument = context.document;
    const dateInput = { value: '' };
    context.document = {
        getElementById: id => id === 'optimizer-date' ? dateInput : null,
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); }
    };
    context.DateInput = { value: el => el.value, set: (el, v) => { el.value = v; } };
    const savedExecute = OptimizerView.execute;
    const ranFor = [];
    OptimizerView.execute = () => ranFor.push(dateInput.value);
    let tonight = '2026-11-28';
    TimeUtils.getTonightString = () => tonight;
    try {
        OptimizerView.resultsInputs = { date: '2026-11-28', dateIsTonight: true };
        assert.strictEqual(OptimizerView._dateToShow(OptimizerView.resultsInputs), '2026-11-28');
        tonight = '2026-11-27';
        assert.strictEqual(OptimizerView._dateToShow(OptimizerView.resultsInputs), '2026-11-27', 'another location or day');

        OptimizerView.resultsInputs = { date: '2026-12-05', dateIsTonight: false };
        assert.strictEqual(OptimizerView._dateToShow(OptimizerView.resultsInputs), '2026-12-05', 'a picked date');

        // Open: a location change moves a run for tonight on, before ranking
        OptimizerView.attachDocumentListeners();
        OptimizerView.resultsInputs = { date: '2026-11-28', dateIsTonight: true };
        dateInput.value = '2026-11-28';
        listeners.get('selected-location-changed')();
        assert.deepStrictEqual(ranFor, ['2026-11-27']);
        OptimizerView.resultsInputs = { date: '2026-12-05', dateIsTonight: false };
        dateInput.value = '2026-12-05';
        listeners.get('selected-location-changed')();
        assert.deepStrictEqual(ranFor, ['2026-11-27', '2026-12-05'], 'a picked date stays');
        OptimizerView.destroy();
    } finally {
        TimeUtils.getTonightString = savedTonight;
        OptimizerView.execute = savedExecute;
        OptimizerView.resultsInputs = null;
        context.document = savedDocument;
        delete context.DateInput;
    }
});

test('The open Optimizer ranks again on a location, Min Altitude, location, target or To Do change, and stops when left (Issue #382)', () => {
    const listeners = new Map();
    let sourceLabel = 'To Do List';
    const savedDocument = context.document;
    context.document = {
        getElementById: id => id === 'optimizer-source-label' ? { textContent: sourceLabel } : null,
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); }
    };
    const savedExecute = OptimizerView.execute;
    let runs = 0;
    OptimizerView.execute = () => { runs++; };
    try {
        OptimizerView.attachDocumentListeners();
        OptimizerView.attachDocumentListeners();
        for (const type of ['selected-location-changed', 'min-altitude-changed', 'locations-updated', 'targets-updated', 'todo-list-updated']) {
            listeners.get(type)();
        }
        assert.strictEqual(runs, 5);
        sourceLabel = 'Filter Targets (12 targets)';
        listeners.get('todo-list-updated')();
        assert.strictEqual(runs, 5, 'a To Do change with Filter Targets as the source');
        OptimizerView.destroy();
        assert.strictEqual(listeners.size, 0);
    } finally {
        OptimizerView.execute = savedExecute;
        context.document = savedDocument;
    }
});

test('A card\'s Daily Visibility opens the night it was ranked for (Issue #382)', () => {
    const calls = [];
    context.DailyVisibilityCalculations = { assembleSkyglowData: (...args) => { calls.push(args); return null; } };
    context.VisibilityTargets = { setCurrentTarget() {} };
    const savedTargets = DataManager.targetDatabase;
    DataManager.targetDatabase = [{ object: 'M 31' }];
    OptimizerView.currentResults = [{ id: 'M 31' }];
    OptimizerView.currentSession = { date: '2026-10-17', locationName: 'Home', minAltitude: 30 };
    SettingsManager.settings.selectedLocation = 'Dark Site';
    SettingsManager.settings.globalMinAltitude = 45;
    try {
        OptimizerView.viewDailyVisibility(0);
        assert.deepStrictEqual(calls[0].slice(1), ['2026-10-17', 'Home', 30, true]);
    } finally {
        DataManager.targetDatabase = savedTargets;
        SettingsManager.settings.selectedLocation = 'Home';
        SettingsManager.settings.globalMinAltitude = 30;
    }
});

test('A pin keeps the name and position, as the detail modal pins (Issue #332)', () => {
    const m31 = { object: 'M 31', ra: 0.71, dec: 41.27, common: 'Andromeda Galaxy', bestMonth: { Home: 10 } };
    assert.deepStrictEqual({ ...DataManager.pinnedRecord(m31) }, { name: 'M 31', ra: 0.71, dec: 41.27, common: 'Andromeda Galaxy' });
    assert.strictEqual(DataManager.pinnedRecord({ object: 'X', ra: 1, dec: 2 }).common, '');
});

test('A failed plan leaves the Sequence Planner responsive and clears the old plan (Issue #330)', async () => {
    context.SeqPlanTimeline = { ctx: null };
    context.SeqPlanAsteroids = { planChanged() {} };
    SeqPlanView.saveSettings = async () => {};
    SeqPlanView.buildSessionConfig = () => ({ date: '2026-06-21', locationName: 'Tromsø' });

    SeqPlanView.calculatedResults = [{ targetId: 'old' }];
    SeqPlanView.validateInputs = () => false;
    await SeqPlanView.generatePlan();
    assert.strictEqual(SeqPlanView.isInitializing, false, 'invalid inputs');
    assert.strictEqual(SeqPlanView.calculatedResults.length, 0, 'old plan cleared');

    SeqPlanView.validateInputs = () => true;
    for (const [why, plan] of [['the sun doesn\'t set', null], ['no target high enough', { results: [], skipped: [], events: [] }]]) {
        SeqPlanView.calculatedResults = [{ targetId: 'old' }];
        context.SeqPlanCalculations = { buildPlan: () => plan };
        await SeqPlanView.generatePlan();
        assert.strictEqual(SeqPlanView.isInitializing, false, why);
        assert.strictEqual(SeqPlanView.calculatedResults.length, 0, `${why}: old plan cleared`);
    }
});

test('The Sequence Planner shows its last plan again only while the pinned targets and location still fit it', () => {
    const home = { latitude: 38.99, longitude: -77.97, timeZone: 'America/New_York' };
    const savedPinned = DataManager.pinnedTargets;
    const savedLocations = DataManager.locations;
    const saved = ['currentSession', 'calculatedResults', '_planPinnedKey'].map(k => [k, SeqPlanView[k]]);
    try {
        DataManager.pinnedTargets = [{ name: 'M 31', ra: 0.71, dec: 41.27 }, { name: 'M 42', ra: 5.59, dec: -5.39 }];
        DataManager.locations = { Home: home };
        SeqPlanView.currentSession = { locationName: 'Home', location: { ...home } };
        SeqPlanView.calculatedResults = [{ targetId: 'M 42' }, { targetId: 'M 31' }];
        SeqPlanView._planPinnedKey = SeqPlanView._pinnedKey();
        assert.strictEqual(SeqPlanView._planIsCurrent(), true, 'nothing changed');

        DataManager.pinnedTargets = [DataManager.pinnedTargets[1], DataManager.pinnedTargets[0]];
        assert.strictEqual(SeqPlanView._planIsCurrent(), true, 'pin order is not a change');

        DataManager.pinnedTargets = [...DataManager.pinnedTargets, { name: 'M 45', ra: 3.79, dec: 24.1 }];
        assert.strictEqual(SeqPlanView._planIsCurrent(), false, 'a target pinned');
        DataManager.pinnedTargets = DataManager.pinnedTargets.slice(0, 1);
        assert.strictEqual(SeqPlanView._planIsCurrent(), false, 'targets unpinned');

        DataManager.pinnedTargets = [{ name: 'M 31', ra: 0.71, dec: 41.27 }, { name: 'M 42', ra: 5.59, dec: -5.39 }];
        DataManager.locations = { Home: { ...home, longitude: -78 } };
        assert.strictEqual(SeqPlanView._planIsCurrent(), false, 'location edited');
        DataManager.locations = {};
        assert.strictEqual(SeqPlanView._planIsCurrent(), false, 'location deleted');

        DataManager.locations = { Home: home };
        SeqPlanView.calculatedResults = [];
        assert.strictEqual(SeqPlanView._planIsCurrent(), false, 'no plan to show');
    } finally {
        DataManager.pinnedTargets = savedPinned;
        DataManager.locations = savedLocations;
        saved.forEach(([k, v]) => { SeqPlanView[k] = v; });
    }
});

test('Sequence Planner sliders keep the targets before the one moved and never add up to more than 100% (Issue #387)', () => {
    const savedRecalculate = SeqPlanView.recalculateAndUpdate;
    const savedResults = SeqPlanView.calculatedResults;
    SeqPlanView.recalculateAndUpdate = () => {};
    const shares = () => SeqPlanView.calculatedResults.map(t => Math.round(t.allocatedPercent * 10) / 10);
    try {
        // The issue's M 31 + M 45: the last slider can't take back time already given away
        SeqPlanView.calculatedResults = [{ targetId: 'M 31', allocatedPercent: 31 }, { targetId: 'M 45', allocatedPercent: 69 }];
        SeqPlanView.handleSliderChange('M 31', 51);
        assert.deepStrictEqual(shares(), [51, 49]);
        SeqPlanView.handleSliderChange('M 45', 69);
        assert.deepStrictEqual(shares(), [51, 49]);
        // Given back, the last target can take it again
        SeqPlanView.handleSliderChange('M 31', 31);
        assert.deepStrictEqual(shares(), [31, 69]);
        SeqPlanView.handleSliderChange('M 45', 40);
        SeqPlanView.handleSliderChange('M 45', 60);
        assert.deepStrictEqual(shares(), [31, 60]);

        // 20 / 40 / 40, the middle to 90: the first keeps 20, the middle gets what's left
        SeqPlanView.calculatedResults = [20, 40, 40].map((allocatedPercent, i) => ({ targetId: `T${i}`, allocatedPercent }));
        SeqPlanView.handleSliderChange('T1', 90);
        assert.deepStrictEqual(shares(), [20, 80, 0]);
        // Free time is used before the targets after it give any
        SeqPlanView.calculatedResults = [20, 30, 30, 10].map((allocatedPercent, i) => ({ targetId: `T${i}`, allocatedPercent }));
        SeqPlanView.handleSliderChange('T1', 50);
        assert.deepStrictEqual(shares(), [20, 50, 25, 5]);
        // One running out leaves the rest to the others
        SeqPlanView.calculatedResults = [10, 30, 50, 10].map((allocatedPercent, i) => ({ targetId: `T${i}`, allocatedPercent }));
        SeqPlanView.handleSliderChange('T1', 70);
        assert.deepStrictEqual(shares(), [10, 70, 20, 0]);
    } finally {
        SeqPlanView.recalculateAndUpdate = savedRecalculate;
        SeqPlanView.calculatedResults = savedResults;
    }
});

test('Arrow keys on a Sequence Planner slider update the plan (Issue #387)', () => {
    const sliders = {};
    const savedDocument = context.document;
    context.document = {
        getElementById: id => id.startsWith('slider-') ? (sliders[id] ??= {
            value: '50', min: '0', max: '100', style: { setProperty() {} }, listeners: {},
            addEventListener(type, fn) { this.listeners[type] = fn; }
        }) : null,
        querySelectorAll: () => []
    };
    const savedHandle = SeqPlanView.handleSliderChange;
    const savedResults = SeqPlanView.calculatedResults;
    const moves = [];
    SeqPlanView.handleSliderChange = (id, percent) => moves.push([id, percent]);
    try {
        SeqPlanView.calculatedResults = [{ targetId: 'M 31', allocatedPercent: 50 }];
        SeqPlanView.attachTargetAllocationListeners();
        const slider = sliders['slider-M 31'];
        slider.value = '51';
        slider.listeners.input({ target: slider });
        assert.deepStrictEqual(moves, [['M 31', 51]], 'an input with no mouse or touch before it');
    } finally {
        SeqPlanView.handleSliderChange = savedHandle;
        SeqPlanView.calculatedResults = savedResults;
        context.document = savedDocument;
    }
});

test('The Sequence Planner PDF subtitle names the location (Issue #330)', () => {
    let doc;
    context.pdfMake = { createPdf: d => { doc = d; return { download: () => {} }; } };
    SeqPlanView.calculatedResults = [{ targetId: 'M 31', name: 'M 31' }];
    const location = { latitude: 39.3, longitude: -78.2, timezone: -5, timeZone: 'America/New_York' };
    SeqPlanView.downloadPDF('M 31', [], { date: '2026-10-17', location, locationName: 'Home' });
    assert.match(doc.content[1].text, /•  Home$/);
});

test('The current target is saved by name and read back from the catalogue (Issue #333)', () => {
    const fresh = { object: 'M 31', ra: 0.71, dec: 41.27, common: 'Andromeda Galaxy', bestMonth: { Home: 11 } };
    DataManager.targetDatabase = [fresh];

    // The old key held the whole record, with the Best Month of its day
    storage.clear();
    storage.set('lastSelectedTarget', JSON.stringify({ ...fresh, bestMonth: { Home: 9 } }));
    VisibilityTargets.currentTarget = null;
    VisibilityTargets.loadLastTarget();
    assert.strictEqual(VisibilityTargets.currentTarget, fresh, 'the catalogue record, not the saved copy');
    assert.strictEqual(storage.has('lastSelectedTarget'), false, 'old key removed');
    assert.deepStrictEqual(JSON.parse(storage.get(VisibilityTargets.LAST_TARGET_KEY)),
        { name: 'M 31', ra: 0.71, dec: 41.27, common: 'Andromeda Galaxy' });

    // Targets reloaded (a Best Months run): the current target follows
    const reloaded = { ...fresh, bestMonth: { Home: 12 } };
    DataManager.targetDatabase = [reloaded];
    VisibilityTargets.refreshCurrentTarget();
    assert.strictEqual(VisibilityTargets.currentTarget, reloaded);

    // Gone from the catalogue: its name and position are kept
    DataManager.targetDatabase = [];
    VisibilityTargets.loadLastTarget();
    assert.deepStrictEqual({ ...VisibilityTargets.currentTarget }, { object: 'M 31', ra: 0.71, dec: 41.27, common: 'Andromeda Galaxy' });
});

test('An asteroid from the check, as the current target, is saved with its orbit and read back whole (Issue #532)', () => {
    const { MinorPlanetOrbits } = get(context, '({ MinorPlanetOrbits })');
    DataManager.targetDatabase = [{ object: 'M 31', ra: 0.71, dec: 41.27 }];
    const elements = { epochJD: 2461200.5, e: 0.0796123456789, a: 2.76, i: 10.6, node: 80.2, argperi: 73.3, meanAnomaly: 231.5 };
    for (const name of ['2026 AB12', '4321 P-L', '12345 Somebody']) {
        const asteroid = MinorPlanetOrbits.targetForAsteroid({ name, elements });
        VisibilityTargets.setCurrentTarget(asteroid);
        VisibilityTargets.refreshCurrentTarget();
        assert.deepStrictEqual({ ...VisibilityTargets.currentTarget }, { ...asteroid }, 'kept when the targets are reloaded');
        VisibilityTargets.currentTarget = null;
        VisibilityTargets.loadLastTarget();
        const { ra, dec, ...rest } = VisibilityTargets.currentTarget;
        assert.ok(ra === null && dec === null, 'no fixed position');
        assert.deepStrictEqual({ ...rest, elements: { ...rest.elements } }, { object: name, common: '', type: 'MPLAN', elements });
    }
});

test('The Optimizer\'s summary keeps the scored count and why the rest were left out after a card is removed (Issue #427)', () => {
    const container = { innerHTML: '', querySelectorAll: () => [] };
    const savedDocument = context.document;
    context.document = { getElementById: id => (id === 'optimizer-results' ? container : null) };
    Object.assign(OptimizerView, {
        totalEvaluated: 210, scoredCount: 1, displayMode: 'individual',
        eliminationCounts: { 'window too short': 3, 'below top 37': 158 },
        currentResults: [{ id: 'M 31' }],
        currentSession: { darkness: 'astronomical' },
    });
    try {
        OptimizerView.removeCandidate(0);
        assert.match(container.innerHTML, /Scored the top 1 of 210 targets; 1 removed/);
    // Planets and minor planets left out are said so (Issue #464)
    OptimizerView.movingLeftOut = 2;
    OptimizerView.renderResults(OptimizerView.currentResults);
    assert.match(container.innerHTML, /2 planets or minor planets left out/);
        assert.match(container.innerHTML, /3 window too short &bull; 158 below top 37/);
        assert.doesNotMatch(container.innerHTML, /optimizer-window-note/);
        // On a night without astronomical darkness the summary says what was ranked (Issue #384)
        Object.assign(OptimizerView, { currentResults: [{ id: 'M 31' }], currentSession: { darkness: 'nautical' } });
        OptimizerView.removeCandidate(0);
        assert.match(container.innerHTML, /<span class="optimizer-window-note">No astronomical darkness: using nautical dusk to dawn<\/span>/);
    } finally {
        context.document = savedDocument;
        OptimizerView.currentResults = null;
    }
});

test('A Sequence Plan saves its settings in one write, with the defaults the plan uses (Issue #430)', async () => {
    // A context of its own: earlier tests stub the planner's saveSettings and buildSessionConfig
    const writes = [];
    const planner = loadApp(['js/config.js', 'js/settings-manager.js', 'js/data-manager.js', 'js/seqplan-view.js'], [], {
        globals: {
            DBManager: { put: async (store, record) => { writes.push(record.data); } },
            // No dropdown has a selection, so every value is its default
            document: { getElementById: id => (id === 'seq-plan-af-enabled' ? { checked: true } : null) },
            DateInput: { value: () => '2026-10-17' },
            TimeInput: { value: () => null },
        },
    });
    const { View, Settings, Data, c } = get(planner, '({ View: SeqPlanView, Settings: SettingsManager, Data: DataManager, c: APP_CONFIG })');
    Settings.settings = {};
    Data.getLocations = () => ({});

    await View.saveSettings();
    assert.strictEqual(writes.length, 1, 'one settings write');
    const saved = writes[0];
    assert.deepStrictEqual({ ...saved }, {
        seqPlanAutofocusEnabled: true,
        framesPerDither: c.DEFAULT_FRAMES_PER_DITHER,
        seqPlanAutofocusInterval: c.SEQ_PLAN_DEFAULT_AF_INTERVAL_MINUTES,
        seqPlanAutofocusDuration: c.SEQ_PLAN_DEFAULT_AF_DURATION_MINUTES,
        seqPlanCalibrationDuration: c.SEQ_PLAN_DEFAULT_CALIBRATION_MINUTES,
        seqPlanMeridianFlipPause: c.SEQ_PLAN_DEFAULT_FLIP_PAUSE_MINUTES,
        seqPlanMeridianFlipDuration: c.SEQ_PLAN_DEFAULT_FLIP_DURATION_MINUTES,
        seqPlanMeridianFlipOffset: c.SEQ_PLAN_DEFAULT_FLIP_OFFSET_MINUTES,
    });
    const session = View.buildSessionConfig();
    assert.deepStrictEqual(
        [session.autofocusInterval, session.autofocusDuration, session.calibrationDuration,
            session.meridianFlipPause, session.meridianFlipDuration, session.meridianFlipOffset],
        [saved.seqPlanAutofocusInterval, saved.seqPlanAutofocusDuration, saved.seqPlanCalibrationDuration,
            saved.seqPlanMeridianFlipPause, saved.seqPlanMeridianFlipDuration, saved.seqPlanMeridianFlipOffset],
        'the plan uses the saved defaults');
});

test('The To Do List redraws when a target is pinned or unpinned, and stops when left (Issue #472)', () => {
    const view = loadApp(['js/config.js', 'js/utils-time.js', 'js/todo-view.js'], [], { now: '2026-10-17T16:00:00Z' });
    const listeners = new Map();
    view.document = {
        getElementById: () => null,
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); }
    };
    const ToDoView = get(view, 'ToDoView');
    let draws = 0;
    ToDoView.renderCurrentSort = () => { draws++; };
    ToDoView.listenForUpdates();
    ToDoView.listenForUpdates();
    listeners.get('pinned-targets-updated')();
    assert.strictEqual(draws, 1);
    ToDoView.destroy();
    assert.strictEqual(listeners.size, 0);
});

test('Entering a text box selects it all, and that click\'s mouseup keeps the selection (Issue #474)', () => {
    const handlers = {};
    let selects = 0;
    HtmlUtils.selectOnEntry({
        addEventListener: (type, fn) => { handlers[type] = fn; },
        select: () => { selects++; }
    });
    const mouseupKept = () => {
        let kept = false;
        handlers.mouseup({ preventDefault: () => { kept = true; } });
        return kept;
    };
    handlers.focus();
    assert.strictEqual(selects, 1);
    assert.strictEqual(mouseupKept(), true);
    assert.strictEqual(mouseupKept(), false, 'a later click places the cursor');
    handlers.focus();
    handlers.blur();
    assert.strictEqual(mouseupKept(), false);
});
