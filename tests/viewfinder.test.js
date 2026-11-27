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
