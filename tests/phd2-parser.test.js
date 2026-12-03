/**
 * phd2-parser.test.js
 * Phd2LogParser.parse on log text (Issue #437): a made-up guide log in the
 * corpus's format (tests/fixtures/phd2/guide-log.txt, built to the
 * log-format-survey.md §3 catalogue) gives its frames, drops, dithers,
 * settle windows, RMS and calibration; damaged copies of it never throw.
 *
 * The fixture: a calibration, then a Bin1 session (120 frames, a dither
 * settling over frames 61-65, frame 90 dropped, frame 100 a Mount row
 * with error 7) and a Bin2 session (110 frames, a dither failing to settle
 * over frames 31-33) that the log ends without closing. Settled frames
 * are ±0.2 px in RA and ±0.1 px in Dec; frames while settling are 1 px.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/phd2-log-parser.js']);
const Phd2LogParser = get(context, 'Phd2LogParser');

const LOG = fs.readFileSync(path.join(__dirname, 'fixtures', 'phd2', 'guide-log.txt'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, expected ${expected}`);

test('A guide log is told apart by its first line, with or without a BOM (Issue #437)', () => {
    assert.strictEqual(Phd2LogParser.isGuideLog(LOG), true);
    assert.strictEqual(Phd2LogParser.isGuideLog('\uFEFF' + LOG), true);
    assert.strictEqual(Phd2LogParser.isGuideLog('2025/10/23 20:26:16 Log enabled'), false);
    // PHD2 itself writes its version number (Issue #436)
    const versioned = LOG.replace(/^PHD2 version,/, 'PHD2 version 2.6.13,');
    assert.strictEqual(Phd2LogParser.isGuideLog(versioned), true);
    assert.deepStrictEqual(plain(Phd2LogParser.parse(versioned).source.unmatchedLines), []);
});

test('The guide log\'s sessions: frames, drops, error frames, dithers and settle windows (Issue #437)', () => {
    const { sessions, date, source } = Phd2LogParser.parse(LOG);
    assert.strictEqual(date, '2025-10-23');
    assert.deepStrictEqual(plain(source.unmatchedLines), [], 'every line is one the survey catalogues');
    assert.strictEqual(sessions.length, 2);
    const [first, second] = sessions;

    assert.strictEqual(first.startTime, '2025-10-23 20:05:40');
    assert.strictEqual(first.endTime, '2025-10-23 20:10:40');
    assert.strictEqual(first.incomplete, false);
    assert.strictEqual(first.frames.length, 119);
    assert.deepStrictEqual(plain(first.drops.map(d => [d.n, d.errorCode, d.reason, d.starMass, d.snr])),
        [[90, 6, 'Star lost - mass changed', 48, 4.6]]);
    assert.deepStrictEqual(plain(first.errorFrames.map(f => [f.n, f.error])), [[100, 7]]);
    assert.deepStrictEqual(plain(first.ditherEvents.map(d => [d.dxPx, d.dyPx, d.newLock])),
        [[3.12, -1.87, { x: 559.15, y: 729.87 }]]);
    // The stray "failed" after "complete" closes nothing
    assert.deepStrictEqual(plain(first.settleWindows.map(w => w.outcome)), ['complete']);
    assert.deepStrictEqual(plain(first.frames.filter(f => !f.settled).map(f => f.n)), [61, 62, 63, 64, 65]);

    assert.strictEqual(second.incomplete, true);
    assert.strictEqual(second.incompleteReason, 'eof');
    assert.strictEqual(second.frames.length, 110);
    assert.deepStrictEqual(plain(second.settleWindows.map(w => w.outcome)), ['failed'], 'failed twice is one window');
    assert.deepStrictEqual(plain(second.frames.filter(f => !f.settled).map(f => f.n)), [31, 32, 33]);
});

test('Each session\'s header: its own pixel scale and binning, guiding settings and geometry (Issue #437)', () => {
    const { sessions, equipment } = Phd2LogParser.parse(LOG);
    assert.deepStrictEqual(plain(sessions.map(s => [s.equipment.pixelScaleArcsec, s.equipment.binning, s.equipment.searchRegionPx])),
        [[6.29, 1, 50], [12.58, 2, 25]]);
    assert.deepStrictEqual(plain(equipment.sessionPixelScales), [6.29, 12.58]);
    assert.strictEqual(equipment.variesAcrossSessions, true);
    assert.strictEqual(equipment.camera, 'ZWO ASI120MM Mini');
    assert.strictEqual(equipment.exposureMs, 2000);
    const eq = sessions[0].equipment;
    assert.deepStrictEqual(plain([eq.raAlgorithm, eq.raHysteresis, eq.raAggression, eq.raMinMove]), ['Hysteresis', 0.1, 45, 0.15]);
    assert.deepStrictEqual(plain([eq.decAlgorithm, eq.decAggression, eq.decMinMove]), ['Resist Switch', 55, 0.15]);
    assert.deepStrictEqual(plain([eq.ditherAxes, eq.ditherScale, eq.serverEnabled]), ['both axes', 1, true]);
    assert.deepStrictEqual(plain(eq.backlashComp), { enabled: false, pulseMs: 20 });
    assert.deepStrictEqual(plain([eq.maxRaDurationMs, eq.maxDecDurationMs]), [2500, 2500]);
    assert.deepStrictEqual(plain(sessions[0].rates), { xAngle: 145.5, xRate: 1.324, yAngle: -124, yRate: 1.64, parity: '+/?' });
    assert.deepStrictEqual(plain([sessions[1].geometry.decDeg, sessions[1].geometry.hourAngleHr, sessions[1].geometry.pierSide]), [41.3, -1.95, 'East']);
    assert.deepStrictEqual(plain(sessions[0].geometry.frameSize), { w: 1280, h: 960 });
});

test('RMS counts settled frames at each session\'s own pixel scale; all-frames figures include the settling (Issue #437)', () => {
    const { sessions, overall } = Phd2LogParser.parse(LOG);
    const [first, second] = sessions;
    close(first.stats.raRms, 0.2 * 6.29, 'session 1 RA');
    close(first.stats.decRms, 0.1 * 6.29, 'session 1 Dec');
    close(first.stats.totRms, Math.sqrt(0.05) * 6.29, 'session 1 total');
    close(first.stats.raPeak, 0.2 * 6.29, 'session 1 RA peak');
    assert.strictEqual(first.stats.settledFrameCount, 114);
    close(first.stats.raRmsAll, Math.sqrt((114 * 0.04 + 5) / 119) * 6.29, 'session 1 RA, all frames');
    close(first.stats.raPeakAll, 6.29, 'session 1 RA peak, all frames');
    assert.deepStrictEqual(plain(first.stats.errorCodes), [7]);
    close(second.stats.raRms, 0.2 * 12.58, 'session 2 RA');
    assert.strictEqual(second.stats.settledFrameCount, 107);

    // Pooled in arcseconds, each frame at its own session's scale
    const pooled = (a, b) => Math.sqrt((114 * (a * 6.29) ** 2 + 107 * (a * 12.58) ** 2) / 221);
    close(overall.raRms, pooled(0.2), 'night RA');
    close(overall.decRms, pooled(0.1), 'night Dec');
    assert.strictEqual(overall.totalFrames, 229);
    assert.strictEqual(overall.totalDithers, 2);
    assert.strictEqual(overall.sessionCount, 2);
    assert.strictEqual(overall.fullSessionCount, 2);
});

test('The calibration: its steps, backlash, West and North rates and the orthogonality error (Issue #437)', () => {
    const { calibrations } = Phd2LogParser.parse(LOG);
    assert.strictEqual(calibrations.length, 1);
    const [cal] = calibrations;
    assert.strictEqual(cal.outcome, 'complete');
    assert.strictEqual(cal.startedAt, '2025-10-23 20:01:12');
    assert.strictEqual(cal.mount, 'ZWO AM5/AM3');
    assert.strictEqual(cal.stepMs, 1800);
    assert.strictEqual(cal.decDeg, 41.3);
    assert.deepStrictEqual(plain(['West', 'East', 'North', 'South'].map(d => cal.steps.filter(s => s.direction === d).length)), [5, 3, 4, 2]);
    assert.strictEqual(cal.backlashSteps.length, 2);
    assert.deepStrictEqual(plain(cal.west), { angleDeg: 145.5, ratePxPerSec: 1.324, parity: 'N/A' });
    assert.deepStrictEqual(plain(cal.north), { angleDeg: -124, ratePxPerSec: 1.64, parity: 'N/A' });
    // 145.5° and -124.0° are 90.5° apart, across ±180°
    close(cal.orthogonalityErrorDeg, 0.5, 'orthogonality error');
});

test('CRLF line ends and a BOM give the same result as LF (Issue #437)', () => {
    const expected = JSON.stringify(Phd2LogParser.parse(LOG));
    assert.strictEqual(JSON.stringify(Phd2LogParser.parse(LOG.replace(/\n/g, '\r\n'))), expected, 'CRLF');
    const withBom = Phd2LogParser.parse('\uFEFF' + LOG);
    assert.strictEqual(JSON.stringify(withBom.sessions), JSON.stringify(Phd2LogParser.parse(LOG).sessions), 'BOM');
});

test('A damaged guide log never throws: empty, cut at any line or mid-line, a line deleted, times removed, digits garbled (Issue #437)', () => {
    const lines = LOG.split('\n');
    const parse = text => assert.doesNotThrow(() => Phd2LogParser.parse(text), text.slice(-200));
    parse('');
    parse('\uFEFF');
    for (let i = 0; i <= lines.length; i++) {
        parse(lines.slice(0, i).join('\n'));
        if (i < lines.length) {
            parse([...lines.slice(0, i), lines[i].slice(0, lines[i].length >> 1)].join('\n'));
            parse([...lines.slice(0, i), ...lines.slice(i + 1)].join('\n'));
            for (const damaged of [lines[i].replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/, ''), lines[i].replace(/\d/g, '9'), lines[i].replace(/,/g, ',,')]) {
                parse([...lines.slice(0, i), damaged, ...lines.slice(i + 1)].join('\n'));
            }
        }
    }
});

// Issue #441: a guide pixel scale is never guessed. It is the one the
// session states, else worked out from the camera's pixel size, binning and
// focal length, else the session before's; with none, RMS is in guide pixels
const SCALE_1 = 'Pixel scale = 6.29 arc-sec/px, Binning = 1, Focal length = 123 mm';
const SCALE_2 = 'Pixel scale = 12.58 arc-sec/px, Binning = 2, Focal length = 123 mm';
const worked = (umBinMm) => 206.265 * umBinMm[0] * umBinMm[1] / umBinMm[2];

test('A pixel scale the session states is used as stated (Issue #441)', () => {
    const { sessions, equipment } = Phd2LogParser.parse(LOG);
    assert.deepStrictEqual(plain(sessions.map(s => [s.equipment.pixelScaleArcsec, s.equipment.pixelScaleSource])),
        [[6.29, 'log'], [12.58, 'log']]);
    assert.deepStrictEqual(plain([equipment.pixelScale, equipment.pixelScaleSource]), [6.29, 'log']);
    assert.strictEqual(Phd2LogParser.rmsInPixels({ equipment }), false);
});

test('A missing pixel scale is worked out from pixel size, binning and focal length (Issue #441)', () => {
    const log = LOG.replace(SCALE_1, 'Binning = 1, Focal length = 123 mm').replace(SCALE_2, 'Binning = 2, Focal length = 123 mm');
    const { sessions, equipment } = Phd2LogParser.parse(log);
    close(sessions[0].equipment.pixelScaleArcsec, worked([3.8, 1, 123]), 'session 1');
    close(sessions[1].equipment.pixelScaleArcsec, worked([3.8, 2, 123]), 'session 2');
    assert.strictEqual(sessions[0].equipment.pixelScaleArcsec.toFixed(2), '6.37');
    assert.deepStrictEqual(plain(sessions.map(s => s.equipment.pixelScaleSource)), ['computed', 'computed']);
    close(equipment.pixelScale, worked([3.8, 1, 123]), 'log');
    assert.strictEqual(equipment.pixelScaleSource, 'computed');
    close(sessions[0].stats.raRms, 0.2 * worked([3.8, 1, 123]), 'session 1 RA');
});

test('A session with nothing to work its scale out from takes the session before\'s (Issue #441)', () => {
    const log = LOG.replace(SCALE_2, 'Binning = 2')
        .split('\n').map((line, i) => i === 177 ? line.replace(', pixel size = 3.8 um', '') : line).join('\n');
    const { sessions } = Phd2LogParser.parse(log);
    assert.deepStrictEqual(plain(sessions.map(s => [s.equipment.pixelScaleArcsec, s.equipment.pixelScaleSource])),
        [[6.29, 'log'], [6.29, 'previousSession']]);
    close(sessions[1].stats.raRms, 0.2 * 6.29, 'session 2 RA');
});

// No pixel scale, pixel size or focal length anywhere in the log
const UNSCALED = LOG.replace(SCALE_1, 'Binning = 1').replace(SCALE_2, 'Binning = 2').replace(/, pixel size = 3\.8 um/g, '');

test('A log with no pixel scale at all keeps its RMS in guide pixels and judges none of it (Issue #441)', () => {
    const { sessions, equipment, overall, anomalies } = Phd2LogParser.parse(UNSCALED);
    assert.strictEqual(equipment.pixelScale, null);
    assert.strictEqual(equipment.pixelScaleSource, null);
    assert.deepStrictEqual(plain(sessions.map(s => s.equipment.pixelScaleArcsec)), [null, null]);
    assert.strictEqual(Phd2LogParser.rmsInPixels({ equipment }), true);
    close(sessions[0].stats.raRms, 0.2, 'session 1 RA, px');
    close(sessions[1].stats.raRms, 0.2, 'session 2 RA, px');
    close(overall.raRms, 0.2, 'night RA, px');
    // A band of 1 px would be judged elevated in arcseconds; in pixels it isn't judged
    const tight = { elevated: 0.01, high: 0.015, critical: 0.02, imagingScale: null, learnedNights: 0 };
    const judged = Phd2LogParser._detectAnomalies(sessions, null, tight);
    assert.deepStrictEqual(plain(judged.filter(a => /rms|peak/i.test(a.type))), []);
    assert.deepStrictEqual(plain(anomalies.filter(a => /rms|peak/i.test(a.type))), []);
    close(Phd2LogParser._computeOverall(sessions, equipment, tight).raRms, 0.2, 'night RA kept in px');
    assert.strictEqual(Phd2LogParser.fmtRms(0.2, true), '0.20 px');
});

test('A pixel scale, pixel size, binning or focal length of 0 counts as missing (Issue #441)', () => {
    const zeroScale = Phd2LogParser.parse(LOG.replace(SCALE_1, 'Pixel scale = 0.00 arc-sec/px, Binning = 1, Focal length = 123 mm'));
    assert.strictEqual(zeroScale.sessions[0].equipment.pixelScaleSource, 'computed');
    close(zeroScale.sessions[0].equipment.pixelScaleArcsec, worked([3.8, 1, 123]), 'zero scale');
    const allZero = Phd2LogParser.parse(UNSCALED.replace('Binning = 1', 'Pixel scale = 0 arc-sec/px, Binning = 0, Focal length = 0 mm'));
    assert.strictEqual(allZero.equipment.pixelScale, null);
    assert.strictEqual(allZero.sessions[0].equipment.binning, null);
    assert.strictEqual(Phd2LogParser.computedPixelScale(3.8, 1, null), null);
});
