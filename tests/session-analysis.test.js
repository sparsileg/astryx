/**
 * session-analysis.test.js
 * Log Analysis on small made-up Autorun and PHD2 logs, run through the real
 * parsers, fusion and recommendations. just test-js runs this under four
 * computer time zones, so a result that follows the computer's zone fails
 * in at least one of them.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const context = loadApp([
    'js/asiair-log-parser.js',
    'js/phd2-log-parser.js',
    'js/config.js',
    'js/settings-manager.js',
    'js/utils-time.js',
    'js/astro-core.js',
    'js/astro-target.js',
    'js/session-invariants.js',
    'js/session-fusion.js',
    'js/session-detectors.js',
    'js/session-recommendations.js',
    'js/utils-html.js',
    'js/session-report-view.js',
    'js/session-report-pdf.js',
    'js/fov-calculations.js',
]);
// No rigs registered: the reports' equipment line falls back to its note
context.DataManager = { getImagingTelescopes: () => ({}), getImagingSensors: () => ({}) };
const { APP_CONFIG, SessionReportView, SessionReportPdf, AsiairLogParser, Phd2LogParser, SettingsManager, TimeUtils, SessionFusion, SessionDetectors, SessionInvariants, SessionRecommendations, dateToJD, jdToDate, findTargetTransit } =
    get(context, '({ APP_CONFIG, SessionReportView, SessionReportPdf, AsiairLogParser, Phd2LogParser, SettingsManager, TimeUtils, SessionFusion, SessionDetectors, SessionInvariants, SessionRecommendations, dateToJD, jdToDate, findTargetTransit })');

// Arrays made in the app's context are spread into this one before deepStrictEqual
const parse = lines => AsiairLogParser.parse(lines.join('\n'));
const runEvents = (parsed, type) => parsed.runs.flatMap(r => r.events).filter(e => e.type === type);

// A run's header: Autorun start, the target's position, 300 s light frames
const runStart = (time, target = 'M 31') => [
    `${time} [Autorun|Begin] ${target} Start`,
    `${time} Mount slews to target position: RA:5h18m12s DEC:+34°22'57"`,
    `${time} Shooting 48 light frames, exposure 300.0s Bin1`,
];

// Taken from a real log, 2025-10-24 at a site on US Eastern time
const flipNight = (withEnd) => [
    ...runStart('2025/10/24 03:50:00'),
    '2025/10/24 04:00:20 Exposure 300.0s image 1#',
    '2025/10/24 04:05:21 Exposure 300.0s image 2#',
    '2025/10/24 04:10:22 Exposure 300.0s image 3#',
    '2025/10/24 04:15:24 [Guide] Dither',
    '2025/10/24 04:15:24 [Guide] Dither Settle',
    '2025/10/24 04:15:48 [Guide] Settle Done',
    '2025/10/24 04:15:48 [Guide] Stop Guiding',
    '2025/10/24 04:15:49 Stop Tracking',
    '2025/10/24 04:15:49 [Meridian Flip|Begin] Wait 5min12s to Meridian Flip',
    '2025/10/24 04:21:01 Meridian Flip 1# Start',
    '2025/10/24 04:21:01 [AutoCenter|Begin] Auto-Center 1#',
    `2025/10/24 04:21:01 Mount slews to target position: RA:5h18m12s DEC:+34°22'57"`,
    '2025/10/24 04:21:32 Exposure 5.0s',
    '2025/10/24 04:21:38 Plate Solve',
    `2025/10/24 04:21:40 Solve succeeded: RA:5h18m12s DEC:+34°22'36" Angle = 19.302, Star number = 341`,
    '2025/10/24 04:21:51 [AutoCenter|End] The target is centered',
    ...(withEnd ? ['2025/10/24 04:21:51 [Meridian Flip|End] Meridian Flip succeeded'] : []),
    '2025/10/24 04:21:51 Start Tracking',
    '2025/10/24 04:21:56 [AutoFocus|Begin] Run AF after Auto Meridian filpped, exposure 2.0s Bin1, temperature 9.2℃',
    '2025/10/24 04:23:30 [AutoFocus|End] Auto focus succeeded',
    '2025/10/24 04:23:31 [Guide] Start Guiding',
    '2025/10/24 04:24:00 [Guide] Settle Done',
    '2025/10/24 04:24:00 Exposure 300.0s image 4#',
    '2025/10/24 04:29:01 Exposure 300.0s image 5#',
    '2025/10/24 04:34:02 [Guide] Dither',
    '2025/10/24 04:34:20 [Guide] Settle Done',
    '2025/10/24 04:34:21 Exposure 300.0s image 6#',
    '2025/10/24 04:39:30 [Autorun|End] Finish Autorun',
];

// Issue #303
test('a log time names the clock at the location, daylight saving included', () => {
    const instant = (text, site) => TimeUtils.wallClockToInstant(TimeUtils.parseWallClock(text), SITES[site]).toISOString();
    assert.strictEqual(instant('2026/01/15 22:00:00', 'home'), '2026-01-16T03:00:00.000Z');
    assert.strictEqual(instant('2026/07/15 22:00:00', 'home'), '2026-07-16T02:00:00.000Z');
    // Either side of the spring-forward hour
    assert.strictEqual(instant('2026/03/08 01:30:00', 'home'), '2026-03-08T06:30:00.000Z');
    assert.strictEqual(instant('2026/03/08 03:30:00', 'home'), '2026-03-08T07:30:00.000Z');
    assert.strictEqual(instant('2026/01/15 22:00:00', 'cerroTololo'), '2026-01-16T01:00:00.000Z');
    assert.strictEqual(instant('2026-07-15 22:00:00', 'capeTown'), '2026-07-15T20:00:00.000Z');
});

// Issue #303
test('report times are the log\'s own text', () => {
    const parsed = parse(flipNight(true));
    assert.strictEqual(TimeUtils.formatWallClock(parsed.wallClock.start), '2025/10/24 03:50:00');
    assert.strictEqual(AsiairLogParser.fmtTime(parsed.runs[0].blocks[0].subs[0].startedAt), '04:00');
});

// Issue #303
test('Meridian Flip Verification uses the location\'s clock, not the computer\'s', () => {
    const location = SITES.home;
    const parsed = parse(flipNight(true));
    const flip = runEvents(parsed, 'meridian_flip')[0];
    const derived = SessionRecommendations._deriveMeridianTiming(flip, parsed.runs[0], location);

    // 04:15:49 and 04:21:01 EDT, written out in UTC
    const pauseMs = Date.UTC(2025, 9, 24, 8, 15, 49);
    const flipMs = Date.UTC(2025, 9, 24, 8, 21, 1);
    const centerJD = dateToJD(new Date(pauseMs));
    const coords = parsed.runs[0].coords;
    const transitMs = jdToDate(findTargetTransit(centerJD - 0.25, centerJD + 0.25, coords.raHours, location.longitude)).getTime();

    assert.strictEqual(derived.xS, (transitMs - pauseMs) / 1000);
    assert.strictEqual(derived.yS, (flipMs - transitMs) / 1000);
});

// Issue #303
test('learned nights stored under the old key are still recognized', () => {
    const logStart = '2025/10/23 20:26:16';
    // The old key: the log's time read in the computer's zone, as ISO text
    const oldKey = new Date(2025, 9, 23, 20, 26, 16).toISOString();
    SettingsManager.settings.learnedNights = [{ start: oldKey, subGapS: 2 }, { start: '2025/10/20 19:00:00', subGapS: 3 }];

    assert.strictEqual(SettingsManager._rekeyLearnedNights(), true);
    assert.deepStrictEqual([...SettingsManager.getLearnedNights().map(n => n.start)], [logStart, '2025/10/20 19:00:00']);
    assert.strictEqual(SettingsManager.hasLearnedFromLog(logStart), true);
    assert.strictEqual(SettingsManager._rekeyLearnedNights(), false);
    delete SettingsManager.settings.learnedNights;
});

// Issue #319
test('a meridian flip with no end line keeps the subs, autofocus and dither after it', () => {
    const complete = parse(flipNight(true));
    const noEnd = parse(flipNight(false));
    const legacySubs = parsed => parsed.events.filter(e => e.type === 'imaging').reduce((n, e) => n + e.subCount, 0);

    assert.strictEqual(legacySubs(noEnd), legacySubs(complete));
    assert.strictEqual(legacySubs(noEnd), 6);
    for (const type of ['autofocus', 'dither']) {
        assert.strictEqual(runEvents(noEnd, type).length, runEvents(complete, type).length, type);
    }
    assert.strictEqual(runEvents(complete, 'meridian_flip')[0].outcome, 'succeeded');
    assert.strictEqual(runEvents(noEnd, 'meridian_flip')[0].outcome, 'interrupted');
    assert.deepStrictEqual([...noEnd.parseFailures.filter(f => f.type === 'meridian_flip').map(f => f.reason)], ['imaging_resumed']);
    assert.strictEqual(complete.parseFailures.filter(f => f.type === 'meridian_flip').length, 0);
});

// Issue #320
test('effective frames per dither is found from the dither events', () => {
    const parsed = parse(flipNight(true));
    // 3 subs before the first dither, 2 before the second
    const info = SessionRecommendations.buildFramesPerDitherInfo({ asiairParsed: parsed });
    assert.strictEqual(info.count, 2);
    assert.strictEqual(info.consistent, false);
    assert.match(info.text, /varies \(2, 3 subs\)/);
});

// Two runs whose image numbers both start at 1
const twoRuns = [
    ...runStart('2026/06/05 22:00:00', 'M 12'),
    '2026/06/05 22:01:00 Exposure 300.0s image 1#',
    '2026/06/05 22:06:02 Exposure 300.0s image 2#',
    '2026/06/05 22:11:04 Exposure 300.0s image 3#',
    '2026/06/05 22:16:06 Exposure 300.0s image 4#',
    '2026/06/05 22:21:10 [Autorun|End] Finish Autorun',
    ...runStart('2026/06/05 22:30:00', 'M 10'),
    '2026/06/05 22:31:00 Exposure 300.0s image 1#',
    '2026/06/05 22:36:03 Exposure 300.0s image 2#',
    '2026/06/05 22:41:06 Exposure 300.0s image 3#',
    '2026/06/05 22:46:10 [Autorun|End] Finish Autorun',
];

// Issue #321
test('Sub Gap matches each sub to its own tier when a second run restarts the image numbers', () => {
    const parsed = parse(twoRuns);
    const fused = SessionFusion.fuseNight(parsed);
    // Only the second run's subs are clean
    for (const sub of fused.subs) sub.tier = sub.target === 'M 10' ? 'clean' : 'reject';

    const rec = SessionRecommendations._subGapRec(fused, parsed, null);
    assert.match(rec.observed, /^3\.0s \(n=2,/);
});

// Issue #322
test('a dither that times out leaves only the next sub unsettled', () => {
    const parsed = parse([
        ...runStart('2026/10/12 21:00:00'),
        '2026/10/12 21:01:00 Exposure 300.0s image 1#',
        '2026/10/12 21:06:01 [Guide] Dither',
        '2026/10/12 21:07:01 [Guide] Settle Timeout',
        '2026/10/12 21:07:02 Exposure 300.0s image 2#',
        '2026/10/12 21:12:03 Exposure 300.0s image 3#',
        '2026/10/12 21:17:04 [Guide] Dither',
        '2026/10/12 21:17:30 [Guide] Settle Done',
        '2026/10/12 21:17:31 Exposure 300.0s image 4#',
        '2026/10/12 21:22:40 [Autorun|End] Finish Autorun',
    ]);
    const fused = SessionFusion.fuseNight(parsed);
    assert.deepStrictEqual([...fused.subs.map(s => s.settledAtStart)], [true, false, true, true]);
});

// Issue #323
test('guide RMS over several subs pools their frames', () => {
    const subs = [
        { guide: { rmsTotal: 1.0, frameCount: 100 } },
        { guide: { rmsTotal: 3.0, frameCount: 1 } },
        { guide: { rmsTotal: null, frameCount: 0 } },
    ];
    // √((100·1² + 1·3²) / 101), not the mean of 1.0 and 3.0
    assert.ok(Math.abs(SessionFusion.pooledGuideRms(subs, 'rmsTotal') - Math.sqrt(109 / 101)) < 1e-12);
    assert.strictEqual(SessionFusion.pooledGuideRms([], 'rmsTotal'), null);
});

// Issue #323
test('each guide frame uses its own session\'s pixel scale, and a frame with none is left out', () => {
    const frame = t => ({ t, raRaw: 1, decRaw: 0, settled: true, snr: 40 });
    const index = SessionFusion._buildGuideIndex({
        sessions: [
            { startTime: '2026-07-23 02:00:00', equipment: { pixelScaleArcsec: 2 }, frames: [frame(10)], drops: [] },
            { startTime: '2026-07-23 03:00:00', equipment: { pixelScaleArcsec: 4 }, frames: [frame(10)], drops: [] },
            { startTime: '2026-07-23 04:00:00', equipment: {}, frames: [frame(10)], drops: [] },
        ],
    });
    const at = (h) => TimeUtils.parseWallClock(`2026/07/23 0${h}:00:00`).getTime();
    const window = h => SessionFusion._joinGuideWindow(index, at(h), at(h) + 60000);

    assert.strictEqual(window(2).rmsRa, 2);
    assert.strictEqual(window(3).rmsRa, 4);
    assert.strictEqual(window(4).frameCount, 0);
});

// Issue #324: the screen and the PDF both print this note
test('the Behavior note describes the learned values as the average of the last nights', () => {
    const { note } = SessionReportView._recommendationGroups().find(g => g.key === 'behavior');
    const nights = APP_CONFIG.ASIAIR_LEARNED_WINDOW_NIGHTS;
    assert.ok(note.includes(`Moving Average is the average of the last ${nights} nights learned from, by date`), note);
    assert.ok(note.includes(`about 1/${nights} of its difference`), note);
    assert.doesNotMatch(note, /halfway/i);
});

// Issue #325: severity and needed changes in words, not by color alone
test('the report says each finding\'s level and which settings to change, on screen and in the PDF', () => {
    const parsed = parse(twoRuns);
    const fs = SessionFusion.fuseNight(parsed);
    const at = fs.subs[1].startedAt;
    const finding = (severity, title) => ({ code: 'TEST', severity, title, detail: '', confidence: 'measured',
        affectedSubs: [], ruledOut: [], timeRange: { from: at, to: fs.subs[2].startedAt } });
    fs.findings = [finding('critical', 'Guide star lost'), finding('warning', 'Dither timed out')];
    fs.invariants = [{ id: 'I5', passed: false, severity: 'warning', impact: 'Guide join skipped' }];
    const rec = (setting, changeNeeded) => SessionRecommendations._makeRec({ group: 'behavior', setting, observed: '1.0s',
        recommended: '2.0s', changeNeeded, evidence: 'made up', confidence: 'measured', expectedImpact: 'none' });
    const guideRow = (setting, changeNeeded) => ({ setting, yours: '1', tonight: '2', assessment: 'made up', confidence: 'measured', changeNeeded });
    const context = { asiairParsed: parsed, phd2Parsed: null };

    // Only the report's own wording is under test, so its two row sources give fixed rows
    const { build, buildGuidingSettings } = SessionRecommendations;
    SessionRecommendations.build = () => [rec('Sub Gap', true), rec('Dither Duration', false)];
    SessionRecommendations.buildGuidingSettings = () => ({ summary: [], rows: [guideRow('Min Move', true), guideRow('Max Duration', false)] });
    try {
        const html = [
            SessionReportView._buildFindingsHtml(fs, context),
            SessionReportView._buildTimelineHtml(fs, context),
            SessionReportView._buildDataQualityHtml(fs, context),
            SessionReportView._buildRecommendedSettingsHtml(fs, context),
            SessionReportView._buildGuidingSettingsHtml(context),
        ].join('');
        for (const text of ['<strong>Critical — Guide star lost</strong>', '<strong>Warning — Dither timed out</strong>',
            '<td>Critical — Guide star lost</td>', 'Warning — <strong>I5</strong>',
            'Sub Gap<br><strong>Change suggested</strong>', 'Min Move<br><strong>Change suggested</strong>']) {
            assert.ok(html.includes(text), `screen: ${text}`);
        }
        assert.ok(!/(Dither Duration|Max Duration)<br><strong>Change suggested/.test(html), 'screen: unchanged rows unmarked');
        assert.doesNotMatch(html, /🔴|🟡|🔵/);

        // Every piece of text in the PDF, in order
        const pdfText = node => typeof node === 'string' ? node
            : Array.isArray(node) ? node.map(pdfText).join('')
            : node && typeof node === 'object' ? ['text', 'stack', 'columns', 'table', 'body', 'ul', 'ol'].filter(k => k in node).map(k => pdfText(node[k])).join('|')
            : '';
        const pdf = pdfText(SessionReportPdf._docDefinition(fs, context).content);
        for (const text of ['Critical — Guide star lost', 'Warning — Dither timed out', 'Warning — I5',
            'Sub Gap\nChange suggested', 'Min Move\nChange suggested']) {
            assert.ok(pdf.includes(text), `PDF: ${text}`);
        }
        assert.ok(!/(Dither Duration|Max Duration)\nChange suggested/.test(pdf), 'PDF: unchanged rows unmarked');
    } finally {
        Object.assign(SessionRecommendations, { build, buildGuidingSettings });
    }
});

// Issue #401
test('the Combined Report credits declination with a calibration rate change only through cos(dec)', () => {
    const session = (startTime, decDeg) => ({ startTime, geometry: { decDeg } });
    const cal = (startedAt, west, north) => ({ startedAt, west: { ratePxPerSec: west }, north: { ratePxPerSec: north },
        orthogonalityErrorDeg: null, starLostDuringCalibration: 0 });
    const notes = ([dec1, dec2], [west1, west2], [north1, north2]) => [...SessionReportView._calibrationNotes({
        sessions: [session('2025-10-23 21:00:00', dec1), session('2025-10-23 23:00:00', dec2)],
        calibrations: [cal('2025-10-23 20:59:00', west1, north1), cal('2025-10-23 22:59:00', west2, north2)],
    })];
    // Dec 10° to 25° moves the West rate 8%, not 40%
    const [small] = notes([10, 25], [10, 6], [10, 10]);
    assert.match(small, /^West calibration rate shifted 40% .* more than the move from Dec 10° to Dec 25°, for which cos\(dec\) predicts 8%; possible backlash/);
    // Dec 55° to 70° moves it 40%
    const [large] = notes([55, 70], [10, 5.96], [10, 10]);
    assert.match(large, /explained by the move from Dec 55° to Dec 70°/);
    // A North change is never explained
    const both = notes([55, 70], [10, 5.96], [10, 6]);
    assert.strictEqual(both.length, 2);
    assert.match(both[1], /^North calibration rate shifted 40% .* does not depend on declination; possible backlash/);
});

test('the Combined Report has no § pointers, no arcseconds without a pixel scale, and names the log of each unmatched line (Issue #401)', () => {
    const parsed = parse(flipNight(true));
    const fs = SessionFusion.fuseNight(parsed);
    fs.metrics.ditherCountMismatch = true;
    fs.metrics.guideRmsUnreliable = true;
    const verdict = SessionReportView._buildVerdictHtml(fs, { asiairParsed: parsed, phd2Parsed: null });
    assert.ok(verdict.includes('(dither count mismatch — see Data Quality)') && !verdict.includes('§'), verdict);

    const phd2 = { sessions: [{ ditherEvents: [{ dxPx: 3, dyPx: 0 }, { dxPx: 0, dyPx: 1 }] }], equipment: { pixelScale: null } };
    assert.strictEqual(SessionReportView._ditherAmplitudeText({}, phd2), 'Dither amplitude: mean 2.00px, max 3.00px, n=2 — guide camera pixels');

    const lines = (...lineNos) => ({ source: { unmatchedLines: lineNos.map(lineNo => ({ lineNo })) } });
    assert.deepStrictEqual({ ...SessionReportView._unmatchedLines({ asiairParsed: lines(12, 40), phd2Parsed: lines(9) }) },
        { total: 3, samples: 'Session Log line 12, 40; PHD2 Guide Log line 9' });
    assert.deepStrictEqual({ ...SessionReportView._unmatchedLines({ asiairParsed: lines(1, 2, 3, 4, 5, 6), phd2Parsed: lines(9) }) },
        { total: 7, samples: 'Session Log line 1, 2, 3, 4, 5' });
    assert.deepStrictEqual({ ...SessionReportView._unmatchedLines({ asiairParsed: lines(), phd2Parsed: null }) }, { total: 0, samples: null });
});

test('the PDF\'s Summary has the screen\'s rows, with the meridian flip split in two (Issue #401)', () => {
    const parsed = parse(flipNight(true));
    const fs = SessionFusion.fuseNight(parsed);
    const context = { asiairParsed: parsed, phd2Parsed: null };
    const rows = [...SessionReportView._timeAccountingRows(context)];
    assert.deepStrictEqual(rows.map(r => r.label).filter(l => l.startsWith('Meridian')), ['Meridian Flip — Waiting', 'Meridian Flip']);
    const html = SessionReportView._buildTimeAccountingHtml(context);
    const pdfText = node => typeof node === 'string' ? node
        : Array.isArray(node) ? node.map(pdfText).join('|')
        : node && typeof node === 'object' ? ['text', 'stack', 'columns', 'table', 'body', 'ul', 'ol'].filter(k => k in node).map(k => pdfText(node[k])).join('|')
        : '';
    const pdf = pdfText(SessionReportPdf._docDefinition(fs, context).content);
    for (const row of rows) {
        assert.ok(html.includes(`<td>${row.label}`) && html.includes(`<td>${row.time}</td><td>${row.pct}</td>`), `screen: ${row.label}`);
        assert.ok(pdf.includes(`${row.label}|${row.time}|${row.pct}`), `PDF: ${row.label}`);
    }
    assert.ok(!pdf.includes('waiting + flip'));
});

// Issue #336: the PDF's Guiding Analysis carries every note the screen shows
test('the PDF has the screen\'s dither, SNR and calibration notes, and one plate scale with the reducer', () => {
    const parsed = parse(twoRuns);
    const fs = SessionFusion.fuseNight(parsed);
    const session = {
        num: 1, startTime: '2025-10-23 21:00:00', endTime: '2025-10-23 22:00:00', frames: [], stats: null, incomplete: false,
        // Every dither the same way: biased
        ditherEvents: [[2, 0], [2, 0.1], [2, -0.1], [2, 0]].map(([dxPx, dyPx]) => ({ dxPx, dyPx })),
        rates: { xAngle: 0, yAngle: 90 },
    };
    const cal = (startedAt, west, ortho) => ({ startedAt, west: { ratePxPerSec: west }, north: { ratePxPerSec: 10 }, orthogonalityErrorDeg: ortho, starLostDuringCalibration: 0 });
    const phd2Parsed = {
        sessions: [session],
        calibrations: [cal('2025-10-23 20:50:00', 10, 0.2), cal('2025-10-23 23:00:00', 14, 1.5)],
        equipment: { pixelScale: 2, camera: 'Guide camera', focalLength: 200 },
        overall: { sessionCount: 1, fullSessionCount: 1, totalFrames: 0, raRms: null, raRmsAll: 0, decRms: null, decRmsAll: 0,
            totRms: null, totRmsAll: 0, avgSnr: 10, totalDithers: 4, excludedCriticalSessionCount: 0 },
    };
    // 400 mm with a 0.8× reducer and 3.76 µm pixels: 2.42"/px (1.94 without the reducer)
    const context = { asiairParsed: parsed, phd2Parsed, telescopeName: 'Scope', sensorName: 'Camera',
        telescope: { focalLength: 400, multiplier: 0.8 }, sensor: { pixelSizeX: 3.76, pixelSizeY: 3.76 } };

    // The SNR note needs a whole night of guide sessions; only its place in both reports is under test here
    const { _snrDarknessNote } = SessionReportView;
    SessionReportView._snrDarknessNote = () => ({ text: 'SNR dropped well below the deep-night median', warning: true });
    try {
        const html = SessionReportView._buildGuidingHtml(fs, context) + SessionReportView._buildImagingEquipmentHtml(context);
        const pdfText = node => typeof node === 'string' ? node
            : Array.isArray(node) ? node.map(pdfText).join('|')
            : node && typeof node === 'object' ? ['text', 'stack', 'columns', 'table', 'body', 'ul', 'ol'].filter(k => k in node).map(k => pdfText(node[k])).join('|')
            : '';
        const pdf = pdfText(SessionReportPdf._guidingFindingsFocus(fs, context, SessionReportPdf._colors(), SessionReportPdf._tableLayout()))
            + SessionReportPdf._equipmentText(context);

        const notes = [
            SessionReportView._ditherBiasText(phd2Parsed),
            SessionReportView._ditherAmplitudeText(context, phd2Parsed),
            'SNR dropped well below the deep-night median',
            ...SessionReportView._calibrationNotes(phd2Parsed),
        ];
        assert.ok(notes[0].includes('biased +RA'), notes[0]);
        assert.ok(notes[1].includes('imaging sensor: mean 1.65px'), notes[1]);
        assert.ok(notes.some(n => n.startsWith('Orthogonality error exceeded')) && notes.some(n => n.startsWith('West calibration rate shifted 40%')), notes.join(' / '));
        for (const note of notes) {
            assert.ok(html.includes(note), `screen: ${note}`);
            assert.ok(pdf.includes(note), `PDF: ${note}`);
        }
        assert.ok(html.includes('(2.42"/px)') && pdf.includes('(2.42"/px)'), 'plate scale with the reducer');
    } finally {
        SessionReportView._snrDarknessNote = _snrDarknessNote;
    }
});

// One run of 300 s subs, each starting the given gap (s) after the last ends.
// before(i) adds lines in the gap ahead of sub i + 2, each given the time the
// gap ends; ditherS is a settled dither of that length at the start of each gap.
const gapNight = (gaps, { before = () => [], ditherS = 0 } = {}) => {
    const stamp = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ').replace(/-/g, '/');
    const lines = [...runStart('2026/02/03 20:00:00')];
    let t = Date.UTC(2026, 1, 3, 20, 1, 0);
    lines.push(`${stamp(t)} Exposure 300.0s image 1#`);
    gaps.forEach((gapS, i) => {
        const end = t + 300000;
        if (ditherS) {
            lines.push(`${stamp(end)} [Guide] Dither`, `${stamp(end)} [Guide] Dither Settle`,
                `${stamp(end + ditherS * 1000)} [Guide] Settle Done`);
        }
        t = end + gapS * 1000;
        lines.push(...before(i).map(text => `${stamp(t)} ${text}`), `${stamp(t)} Exposure 300.0s image ${i + 2}#`);
    });
    lines.push(`${stamp(t + 301000)} [Autorun|End] Finish Autorun`);
    return parse(lines);
};
const thirtyOnes = Array(30).fill(1);

// Issue #340
test('Sub Gap leaves out a pair with a Target RA line in its gap', () => {
    const retarget = i => (i === 10 ? ['Target RA:6h33m8s DEC:+4°57\'0"'] : []);
    for (const gapS of [37, 2]) {
        const gaps = [...thirtyOnes];
        gaps[10] = gapS;
        const subGap = AsiairLogParser.measureSubGap(gapNight(gaps, { before: retarget }).runs);
        assert.deepStrictEqual({ ...subGap }, { meanS: 1, n: 29, ditherEverySub: false }, `${gapS} s re-target`);
    }
});

// Issue #340
test('one long pause with no logged cause doesn\'t move the night\'s Sub Gap', () => {
    const gaps = [...thirtyOnes, 15];
    assert.deepStrictEqual({ ...AsiairLogParser.measureSubGap(gapNight(gaps).runs) },
        { meanS: 1, n: 30, ditherEverySub: false });

    // Spread within the margin is kept
    const spread = [...thirtyOnes, 3, 3];
    assert.deepStrictEqual({ ...AsiairLogParser.measureSubGap(gapNight(spread).runs) },
        { meanS: 36 / 32, n: 32, ditherEverySub: false });
});

// Issue #340
test('a rig that dithers every sub drops a long pause from its overhead', () => {
    // Each gap is a 20 s dither plus 1 s of overhead, one with 15 s more
    const gaps = [...Array(30).fill(21), 36];
    assert.deepStrictEqual({ ...AsiairLogParser.measureSubGap(gapNight(gaps, { ditherS: 20 }).runs) },
        { meanS: 1, n: 30, ditherEverySub: true });
});

// Issue #396
test('a log is dated by its night\'s evening, the Imaging Log\'s date, even when imaging starts after midnight', () => {
    const dated = (enabled, start) => parse([`Log enabled at ${enabled}`, ...runStart(start)]).date;
    assert.strictEqual(dated('2025/10/23 20:26:16', '2025/10/24 03:50:00'), '2025-10-23');
    assert.strictEqual(dated('2026/06/20 23:40:00', '2026/06/21 00:05:00'), '2026-06-20');
    assert.strictEqual(dated('2025/10/23 20:00:00', '2025/10/23 20:10:00'), '2025-10-23');
    assert.strictEqual(dated('2025/10/23 12:05:00', '2025/10/23 21:00:00'), '2025-10-23', 'just after noon');
    assert.strictEqual(dated('2025/11/01 00:30:00', '2025/11/01 01:00:00'), '2025-10-31', 'across a month');
    assert.strictEqual(parse(flipNight(true)).date, '2025-10-23', 'no Log enabled line: the first sub\'s time');
});

// A night of 300 s subs dithering every `every` subs; the dithers numbered
// in `timingOut` (from 1) time out
const ditheredNight = (subs, every, timingOut) => {
    const lines = [...runStart('2026/10/12 20:00:00')];
    let t = Date.UTC(2026, 9, 12, 20, 1, 0);
    const at = () => new Date(t).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
    for (let image = 1; image <= subs; image++) {
        lines.push(`${at()} Exposure 300.0s image ${image}#`);
        t += 301000;
        if (image % every === 0) {
            lines.push(`${at()} [Guide] Dither`);
            t += 30000;
            lines.push(`${at()} [Guide] ${timingOut.includes(image / every) ? 'Settle Timeout' : 'Settle Done'}`);
            t += 1000;
        }
    }
    lines.push(`${at()} [Autorun|End] Finish Autorun`);
    return SessionFusion.fuseNight(parse(lines));
};

// Issue #398
test('D3 compares failed dithers with all dithers, so dithering every 3 subs still warns at 10.5%', () => {
    const [finding] = SessionDetectors.D3_unsettledStart(ditheredNight(57, 3, [1, 10]));
    assert.strictEqual(finding.severity, 'warning');
    assert.strictEqual(finding.title, "2 of 19 dithers (10.5%) didn't settle before the next sub");
    assert.deepStrictEqual([...finding.affectedSubs], [4, 31]);
});

// Issue #398
test('D3 on a night that dithers every sub gives the same rate as counting subs', () => {
    const [finding] = SessionDetectors.D3_unsettledStart(ditheredNight(12, 1, [5]));
    assert.strictEqual(finding.title, "1 of 12 dithers (8.3%) didn't settle before the next sub");
    assert.deepStrictEqual([...finding.affectedSubs], [6]);
});

// A PHD2 session of `count` frames every `everyS` seconds at a nominal
// `exposureMs`, starting 22:00; `skip` frames are lost after the 100th
const guideSession = (exposureMs, everyS, count = 600, skip = 0) => {
    const frames = [];
    for (let i = 0; i < count; i++) frames.push({ n: i + 1, t: (i + (i >= 100 ? skip : 0)) * everyS });
    const endS = frames[frames.length - 1].t;
    const clock = s => `2026-10-12 ${String(22 + Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
    return { num: 1, startTime: clock(0), endTime: clock(endS), equipment: { guideExposureMs: exposureMs }, frames, drops: [] };
};

// Issue #399
test('I6 and D7 measure guide frames against the session\'s own interval, so a short exposure\'s overhead passes', () => {
    for (const [exposureMs, everyS] of [[2000, 2.4], [1000, 1.2], [1000, 1.3], [500, 0.7]]) {
        const phd2Parsed = { sessions: [guideSession(exposureMs, everyS)] };
        assert.strictEqual(SessionInvariants._checkI6({}, phd2Parsed).passed, true, `${exposureMs} ms every ${everyS} s`);
        assert.deepStrictEqual([...SessionDetectors.D7_cadenceIrregularity({}, { phd2Parsed })], [], `${exposureMs} ms every ${everyS} s`);
    }
});

// Issue #399
test('a session that lost frames still fails I6, and one with a burst of long intervals still fires D7', () => {
    // 200 of 600 frames lost: the session runs a third longer than its frames
    assert.strictEqual(SessionInvariants._checkI6({}, { sessions: [guideSession(1000, 1.2, 600, 200)] }).passed, false);

    const session = guideSession(1000, 1.2);
    // 20 intervals of 2.5 s, as on a cloudy stretch
    for (let i = 300; i < session.frames.length; i++) session.frames[i].t += Math.min(i - 299, 20) * 1.3;
    const [finding] = SessionDetectors.D7_cadenceIrregularity({}, { phd2Parsed: { sessions: [session] } });
    assert.strictEqual(finding.title, 'Guide session 1: 20 irregular frame intervals');
});

// Issue #400
test('the Per-Sub CSV names each sub\'s target and gives plain numbers, so a two-target night\'s rows stay apart', () => {
    const night = [...runStart('2026/10/12 20:00:00', 'M 31')];
    let t = Date.UTC(2026, 9, 12, 20, 1, 0);
    const at = () => new Date(t).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
    for (let image = 1; image <= 3; image++) { night.push(`${at()} Exposure 300.0s image ${image}#`); t += 301000; }
    night.push(`${at()} [Autorun|End] Finish Autorun`);
    t += 60000;
    night.push(...runStart(at(), 'M 33'));
    for (let image = 1; image <= 3; image++) { t += 60000; night.push(`${at()} Exposure 300.0s image ${image}#`); t += 241000; }
    night.push(`${at()} [Autorun|End] Finish Autorun`);
    const fused = SessionFusion.fuseNight(parse(night));
    fused.subs[0].guide = { rmsRa: 0.5, rmsDec: 0.4, rmsTotal: 0.64, peakTotal: 1.234, droppedCount: 2 };
    fused.subs[0].temperatureC = 12;

    const [header, ...rows] = SessionReportView._perSubCsvRows(fused, SITES.home);
    assert.deepStrictEqual([...header.slice(0, 2)], ['Target', 'Image #']);
    const keys = rows.map(r => `${r[0]} ${r[1]}`);
    assert.strictEqual(new Set(keys).size, 6, keys.join(', '));
    assert.deepStrictEqual([...rows[0].slice(0, 13)], ['M 31', 1, 1, '2026-10-12', '20:01:00', 300, '0.50', '0.40', '0.64', '1.23', 12, 2, 'no']);
    assert.deepStrictEqual([...rows[1].slice(6, 12)], ['', '', '', '', '', ''], 'missing values are empty');
});

// Issue #455
test('the Per-Sub CSV ends with each sub\'s UTC start, which a frame\'s DATE-OBS matches, and its tier reasons', () => {
    const night = [...runStart('2026/10/12 20:00:00', 'M 31')];
    let t = Date.UTC(2026, 9, 12, 20, 1, 0);
    const at = () => new Date(t).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
    for (let image = 1; image <= 2; image++) { night.push(`${at()} Exposure 300.0s image ${image}#`); t += 301000; }
    night.push(`${at()} [Autorun|End] Finish Autorun`);
    const fused = SessionFusion.fuseNight(parse(night));
    fused.subs[0].tierReasons = [];
    fused.subs[1].tierReasons = ['exposure truncated', 'started before the dither settled'];

    const [header, ...rows] = SessionReportView._perSubCsvRows(fused, SITES.home);
    assert.deepStrictEqual([...header.slice(-3)], ['Tier', 'Start (UTC)', 'Reasons']);
    // 20:01 EDT is 00:01 UTC the next day
    assert.deepStrictEqual([...rows[0].slice(-2)], ['2026-10-13T00:01:00Z', ''], 'a sub with no flags has no reasons');
    assert.deepStrictEqual([...rows[1].slice(-2)], ['2026-10-13T00:06:01Z', 'exposure truncated; started before the dither settled']);
    const [, ...noLocation] = SessionReportView._perSubCsvRows(fused);
    assert.strictEqual(noLocation[0].at(-2), '', 'no UTC start without the night\'s location');
});

// Issue #408: damaged copies of a log: cut at every line, each line left
// out, its time removed or its digits garbled, CRLF, a BOM, empty
const damagedLogs = lines => {
    const variants = [[], lines.map(l => l + '\r'), ['﻿' + lines[0], ...lines.slice(1)]];
    lines.forEach((line, i) => {
        variants.push(lines.slice(0, i));
        variants.push([...lines.slice(0, i), ...lines.slice(i + 1)]);
        for (const damaged of [line.replace(/^\S+ \S+ /, ''), line.replace(/\d/g, '9'), line.replace(/:\d\d /, ': ')]) {
            variants.push([...lines.slice(0, i), damaged, ...lines.slice(i + 1)]);
        }
    });
    return variants;
};

test('a damaged Session Log parses and fuses without throwing (Issue #408)', () => {
    for (const night of [flipNight(true), twoRuns]) {
        for (const lines of damagedLogs(night)) {
            assert.doesNotThrow(() => SessionFusion.fuseNight(parse(lines)), lines.join('\n'));
        }
    }
});

test('an Autorun log cut at any line or mid-line, or empty, parses and fuses without throwing (Issue #437)', () => {
    for (const night of [flipNight(true), twoRuns]) {
        const text = night.join('\n');
        for (let i = 0; i <= text.length; i++) {
            assert.doesNotThrow(() => SessionFusion.fuseNight(AsiairLogParser.parse(text.slice(0, i))), `cut at ${i}`);
        }
    }
    assert.doesNotThrow(() => SessionFusion.fuseNight(AsiairLogParser.parse('\uFEFF')));
});

test('CRLF line ends and a BOM give the same Autorun result as LF (Issue #437)', () => {
    for (const night of [flipNight(true), twoRuns]) {
        const expected = JSON.stringify(parse(night));
        assert.strictEqual(JSON.stringify(AsiairLogParser.parse(night.join('\r\n'))), expected, 'CRLF');
        assert.strictEqual(JSON.stringify(AsiairLogParser.parse('\uFEFF' + night.join('\n'))), expected, 'BOM');
    }
});

test('a sub line with no time is left out and counted (Issue #408)', () => {
    const lines = [...twoRuns];
    lines[4] = lines[4].replace(/^\S+ \S+ /, '');           // image 2# of the first run
    const parsed = parse(lines);
    assert.deepStrictEqual([...parsed.runs[0].blocks.flatMap(b => b.subs).map(s => s.imageNo)], [1, 3, 4]);
    assert.strictEqual(parsed.parseFailures.filter(f => f.type === 'untimed_sub').length, 1);
    assert.match(SessionReportView._dataQualityNotes({ asiairParsed: parsed }).join(' '), /1 sub line\(s\) had no readable time/);
});

// Issue #436
test('the time breakdown counts millisecond subs, and reads a flip numbered past 1', () => {
    const msNight = [
        ...runStart('2026/06/01 22:00:00'),
        ...Array.from({ length: 4 }, (_, i) => `2026/06/01 22:00:0${i} Exposure 500.0ms image ${i + 1}#`),
        '2026/06/01 22:00:05 [Autorun|End] Finish Autorun',
    ];
    const { summary, source } = parse(msNight);
    // Three 1 s steps and the last sub's 0.5 s
    assert.strictEqual(summary.imagingTotalS, 3.5);
    assert.strictEqual(summary.totalSubs, 4);
    assert.deepStrictEqual([...source.unmatchedLines], []);

    const secondFlip = parse(flipNight(true).map(line => line.replace('Meridian Flip 1#', 'Meridian Flip 2#')));
    assert.deepStrictEqual([...secondFlip.parseFailures], []);
    assert.strictEqual(secondFlip.summary.pauseTotalS, 312);
    assert.strictEqual(secondFlip.summary.flipTotalS, 50);
    assert.strictEqual(runEvents(secondFlip, 'meridian_flip')[0].flipNumber, 2);
});

// Issue #436
test('every line of the test nights is one the parser knows', () => {
    for (const withEnd of [true, false]) {
        assert.deepStrictEqual([...parse(flipNight(withEnd)).source.unmatchedLines], [], `flip night, withEnd ${withEnd}`);
    }
    assert.deepStrictEqual([...gapNight(thirtyOnes, { ditherS: 20 }).source.unmatchedLines], []);
});

// Issue #439
test('The calibration rate spread is measured from the true median of an even count', () => {
    const calibration = rate => ({ startedAt: '2026-10-12 20:00:00', west: { ratePxPerSec: rate }, starLostDuringCalibration: 0, orthogonalityErrorDeg: null });
    const [spread] = SessionDetectors.dataQualityNotes({ phd2Parsed: { calibrations: [calibration(1), calibration(2)] } });
    // From the median 1.5, not the upper 2.0 (which gave 50%)
    assert.match(spread, /^2 guide calibrations, rate 1\.000-2\.000 px\/sec \(33% largest spread from the median\)/);
});

// Issue #441
test('Focus reads D13 and D11 from the night\'s findings, and a calibration with no star lost shows 0', () => {
    const fs = SessionFusion.fuseNight(parse(twoRuns));
    fs.findings.push(
        SessionInvariants.createFinding({ code: 'D13_FOCUS_DRIFT', severity: 'info', confidence: 'derived', title: 'Focus coefficient from the findings', detail: '', evidence: [] }),
        SessionInvariants.createFinding({ code: 'D11_STAR_SIZE_TREND', severity: 'info', confidence: 'derived', title: 'Star size trend from the findings', detail: '', evidence: [] }));
    const html = SessionReportView._buildFocusHtml(fs, {});
    assert.ok(html.includes('Focus coefficient from the findings') && html.includes('Star size trend from the findings'), html);

    const calibration = { startedAt: '2025-10-23 20:50:00', west: { ratePxPerSec: 10 }, north: { ratePxPerSec: 10 }, orthogonalityErrorDeg: 0.2, starLostDuringCalibration: 0 };
    const phd2Parsed = { sessions: [], calibrations: [calibration], equipment: {}, overall: null };
    assert.ok(SessionReportView._buildGuidingHtml(fs, { phd2Parsed }).includes('<td>0</td>\n'), 'star lost 0');
});

// Issue #459
test('a night\'s runs are numbered from 1 in findings', () => {
    assert.strictEqual(AsiairLogParser.fmtRun({ index: 0, target: 'Sh2-115' }), 'run 1 (Sh2-115)');
});

test('Dec over RA is not reported when the two read the same at 2 decimals', () => {
    const subs = (ra, dec) => [{ guide: { rmsTotal: 0.9, rmsRa: ra, rmsDec: dec, frameCount: 10 } }];
    const rmsBands = Phd2LogParser.rmsBands();
    assert.strictEqual(SessionDetectors.D9_axisRatioInversion({ subs: subs(0.631, 0.634), rmsBands }).length, 0);
    assert.strictEqual(SessionDetectors.D9_axisRatioInversion({ subs: subs(0.50, 0.63), rmsBands }).length, 1);
});

// Issue #461: from 2026-09-15, stopped 25 s into image 21
test('an imaging block stopped mid-sub ends at the stop, and Tracked stays within the wall clock', () => {
    const parsed = parse([
        ...runStart('2026/09/15 22:55:18', 'Sh2-115'),
        '2026/09/15 22:55:18 Exposure 300.0s image 20#',
        '2026/09/15 23:00:20 [Guide] Dither',
        '2026/09/15 23:00:20 [Guide] Dither Settle',
        '2026/09/15 23:00:35 [Guide] Settle Done',
        '2026/09/15 23:00:35 Exposure 300.0s image 21#',
        '2026/09/15 23:01:00 Stop Autorun Manually',
        '2026/09/15 23:01:00 [Autorun|End] Pause Autorun',
        'Log disabled at 2026/09/15 23:01:00',
    ]);
    const imaging = parsed.events.filter(e => e.type === 'imaging');
    assert.strictEqual(AsiairLogParser.fmtTime(imaging[imaging.length - 1].end), '23:01');
    // The timeline's blocks end there too, and that isn't lost time to I1
    const blocks = parsed.runs[0].blocks;
    assert.strictEqual(AsiairLogParser.fmtTime(blocks[blocks.length - 1].endedAt), '23:01');
    const checks = SessionInvariants.checkAll(SessionFusion.fuseNight(parsed, null), parsed, null).invariants;
    assert.ok(checks.find(r => r.id === 'I1')?.passed !== false);
    assert.ok(parsed.summary.totalTrackedS <= parsed.summary.wallClockS);
    assert.strictEqual(SessionReportView._wallClockNote(parsed.summary), 'fully accounted for');
    assert.match(SessionReportView._wallClockNote({ ...parsed.summary, overcountS: 258 }), /^4\.3m more than the wall clock/);
});

// Issue #460
test('a sub left out for an unreadable time explains its number gap and its block time', () => {
    const asiair = parse([
        ...runStart('2026/09/15 21:30:00', 'Sh2-115'),
        '2026/09/15 21:30:00 Exposure 300.0s image 4#',
        'Exposure 300.0s image 5#',
        '2026/09/15 21:40:02 Exposure 300.0s image 6#',
        '2026/09/15 21:45:03 [Autorun|End] Finish Autorun',
    ]);
    const fused = SessionFusion.fuseNight(asiair, null);
    const failed = SessionInvariants.checkAll(fused, asiair, null).invariants.filter(r => !r.passed).map(r => r.id);
    assert.ok(!failed.includes('I1') && !failed.includes('I4'), `failed: ${failed.join(', ')}`);
    assert.strictEqual(asiair.parseFailures.filter(f => f.type === 'untimed_sub').length, 1);
});

// Issue #438, #440 item 4: PHD2 writes a binned session's frame size and
// lock position both in binned pixels ("full size = 640 x 480" at Bin2;
// in the corpus 79 Bin2 sessions lock no further out than 591, 426), so a
// Bin2 lock near the right or bottom edge is measured against 640 x 480
test('D15 flags a Bin2 lock near the right or bottom edge, measured against the binned frame', () => {
    const session = (start, binning, w, h, x, y) => [
        `Guiding Begins at 2026-07-23 ${start}:00`,
        `Pixel scale = ${(6.29 * binning).toFixed(2)} arc-sec/px, Binning = ${binning}, Focal length = 123 mm`,
        'Exposure = 2000 ms',
        `Camera = ZWO ASI120MM Mini, gain = 61, full size = ${w} x ${h}, no dark, no defect map, pixel size = 3.8 um`,
        'Mount = ZWO000, xAngle = 0.0, xRate = 1.30, yAngle = 90.0, yRate = 1.30, parity = +/?',
        `Lock position = ${x}, ${y}, Star position = ${x}, ${y}, HFD = 4.00 px`,
        'Frame,Time,mount,dx,dy,RARawDistance,DECRawDistance,RAGuideDistance,DECGuideDistance,RADuration,RADirection,DECDuration,DECDirection,XStep,YStep,StarMass,SNR,ErrorCode',
        '1,2.00,"Mount",0.05,0.03,0.10,0.00,0.00,0.00,50,W,40,S,,,3000,40.0,0',
        `Guiding Ends at 2026-07-23 ${start}:30`,
    ];
    const text = [
        'PHD2 version, Log version 2.5. Log enabled at 2026-07-23 02:00:00',
        ...session('02:00', 2, 640, 480, 620, 240),   // 20 px from the right
        ...session('02:10', 2, 640, 480, 320, 465),   // 15 px from the bottom
        ...session('02:20', 2, 640, 480, 320, 240),   // centered
        ...session('02:30', 1, 1280, 960, 1250, 480), // Bin1, 30 px from the right
        ...session('02:40', 1, 1280, 960, 620, 240),  // Bin1, clear of every edge
    ].join('\n');
    const findings = SessionDetectors.D15_lockPositionEdge({}, { phd2Parsed: Phd2LogParser.parse(text) });
    assert.deepStrictEqual([...findings].map(f => f.title), [
        'Guide session 1: lock position 20px from frame edge',
        'Guide session 2: lock position 15px from frame edge',
        'Guide session 4: lock position 30px from frame edge',
    ]);
});

// Issue #439 item 5: a failure rate only from 5 or more AF runs; below
// that, the count, at info
test('D11 gives an AF failure rate from 5 runs; below that, the count at info', () => {
    const night = (outcomes) => ({ runs: [{ kind: 'light', events: outcomes.map((outcome, i) => ({
        type: 'autofocus', outcome, start: new Date(Date.UTC(2026, 9, 12, 20 + i)), durationS: 100, achievedStarSize: null,
    })) }] });
    const titles = outcomes => SessionDetectors.D11_afHealth({}, { asiairParsed: night(outcomes) }).map(f => `${f.severity}: ${f.title}`);
    assert.deepStrictEqual([...titles(['success', 'failed', 'success'])], ['info: 1 of 3 autofocus runs failed']);
    assert.deepStrictEqual([...titles(['success', 'success', 'success'])], []);
    assert.deepStrictEqual([...titles(['success', 'failed', 'success', 'success', 'success'])],
        ['warning: AF failure rate 20% (1/5) — above the reference rate']);
    assert.deepStrictEqual([...titles(Array(10).fill('success'))], []);
});

// Issue #439 item 4: log gaps, the calibration rate spread and too few AF
// runs for a focus trend are Data Quality notes, not findings
test('Log gaps, the calibration spread and too few AF runs go to Data Quality, not the findings', () => {
    const asiairParsed = parse([
        ...runStart('2026/10/12 20:00:00'),
        '2026/10/12 20:01:00 Exposure 300.0s image 1#',
        '2026/10/12 20:06:01 Exposure 300.0s image 2#',
        'Log disabled at 2026/10/12 20:11:02',
        'Log enabled at 2026/10/12 20:31:02',
        '2026/10/12 20:31:10 Exposure 300.0s image 3#',
        '2026/10/12 20:36:20 [Autorun|End] Finish Autorun',
    ]);
    assert.strictEqual(asiairParsed.gaps.length, 1);
    const cal = rate => ({ startedAt: '2026-10-12 19:50:00', west: { ratePxPerSec: rate }, starLostDuringCalibration: 0, orthogonalityErrorDeg: 0.5 });
    const phd2Parsed = { sessions: [], calibrations: [cal(0.70), cal(0.72), cal(0.74), cal(0.80)] };
    const context = { asiairParsed, phd2Parsed };
    const fused = SessionFusion.fuseNight(asiairParsed);
    const codes = SessionDetectors.runAll(fused, context).map(f => f.code);
    for (const gone of ['D5_MANUAL_INTERVENTION', 'D10_CALIBRATION_RATE_SPREAD', 'D13_FOCUS_DRIFT_INSUFFICIENT_DATA']) {
        assert.ok(!codes.includes(gone), `${gone} in ${codes.join(', ')}`);
    }
    const notes = SessionReportView._dataQualityNotes(context);
    assert.deepStrictEqual([...notes], [
        'The log was disabled 20:11 to 20:31 (20.0m); nothing was logged in between.',
        // Median of 4 is the mean of the middle two, 0.73: 0.80 is 10% above it
        '4 guide calibrations, rate 0.700-0.800 px/sec (10% largest spread from the median). Calibrations at different declinations usually differ by the mount\'s real rate there; a wide spread on the same target is worth checking (cable snag, clutch slip, balance).',
        '0 successful autofocus run(s) with a temperature reading: too few for a focus/temperature coefficient, which needs 5.',
    ]);
});

// Issue #441: a guide log with no pixel scale, nor anything to work it out
// from, keeps guiding RMS in guide pixels and judges none of it in arcseconds
const GUIDE_LOG = readFileSync(join(__dirname, 'fixtures', 'phd2', 'guide-log.txt'), 'utf8');

test('a guide log with no pixel scale reports RMS in px, says so in Data Quality, and skips the arcsecond limits (Issue #441)', () => {
    const unscaled = GUIDE_LOG.replace(/Pixel scale = [\d.]+ arc-sec\/px, /g, '').replace(/, Focal length = 123 mm/g, '')
        .replace(/, pixel size = 3\.8 um/g, '');
    const phd2Parsed = Phd2LogParser.parse(unscaled);
    assert.strictEqual(phd2Parsed.equipment.pixelScale, null);
    const asiairParsed = parse(flipNight(true));
    // Bands so tight that any RMS in arcseconds would be critical
    const tight = { elevated: 0.01, high: 0.015, critical: 0.02, imagingScale: null, learnedNights: 0 };
    const fused = SessionFusion.fuseNight(asiairParsed, phd2Parsed, tight);
    assert.strictEqual(fused.metrics.guideRmsInPixels, true);
    fused.metrics.guideRmsSettled = 0.2;
    // A missing scale alone is no failed check; Data Quality covers it
    assert.strictEqual(SessionInvariants._checkI9(fused, phd2Parsed).passed, true);
    const reportContext = { asiairParsed, phd2Parsed };
    const codes = SessionDetectors.runAll(fused, reportContext).map(f => f.code);
    assert.ok(!codes.includes('D8_ELEVATED_GUIDING') && !codes.includes('D9_AXIS_RATIO_INVERSION'), codes.join(', '));

    const note = SessionReportView._dataQualityNotes(reportContext).find(n => n.includes('no pixel scale'));
    assert.ok(note && note.includes('guide-camera pixels'), note);
    const html = SessionReportView._buildReportHtml(fused, reportContext);
    assert.ok(html.includes('0.20 px'), 'screen: px RMS');
    assert.ok(html.includes(get(context, 'HtmlUtils').escapeHtml(note)), 'screen: the note');
    assert.ok(html.includes('not in the log; RMS in guide pixels'), 'screen: Pixel Scale row');
    const pdf = JSON.stringify(SessionReportPdf._docDefinition(fused, reportContext).content);
    assert.ok(pdf.includes('0.20 px') && pdf.includes('not in the log; RMS in guide pixels'), 'PDF: px RMS and Pixel Scale row');
    assert.ok(pdf.includes('guide-camera pixels'), 'PDF: the note');
    assert.ok(!/0\.20"/.test(html) && !/0\.20\\"/.test(pdf), 'no px figure written in arcseconds');
});

test('Data Quality says when the guide pixel scale was worked out or taken from the session before (Issue #441)', () => {
    const computed = Phd2LogParser.parse(GUIDE_LOG.replace(/Pixel scale = [\d.]+ arc-sec\/px, /g, ''));
    assert.deepStrictEqual([...SessionDetectors.dataQualityNotes({ phd2Parsed: computed })],
        ['The guide log states no pixel scale; 6.37"/px is worked out from the guide camera\'s pixel size × binning ÷ focal length.']);
    assert.ok(SessionReportView._guidePixelScaleText(computed.equipment) === '6.37"/px (worked out)');
    const borrowed = Phd2LogParser.parse(GUIDE_LOG.replace('Pixel scale = 12.58 arc-sec/px, Binning = 2, Focal length = 123 mm', 'Binning = 2'));
    assert.deepStrictEqual([...SessionDetectors.dataQualityNotes({ phd2Parsed: borrowed })],
        ['Guide session 2 states no pixel scale and gives nothing to work it out from; the session before\'s is used.']);
    assert.deepStrictEqual([...SessionDetectors.dataQualityNotes({ phd2Parsed: Phd2LogParser.parse(GUIDE_LOG) })], []);
});

// A complete calibration on a target at decDeg, taking raSteps West steps of stepMs (Issue #508)
const stepCal = (decDeg, raSteps, stepMs = 1800) => ({
    outcome: 'complete', stepMs, decDeg,
    steps: Array.from({ length: raSteps }, (_, i) => ({ direction: 'West', step: i + 1 })),
});

test('Calibration Step judges RA steps normalised to Dec 0, whatever the target\'s Dec (Issue #508)', () => {
    const C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS;
    // 23 steps at Dec 67° is about 9 at Dec 0: as good as 9 at the equator
    const high = SessionRecommendations._calibrationStepRow([stepCal(67, 23)], C);
    assert.strictEqual(high.tonight, 'RA steps: 23 at Dec 67° (≈9 at Dec 0°)');
    assert.match(high.assessment, /^Good: about 9 steps at Dec 0°/);
    assert.strictEqual(high.changeNeeded, false);
    // Near the pole, nothing to judge by
    const polar = SessionRecommendations._calibrationStepRow([stepCal(85, 90)], C);
    assert.match(polar.assessment, /^Can't judge/);
    // Too few steps at Dec 0 suggests the step for ~12 there
    const few = SessionRecommendations._calibrationStepRow([stepCal(0, 4)], C);
    assert.strictEqual(few.changeNeeded, true);
    assert.match(few.assessment, new RegExp(`Try about ${SessionRecommendations.calibrationStepFor(4 * 1800)} ms`));
    // kMs doesn't depend on the step: 9 steps of 1800 = 18 of 900
    assert.strictEqual(SessionRecommendations.nightCalibrationK([stepCal(0, 9)]), SessionRecommendations.nightCalibrationK([stepCal(0, 18, 900)]));
});

test('Calibration Step flags a night far from the rig\'s learned calibration, and otherwise suggests from it (Issue #508)', () => {
    const C = APP_CONFIG.GUIDE_SETTINGS_ANALYSIS;
    const learned = { kMs: 16200, nights: 5 };
    // Half the steps: each step moved the star twice as far
    const changed = SessionRecommendations._calibrationStepRow([stepCal(0, 5)], C, { kMs: 18000, nights: 5 });
    assert.strictEqual(changed.changeNeeded, true);
    assert.match(changed.assessment, /about 2\.0× as far as on your last 5 nights.*points to a changed guide rate/);
    const usual = SessionRecommendations._calibrationStepRow([stepCal(30, 10)], C, learned);
    assert.strictEqual(usual.changeNeeded, false);
    assert.match(usual.assessment, /^Good/);
});

test('A focus temperature below zero keeps its sign, so a cooling night isn\'t read as warming (Issue #515)', () => {
    const night = temps => parse([
        ...runStart('2026/01/15 20:00:00'),
        ...temps.flatMap((temp, i) => [
            `2026/01/15 2${i}:10:00 [AutoFocus|Begin] Run AF when temperature changed, exposure 2.0s Bin1, temperature ${temp}`,
            `2026/01/15 2${i}:11:30 [AutoFocus|End] Auto focus succeeded`,
            `2026/01/15 2${i}:11:50 [Guide] Settle Done`,
        ]),
        '2026/01/15 23:59:00 [Autorun|End] Finish Autorun',
    ]);
    const temperatures = parsed => runEvents(parsed, 'autofocus').map(e => e.temperatureC);
    const reversal = parsed => {
        const afs = runEvents(parsed, 'autofocus');
        return SessionDetectors._findCoolingReversal(afs, afs[0].start, afs[afs.length - 1].start);
    };

    const cooling = night(['-1.0℃', '-4.0℃']);
    assert.deepStrictEqual([...temperatures(cooling)], [-1, -4]);
    assert.strictEqual(reversal(cooling), null);
    assert.strictEqual(reversal(night(['-4.0℃', '-1.0℃'])), '-4°C to -1°C');
    // Across zero, the changed-temperature wording, and a typographic minus
    assert.deepStrictEqual([...temperatures(night(['2.0℃ changed to -1.5℃', '−3.5℃', '14.8℃']))], [-1.5, -3.5, 14.8]);
});

test('A Dec between 0° and -1° keeps its sign (Issue #521)', () => {
    const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual}, expected ${expected}`);
    near(AsiairLogParser._extractCoords([`2026/01/15 20:00:00 Target RA:5h36m12s DEC:-0°12'30"`]).decDeg, -(12.5 / 60));
    near(AsiairLogParser._extractCoords([`2026/01/15 20:00:00 Target RA:5h36m12s DEC:+0°12'30"`]).decDeg, 12.5 / 60);
    near(AsiairLogParser._extractCoords([`2026/01/15 20:00:00 Target RA:5h36m12s DEC:-5°23'24"`]).decDeg, -5.39);
    const solve = AsiairLogParser._scanPlateSolve([
        '2026/01/15 20:00:00 [AutoCenter|Begin] Auto-Center 1#',
        `2026/01/15 20:00:09 [AutoCenter] Solve succeeded: RA:5h36m12s DEC:-0°12'30" Angle = 12.5, Star number = 200`,
        '2026/01/15 20:00:10 [AutoCenter|End] The target is centered',
    ], 0);
    near(JSON.parse(JSON.stringify(solve)).event.solvedDec, -(12.5 / 60));
});
