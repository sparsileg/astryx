/**
 * moonlight.test.js
 * The Moon formula of Krisciunas & Schaefer (1991) and the Moon score made
 * from it (Issue #528).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/best-months.js',
    'js/utils-time.js',
    'js/astro-core.js',
    'js/astro-moon.js',
    'js/astro-sun.js',
    'js/astro-target.js',
    'js/astro-minor-planet.js',
    'js/astro-planet.js',
    'js/minor-planet-orbits.js',
    'js/yearly-observability-calculations.js',
], [], { now: '2026-12-24T17:00:00Z' });
const APP_CONFIG = get(context, 'APP_CONFIG');
const f = name => get(context, name);
const lit = phaseAngle => 50 * (1 + Math.cos(phaseAngle * Math.PI / 180));

test('The moonlight matches published values: Yao et al. (2013, arXiv 1304.7107), tables 2 and 3 (Issue #528)', () => {
    // Their fit at Xinglong: K&S with the two scattering terms scaled, and
    // the site's extinction and dark zenith sky
    const latitude = 40.3933, extinction = 0.23, darkZenith = 21.4;
    const saved = { ...APP_CONFIG.MOONLIGHT_MODEL };
    Object.assign(APP_CONFIG.MOONLIGHT_MODEL, { EXTINCTION_MAG: extinction, MIE: saved.MIE * 1.5, MIE_NEAR: saved.MIE_NEAR * 1.5, RAYLEIGH: saved.RAYLEIGH * 0.9 });
    // Altitude at an hour angle (degrees), through getAltitude at a sidereal time of 0h
    const jd = 2460000.5, longitude = -15 * f('getLST')(jd, 0);
    const altitude = (h, dec) => f('getAltitude')(jd, (24 - h / 15) % 24, dec, latitude, longitude);
    const sky = (moon, h, dec) => {
        const targetAltitude = altitude(h, dec);
        const moonlight = f('getMoonlight')(lit(moon.phase), f('getAngularSeparation')(-h / 15, dec, -moon.h / 15, moon.dec), altitude(moon.h, moon.dec), targetAltitude);
        // Their dark sky, brighter toward the horizon (equation 1)
        const airmass = 1 / Math.sqrt(1 - 0.96 * Math.cos(targetAltitude * Math.PI / 180) ** 2);
        const dark = darkZenith + extinction * (airmass - 1) - 2.5 * Math.log10(airmass);
        return { dark, moonlight };
    };
    try {
        const nearFull = { phase: 20, h: -30, dec: -10 }, quarter = { phase: 90, h: 0, dec: 20 };
        const tables = [
            [nearFull, [[-15, -10, 17.16], [35, -10, 18.49], [0, 0, 17.99], [-35, 10, 17.55], [0, 30, 18.74], [0, 40, 18.94], [35, 70, 19.19]]],
            [quarter, [[0, -10, 19.32], [0, 5, 19.01], [35, 20, 19.59], [0, 40, 19.38], [-20, 60, 19.94], [0, 70, 20.04]]],
        ];
        for (const [moon, points] of tables) {
            // Published moonlight over ours
            const ratios = points.map(([h, dec, published]) => {
                const { dark, moonlight } = sky(moon, h, dec);
                return f('skyMagnitudeToNanolamberts')(dark) * (10 ** (0.4 * (dark - published)) - 1) / moonlight;
            });
            // Table 3's moonlight is some 17% more than the formula the paper
            // prints gives, all over the sky, and table 2's 4% less: inside
            // the 8-23% the formula's authors claim for it. Across the sky
            // the two agree to the tables' rounding
            for (const ratio of ratios) assert.ok(Math.abs(ratio - 1) < 0.23, `phase angle ${moon.phase}°: ${ratios}`);
            assert.ok(Math.max(...ratios) - Math.min(...ratios) < 0.03, `phase angle ${moon.phase}°: ${ratios}`);
        }
    } finally {
        Object.assign(APP_CONFIG.MOONLIGHT_MODEL, saved);
    }
});

test('A full Moon brightens the sky at any separation, and a nearer Moon never less inside 90° (Issue #528)', () => {
    const brightening = (illumination, separation, moonAltitude = 45, altitude = 60) =>
        f('getMoonBrightening')(f('getMoonlight')(illumination, separation, moonAltitude, altitude), APP_CONFIG.DARK_SKY_MAG);
    for (let separation = 0; separation <= 180; separation++) {
        for (const moonAltitude of [0, 10, 45, 90]) {
            assert.ok(brightening(100, separation, moonAltitude) > 1, `${separation}°, Moon ${moonAltitude}° up`);
        }
        if (separation === 0 || separation > 90) continue;
        for (const illumination of [100, 50, 10]) {
            assert.ok(brightening(illumination, separation) <= brightening(illumination, separation - 0.5), `${illumination}% at ${separation}°`);
        }
    }
    assert.ok(brightening(0, 60) < 0.01, 'a new Moon does nothing');
    assert.ok(brightening(50, 60) < brightening(75, 60) && brightening(75, 60) < brightening(100, 60));
});

test('The Moon score is 1 with the Moon down or no samples, and never below 0 (Issue #528)', () => {
    const score = f('getMoonScore');
    const sample = (up) => ({ jd: 2461400, ra: 5, dec: 20, altitude: up ? 40 : -40, up });
    assert.strictEqual(score([], 100, 5, 20, 40, -74), 1);
    assert.strictEqual(score([sample(false)], 100, 5, 20, 40, -74), 1);
    assert.strictEqual(score([sample(true)], 100, 5, 20, 40, -74), 0, 'on the Moon itself');
    const up = score([sample(true)], 100, 8, 20, 40, -74);
    assert.ok(Math.abs(score([sample(true), sample(false)], 100, 8, 20, 40, -74) - (1 + up) / 2) < 1e-12);
});

test('Yearly\'s pale bands fall on the full Moons for M 31 and M 42, and are paler with the Moon nearer (Issue #528)', () => {
    const contrast = APP_CONFIG.YEARLY_SCORE_CONTRAST;
    const Yearly = f('YearlyObservabilityCalculations');
    // Each night's Moon factor: its score over its score without the Moon
    const factors = (ra, dec, targetType) => {
        const inputs = { ra, dec, targetType, latitude: 40.7, longitude: -74, elevation: 10, timezone: -5, timeZone: 'America/New_York' };
        const nights = Yearly.calculateYearlyAltitudeData(inputs).data;
        const getMoonlight = context.getMoonlight;
        context.getMoonlight = () => 0;
        try {
            const moonless = Yearly.calculateYearlyAltitudeData(inputs).data;
            return nights.map((n, i) => ({ ...n, factor: (n.observabilityScore / moonless[i].observabilityScore) ** (1 / contrast) }));
        } finally {
            context.getMoonlight = getMoonlight;
        }
    };
    const m31 = factors(0.712, 41.27, 'GALXY');
    const on = (nights, month, day) => nights.find(n => n.date.getFullYear() === 2027 && n.date.getMonth() === month - 1 && n.date.getDate() === day).factor;
    assert.ok(on(m31, 6, 18) < on(m31, 6, 27), `June 18 ${on(m31, 6, 18)}, June 27 ${on(m31, 6, 27)}`);
    assert.ok(on(m31, 8, 16) < on(m31, 8, 21), `August 16 ${on(m31, 8, 16)}, August 21 ${on(m31, 8, 21)}`);
    assert.ok(on(m31, 10, 14) < on(m31, 6, 18), 'full Moon near M 31 in October, far from it in June');

    for (const [name, nights, threshold] of [['M 31', m31, 40], ['M 42', factors(5.588, -5.39, 'EMISN'), 30]]) {
        let checked = 0;
        for (let i = 15; i < nights.length - 15; i++) {
            const around = nights.slice(i - 14, i + 15);
            const full = nights[i].moonIllum > 0.9 && nights[i].moonIllum === Math.max(...around.map(n => n.moonIllum));
            if (!full || !around.every(n => n.targetAltitude > threshold + 5)) continue;
            const palest = around.reduce((worst, n) => (n.factor < worst.factor ? n : worst));
            assert.ok(Math.abs(palest.dayIndex - i) <= 3, `${name}, full Moon ${nights[i].date.toDateString()}: palest ${palest.date.toDateString()}`);
            checked++;
        }
        assert.ok(checked >= 4, `${name}: ${checked} full Moons`);
    }
});

test('Narrowband takes 40% of the brightening off an emission-line target, nothing changes for the rest or with the Moon down (Issue #527)', () => {
    const score = f('getMoonScore');
    const LINE_TYPES = ['BRTNB', 'PLNNB', 'SNREM', 'CL+EN'];
    const sample = (up) => ({ jd: 2461400, ra: 5, dec: 20, altitude: up ? 40 : -40, up });
    const moonlit = (filter, targetType) => score([sample(true)], 100, 8, 20, 40, -74, { filter, targetType });
    const plain = score([sample(true)], 100, 8, 20, 40, -74);
    assert.ok(plain > 0 && plain < 0.6, `a full Moon in broadband: ${plain}`);
    for (const type of [...Object.keys(f('OBJECT_TYPES')), 'Stars', null, undefined]) {
        assert.strictEqual(moonlit('broadband', type), plain, `${type} in broadband`);
        const narrowband = moonlit('narrowband', type);
        if (LINE_TYPES.includes(type)) assert.ok(Math.abs((1 - narrowband) - 0.4 * (1 - plain)) < 1e-12, `${type} in narrowband: ${narrowband}`);
        else assert.strictEqual(narrowband, plain, `${type} in narrowband`);
        assert.strictEqual(score([sample(false)], 100, 8, 20, 40, -74, { filter: 'narrowband', targetType: type }), 1, `${type}, Moon down`);
    }
});
