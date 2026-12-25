/**
 * asteroids.test.js
 * The asteroids in a field (Issue #531): the orbits file, the search against
 * each asteroid's own track, magnitudes, the magnitude limit, asking JPL for
 * newer orbits, the check of a target, a session's times, and the track in the
 * Viewfinder.
 *
 * The orbits are the Minor Planet Center's from fixtures/mpc/ (see
 * minor-planet.test.js), and copies of them that are elsewhere.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const NOW = '2026-12-25T00:00:00Z';
const DAY_MS = 86400000;
const stored = {};
let invoke = async () => { throw new Error('no desktop app'); };
const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/ui-manager.js',
    'js/utils-time.js',
    'js/utils-html.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/astro-asteroid.js',
    'js/minor-planet-orbits.js',
    'js/asteroid-orbits.js',
    'js/fov-calculations.js',
    'js/daily-visibility-calculations.js',
    'js/fov-hips.js',
    'js/fov-annotation.js',
    'js/fov-controller.js',
    'js/seqplan-calculations.js',
    'js/time-input.js',
    'js/asteroid-check-view.js',
    'js/session-asteroids-view.js',
], [], {
    now: NOW,
    globals: {
        TextDecoder,
        window: { __TAURI__: { core: { invoke: (...args) => invoke(...args) } } },
        localStorage: {
            getItem: key => stored[key] ?? null,
            setItem: (key, value) => { stored[key] = value; },
        },
    },
});
const app = get(context, `({ APP_CONFIG, MinorPlanetOrbits, AsteroidOrbits, AsteroidCheck, SessionAsteroids, FOVCalculations,
    FOVView, FOVAnnotation,
    asteroidOrbitTable, asteroidCandidates, findAsteroidsInField, getAsteroidMagnitude, getMagnitudeLimit,
    getDarkestSkyMag, getMinorPlanetPosition, getMinorPlanetTrack, getAngularSeparation, getMoonPosition })`);

const orbitOf = name => app.MinorPlanetOrbits.parse(require(`./fixtures/mpc/get-orb-${name}.json`));
const CERES = orbitOf('ceres');
const VESTA = orbitOf('vesta');
const APOPHIS = orbitOf('apophis');
const ASTEROIDS = [
    { name: '1 Ceres', elements: CERES, H: 3.34, G: 0.12 },
    { name: '4 Vesta', elements: VESTA, H: 3.25, G: 0.32 },
    { name: '99942 Apophis', elements: APOPHIS, H: 19.09, G: 0.24 },
    // Half a degree behind Ceres in its orbit, and much fainter
    { name: '2026 AB12', elements: { ...CERES, meanAnomaly: CERES.meanAnomaly - 0.5 }, H: 12, G: 0.15 },
];

/** The file src-tauri/src/commands/asteroids.rs writes */
function orbitsFile(asteroids, epochJD = 2461200.5) {
    const names = Buffer.from(asteroids.map(a => a.name).join(''));
    const header = Buffer.alloc(32);
    header.write('AXASTER1');
    header.writeUInt32LE(asteroids.length, 8);
    header.writeUInt32LE(names.length, 12);
    header.writeDoubleLE(epochJD, 16);
    header.writeDoubleLE(Date.parse(NOW), 24);
    const column = (Type, value) => Buffer.from(Type.from(asteroids, value).buffer);
    let end = 0;
    const file = Buffer.concat([
        header,
        ...['epochJD', 'e', 'a', 'i', 'node', 'argperi', 'meanAnomaly'].map(k => column(Float64Array, a => a.elements[k])),
        column(Float32Array, a => a.H),
        column(Float32Array, a => a.G),
        column(Uint32Array, a => (end += Buffer.byteLength(a.name))),
        names,
    ]);
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}

const orbits = app.AsteroidOrbits.parse(orbitsFile(ASTEROIDS));
const table = app.asteroidOrbitTable(orbits);
const START = 2461400.6;
const END = START + 3 / 24;
const at = (elements, jd) => app.getMinorPlanetPosition(elements, jd, SITES.home);
const search = (field, start = START, end = END, maxMagnitude = 25) =>
    app.findAsteroidsInField(orbits, table, field, start, end, SITES.home, maxMagnitude);
