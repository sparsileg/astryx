/**
 * viewfinder-annotation.test.js
 * Viewfinder Annotate: the target database's objects in the frame, merged,
 * limited and drawn (Issue #465).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/settings-manager.js', 'js/dropdown.js', 'js/utils-time.js',
    'js/astro-core.js', 'js/astro-target.js', 'js/fov-calculations.js', 'js/fov-canvas.js', 'js/fov-hips.js',
    'js/fov-annotation.js', 'js/fov-controller.js']);
const { APP_CONFIG, FOVAnnotation, FOVCanvas, FOVView, SettingsManager } =
    get(context, '({ APP_CONFIG, FOVAnnotation, FOVCanvas, FOVView, SettingsManager })');

const rad = Math.PI / 180;
// A catalogue record as the CSV parser leaves it: RA and Dec numbers, the rest strings
const target = (object, ra, dec, extra = {}) =>
    ({ object, ra, dec, type: 'GALXY', mag: '', size_max: '', size_min: '', other: '', ...extra });
const withTargets = targets => { context.DataManager = { getTargets: () => targets }; };
// A point on the frame's tangent plane, in arcminutes east and north of its center, as RA hours and Dec
const FOVHips = get(context, 'FOVHips');
const at = (frame, east, north) => {
    const p = FOVHips.tanToSky(frame.raDeg * rad, frame.decDeg * rad, east / 60 * rad, north / 60 * rad);
    return { ra: ((p.ra / rad / 15) % 24 + 24) % 24, dec: p.dec / rad };
};
// The app's arrays come from its own context: copied to compare them with this file's
const plain = value => JSON.parse(JSON.stringify(value));
const names = frame => plain(FOVAnnotation.targetDatabaseLayer.objectsIn(frame).map(o => o.label).sort());

test('the objects whose position is in the frame, to its edge, across RA 0h and near the pole', () => {
    // A 60′ × 40′ frame on RA 0h: just inside each edge is in, just outside is out
    const frame = { raDeg: 0, decDeg: 0, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 0 };
    const p = (e, n) => at(frame, e, n);
    withTargets([
        target('East edge', p(29.9, 0).ra, p(29.9, 0).dec),
        target('West edge', p(-29.9, 0).ra, p(-29.9, 0).dec),       // RA 23h58m: across 0h
        target('North edge', p(0, 19.9).ra, p(0, 19.9).dec),
        target('Past east', p(30.1, 0).ra, p(30.1, 0).dec),
        target('Past south', p(0, -20.1).ra, p(0, -20.1).dec),
        target('Far side', 12, 0),
        target('MP 1', 0, 0, { type: 'MPLAN' }),                    // a placeholder position, not where it is
    ]);
    assert.deepStrictEqual(names(frame), ['East edge', 'North edge', 'West edge']);

    // Turned 90°, the frame's long side runs north-south
    const turned = { ...frame, angleDeg: 90 };
    withTargets([target('North 25′', p(0, 25).ra, p(0, 25).dec), target('East 25′', p(25, 0).ra, p(25, 0).dec)]);
    assert.deepStrictEqual(names(turned), ['North 25′']);

    // At the pole every RA is near: 6h and 18h either side of it are both in
    const pole = { raDeg: 0, decDeg: 89.9, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 0 };
    withTargets([target('RA 6h', 6, 89.95), target('RA 18h', 18, 89.95), target('RA 12h', 12, 89.9), target('Dec 89', 0, 89)]);
    assert.deepStrictEqual(names(pole), ['RA 12h', 'RA 18h', 'RA 6h']);
});

test('an object in several catalogues is one marker, labeled with its designations, the shortest first', () => {
    const frame = { raDeg: 21.07 * 15, decDeg: -11.363, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 0 };
    withTargets([
        target('C 55', 21.07, -11.363, { other: 'NGC 7009, PK 37-34.1', mag: '8.0', size_max: '0.7' }),
        target('NGC 7009', 21.07, -11.363, { other: 'PK 37-34.1, C 55', mag: '8.0', size_max: '0.7' }),
        // Aliases of each other but 4′ apart: two objects
        target('NGC 7010', 21.07, -11.30, { other: 'NGC 7011' }),
        target('NGC 7011', 21.074, -11.25, { other: 'NGC 7010' }),
    ]);
    const objects = FOVAnnotation.targetDatabaseLayer.objectsIn(frame);
    assert.deepStrictEqual(plain(objects.map(o => o.label).sort()), ['C 55 / NGC 7009', 'NGC 7010', 'NGC 7011']);
    const saturn = objects.find(o => o.label === 'C 55 / NGC 7009');
    assert.deepStrictEqual(plain(saturn),
        { ra: 21.07, dec: -11.363, label: 'C 55 / NGC 7009', sizeArcmin: 0.7, kind: 'GALXY', mag: 8, names: ['C 55', 'NGC 7009'] });
    // No size or magnitude in the data: null, not 0
    const bare = objects.find(o => o.label === 'NGC 7010');
    assert.strictEqual(bare.sizeArcmin, null);
    assert.strictEqual(bare.mag, null);
});

test('labels go to the current target and the objects above a cut-off that grows with the frame, up to the limit', () => {
    const frame = { raDeg: 150, decDeg: 20, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 0 };
    const p = (e, n) => at(frame, e, n);
    const targets = [];
    for (let i = 0; i < APP_CONFIG.FOV_ANNOTATION_MAX_MARKERS + 50; i++) {
        const { ra, dec } = p((i % 50) - 25, Math.floor(i / 50) - 5);
        targets.push(target(`Faint ${i}`, ra, dec, { mag: '16', size_max: '0.5' }));
    }
    targets.push(target('Current', p(1, 1).ra, p(1, 1).dec));                       // no size, no magnitude
    targets.push(target('Large', p(5, 5).ra, p(5, 5).dec, { size_max: '3' }));     // over 3% of 60′
    // Smaller than the faint ones, but over the magnitude cut-off of 12 for 1°
    targets.push(target('Bright', p(-5, 5).ra, p(-5, 5).dec, { mag: '10.5', size_max: '0.4' }));
    withTargets(targets);

    const objects = FOVAnnotation.annotate(frame, 'Current');
    assert.strictEqual(objects.length, APP_CONFIG.FOV_ANNOTATION_MAX_MARKERS);
    assert.deepStrictEqual(plain(objects.slice(0, 2).map(o => [o.label, o.current, o.labeled])), [['Current', true, true], ['Large', false, true]]);
    assert.deepStrictEqual(plain(objects.filter(o => o.labeled).map(o => o.label)), ['Current', 'Large', 'Bright']);
    // Placed in the frame in arcminutes, x right (west) and y down (south)
    const large = objects[1];
    assert.ok(Math.abs(large.frameX + 5) < 1e-6 && Math.abs(large.frameY + 5) < 1e-6, `${large.frameX}, ${large.frameY}`);

    // Four times the frame: 3′ is under 3% of it, and mag 10.5 fainter than its cut-off of 10
    const wide = { ...frame, tanWidthArcmin: 240, tanHeightArcmin: 160 };
    assert.deepStrictEqual(plain(FOVAnnotation.annotate(wide, null).filter(o => o.labeled).map(o => o.label)), []);

    // Never more labels than the limit
    withTargets(targets.map(t => ({ ...t, size_max: '10' })));
    assert.strictEqual(FOVAnnotation.annotate(frame, null).filter(o => o.labeled).length, APP_CONFIG.FOV_ANNOTATION_MAX_LABELS);
});

// A context that records what is drawn
const recordingCtx = () => {
    const drawn = { arcs: 0, labels: [], colors: new Set() };
    const ctx = new Proxy({
        arc() { drawn.arcs++; },
        fillText(text) { drawn.labels.push(text); },
        measureText: text => ({ width: text.length * 6 }),
    }, {
        get: (obj, key) => key in obj ? obj[key] : () => {},
        set: (obj, key, value) => {
            if (['fillStyle', 'strokeStyle'].includes(key)) drawn.colors.add(value);
            obj[key] = value;
            return true;
        },
    });
    return { ctx, drawn };
};

test('Annotate draws in the theme\'s colors, and leaves out a label that would cover one before it', () => {
    const { ctx, drawn } = recordingCtx();
    const saved = { ctx: FOVCanvas.ctx, colors: FOVCanvas.colors, width: FOVCanvas.width, height: FOVCanvas.height };
    try {
        Object.assign(FOVCanvas, { ctx, width: 300, height: 200,
            colors: { annotation: 'theme-annotation', annotationCurrent: 'theme-current', annotationHalo: 'theme-halo' } });
        const obj = (label, frameX, frameY, extra) => ({ label, frameX, frameY, sizeArcmin: 1, current: false, labeled: true, ...extra });
        FOVCanvas.drawAnnotations([
            obj('Current', 0, 0, { current: true }),
            obj('Neighbour', 0, 0.2),            // over Current's label
            obj('Apart', -60, 40),
            obj('Small', 30, -30, { labeled: false }),
        ], 2);
        assert.strictEqual(drawn.arcs, 4);
        assert.deepStrictEqual(drawn.labels, ['Current', 'Apart']);
        assert.deepStrictEqual([...drawn.colors].sort(), ['theme-annotation', 'theme-current', 'theme-halo']);
    } finally {
        Object.assign(FOVCanvas, saved);
    }
});

test('Annotate is remembered, and unticked draws nothing', async () => {
    // The setting is saved with the others, off until ticked
    const writes = [];
    context.DBManager = { put: async (store, record) => writes.push(record.data.fovAnnotate) };
    assert.strictEqual(SettingsManager.getFovAnnotate(), false);
    await SettingsManager.setFovAnnotate(true);
    assert.deepStrictEqual(writes, [true]);
    assert.strictEqual(SettingsManager.getFovAnnotate(), true);

    // The checkbox shows it on the next visit, and ticking it off saves that
    const elements = {};
    const element = () => ({ checked: false, value: '', dataset: {}, style: {}, listeners: {},
        classList: { add() {}, remove() {}, toggle() {} }, querySelectorAll: () => [], querySelector: () => element(),
        setAttribute() {}, getAttribute: () => null, removeAttribute() {}, contains: () => false,
        addEventListener(type, handler) { this.listeners[type] = handler; } });
    context.document = { getElementById: id => (elements[id] ??= element()), querySelector: () => null,
        addEventListener() {}, removeEventListener() {} };
    context.window = { addEventListener() {}, removeEventListener() {} };
    const saved = { ...FOVView };
    const savedCanvasInit = FOVCanvas.init;
    const rendered = [];
    const savedRender = FOVCanvas.render;
    FOVCanvas.init = () => {};
    FOVCanvas.render = (fovData, target, annotations) => rendered.push(annotations);
    Object.assign(FOVView, { populateTelescopeDropdown() {}, populateSensorDropdown() {}, syncSelections() {},
        showActualModeCoords() {}, applyTargetInViewState() {} });
    try {
        FOVView.init();
        assert.strictEqual(elements['fov-annotate'].checked, true);
        assert.strictEqual(FOVView.annotate, true);

        withTargets([target('M 31', 0.712, 41.27, { size_max: '190' })]);
        FOVView.currentTarget = { object: 'M 31', ra: 0.712, dec: 41.27 };
        FOVView.lastFOVData = { tanWidthArcmin: 60, tanHeightArcmin: 40 };
        FOVView.drawActual(FOVView.lastFOVData);
        assert.deepStrictEqual(plain(rendered.pop().map(o => [o.label, o.current, o.labeled])), [['M 31', true, true]]);

        await elements['fov-annotate'].listeners.change({ target: { checked: false } });
        assert.deepStrictEqual(plain(rendered.pop()), [], 'unticked: no annotations drawn');
        assert.deepStrictEqual(writes, [true, false]);
        assert.strictEqual(SettingsManager.getFovAnnotate(), false);
    } finally {
        Object.assign(FOVView, saved);
        FOVCanvas.init = savedCanvasInit;
        FOVCanvas.render = savedRender;
    }
});
