/**
 * viewfinder-annotation.test.js
 * Viewfinder Annotate: the target database's objects in the frame, merged,
 * ordered, chosen and drawn (Issue #465).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/settings-manager.js', 'js/dropdown.js', 'js/utils-time.js',
    'js/astro-core.js', 'js/astro-target.js', 'js/fov-calculations.js', 'js/fov-canvas.js', 'js/fov-hips.js',
    'js/fov-annotation.js', 'js/fov-controller.js']);
const { APP_CONFIG, FOVAnnotation, FOVCanvas, FOVView, SettingsManager } =
    get(context, '({ APP_CONFIG, FOVAnnotation, FOVCanvas, FOVView, SettingsManager })');
// FOVView.init sets and wires the night's date box (Issue #469); its own tests are date-input.test.js
context.DateInput = { set() {}, attach() {}, attachStepButtons() {} };
context.VisibilityTargets = { currentTarget: null, loadLastTarget() {} };

const rad = Math.PI / 180;
// A catalogue record as the CSV parser leaves it: RA and Dec numbers, the rest strings
const target = (object, ra, dec, extra = {}) =>
    ({ object, ra, dec, type: 'GALXY', mag: '', size_max: '', size_min: '', other: '', ...extra });
const withTargets = targets => {
    context.DataManager = { getTargets: () => targets, twinKey: t => t.group ?? t.object };
};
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
        target('C 55', 21.07, -11.363, { group: 'NGC 7009', mag: '8.0', size_max: '0.7', size_min: '0.4', pos_angle: 80 }),
        target('NGC 7009', 21.07, -11.363, { group: 'NGC 7009', mag: '8.0', size_max: '0.7', size_min: '0.4', pos_angle: 80 }),
        // Twins (Issue #477) but 4′ apart: two objects
        target('NGC 7010', 21.07, -11.30, { group: 'NGC 7010' }),
        target('NGC 7011', 21.074, -11.25, { group: 'NGC 7010' }),
        // Named in each other's Other but not twins: two objects
        target('NGC 7012', 21.07, -11.2, { other: 'NGC 7013' }),
        target('NGC 7013', 21.07, -11.2, { other: 'NGC 7012' }),
    ]);
    const objects = FOVAnnotation.targetDatabaseLayer.objectsIn(frame);
    assert.deepStrictEqual(plain(objects.map(o => o.label).sort()), ['C 55 / NGC 7009', 'NGC 7010', 'NGC 7011', 'NGC 7012', 'NGC 7013']);
    const saturn = objects.find(o => o.label === 'C 55 / NGC 7009');
    assert.deepStrictEqual(plain(saturn),
        { ra: 21.07, dec: -11.363, label: 'C 55 / NGC 7009', sizeArcmin: 0.7, minArcmin: 0.4, posAngle: 80, kind: 'GALXY', mag: 8, names: ['C 55', 'NGC 7009'] });
    // No size or magnitude in the data: null, not 0
    const bare = objects.find(o => o.label === 'NGC 7010');
    assert.strictEqual(bare.sizeArcmin, null);
    assert.strictEqual(bare.mag, null);
});

test('the current target comes first, then the larger, then the brighter', () => {
    const frame = { raDeg: 150, decDeg: 20, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 0 };
    const p = (e, n) => at(frame, e, n);
    withTargets([
        target('Bright', p(-5, 5).ra, p(-5, 5).dec, { mag: '9', size_max: '0.4' }),
        target('Faint', p(-8, 5).ra, p(-8, 5).dec, { mag: '15', size_max: '0.4' }),
        target('Bare', p(8, -5).ra, p(8, -5).dec),                                   // no size, no magnitude
        target('Current', p(1, 1).ra, p(1, 1).dec),
        target('Large', p(5, 5).ra, p(5, 5).dec, { mag: '14', size_max: '3' }),
    ]);
    const objects = FOVAnnotation.annotate(frame, 'Current');
    assert.deepStrictEqual(plain(objects.map(o => [o.label, o.current])),
        [['Current', true], ['Large', false], ['Bright', false], ['Faint', false], ['Bare', false]]);
    // Placed in the frame in arcminutes, x right (west) and y down (south)
    const large = objects[1];
    assert.ok(Math.abs(large.frameX + 5) < 1e-6 && Math.abs(large.frameY + 5) < 1e-6, `${large.frameX}, ${large.frameY}`);
});

test('the choices part the total in four, from the current target alone to all', () => {
    const offered = (total, maxStep) => plain(FOVAnnotation.choices(total, maxStep).map(c => c.all ? 'All' : c.count));
    assert.deepStrictEqual(offered(72), [1, 18, 36, 54, 'All']);
    assert.deepStrictEqual(offered(50), [1, 13, 25, 38, 'All']);
    // Few objects: each count once
    assert.deepStrictEqual(offered(3), [1, 2, 'All']);
    assert.deepStrictEqual(offered(1), ['All']);
    assert.deepStrictEqual(offered(0), ['All']);
    // Names no further than the circles
    assert.deepStrictEqual(offered(72, 2), [1, 18, 36]);
    // A count two steps share is the lower step's; the total, the last step's
    assert.deepStrictEqual(plain(FOVAnnotation.choices(3).map(c => c.step)), [0, 2, 4]);
});

test('the chosen steps circle and name the first objects', () => {
    const objects = Array.from({ length: 72 }, (_, i) => ({ label: `O ${i}` }));
    const chosen = FOVAnnotation.choose(objects, 2, 1);
    assert.strictEqual(chosen.length, 36);
    assert.strictEqual(chosen.filter(o => o.labeled).length, 18);
    assert.ok(chosen.slice(0, 18).every(o => o.labeled));
    // Step 0: the current target alone, named; never more names than circles
    assert.deepStrictEqual(plain(FOVAnnotation.choose(objects, 0, 4)), [{ label: 'O 0', labeled: true }]);
    assert.deepStrictEqual(plain(FOVAnnotation.choose([], 4, 4)), []);
});

// A context that records what is drawn
const recordingCtx = () => {
    const drawn = { arcs: 0, ellipses: [], labels: [], colors: new Set() };
    const ctx = new Proxy({
        arc() { drawn.arcs++; },
        ellipse(x, y, rx, ry, rotation) { drawn.ellipses.push({ rx, ry, rotation }); },
        fillText(text, x, y) { drawn.labels.push({ text, x, y }); },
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

test('Annotate draws in the theme\'s colors, and puts each name where it covers no other name or circle, or leaves it out', () => {
    const { ctx, drawn } = recordingCtx();
    const saved = { ctx: FOVCanvas.ctx, colors: FOVCanvas.colors, width: FOVCanvas.width, height: FOVCanvas.height };
    try {
        Object.assign(FOVCanvas, { ctx, width: 300, height: 200,
            colors: { annotation: 'theme-annotation', annotationCurrent: 'theme-current', annotationHalo: 'theme-halo' } });
        const obj = (label, frameX, frameY, extra) => ({ label, frameX, frameY, sizeArcmin: 1, current: false, labeled: true, axis: null, ...extra });
        FOVCanvas.drawAnnotations([
            obj('Current', 0, 0, { current: true }),
            obj('Neighbour', 0, 0.2),            // its right is Current's name: it goes elsewhere
            obj('Crowded', 0, 0.4),              // and this one somewhere else again
            obj('A designation far too long to fit the view anywhere at all', 40, 20),
            obj('Small', 30, -30, { labeled: false }),
        ], 2);
        assert.strictEqual(drawn.arcs, 5);
        assert.deepStrictEqual(drawn.labels.map(l => l.text), ['Current', 'Neighbour', 'Crowded']);
        // Each name's box (6 px a letter, 11 px high, centered on y) is in the view and covers no other
        const boxes = drawn.labels.map(({ text, x, y }) => ({ x, y: y - 5.5, w: text.length * 6, h: 11 }));
        for (const [i, box] of boxes.entries()) {
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 300 && box.y + box.h <= 200, `name ${i} in the view`);
            for (const other of boxes.slice(i + 1)) {
                assert.ok(!(box.x < other.x + other.w && other.x < box.x + box.w && box.y < other.y + other.h && other.y < box.y + box.h),
                    `names ${JSON.stringify(box)} and ${JSON.stringify(other)} overlap`);
            }
        }
        assert.deepStrictEqual([...drawn.colors].sort(), ['theme-annotation', 'theme-current', 'theme-halo']);

        // An object with a position angle is an ellipse along its axis (Issue #467)
        FOVCanvas.drawAnnotations([obj('Galaxy', 0, 0, { sizeArcmin: 10, minArcmin: 4, axis: 1 })], 2);
        assert.deepStrictEqual(drawn.ellipses, [{ rx: 10, ry: 4, rotation: 1 }]);

        // The current target's name is drawn even with no room for it, beside its circle's center
        drawn.labels.length = 0;
        FOVCanvas.drawAnnotations([obj('A designation far too long to fit the view anywhere at all', 0, 0, { current: true, sizeArcmin: 300 })], 2);
        assert.strictEqual(drawn.labels.length, 1);
    } finally {
        Object.assign(FOVCanvas, saved);
    }
});

test('An object with a position angle and both sizes is placed with its axis in the frame; any other has none (Issue #467)', () => {
    const frame = { raDeg: 150, decDeg: 30, tanWidthArcmin: 60, tanHeightArcmin: 40, angleDeg: 30 };
    withTargets([
        target('NGC 1', 10, 30, { size_max: '5', size_min: '2', pos_angle: 0 }),
        target('NGC 2', 10.005, 30.1, { size_max: '5', size_min: '2', pos_angle: null }),
        target('NGC 3', 9.995, 29.9, { size_max: '5', size_min: '', pos_angle: 40 }),
    ]);
    const byLabel = Object.fromEntries(FOVAnnotation.annotate(frame, null).map(o => [o.label, o.axis]));
    // North, −90° on the canvas, turned 30° the other way by the camera
    assert.ok(Math.abs(byLabel['NGC 1'] / rad + 120) < 0.01, byLabel['NGC 1'] / rad);
    assert.strictEqual(byLabel['NGC 2'], null);
    assert.strictEqual(byLabel['NGC 3'], null);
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
    // init() opens on tonight at the selected location (Issue #469)
    const savedDataManager = context.DataManager;
    context.DataManager = { ...savedDataManager, getLocation: () => null };
    const saved = { ...FOVView };
    const savedCanvasInit = FOVCanvas.init;
    const rendered = [];
    const savedRender = FOVCanvas.render;
    FOVCanvas.init = () => {};
    FOVCanvas.render = (fovData, annotations) => rendered.push(annotations);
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
        assert.strictEqual(elements['fov-annotate-count'].textContent, '1 target in view');
        assert.strictEqual(elements['fov-annotate-circles-label'].textContent, 'All');

        // Circle a half and name a quarter of what's in view, remembered as steps
        withTargets(Array.from({ length: 8 }, (_, i) => target(`NGC ${i}`, 0.712, 41.27 + i * 0.01, { size_max: String(8 - i) })));
        FOVView.currentTarget = { object: 'NGC 0', ra: 0.712, dec: 41.27 };
        const stepWrites = [];
        context.DBManager = { put: async (store, record) =>
            stepWrites.push([record.data.fovAnnotateCircleStep, record.data.fovAnnotateNameStep]) };
        await FOVView.setAnnotateSteps(2, 1);
        assert.deepStrictEqual(plain(rendered.pop().map(o => [o.label, o.labeled])),
            [['NGC 0', true], ['NGC 1', true], ['NGC 2', false], ['NGC 3', false]]);
        assert.deepStrictEqual(stepWrites, [[2, 1]]);
        assert.strictEqual(elements['fov-annotate-count'].textContent, '8 targets in view');
        assert.strictEqual(elements['fov-annotate-names-label'].textContent, '2');
        // Names offer no more than the circles
        assert.strictEqual((elements['fov-annotate-names-menu'].innerHTML.match(/data-step/g) ?? []).length, 3);

        // Copy visible targets: the circled ones' names, one a line
        let copied = null;
        context.navigator = { clipboard: { writeText: async text => { copied = text; } } };
        context.UIManager = { showToast() {} };
        await FOVView.copyAnnotated();
        assert.strictEqual(copied, 'NGC 0\nNGC 1\nNGC 2\nNGC 3\n');
        context.DBManager = { put: async (store, record) => writes.push(record.data.fovAnnotate) };

        await elements['fov-annotate'].listeners.change({ target: { checked: false } });
        assert.deepStrictEqual(plain(rendered.pop()), [], 'unticked: no annotations drawn');
        assert.deepStrictEqual(writes, [true, false]);
        assert.strictEqual(SettingsManager.getFovAnnotate(), false);
    } finally {
        Object.assign(FOVView, saved);
        FOVCanvas.init = savedCanvasInit;
        FOVCanvas.render = savedRender;
        context.DataManager = savedDataManager;
    }
});

test('Planets and minor planets in the frame are marked where they are at its time, named, with their tracks; fixed targets alongside (Issue #465)', () => {
    const frame = { raDeg: 8, decDeg: 0.6, tanWidthArcmin: 48, tanHeightArcmin: 48, angleDeg: 0 };
    const near = at(frame, 5, 2);
    // A stand-in orbit: 1′ east an hour from the time, each planet at its own place
    const placedAt = { Saturn: at(frame, 0, 0), 'MP 134340': at(frame, -10, 10), Mars: { ra: 12, dec: 0 }, '2026 AB12': at(frame, 8, -8) };
    context.MinorPlanetOrbits = {
        isFromCheck: t => Boolean(t?.elements),
        needsOrbit: t => t.type === 'MPLAN',
        designation: t => t.object.replace(/^MP /, ''),
        monthsPastEpoch: t => (t.object === 'MP 134340' ? 38 : null),
        asteroidNumber: name => name.match(/^\d+(?= )/)?.[0] ?? null,
        positionOf: t => (t.object === 'MP 1' ? null : { ra: jd => ({ ra: placedAt[t.object].ra + (jd - 100) / 15 / 60 / 24 * 24, dec: placedAt[t.object].dec }) })
    };
    withTargets([
        target('Saturn', 0, 0, { type: 'PLNET', mag: '-0.5', size_max: '0.8' }),
        target('MP 134340', 0, 0, { type: 'MPLAN', common: 'Pluto', mag: '14.4' }),
        target('Mars', 0, 0, { type: 'PLNET' }),                     // elsewhere at the time
        target('MP 1', 0, 0, { type: 'MPLAN', common: 'Ceres' }),    // no orbit saved
        target('NGC 1', near.ra, near.dec, { size_max: '3' }),
    ]);
    const time = { jd: 100, location: null, marks: [{ jd: 99.9, label: '18:00' }, { jd: 100, label: '20:24' }, { jd: 100.1, label: '22:48' }] };

    assert.deepStrictEqual(plain(FOVAnnotation.annotate(frame, 'NGC 1').map(o => o.label)), ['NGC 1'], 'without a time, no moving layer');
    const objects = FOVAnnotation.annotate({ ...frame, time }, 'Saturn');
    assert.deepStrictEqual(plain(objects.map(o => o.label)), ['Saturn', 'Pluto (MP 134340)', 'NGC 1'],
        'the current target, then the moving objects, then the rest');
    const saturn = objects[0];
    assert.strictEqual(saturn.current, true);
    assert.strictEqual(saturn.sizeArcmin, null, 'a track, not a circle of its size');
    assert.deepStrictEqual(plain(saturn.track.map(p => p.label)), ['18:00', '20:24', '22:48']);
    assert.ok(Math.abs(saturn.track[1].frameX) < 1e-6 && Math.abs(saturn.track[1].frameY) < 1e-6, 'its track runs through where it is');
    assert.ok(saturn.track[0].frameX * saturn.track[2].frameX < 0, 'from one side to the other');

    // Pluto is far from its orbit's epoch; opened from the asteroid list, its track is the list's (Issue #552)
    assert.strictEqual(FOVAnnotation.approximateNote(objects).text,
        'Pluto (MP 134340): position approximate, 38 months from the orbit\'s epoch');
    const without = FOVAnnotation.withoutAsteroid(objects, '134340 Pluto');
    assert.deepStrictEqual(plain(without.map(o => o.label)), ['Saturn', 'NGC 1']);
    assert.strictEqual(FOVAnnotation.approximateNote(without), null);
    assert.strictEqual(FOVAnnotation.withoutAsteroid(objects, '2026 AB12').length, 3, 'one without a number hides nothing');

    // An asteroid from the check is drawn while it's the current target (Issue #532)
    context.VisibilityTargets.currentTarget = { object: '2026 AB12', common: '', type: 'MPLAN', ra: null, dec: null, elements: {} };
    const [asteroid] = FOVAnnotation.annotate({ ...frame, time: { ...time } }, '2026 AB12');
    context.VisibilityTargets.currentTarget = null;
    assert.strictEqual(asteroid.label, '2026 AB12');
    assert.ok(asteroid.current && asteroid.track.length === 3);
});

test('The warning for several minor planets names the first, counts the rest and lists them all; the current target has its own (Issue #552)', () => {
    const far = (label, monthsPastEpoch, current = false) => ({ label, monthsPastEpoch, current });
    const note = FOVAnnotation.approximateNote([far('Vesta (MP 4)', 40, true), far('Ceres (MP 1)', 38), far('M 100', undefined), far('Juno (MP 3)', 39)]);
    assert.strictEqual(note.text, 'Ceres (MP 1) and 1 other: positions approximate, up to 39 months from their orbits\' epochs');
    assert.strictEqual(note.full.split('\n').length, 2);
    assert.strictEqual(FOVAnnotation.approximateNote([far('Vesta (MP 4)', 40, true)]), null);
});

test('A track is a circle at each end, a line with a tick and its times; one circle when it\'s short (Issues #465, #531, #561)', () => {
    const { ctx, drawn } = recordingCtx();
    let lines = 0;
    ctx.lineTo = () => { lines++; };
    const saved = { ctx: FOVCanvas.ctx, colors: FOVCanvas.colors, width: FOVCanvas.width, height: FOVCanvas.height };
    try {
        Object.assign(FOVCanvas, { ctx, width: 300, height: 200,
            colors: { annotation: 'theme-annotation', annotationCurrent: 'theme-current', annotationHalo: 'theme-halo' } });
        const moving = (label, length) => ({ label, frameX: 0, frameY: 0, sizeArcmin: null, current: true, labeled: true,
            track: [{ frameX: -length / 2, frameY: 0, label: '18:00' }, { frameX: 0, frameY: 0, label: '23:00' }, { frameX: length / 2, frameY: 0, label: '05:00' }] });
        // Every circle is drawn with its halo; two circles also cut the line out of their insides, once each a pass.
        // 60 px at 2 px an arcminute: two circles, the line (2 segments) and tick (1), each on its halo, and both times
        FOVCanvas.drawAnnotations([moving('Mars', 30)], 2);
        assert.strictEqual(drawn.arcs, 8);
        assert.strictEqual(lines, 6);
        assert.deepStrictEqual(drawn.labels.map(l => l.text).sort(), ['05:00', '18:00', 'Mars']);
        // 20 px: the same, its times too, none over another or the name (Issue #561)
        lines = 0;
        drawn.arcs = 0;
        drawn.labels.length = 0;
        FOVCanvas.drawAnnotations([moving('Jupiter', 10)], 2);
        assert.strictEqual(drawn.arcs, 8);
        assert.strictEqual(lines, 6);
        assert.deepStrictEqual(drawn.labels.map(l => l.text).sort(), ['05:00', '18:00', 'Jupiter']);
        // Any track with two circles, at any angle: its times and name in the view, clear of each other and of the circles
        const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        for (const px of [15, 20, 30, 39, 41, 60]) {
            for (let degrees = 0; degrees < 360; degrees += 5) {
                const [x, y] = [Math.cos(degrees * rad) * px / 4, Math.sin(degrees * rad) * px / 4];
                drawn.labels.length = 0;
                FOVCanvas.drawAnnotations([{ ...moving('Neptune', 0), track: [{ frameX: -x, frameY: -y, label: '18:00' },
                    { frameX: 0, frameY: 0, label: '23:00' }, { frameX: x, frameY: y, label: '05:00' }] }], 2);
                const at = `${px} px at ${degrees}°`;
                assert.deepStrictEqual(drawn.labels.map(l => l.text), ['18:00', '05:00', 'Neptune'], at);
                const boxes = drawn.labels.map(l => ({ x: l.x, y: l.y - 5.5, w: l.text.length * 6, h: 11 }));
                const ends = [-1, 1].map(end => ({ x: 150 + end * 2 * x, y: 100 + end * 2 * y }));
                for (const [i, box] of boxes.entries()) {
                    assert.ok(boxes.slice(i + 1).every(other => !overlap(box, other)), `${at}: ${drawn.labels[i].text} covers another`);
                    const clear = ends.every(end => Math.hypot(Math.max(box.x - end.x, 0, end.x - box.x - box.w),
                        Math.max(box.y - end.y, 0, end.y - box.y - box.h)) > APP_CONFIG.FOV_TRACK_MARK_RADIUS_PX);
                    assert.ok(clear, `${at}: ${drawn.labels[i].text} covers a circle`);
                }
            }
        }
        // 2 px: one circle on its halo, no times
        lines = 0;
        drawn.arcs = 0;
        drawn.labels.length = 0;
        FOVCanvas.drawAnnotations([moving('Saturn', 1)], 2);
        assert.strictEqual(drawn.arcs, 2);
        assert.strictEqual(lines, 0);
        assert.deepStrictEqual(drawn.labels.map(l => l.text), ['Saturn']);
        // No darkness that night, so no track: one circle
        drawn.arcs = 0;
        FOVCanvas.drawAnnotations([{ ...moving('Venus', 1), track: [] }], 2);
        assert.strictEqual(drawn.arcs, 2);
        // An asteroid (Issue #531): both circles, both times, its name and no tick, even 2 px apart
        drawn.arcs = 0;
        drawn.labels.length = 0;
        FOVCanvas.drawAnnotations([{ ...moving('2026 AB12', 1), current: false, endsMarked: true }], 2);
        assert.strictEqual(drawn.arcs, 8);
        assert.strictEqual(lines, 4);
        assert.deepStrictEqual(drawn.labels.map(l => l.text).sort(), ['05:00', '18:00', '2026 AB12']);
    } finally {
        Object.assign(FOVCanvas, saved);
    }
});
