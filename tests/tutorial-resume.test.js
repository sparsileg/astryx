/**
 * tutorial-resume.test.js
 * Where Resume Tutorial starts (Issue #327), with the real tutorial
 * definitions. The browser side is in tests/ui/checks.mjs.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const tutorialFiles = fs.readdirSync(path.join(__dirname, '..', 'src', 'js', 'tutorials')).map(f => `js/tutorials/${f}`);
const context = loadApp(['js/config.js', ...tutorialFiles, 'js/tutorial-registry.js', 'js/tutorial-manager.js', 'js/tutorial-engine.js']);
const { TutorialEngine, TutorialManager, TUTORIAL_REGISTRY } = get(context, '({ TutorialEngine, TutorialManager, TUTORIAL_REGISTRY })');

// A page showing only the given selectors
let showing = new Set();
context.document = { querySelectorAll: sel => showing.has(sel) ? [{ getClientRects: () => [{}] }] : [] };
context.getComputedStyle = () => ({ visibility: 'visible' });

const tutorial = id => TUTORIAL_REGISTRY.tutorials[id];
const stepIndex = (id, stepId) => tutorial(id).steps.findIndex(s => s.id === stepId);
const plan = (id, saved) => ({ ...TutorialEngine._resumePlan(tutorial(id), saved) });

test('A resumed tutorial starts at the click into its view, then returns to the saved step', () => {
    showing = new Set();
    const saved = stepIndex('sequence-planner', 'date');
    assert.deepStrictEqual(plan('sequence-planner', saved), { index: stepIndex('sequence-planner', 'open-seqplan'), resumeTo: saved });

    // After the click the view is showing: back to the saved step
    TutorialEngine._currentTutorial = tutorial('sequence-planner');
    TutorialEngine._currentStepIndex = stepIndex('sequence-planner', 'open-seqplan') + 1;
    TutorialEngine._resumeTo = saved;
    showing = new Set([tutorial('sequence-planner').steps[saved].target]);
    TutorialEngine._takeResumeJump();
    assert.strictEqual(TutorialEngine._currentStepIndex, saved);
    assert.strictEqual(TutorialEngine._resumeTo, null);
});

test('A saved step inside a dialog goes on through the steps that open it', () => {
    showing = new Set();
    const steps = tutorial('backup-restore').steps;
    const saved = steps.findIndex(s => s.target === '#backup-select-userdata');
    const menu = steps.slice(0, saved).findLastIndex(s => s.target === '#setup-menu-btn');
    assert.deepStrictEqual(plan('backup-restore', saved), { index: menu, resumeTo: saved });

    // The menu opened, the dialog didn't: on to the next step, not the saved one
    TutorialEngine._currentTutorial = tutorial('backup-restore');
    TutorialEngine._currentStepIndex = menu + 1;
    TutorialEngine._resumeTo = saved;
    TutorialEngine._takeResumeJump();
    assert.strictEqual(TutorialEngine._currentStepIndex, menu + 1);
    assert.strictEqual(TutorialEngine._resumeTo, null);
});

test('Saved at the start or on a way-in step, the tutorial starts there', () => {
    showing = new Set();
    assert.deepStrictEqual(plan('sequence-planner', 0), { index: 0, resumeTo: null });
    const open = stepIndex('sequence-planner', 'open-seqplan');
    assert.deepStrictEqual(plan('sequence-planner', open), { index: open, resumeTo: null });
});

test('With no way-in step, a saved step whose control is missing restarts the tutorial', () => {
    // Every real tutorial has a way-in click now (Issue #448), so a made-up one
    const steps = [
        { id: 'a', type: 'modal', waitFor: 'next', target: null },
        { id: 'b', type: 'callout', waitFor: 'next', target: '#some-control' },
        { id: 'c', type: 'callout', waitFor: 'next', target: '#other-control' },
    ];
    const made = { id: 'made-up', steps };
    showing = new Set();
    assert.deepStrictEqual({ ...TutorialEngine._resumePlan(made, 2) }, { index: 0, resumeTo: null });
    showing = new Set(['#other-control']);
    assert.deepStrictEqual({ ...TutorialEngine._resumePlan(made, 2) }, { index: 2, resumeTo: null });
});

test('Locations, Equipment & Maintenance: a step saved inside any of its dialogs resumes at the click on ⚙ before it (Issues #448, #493)', () => {
    showing = new Set();
    const steps = tutorial('admin-tools').steps;
    const dialogSteps = ['best-months-execute', 'telescope-save', 'location-timezone'];
    dialogSteps.forEach(id => {
        const saved = stepIndex('admin-tools', id);
        const menu = steps.slice(0, saved).findLastIndex(s => s.target === '#setup-menu-btn');
        assert.ok(menu > 0, `${id}: a click on ⚙ comes before it`);
        assert.deepStrictEqual(plan('admin-tools', saved), { index: menu, resumeTo: saved }, id);
    });
    // Each dialog is opened by clicks: ⚙, then the item, or for Best Months
    // ⚙, Maintenance, the item
    ['manage-equipment-intro', 'manage-locations-intro'].forEach(id => {
        const i = stepIndex('admin-tools', id);
        assert.ok(steps.slice(i - 1, i + 1).every(s => s.waitFor === 'click'), id);
        assert.strictEqual(steps[i - 1].target, '#setup-menu-btn', id);
    });
    const i = stepIndex('admin-tools', 'best-months-intro');
    assert.ok(steps.slice(i - 2, i + 1).every(s => s.waitFor === 'click'));
    assert.strictEqual(steps[i - 1].target, '[data-action="maintenance"]');
    assert.strictEqual(steps[i - 2].target, '#setup-menu-btn');
});

test('After the restore\'s reload, Backup & Restore carries on at Restore Complete, not at the menu (Issue #415)', async () => {
    showing = new Set();
    const steps = tutorial('backup-restore').steps;
    const complete = stepIndex('backup-restore', 'restore-complete');
    const saved = { _loadProgress: TutorialEngine._loadProgress, _showStep: TutorialEngine._showStep,
        _teardown: TutorialEngine._teardown, _saveProgress: TutorialEngine._saveProgress };
    const progress = {};
    const stored = {};
    context.localStorage = { setItem: (key, value) => { stored[key] = value; } };
    Object.assign(TutorialEngine, {
        _loadProgress: async id => progress[id] ?? null,
        _saveProgress: async (id, currentStep) => { progress[id] = { currentStep }; },
        _showStep: () => {},
        _teardown: () => {},
    });
    try {
        // The click on Restore has moved the tutorial on, but its delayed save
        // hasn't run when the restore reloads Astryx
        TutorialEngine._currentTutorial = tutorial('backup-restore');
        TutorialEngine._currentStepIndex = complete;
        progress['backup-restore'] = { currentStep: stepIndex('backup-restore', 'restore-targets') };
        await TutorialEngine.saveForReload();
        assert.strictEqual(progress['backup-restore'].currentStep, complete);
        assert.strictEqual(stored[TutorialEngine.RESUME_AFTER_RELOAD_KEY], 'backup-restore');

        await TutorialEngine.start('backup-restore', { atSavedStep: true });
        assert.strictEqual(steps[TutorialEngine._currentStepIndex].id, 'restore-complete');
        assert.strictEqual(TutorialEngine._resumeTo, null);

        // Resume from the menu still goes through the way-in step (#327)
        await TutorialEngine.start('backup-restore');
        assert.strictEqual(steps[TutorialEngine._currentStepIndex].target, '#setup-menu-btn');
        assert.strictEqual(TutorialEngine._resumeTo, complete);

        // A saved step whose control isn't showing falls back to the way-in step
        progress['backup-restore'] = { currentStep: stepIndex('backup-restore', 'restore-targets') };
        await TutorialEngine.start('backup-restore', { atSavedStep: true });
        assert.strictEqual(steps[TutorialEngine._currentStepIndex].target, '#setup-menu-btn');
    } finally {
        Object.assign(TutorialEngine, saved);
        TutorialEngine._currentTutorial = null;
        TutorialEngine._resumeTo = null;
    }
});

test('A click step\'s delayed advance is cancelled when the tutorial is left or another starts (Issue #448)', async () => {
    const timers = new Map();
    let nextTimer = 1;
    context.setTimeout = (fn) => { timers.set(nextTimer, fn); return nextTimer++; };
    context.clearTimeout = (id) => timers.delete(id);
    const saved = { _showStep: TutorialEngine._showStep, _saveProgress: TutorialEngine._saveProgress };
    const shown = [];
    Object.assign(TutorialEngine, { _showStep: i => shown.push(i), _saveProgress: async () => {} });
    try {
        TutorialEngine._currentTutorial = tutorial('getting-started');
        TutorialEngine._currentStepIndex = 0;
        TutorialEngine._resumeTo = null;
        TutorialEngine.advance(true);
        assert.strictEqual(timers.size, 1, 'the next step waits');
        TutorialEngine._teardown();
        assert.strictEqual(timers.size, 0, 'teardown cancels it');

        // Not torn down, it shows the next step
        TutorialEngine.advance(true);
        [...timers.values()].forEach(fn => fn());
        assert.deepStrictEqual(shown, [2]);
    } finally {
        Object.assign(TutorialEngine, saved);
        TutorialEngine._currentTutorial = null;
        delete context.setTimeout;
        delete context.clearTimeout;
    }
});

test('Saved progress is found by its step id: steps added or removed before it don\'t move it, and a step that\'s gone starts from step 1 (Issue #447)', async () => {
    const steps = tutorial('sequence-planner').steps;
    const date = stepIndex('sequence-planner', 'date');
    const stored = {};
    context.DBManager = { put: async (store, record) => { stored[record.id] = record; } };
    await TutorialManager.saveProgress('sequence-planner', date);
    const bookmark = stored['tutorial-bookmark'];
    assert.strictEqual(bookmark.tutorialId, 'sequence-planner');
    assert.strictEqual(bookmark.stepId, 'date');
    assert.strictEqual(bookmark.currentStep, date);

    // An update removes a step before it, and adds one: the same step
    const updated = { ...tutorial('sequence-planner'), steps: [{ id: 'new-step' }, ...steps.slice(0, 1), ...steps.slice(2)] };
    assert.strictEqual(updated.steps[TutorialManager.savedStepIndex(updated, bookmark)].id, 'date');

    // The step is removed or renamed: step 1
    const gone = { ...tutorial('sequence-planner'), steps: steps.filter(s => s.id !== 'date') };
    assert.strictEqual(TutorialManager.savedStepIndex(gone, bookmark), 0);

    // No progress: step 1
    assert.strictEqual(TutorialManager.savedStepIndex(tutorial('sequence-planner'), null), 0);
    delete context.DBManager;
});

test('An old record with no step id keeps its index while it\'s in the tutorial; past the end it starts from step 1 without an error, and isn\'t offered for Resume (Issue #447)', async () => {
    showing = new Set();
    const admin = tutorial('admin-tools');
    assert.strictEqual(TutorialManager.savedStepIndex(admin, { currentStep: 3 }), 3);
    assert.strictEqual(TutorialManager.savedStepIndex(admin, { currentStep: admin.steps.length }), 0);

    const progress = { 'admin-tools': { tutorialId: 'admin-tools', currentStep: admin.steps.length + 5, updatedAt: 1 } };
    const saved = { _loadProgress: TutorialEngine._loadProgress, _showStep: TutorialEngine._showStep,
        _teardown: TutorialEngine._teardown, loadBookmark: TutorialManager.loadBookmark };
    const shown = [];
    Object.assign(TutorialEngine, { _loadProgress: async id => progress[id] ?? null, _showStep: i => shown.push(i), _teardown: () => {} });
    TutorialManager.loadBookmark = async () => progress['admin-tools'];
    try {
        await TutorialEngine.start('admin-tools');
        assert.deepStrictEqual(shown, [0]);
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), null);

        progress['admin-tools'] = { tutorialId: 'admin-tools', currentStep: 2, stepId: admin.steps[2].id, updatedAt: 1 };
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), admin);
    } finally {
        Object.assign(TutorialEngine, { _loadProgress: saved._loadProgress, _showStep: saved._showStep, _teardown: saved._teardown });
        TutorialManager.loadBookmark = saved.loadBookmark;
        TutorialEngine._currentTutorial = null;
        TutorialEngine._resumeTo = null;
    }
});

test('A callout shows its step number, and a click step moves on when its control disappears (Issue #448)', () => {
    const stub = () => {
        const el = { style: {}, innerHTML: '', offsetWidth: 100, offsetHeight: 50, listeners: [],
            addEventListener() {}, remove() {}, appendChild() {}, querySelector: () => stub() };
        return el;
    };
    const observers = [];
    context.clearTimeout = () => {};
    context.MutationObserver = class { constructor(fn) { this.fn = fn; this.disconnected = false; observers.push(this); }
        observe() {} disconnect() { this.disconnected = true; } };
    const body = stub();
    Object.assign(context.document, { createElement: stub, body, addEventListener() {}, removeEventListener() {} });
    context.window = { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
    const target = { tagName: 'BUTTON', getBoundingClientRect: () => ({ top: 10, left: 10, right: 50, bottom: 30, width: 40, height: 20 }) };
    const saved = { advance: TutorialEngine.advance };
    const advanced = [];
    TutorialEngine.advance = delayed => { advanced.push(delayed); TutorialEngine._teardown(); };
    try {
        const step = { id: 's', type: 'callout', title: 'T', body: 'B', target: '#x', position: 'right', waitFor: 'click' };
        showing = new Set(['#x']);
        TutorialEngine._renderCallout(step, 2, 9, target);
        assert.ok(TutorialEngine._panelEl.innerHTML.includes('Step 3 of 9'));
        assert.strictEqual(observers.length, 1);

        observers[0].fn();
        assert.deepStrictEqual(advanced, [], 'the control is still there');
        showing = new Set();
        observers[0].fn();
        assert.deepStrictEqual(advanced, [true], 'the control is gone');
        assert.ok(observers[0].disconnected, 'teardown stops watching');

        // A Next step has no control to lose
        showing = new Set(['#x']);
        TutorialEngine._renderCallout({ ...step, waitFor: 'next' }, 0, 9, target);
        assert.strictEqual(observers.length, 1);
    } finally {
        TutorialEngine.advance = saved.advance;
        TutorialEngine._teardown();
        delete context.MutationObserver;
        delete context.clearTimeout;
        delete context.window;
        showing = new Set();
    }
});

test('A saved step id that moved resumes at its new place; one that\'s gone, whatever its old index, starts from step 1 and isn\'t offered for Resume (Issue #450, 16b)', async () => {
    showing = new Set();
    const original = tutorial('sequence-planner');
    const date = stepIndex('sequence-planner', 'date');
    const record = { tutorialId: 'sequence-planner', currentStep: date, stepId: 'date', updatedAt: 1 };
    const saved = { _loadProgress: TutorialEngine._loadProgress, _showStep: TutorialEngine._showStep,
        _teardown: TutorialEngine._teardown, loadBookmark: TutorialManager.loadBookmark };
    const shown = [];
    Object.assign(TutorialEngine, { _loadProgress: async () => record, _showStep: i => shown.push(i), _teardown: () => {} });
    TutorialManager.loadBookmark = async () => record;
    const only = async def => {
        TUTORIAL_REGISTRY.tutorials['sequence-planner'] = def;
        shown.length = 0;
        await TutorialEngine.start('sequence-planner');
    };
    try {
        // Two steps added in front: the same step, now two places later, reached through the way-in step
        const moved = { ...original, steps: [{ ...original.steps[0], id: 'x1' }, { ...original.steps[0], id: 'x2' }, ...original.steps] };
        await only(moved);
        assert.strictEqual(TutorialEngine._resumeTo, date + 2);
        assert.strictEqual(moved.steps[TutorialEngine._resumeTo].id, 'date');

        // Gone, with the old index still inside the tutorial: step 1, not the step now at that index
        const gone = { ...original, steps: original.steps.filter(s => s.id !== 'date') };
        await only(gone);
        assert.deepStrictEqual(shown, [0]);
        assert.strictEqual(TutorialEngine._resumeTo, null);
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), null);

        // Gone from a tutorial now shorter than the old index
        const short = { ...original, steps: original.steps.slice(0, 2) };
        await only(short);
        assert.deepStrictEqual(shown, [0]);
        assert.strictEqual(TutorialEngine._resumeTo, null);
    } finally {
        TUTORIAL_REGISTRY.tutorials['sequence-planner'] = original;
        Object.assign(TutorialEngine, { _loadProgress: saved._loadProgress, _showStep: saved._showStep, _teardown: saved._teardown });
        TutorialManager.loadBookmark = saved.loadBookmark;
        TutorialEngine._currentTutorial = null;
        TutorialEngine._resumeTo = null;
    }
});

test('One bookmark: a tutorial resumes only if it is the bookmarked one; the per-tutorial records of an older Astryx become the bookmark once (Issue #503)', async () => {
    const records = {};
    context.DBManager = {
        get: async (store, id) => records[id],
        put: async (store, record) => { records[record.id] = record; },
        delete: async (store, id) => { delete records[id]; },
    };
    try {
        const date = stepIndex('sequence-planner', 'date');
        records['sequence-planner'] = { id: 'sequence-planner', currentStep: date, stepId: 'date', completed: false, updatedAt: 2 };
        records['admin-tools'] = { id: 'admin-tools', currentStep: 3, stepId: tutorial('admin-tools').steps[3].id, completed: false, updatedAt: 1 };
        records['getting-started'] = { id: 'getting-started', currentStep: 0, completed: true, updatedAt: 3 };
        await TutorialManager.adoptPerTutorialProgress();
        assert.deepStrictEqual(Object.keys(records), ['tutorial-bookmark'], 'the old records are gone');
        assert.strictEqual(records['tutorial-bookmark'].tutorialId, 'sequence-planner', 'the most recent in progress');
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), tutorial('sequence-planner'));
        assert.strictEqual(await TutorialManager.loadProgress('admin-tools'), null);

        // Another tutorial's step takes the bookmark; finishing clears it
        await TutorialManager.saveProgress('admin-tools', 3);
        assert.strictEqual(await TutorialManager.loadProgress('sequence-planner'), null);
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), tutorial('admin-tools'));
        await TutorialManager.clearProgress();
        assert.strictEqual(await TutorialManager.findInProgressTutorial(), null);

        // Run again, there is nothing to adopt
        await TutorialManager.adoptPerTutorialProgress();
        assert.deepStrictEqual(Object.keys(records), []);
    } finally {
        delete context.DBManager;
    }
});
