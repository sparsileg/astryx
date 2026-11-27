/**
 * viewfinder.test.js
 * Viewfinder: Wider mode's drag listeners and Field Coverage (Issue #331).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/fov-calculations.js', 'js/fov-canvas.js', 'js/fov-controller.js']);
const { FOVCanvas, FOVView } = get(context, '({ FOVCanvas, FOVView })');

// A canvas that counts the listeners added to it
const fakeCanvas = () => ({ added: [], addEventListener(type) { this.added.push(type); }, style: {} });

test('Wider reloads keep one set of drag listeners on the canvas (Issue #331)', () => {
    const canvas = fakeCanvas();
    FOVCanvas.canvas = canvas;
    const calls = [];
    for (let i = 0; i < 5; i++) FOVCanvas.setupDragListeners(() => calls.push(i));
    assert.deepStrictEqual([...canvas.added].sort(), ['mousedown', 'mousemove']);
    FOVCanvas._onDrag();
    assert.deepStrictEqual(calls, [4], 'only the latest callback runs');

    // Back to Actual replaces the canvas (removeDragListeners); the next Wider load sets up the new one
    const next = fakeCanvas();
    FOVCanvas.canvas = next;
    FOVCanvas.setupDragListeners(() => {});
    assert.deepStrictEqual([...next.added].sort(), ['mousedown', 'mousemove']);
});

test('Field Coverage: a round target and a nearly round one differ by under 0.1% (Issue #331)', () => {
    const fov = { fovWidthArcmin: 60, fovHeightArcmin: 40 };
    FOVView.isTargetInView = () => true;
    const coverage = (sizeMax, sizeMin) => {
        FOVView.currentTarget = { size_max: String(sizeMax), size_min: String(sizeMin) };
        return FOVView.getFieldCoverage(fov);
    };
    const round = coverage(10, 10);
    const oval = coverage(10, 9.99);
    // The oval's area is smaller by just its 0.1% smaller side, not the 27% the square gave
    assert.ok(Math.abs(round - oval) / round <= 0.0011, `${round} vs ${oval}`);
    assert.ok(Math.abs(round - Math.PI * 25 / 2400 * 100) < 1e-9, 'circle area, π·r²');
});

test('the Viewfinder follows its telescope and sensor being edited or deleted (Issue #393)', async () => {
    const elements = {}, listeners = {};
    const element = () => ({ textContent: '', innerHTML: '', dataset: {}, appendChild() {} });
    context.document = {
        getElementById: id => (elements[id] ??= element()),
        createElement: element,
        addEventListener: (type, handler) => { listeners[type] = handler; },
        removeEventListener: () => {},
    };
    const telescopes = { Refractor: { focalLength: 400, aperture: 80, multiplier: 1 } };
    const sensors = { Camera: { pixelSizeX: 3.76, pixelSizeY: 3.76, resolutionX: 6248, resolutionY: 4176 } };
    context.DataManager = {
        getTelescopes: () => telescopes, getTelescope: name => telescopes[name],
        getSensors: () => sensors, getSensor: name => sensors[name],
    };
    const selected = { telescope: 'Refractor', sensor: 'Camera' };
    context.SettingsManager = {
        getSelectedTelescope: () => selected.telescope, setSelectedTelescope: async name => { selected.telescope = name; },
        getSelectedSensor: () => selected.sensor, setSelectedSensor: async name => { selected.sensor = name; },
    };
    const { calculate, clearResults } = FOVView;
    let calculations = 0, cleared = 0;
    FOVView.calculate = () => { calculations++; };
    FOVView.clearResults = () => { cleared++; };
    try {
        FOVView.populateTelescopeDropdown();
        FOVView.populateSensorDropdown();

        // Edited: recalculated with the equipment as saved now
        await listeners['telescopes-updated']();
        assert.strictEqual(calculations, 1);
        assert.strictEqual(elements['fov-telescope-label'].textContent, 'Refractor');

        // Deleted: the selection and its label are cleared
        delete telescopes.Refractor;
        await listeners['telescopes-updated']();
        assert.strictEqual(calculations, 2);
        assert.strictEqual(selected.telescope, null);
        assert.strictEqual(elements['fov-telescope-label'].textContent, 'Select telescope...');
        assert.strictEqual(selected.sensor, 'Camera');
        delete sensors.Camera;
        await listeners['sensors-updated']();
        assert.strictEqual(selected.sensor, null);
        assert.strictEqual(elements['fov-sensor-label'].textContent, 'Select sensor...');

        // With nothing selected the results clear, and the snapshot caption names no equipment
        FOVView.calculate = calculate;
        await FOVView.calculate();
        assert.strictEqual(cleared, 1);
    } finally {
        Object.assign(FOVView, { calculate, clearResults });
        FOVView._telescopesHandler = FOVView._sensorsHandler = null;
    }
});

// A stub DOM whose elements keep their listeners, for the Viewfinder's own code
const stubDocument = () => {
    const elements = {};
    const element = () => ({
        textContent: '', innerHTML: '', value: '', checked: false, dataset: {}, style: {}, listeners: {},
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild() {}, querySelectorAll: () => [],
        addEventListener(type, handler) { this.listeners[type] = handler; },
    });
    return {
        elements,
        getElementById: id => (elements[id] ??= element()),
        createElement: element, querySelector: () => null,
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
};

test('a sky image still downloading from a previous visit never replaces the new one (Issue #391)', async () => {
    context.document = stubDocument();
    context.window = { addEventListener() {}, removeEventListener() {} };
    const builds = [];
    context.FOVHips = { buildImage: ({ raDeg }) => new Promise(resolve => builds.push(() => resolve(`sky-of-ra-${raDeg}`))) };
    context.Image = class { set src(url) { this.url = url; this.onload(); } };
    const saved = { ...FOVView };
    const savedCanvasInit = FOVCanvas.init;
    Object.assign(FOVView, {
        getDSSFromCache: async () => FOVView.currentTarget.cached ?? null,
        saveDSSToCache: async () => {},
        frameCenter: () => ({ raDeg: FOVView.currentTarget.ra * 15, decDeg: FOVView.currentTarget.dec }),
        drawActual() {}, populateTelescopeDropdown() {}, populateSensorDropdown() {},
        setupEventListeners() {}, syncSelections() {},
    });
    FOVCanvas.init = () => {};
    try {
        const fov = { fovWidth: 1, fovHeight: 0.7 };
        FOVView.currentTarget = { ra: 2.545, dec: 61.45 };       // IC 1805, not cached
        const slow = FOVView.fetchAndRenderDSS(fov);
        await new Promise(setImmediate);
        assert.strictEqual(builds.length, 1);

        // Leave the view and come back to M 31, whose image is cached
        FOVView.destroy();
        FOVView.init();
        FOVView.currentTarget = { ra: 0.712, dec: 41.27, cached: 'sky-of-m31' };
        await FOVView.fetchAndRenderDSS(fov);
        assert.strictEqual(FOVCanvas.dssImage.url, 'sky-of-m31');

        builds[0]();
        await slow;
        assert.strictEqual(FOVCanvas.dssImage.url, 'sky-of-m31', 'IC 1805 replaced M 31');
    } finally {
        Object.assign(FOVView, saved);
        FOVCanvas.init = savedCanvasInit;
        FOVCanvas.dssImage = null;
    }
});

test('ticking an overlay checkbox redraws without building the sky image again (Issue #391)', () => {
    context.document = stubDocument();
    const saved = { ...FOVView };
    let calculations = 0, draws = 0;
    Object.assign(FOVView, { calculate() { calculations++; }, drawActual() { draws++; }, largerMode: false });
    try {
        FOVView.setupEventListeners();
        for (const id of ['fov-show-target', 'fov-show-moon', 'fov-show-crosshair']) {
            context.document.elements[id].listeners.change({ target: { checked: true } });
        }
        assert.strictEqual(calculations, 0);
        assert.strictEqual(draws, 3);
        assert.strictEqual(FOVView.showTarget, true);
    } finally {
        Object.assign(FOVView, saved);
    }
});

test('Wider can\'t be chosen without the DSS image, and unticking it in Wider goes back to Actual (Issue #392)', async () => {
    const doc = stubDocument();
    context.document = doc;
    const option = mode => ({ dataset: { mode }, disabled: false, active: false,
        classList: { toggle(name, on) { if (name === 'active') option[mode].active = on; } }, closest() { return this; } });
    option.actual = option('actual');
    option.larger = option('larger');
    const toggle = doc.getElementById('fov-mode-toggle');
    toggle.querySelectorAll = () => [option.actual, option.larger];
    doc.querySelector = selector => selector.includes('larger') ? option.larger : null;

    const saved = { ...FOVView };
    const savedRemove = FOVCanvas.removeDragListeners;
    let calculations = 0, removed = 0;
    Object.assign(FOVView, { calculate() { calculations++; }, hideSkyLoading() {}, largerMode: false, showDSS: true });
    FOVCanvas.removeDragListeners = () => { removed++; FOVCanvas.largeImage = null; FOVCanvas.dragBox = null; };
    try {
        FOVView.setupEventListeners();
        const click = opt => toggle.listeners.click({ target: opt });
        const dss = checked => doc.elements['fov-show-dss'].listeners.change({ target: { checked } });

        click(option.larger);
        assert.strictEqual(FOVView.largerMode, true);
        assert.ok(option.larger.active && !option.actual.active, 'the switch names Wider');

        FOVCanvas.largeImage = 'wider sky';
        await dss(false);
        assert.strictEqual(FOVView.largerMode, false);
        assert.ok(option.actual.active && !option.larger.active, 'the switch names Actual');
        assert.strictEqual(removed, 1);
        assert.strictEqual(FOVCanvas.largeImage, null, 'the wider image can\'t come back');
        assert.strictEqual(option.larger.disabled, true);

        click(option.larger);
        assert.strictEqual(FOVView.largerMode, false, 'Wider chosen without the image');

        await dss(true);
        assert.strictEqual(option.larger.disabled, false);
        click(option.larger);
        assert.strictEqual(FOVView.largerMode, true);
    } finally {
        Object.assign(FOVView, saved);
        FOVCanvas.removeDragListeners = savedRemove;
    }
});