const names = found => Array.from(found, f => orbits.name(f.index));

test('the orbits file is read as it was written', () => {
    assert.strictEqual(orbits.count, 4);
    assert.strictEqual(orbits.epochJD, 2461200.5);
    assert.strictEqual(orbits.downloadedAt, Date.parse(NOW));
    assert.deepStrictEqual([0, 1, 2, 3].map(orbits.name), ASTEROIDS.map(a => a.name));
    assert.strictEqual(orbits.meanAnomaly[1], VESTA.meanAnomaly);
    assert.strictEqual(orbits.G[1], Math.fround(0.32));
    assert.strictEqual(app.AsteroidOrbits.parse(new ArrayBuffer(0)), null);
    assert.throws(() => app.AsteroidOrbits.parse(new ArrayBuffer(64)), /isn't one this Astryx reads/);
});

test('an asteroid is found where its own track has it, at any time of the year', () => {
    for (let start = 2461000.6; start < 2461800; start += 37) {
        const end = start + 4 / 24;
        for (const { name, elements } of ASTEROIDS) {
            const { ra, dec } = at(elements, start + 1 / 24);
            const found = search({ ra, dec, radiusDeg: 0.05 }, start, end, 40);
            assert.ok(names(found).includes(name), `${name} at ${start}`);
        }
    }
});

test('the closest distance, the times in the field and the speed are the track\'s', () => {
    // A field Ceres leaves: centred on where it is at the start
    const { ra, dec } = at(CERES, START);
    const end = START + 0.5;
    const moved = app.getAngularSeparation(ra, dec, at(CERES, end).ra, at(CERES, end).dec);
    const [ceres] = search({ ra, dec, radiusDeg: moved / 2 }, START, end);
    assert.strictEqual(orbits.name(ceres.index), '1 Ceres');
    assert.ok(ceres.closestDeg < 1e-6 && ceres.closestJD === START);
    assert.strictEqual(ceres.fromJD, START);
    assert.ok(Math.abs(ceres.toJD - (START + 0.25)) < 0.02, 'gone about halfway through');
    assert.ok(Math.abs(ceres.arcsecPerHour - moved * 3600 / 12) < 2, `${ceres.arcsecPerHour}″ an hour`);
    assert.strictEqual(ceres.approximate, false);
});

test('an asteroid outside the field, or too faint, isn\'t listed', () => {
    const { ra, dec } = at(CERES, START);
    const away = { ra, dec: dec + 1, radiusDeg: 0.5 };
    assert.ok(!names(search(away)).includes('1 Ceres'));
    const wide = { ra, dec, radiusDeg: 3 };
    assert.deepStrictEqual(names(search(wide)), ['1 Ceres', '2026 AB12'], 'brightest first');
    assert.deepStrictEqual(names(search(wide, START, END, 12)), ['1 Ceres']);
});

test('magnitudes follow the H, G system', () => {
    // Fully lit at 1 AU from both: the absolute magnitude itself
    assert.ok(Math.abs(app.getAsteroidMagnitude(10, 0.15, 1, 1, 0) - 10) < 1e-6);
    // Five times the distance product: 5 log 5 fainter, still fully lit
    assert.ok(Math.abs(app.getAsteroidMagnitude(10, 0.15, 5, 4, 1) - (10 + 5 * Math.log10(20))) < 1e-6);
    // At 20° phase with G 0.15, about 1 magnitude dimmer
    const distance = 2 * Math.cos(20 * Math.PI / 180);
    const dimming = app.getAsteroidMagnitude(0, 0.15, 1, distance, 1) - 5 * Math.log10(distance);
    assert.ok(dimming > 0.9 && dimming < 1.2, `${dimming}`);
});

test('the magnitude limit is as worked out in the issue, and moves the right way', () => {
    const limit = (apertureMm, focalLength, exposureS, skyMag = 20.8) => app.getMagnitudeLimit({
        apertureMm, exposureS, skyMag, arcsecPerPixel: 206.265 * 3.76 / focalLength });
    // The issue's table, to the nearest half: 60mm f/6 and 115mm f/7 with 3.76µm pixels under Bortle 4
    const close = (value, expected) => assert.ok(Math.abs(value - expected) < 0.15, `${value}, not ${expected}`);
    close(limit(60, 360, 300), 18.5);
    close(limit(115, 805, 300), 19.5);
    close(limit(60, 360, 30), 17);
    close(limit(115, 805, 30), 18);
    assert.ok(limit(60, 360, 300, 18) < limit(60, 360, 300) - 0.5, 'a bright sky shows less');
});

test('the sky is the location\'s Bortle class without the Moon, and brighter near it', () => {
    const { ra, dec } = app.getMoonPosition(START);
    const location = { ...SITES.home, bortle: 4 };
    const far = [ra + 12, -dec];
    let moonless = null;
    let moonlit = null;
    for (let n = 0; n < 24; n++) {
        const start = START + n / 24;
        const sky = app.getDarkestSkyMag(ra + 1, dec, start, start + 1 / 24, location);
        if (sky === 20.8) moonless = sky; else moonlit = sky;
        assert.ok(app.getDarkestSkyMag(...far, start, start + 1 / 24, location) <= 20.8);
    }
    assert.strictEqual(moonless, 20.8);
    assert.ok(moonlit < 20.8);
});

test('JPL is asked for its epoch once in a while, and a newer one is offered until it is downloaded', async () => {
    let asked = 0;
    invoke = async () => { asked++; return 2461400.5; };
    assert.strictEqual(app.AsteroidOrbits.newerEpoch(orbits), null, 'never asked');
    assert.strictEqual(await app.AsteroidOrbits.checkForNewer(), null);
    assert.strictEqual(await app.AsteroidOrbits.checkForNewer(), null);
    assert.strictEqual(asked, 1);
    assert.strictEqual(app.AsteroidOrbits.newerEpoch(orbits), 2461400.5);
    assert.strictEqual(app.AsteroidOrbits.newerEpoch({ epochJD: 2461400.5 }), null);

    const key = app.APP_CONFIG.ASTEROID_EPOCH_KEY;
    stored[key] = JSON.stringify({ epochJD: 2461400.5, checkedAt: Date.parse(NOW) - 30 * DAY_MS });
    invoke = async () => { throw new Error('offline'); };
    assert.strictEqual(await app.AsteroidOrbits.checkForNewer(), 'offline');
    assert.strictEqual(app.AsteroidOrbits.newerEpoch(orbits), 2461400.5, 'what it said last time stands');
});

test('a target\'s check uses its own exposure and leaves out the minor planet being imaged', () => {
    const telescope = { focalLength: 360, aperture: 60, multiplier: 1 };
    const sensor = { resolutionX: 3008, resolutionY: 3008, pixelSizeX: 3.76, pixelSizeY: 3.76 };
    const radius = app.FOVCalculations.getCornerRadiusDegrees(telescope, sensor);
    assert.ok(Math.abs(radius - 1.273) < 0.002, `${radius}`);
    const track = app.getMinorPlanetTrack(CERES, SITES.home);
    const check = target => app.AsteroidCheck._checkTarget(
        { imagingStartJD: START, imagingEndJD: END, exposureTime: 300, ...target },
        orbits, table, { telescope, sensor }, SITES.home);

    const { ra, dec } = track(START);
    const fixed = check({ ra, dec, body: null });
    assert.deepStrictEqual(Array.from(fixed.found, f => f.name), ['1 Ceres', '2026 AB12']);
    assert.ok(fixed.limit > check({ ra, dec, body: null, exposureTime: 30 }).limit + 1);

    const ceres = { object: 'MP 1', common: 'Ceres', type: 'MPLAN' };
    const own = check({ ra: track, dec: null, body: ceres });
    assert.deepStrictEqual(Array.from(own.found, f => f.name), ['2026 AB12']);
});

test('a session is checked between its times, from dusk for as long as its subs took, with its own equipment', () => {
    const telescope = { focalLength: 360, aperture: 60, multiplier: 1 };
    const sensor = { resolutionX: 3008, resolutionY: 3008, pixelSizeX: 3.76, pixelSizeY: 3.76 };
    context.DataManager = {
        getLocation: name => name === 'Home' ? SITES.home : undefined,
        getImagingTelescopes: () => ({ '60mm': telescope }),
        getImagingSensors: () => ({ 533: sensor }),
    };
    const { SessionAsteroids: view } = app;
    const session = { id: 1, date: '2026-01-15', location: 'Home', telescope: '60mm', sensor: '533', subLength: 300, numExposures: 24 };
    view.session = session;
    view._targets = [{ name: 'M 44', ra: 8.67, dec: 19.67, body: null }];
    view._targetName = 'M 44';
    view._night = get(context, 'SeqPlanCalculations').calculateSessionTiming(session.date, SITES.home);
    const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

    view._times = view._defaultTimes(session, SITES.home);
    assert.ok(Math.abs(minutes(view._times.end) - minutes(view._times.start) - 120) <= 1, JSON.stringify(view._times));
    const [target] = view._request().targets;
    assert.ok(Math.abs((target.imagingEndJD - target.imagingStartJD) * 1440 - 120) <= 1);
    assert.strictEqual(target.exposureTime, 300);

    // Across midnight; to dawn at most; and an end before the start is no stretch
    view._times = { start: '23:30', end: '01:15' };
    const [across] = view._request().targets;
    assert.ok(Math.abs((across.imagingEndJD - across.imagingStartJD) * 1440 - 105) < 0.01);
    assert.ok(minutes(view._defaultTimes({ ...session, numExposures: 1000 }, SITES.home).end) < 8 * 60);
    view._times = { start: '01:15', end: '23:30' };
    assert.strictEqual(view._request(), null);
    assert.match(view._missing(), /24-hour/);

    view._times = { start: '23:30', end: '01:15' };
    view.session = { ...session, telescope: 'Sold' };
    assert.match(view._missing(), /telescope and sensor/);
    view.session = { ...session, location: 'Gone' };
    assert.match(view._missing(), /Locations/);
});

test('the Viewfinder opened on an asteroid has its track, from the first sub to the last, until another target or night', () => {
    context.VisibilityTargets = { setCurrentTarget() {} };
    context.window.location = {};
    const { FOVView: view } = app;
    const place = app.getMinorPlanetTrack(CERES, SITES.home);
    const middleJD = (START + END) / 2;
    const night = '2026-01-15';
    const target = { object: 'M 44', ra: place(middleJD).ra, dec: place(middleJD).dec };
    const open = () => view.openOnAsteroid(target, { date: night, location: SITES.home, middleJD },
        { name: '1 Ceres', magnitude: 8.84, arcsecPerHour: 31.2, elements: CERES, fromJD: START, toJD: END });
    open();
    const { track, text } = view._asteroid;
    assert.ok(Math.abs(track[0].ra - place(START).ra) < 1e-9 && Math.abs(track.at(-1).dec - place(END).dec) < 1e-9);
    assert.ok(text.startsWith(`1 Ceres, magnitude 8.8, ${track[0].label} – ${track.at(-1).label}`), text);
    assert.strictEqual(view.skyTime(SITES.home, night).jd, middleJD, 'planets are placed at the middle of the time');

    const frame = { raDeg: target.ra * 15, decDeg: target.dec, tanWidthArcmin: 100, tanHeightArcmin: 100, angleDeg: 0 };
    const drawn = app.FOVAnnotation.asteroidIn(frame, view._asteroid);
    assert.ok(drawn.endsMarked && drawn.labeled && drawn.track.length === track.length);
    assert.ok(Math.hypot(drawn.frameX, drawn.frameY) < 5, 'named by the middle of the track');
    assert.strictEqual(app.FOVAnnotation.asteroidIn({ ...frame, decDeg: target.dec - 5 }, view._asteroid), null);

    context.DataManager = { getLocation: () => SITES.home };
    view.placeTarget(target);
    assert.ok(view._asteroid, 'kept on the same target and night');
    view.placeTarget({ object: 'M 45', ra: 3.79, dec: 24.1 });
    assert.strictEqual(view._asteroid, null);
});
