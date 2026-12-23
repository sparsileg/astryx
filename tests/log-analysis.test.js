/**
 * log-analysis.test.js
 * The Log Analysis steps that don't touch the screen (Issue #442):
 * LogAnalysisManager's same-night check, parseLog and analyze, and the
 * desktop `analyze-logs` task with Tauri's invoke() stubbed, run on a
 * made-up Autorun log and the made-up PHD2 guide log in tests/fixtures.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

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
    'js/imaging-log-manager.js',
    'js/log-analysis-manager.js',
    'js/cli-tasks.js',
    'js/log-analysis-view.js',
]);
const { LogAnalysisManager, CliTasks, AsiairLogParser, SettingsManager, TimeUtils } =
    get(context, '({ LogAnalysisManager, CliTasks, AsiairLogParser, SettingsManager, TimeUtils })');

// An in-memory database: settings and the Imaging Log's sessions
let stores = {};
context.DBManager = {
    put: async (store, record) => { (stores[store] ??= new Map()).set(record.id ?? record.key, structuredClone(record)); },
    get: async (store, id) => structuredClone(stores[store]?.get(id)),
    getAll: async store => [...(stores[store]?.values() ?? [])].map(r => structuredClone(r)),
};
const EQUIPMENT = { telescope: { name: 'RedCat 51' }, sensor: { name: 'ASI2600MM' }, location: { name: 'Backyard' } };
context.DataManager = {
    getTelescope: name => (name === EQUIPMENT.telescope.name ? EQUIPMENT.telescope : null),
    getSensor: name => (name === EQUIPMENT.sensor.name ? EQUIPMENT.sensor : null),
    getLocation: name => (name === EQUIPMENT.location.name ? EQUIPMENT.location : null),
};

const GUIDE_LOG = fs.readFileSync(path.join(__dirname, 'fixtures', 'phd2', 'guide-log.txt'), 'utf8');
// The guide log five hours later: its guiding from 01:05 on the 24th
const AFTER_MIDNIGHT_GUIDE_LOG = GUIDE_LOG.replace(/2025-10-23 (\d\d):/g, (_, h) => `2025-10-24 ${String(h - 19).padStart(2, '0')}:`);

/**
 * An Autorun log of count 60 s subs, 62 s apart, from start ("YYYY/MM/DD
 * HH:MM:SS"): enough sub gaps to learn from
 */
function autorunLog(start, { count = 8, frames = 'light' } = {}) {
    const t0 = TimeUtils.parseWallClock(start).getTime();
    const at = seconds => TimeUtils.formatWallClock(new Date(t0 + seconds * 1000));
    return [
        `Log enabled at ${at(-60)}`,
        `${at(0)} [Autorun|Begin] M 31 Start`,
        `${at(0)} Mount slews to target position: RA:0h42m44s DEC:+41°16'09"`,
        `${at(0)} Shooting ${count} ${frames} frames, exposure 60.0s Bin1`,
        ...Array.from({ length: count }, (_, i) => `${at(10 + i * 62)} Exposure 60.0s image ${i + 1}#`),
        `${at(10 + count * 62)} [Autorun|End] Finish Autorun`,
    ].join('\n');
}
// Imaging from 20:04 to about 20:13, under the guide log's two sessions
const SESSION_LOG = autorunLog('2025/10/23 20:04:00');

// Parsed without a location; parseLog is async, as it looks up the night's (Issue #397)
const parsed = text => (AsiairLogParser.isAutorunLog(text) ? AsiairLogParser : get(context, 'Phd2LogParser')).parse(text);
const sameNight = (session, guide) => LogAnalysisManager.logsFromSameNight(parsed(session), parsed(guide));
const wallClock = date => TimeUtils.formatWallClock(date);

test('parseLog tells a Session Log from a guide log, and neither from other text (Issue #442)', async () => {
    assert.strictEqual((await LogAnalysisManager.parseLog(SESSION_LOG)).kind, 'session');
    assert.strictEqual((await LogAnalysisManager.parseLog(GUIDE_LOG)).kind, 'guide');
    assert.strictEqual((await LogAnalysisManager.parseLog(GUIDE_LOG)).parsed.sessions.length, 2);
    assert.strictEqual(await LogAnalysisManager.parseLog('Some notes from the night\n'), null);
    assert.strictEqual(await LogAnalysisManager.parseLog(''), null);
});

test('logTimeRanges: each log\'s start and end, a guide log still open ending at its last session\'s start (Issue #442)', () => {
    const ranges = LogAnalysisManager.logTimeRanges(parsed(SESSION_LOG), parsed(GUIDE_LOG));
    assert.deepStrictEqual([ranges.session.start, ranges.session.end].map(wallClock), ['2025/10/23 20:04:00', '2025/10/23 20:12:26']);
    // The second session has no Guiding Ends
    assert.deepStrictEqual([ranges.guide.start, ranges.guide.end].map(wallClock), ['2025/10/23 20:05:40', '2025/10/23 20:12:05']);
});

test('logsFromSameNight: overlapping logs pair, consecutive nights don\'t, a guide log begun after midnight does (Issue #442)', () => {
    assert.strictEqual(sameNight(SESSION_LOG, GUIDE_LOG), true);
    assert.strictEqual(sameNight(autorunLog('2025/10/24 20:04:00'), GUIDE_LOG), false, 'the next night');
    assert.strictEqual(sameNight(autorunLog('2025/10/22 20:04:00'), GUIDE_LOG), false, 'the night before');
    // The Session Log starts the evening before; its guiding starts at 01:05
    assert.strictEqual(sameNight(autorunLog('2025/10/23 23:30:00', { count: 100 }), AFTER_MIDNIGHT_GUIDE_LOG), true);
    // The open session counts up to its start, 20:12:05, and no further
    assert.strictEqual(sameNight(autorunLog('2025/10/23 20:12:00'), GUIDE_LOG), true);
    assert.strictEqual(sameNight(autorunLog('2025/10/23 20:12:10'), GUIDE_LOG), false);
});

test('logsFromSameNight: a log with no times to compare isn\'t refused (Issue #442)', () => {
    const noTimes = { wallClock: { start: null, end: null } };
    assert.strictEqual(LogAnalysisManager.logTimeRanges(noTimes, parsed(GUIDE_LOG)), null);
    assert.strictEqual(LogAnalysisManager.logsFromSameNight(noTimes, parsed(GUIDE_LOG)), true);
    assert.strictEqual(LogAnalysisManager.logsFromSameNight(parsed(SESSION_LOG), { sessions: [] }), true);
    assert.strictEqual(LogAnalysisManager.logsFromSameNight(parsed(SESSION_LOG), null), true);
    assert.strictEqual(LogAnalysisManager.logsFromSameNight(parsed(SESSION_LOG), { sessions: [{ startTime: 'garbled' }] }), true);
});

/** The Imaging Log holds one session, on date, with the night's equipment */
function imagingLogSession(date) {
    stores = {};
    stores[get(context, 'APP_CONFIG.STORES.IMAGING_SESSIONS')] = new Map([[1, {
        id: 1, projectId: 1, date, telescope: EQUIPMENT.telescope.name, sensor: EQUIPMENT.sensor.name, location: EQUIPMENT.location.name,
    }]]);
}

test('analyze takes the telescope, sensor and location from the Imaging Log session on the log\'s night (Issue #442)', async () => {
    imagingLogSession('2025-10-23');
    const { fused, context: ctx } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null);
    assert.strictEqual(fused.subs.length, 8);
    assert.deepStrictEqual([ctx.telescopeName, ctx.sensorName, ctx.locationName], ['RedCat 51', 'ASI2600MM', 'Backyard']);
    assert.strictEqual(ctx.telescope, EQUIPMENT.telescope);
    assert.strictEqual(ctx.sensor, EQUIPMENT.sensor);
    assert.strictEqual(ctx.location, EQUIPMENT.location);
    assert.strictEqual(ctx.matchedImagingLogSession.id, 1);

    // A log begun after midnight is dated by its night's evening
    const late = await LogAnalysisManager.analyze(parsed(autorunLog('2025/10/24 01:04:00')), parsed(AFTER_MIDNIGHT_GUIDE_LOG), null);
    assert.strictEqual(late.context.telescopeName, 'RedCat 51');
});

test('analyze with no Imaging Log session that night leaves the equipment null (Issue #442)', async () => {
    imagingLogSession('2025-10-22');
    const { context: ctx } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null);
    for (const key of ['telescope', 'sensor', 'location', 'telescopeName', 'sensorName', 'locationName', 'matchedImagingLogSession']) {
        assert.strictEqual(ctx[key] ?? null, null, key);
    }
});

// -------------------------------------------------------------------------
// The analyze-logs task, with the desktop's invoke() stubbed
// -------------------------------------------------------------------------

/**
 * Run analyze-logs on two files ({ path: text }), with the PDF's document
 * definition given back as its bytes. Returns { code, stderr, stdout,
 * learnedNights }.
 */
async function analyzeLogs(files, log1, log2) {
    imagingLogSession('2025-10-23');
    SettingsManager.settings.learnedNights = [];
    const out = { code: null, stderr: [], stdout: null };
    context.window = {
        __TAURI__: {
            core: {
                invoke: async (command, args) => {
                    if (command === 'cli_read_file') {
                        if (!(args.path in files)) throw new Error(`No such file: ${args.path}`);
                        return files[args.path];
                    }
                    if (command === 'cli_write_stderr') out.stderr.push(args.text);
                    else if (command === 'cli_write_stdout') out.stdout = args.bytes;
                    else if (command === 'cli_exit') out.code = args.code;
                    else throw new Error(`unexpected invoke ${command}`);
                },
            },
        },
    };
    context.pdfMake = { createPdf: docDefinition => ({ getBuffer: async () => new TextEncoder().encode(JSON.stringify(docDefinition.content)) }) };
    await CliTasks.run({ command: 'analyze-logs', log1, log2 });
    out.learnedNights = SettingsManager.getLearnedNights().length;
    return out;
}

const FILES = { 'autorun.txt': SESSION_LOG, 'guide.txt': GUIDE_LOG };

test('analyze-logs: the two logs in either order write the report\'s PDF and learn the night (Issue #442)', async () => {
    for (const [log1, log2] of [['autorun.txt', 'guide.txt'], ['guide.txt', 'autorun.txt']]) {
        const { code, stderr, stdout, learnedNights } = await analyzeLogs(FILES, log1, log2);
        assert.strictEqual(code, CliTasks.EXIT.OK, stderr.join('\n'));
        assert.ok(Array.isArray(stdout) && stdout.length > 0, 'PDF bytes on stdout');
        assert.match(Buffer.from(stdout).toString(), /M 31/);
        assert.deepStrictEqual(stderr.map(line => line.split(':')[0]), ['Learned Sub Gap', 'Learned Dither Duration']);
        assert.strictEqual(learnedNights, 1);
    }
});

test('analyze-logs: the Session Log alone writes the report without guiding and learns the night (Issue #441)', async () => {
    const { code, stderr, stdout, learnedNights } = await analyzeLogs(FILES, 'autorun.txt', null);
    assert.strictEqual(code, CliTasks.EXIT.OK, stderr.join('\n'));
    const pdf = Buffer.from(stdout).toString();
    assert.match(pdf, /M 31/);
    assert.match(pdf, /No PHD2 guide log for this night/);
    assert.strictEqual(learnedNights, 1);
});

test('analyze-logs refuses with exit code 1, nothing written and nothing learned, as the Guide describes (Issue #442)', async () => {
    const refused = async (files, log1, log2, message) => {
        const { code, stderr, stdout, learnedNights } = await analyzeLogs(files, log1, log2);
        assert.strictEqual(code, CliTasks.EXIT.FAILED, message);
        assert.strictEqual(stdout, null, message);
        assert.strictEqual(learnedNights, 0, message);
        assert.strictEqual(stderr.length, 1, message);
        assert.ok(stderr[0].startsWith('analyze-logs failed: '), stderr[0]);
        return stderr[0];
    };
    const notes = { ...FILES, 'notes.txt': 'Some notes from the night\n' };
    assert.match(await refused(FILES, 'guide.txt', null, 'guide log alone'), /guide\.txt is a PHD2 Guide Log; give the night's Session Log too/);
    assert.match(await refused(notes, 'notes.txt', 'guide.txt', 'not a log'), /notes\.txt isn't an ASIAir Autorun log or a PHD2 guide log/);
    assert.match(await refused(FILES, 'missing.txt', 'guide.txt', 'missing file'), /No such file: missing\.txt/);
    assert.match(await refused({ ...FILES, 'other.txt': SESSION_LOG }, 'autorun.txt', 'other.txt', 'two Session Logs'),
        /autorun\.txt and other\.txt are both Session Logs; give one of each/);
    assert.match(await refused({ ...FILES, 'other.txt': GUIDE_LOG }, 'guide.txt', 'other.txt', 'two guide logs'),
        /guide\.txt and other\.txt are both PHD2 Guide Logs; give one of each/);

    // Logs a night apart, with when each starts and ends
    const nextNight = await refused({ ...FILES, 'autorun.txt': autorunLog('2025/10/24 20:04:00') }, 'autorun.txt', 'guide.txt', 'no overlap');
    assert.match(nextNight, /the logs don't overlap in time, so they're from different nights:/);
    assert.match(nextNight, /\n {2}autorun\.txt: \S+ 20:04 to \S+ 20:12\n {2}guide\.txt: \S+ 20:05 to \S+ 20:12$/);

});

test('analyze-logs: a night of only flats has no report and ends with exit code 1, after learning from it (Issue #442)', async () => {
    const { code, stderr, stdout } = await analyzeLogs({ ...FILES, 'autorun.txt': autorunLog('2025/10/23 20:04:00', { frames: 'flat' }) }, 'autorun.txt', 'guide.txt');
    assert.strictEqual(code, CliTasks.EXIT.FAILED);
    assert.strictEqual(stdout, null);
    assert.strictEqual(stderr.at(-1), 'analyze-logs failed: autorun.txt has no light subs, so there\'s no report');
});

test('analyze-logs: a log the parser fails on ends with exit code 1 and a message naming the file (Issues #408, #442)', async () => {
    const { parse } = AsiairLogParser;
    AsiairLogParser.parse = () => { throw new Error('unexpected line 12'); };
    try {
        const { code, stderr, stdout } = await analyzeLogs(FILES, 'autorun.txt', 'guide.txt');
        assert.strictEqual(code, CliTasks.EXIT.FAILED);
        assert.strictEqual(stdout, null);
        assert.deepStrictEqual(stderr, ['analyze-logs failed: couldn\'t read autorun.txt: unexpected line 12']);
    } finally {
        AsiairLogParser.parse = parse;
    }
});

// -------------------------------------------------------------------------
// The report on screen and in the PDF
// -------------------------------------------------------------------------

/** A pdfmake content tree's text, nodes joined by | */
const pdfText = node => typeof node === 'string' ? node
    : Array.isArray(node) ? node.map(pdfText).join('|')
    : node && typeof node === 'object' ? ['text', 'stack', 'columns', 'table', 'body', 'ul', 'ol'].filter(k => k in node).map(k => pdfText(node[k])).join('|')
    : '';

test('An incomplete guide session\'s warning is drawn in the PDF, whose font has no ⚠ (Issue #524)', async () => {
    const { SessionReportPdf } = get(context, '({ SessionReportPdf })');
    const report = async guideLog => {
        imagingLogSession('2025-10-23');
        const { fused, context: ctx } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(guideLog), null);
        const { content } = SessionReportPdf._docDefinition(fused, ctx);
        return { incomplete: ctx.phd2Parsed.sessions.map(s => s.incomplete), triangles: JSON.stringify(content).split('<svg').length - 1, text: pdfText(content) };
    };

    const cut = await report(GUIDE_LOG);
    assert.deepStrictEqual([...cut.incomplete], [false, true]);
    assert.strictEqual(cut.triangles, 1);
    const ended = await report(`${GUIDE_LOG.trimEnd()}\nGuiding Ends at 2025-10-23 20:14:35\n`);
    assert.deepStrictEqual([...ended.incomplete], [false, false]);
    assert.strictEqual(ended.triangles, 0);
    for (const { text } of [cut, ended]) assert.doesNotMatch(text, /[⚠→]/);
});

test('The screen and the PDF give the same finding counts and Data Quality, and neither has a § (Issue #442)', async () => {
    imagingLogSession('2025-10-23');
    const { fused, context: ctx } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null);
    const { SessionReportView, SessionReportPdf } = get(context, '({ SessionReportView, SessionReportPdf })');
    const html = SessionReportView._buildReportHtml(fused, ctx);
    const pdf = pdfText(SessionReportPdf._docDefinition(fused, ctx).content);

    // The night has findings and a failed invariant, so there's something to compare
    const counts = { ...SessionReportView._findingCounts(fused, ctx) };
    assert.ok(Object.values(counts).some(n => n > 0), JSON.stringify(counts));
    assert.ok(fused.invariants.some(i => !i.passed));

    const screenCounts = Object.fromEntries([...html.matchAll(/guide-flag-(critical|warning|info)">\w+<\/span> (\d+)/g)].map(m => [m[1], Number(m[2])]));
    const pdfCounts = Object.fromEntries([...pdf.matchAll(/(Critical|Warning|Info) \|(\d+)/g)].map(m => [m[1].toLowerCase(), Number(m[2])]));
    assert.deepStrictEqual(screenCounts, counts, 'screen');
    assert.deepStrictEqual(pdfCounts, counts, 'PDF');

    const screenQuality = html.slice(html.indexOf('>Data Quality</h4>'));
    const pdfQuality = pdf.slice(pdf.lastIndexOf('Data Quality'));
    const checked = text => text.match(/\d+ invariant\(s\) checked, \d+ failed\./)[0];
    assert.strictEqual(checked(pdfQuality), checked(screenQuality));
    const screenFailed = [...screenQuality.matchAll(/<li>(\w+) — <strong>(I\d+)<\/strong>/g)].map(m => `${m[1]} ${m[2]}`);
    const pdfFailed = [...pdfQuality.matchAll(/(\w+) — \|(I\d+)\|/g)].map(m => `${m[1]} ${m[2]}`);
    assert.ok(screenFailed.length > 0);
    assert.deepStrictEqual(pdfFailed, screenFailed);
    for (const label of ['Unmatched log lines: ', 'Subs without guide data: ']) {
        const line = text => text.slice(text.indexOf(label)).match(/^[^<|]*?(\d+|—)/)[0];
        assert.strictEqual(line(pdfQuality), line(screenQuality), label);
    }

    assert.ok(!html.replace(/<[^>]*>/g, '').includes('§'), 'screen');
    assert.ok(!pdf.includes('§'), 'PDF');
});

// --- Guiding bands scaled to the rig (Issue #410) ---

const Phd2LogParser = get(context, 'Phd2LogParser');
const SessionDetectors = get(context, 'SessionDetectors');
const d8Band = (rms, bands) => SessionDetectors.D8_elevatedGuiding({ metrics: { guideRmsSettled: rms }, rmsBands: bands })
    .map(f => f.title.match(/\((\w+)\)/)[1])[0] ?? 'normal';

test('The RMS bands are the reference rig\'s without a pixel scale, and scale with it', () => {
    const fixed = Phd2LogParser.rmsBands();
    assert.deepStrictEqual([fixed.elevated, fixed.high, fixed.critical, fixed.basis], [1.3, 2.0, 4.0, 'fixed']);
    const reference = Phd2LogParser.rmsBands(0.96);
    assert.deepStrictEqual([reference.elevated, reference.high, reference.critical, reference.basis], [1.3, 2.0, 4.0, 'rig']);
    const coarse = Phd2LogParser.rmsBands(1.92);
    assert.deepStrictEqual([coarse.elevated, coarse.high, coarse.critical].map(v => +v.toFixed(6)), [2.6, 4.0, 8.0]);
});

test('The same guiding in imaging pixels gets the same band on a widefield and a long-focal-length rig', () => {
    const cases = [[1.0, 'normal'], [1.5, 'elevated'], [2.5, 'high'], [5.0, 'critical']];
    for (const scale of [3.84, 0.96, 0.48]) {
        const bands = Phd2LogParser.rmsBands(scale);
        for (const [px, band] of cases) {
            // px reference pixels of error, at this rig's scale
            assert.strictEqual(d8Band(px * scale, bands), band, `${scale}"/px, ${px} px`);
        }
    }
    // Unscaled, the widefield rig's ordinary night read as high and the long one's bad night as normal
    assert.strictEqual(d8Band(1.0 * 3.84, Phd2LogParser.rmsBands()), 'high');
    assert.strictEqual(d8Band(1.5 * 0.48, Phd2LogParser.rmsBands()), 'normal');
    assert.ok(SessionDetectors.D8_elevatedGuiding({ metrics: { guideRmsSettled: 6 }, rmsBands: Phd2LogParser.rmsBands(3.84) })[0]
        .detail.includes('scaled to this rig\'s 3.84"/px'));
});

test('analyze scales the bands to the night\'s rig, and after five learned nights to the user\'s own median', async () => {
    imagingLogSession('2025-10-23');
    Object.assign(EQUIPMENT.telescope, { focalLength: 500 });
    Object.assign(EQUIPMENT.sensor, { pixelSizeX: 3.76, pixelSizeY: 3.76 });
    try {
        const scale = 206265 * 3.76 / 1000 / 500;
        let { fused, context: ctx } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null);
        assert.strictEqual(fused.rmsBands.basis, 'rig');
        assert.ok(Math.abs(fused.rmsBands.elevated - 1.3 * scale / 0.96) < 1e-9);
        assert.strictEqual(ctx.phd2Parsed.overall.excludedCriticalSessionCount, 0);

        // Analysing learns nothing; learnGuideRms does, in imaging pixels
        assert.strictEqual(SettingsManager.getLearnedGuideRms().length, 0);
        await LogAnalysisManager.learnGuideRms(fused, ctx);
        await LogAnalysisManager.learnGuideRms(fused, ctx);
        const learned = SettingsManager.getLearnedGuideRms();
        assert.deepStrictEqual([...learned.map(n => n.start)], ['2025/10/23 20:04:00']);
        assert.ok(Math.abs(learned[0].rmsPx - fused.metrics.guideRmsSettled / scale) < 1e-9);

        // Four earlier nights at 2 px: with this night's own figure left out, still too few
        for (const day of [10, 11, 12, 13]) await SettingsManager.addLearnedGuideRms({ start: `2025/10/${day} 20:00:00`, rmsPx: 2 });
        ({ fused } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null));
        assert.strictEqual(fused.rmsBands.basis, 'rig');

        // A fifth: the median is 2 px, so elevated is 1.30 / 1.12 of 2 px at this scale
        await SettingsManager.addLearnedGuideRms({ start: '2025/10/14 20:00:00', rmsPx: 2 });
        ({ fused } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null));
        assert.deepStrictEqual([fused.rmsBands.basis, fused.rmsBands.nights], ['learned', 5]);
        assert.ok(Math.abs(fused.rmsBands.elevated - 1.3 / 1.12 * 2 * scale) < 1e-9);
        assert.ok(SessionDetectors._rmsBandsBasis(fused.rmsBands).startsWith('Your median settled RMS over 5 earlier nights is 2.00 imaging px'));

        // Without the rig, the fixed bands, whatever was learned
        imagingLogSession('2025-10-22');
        ({ fused } = await LogAnalysisManager.analyze(parsed(SESSION_LOG), parsed(GUIDE_LOG), null));
        assert.strictEqual(fused.rmsBands.basis, 'fixed');

        await SettingsManager.resetLearnedValues();
        assert.strictEqual(SettingsManager.getLearnedGuideRms().length, 0);
    } finally {
        delete EQUIPMENT.telescope.focalLength;
        delete EQUIPMENT.sensor.pixelSizeX;
        delete EQUIPMENT.sensor.pixelSizeY;
    }
});

// --- Slow AF against the rig's own median (Issue #410) ---

/** The Autorun log with one successful autofocus of afS seconds after its last sub */
function withAf(log, afS) {
    const lines = log.split('\n');
    const t = TimeUtils.parseWallClock(lines.pop().slice(0, 19)).getTime();
    const at = seconds => TimeUtils.formatWallClock(new Date(t + seconds * 1000));
    return [...lines, `${at(0)} [AutoFocus|Begin] Run AF`, `${at(afS)} [AutoFocus|End] Auto focus succeeded`,
        `${at(afS + 1)} [Autorun|End] Finish Autorun`].join('\n');
}
const slowAf = ctx => ctx.findings.filter(f => f.code === 'D11_AF_DURATION_OUTLIER');

test('Without learned nights an AF is slow over 1.5 times the reference 109 s', () => {
    const run = afS => {
        const fused = { findings: [] };
        return SessionDetectors.D11_afHealth(fused, { asiairParsed: parsed(withAf(SESSION_LOG, afS)) })
            .filter(f => f.code === 'D11_AF_DURATION_OUTLIER');
    };
    assert.strictEqual(run(160).length, 0);
    const [finding] = run(170);
    assert.strictEqual(finding.title, '1 AF cycle(s) took over 1.5x the typical 109s');
    assert.ok(finding.detail.startsWith('Reference median is 109s, from the reference rig'));
});

test('After five learned nights on the same telescope and sensor, an AF is slow over 1.5 times their median', async () => {
    imagingLogSession('2025-10-23');
    const af170 = parsed(withAf(SESSION_LOG, 170));
    let { fused, context: ctx } = await LogAnalysisManager.analyze(af170, null, null);
    assert.strictEqual(ctx.afDuration.basis, 'reference');
    assert.strictEqual(slowAf(fused).length, 1);

    // Analysing learns nothing; learnAfDuration does, under the rig, once per night
    assert.strictEqual(SettingsManager.getLearnedAfDuration().length, 0);
    await LogAnalysisManager.learnAfDuration(ctx);
    await LogAnalysisManager.learnAfDuration(ctx);
    assert.deepStrictEqual([...SettingsManager.getLearnedAfDuration()].map(n => ({ ...n })),
        [{ start: '2025/10/23 20:04:00', telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 170 }]);

    // Four earlier nights at 150 s on this rig and one on another: with this night's own left out, still too few
    for (const day of [10, 11, 12, 13]) {
        await SettingsManager.addLearnedAfDuration({ start: `2025/10/${day} 20:00:00`, telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 150 });
    }
    await SettingsManager.addLearnedAfDuration({ start: '2025/10/09 20:00:00', telescope: 'Other', sensor: 'ASI2600MM', afS: 60 });
    ({ fused, context: ctx } = await LogAnalysisManager.analyze(af170, null, null));
    assert.strictEqual(ctx.afDuration.basis, 'reference');
    assert.strictEqual(slowAf(fused).length, 1);

    // A fifth: the median is 150 s, so 170 s is no longer slow and 230 s is
    await SettingsManager.addLearnedAfDuration({ start: '2025/10/14 20:00:00', telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 150 });
    ({ fused, context: ctx } = await LogAnalysisManager.analyze(af170, null, null));
    assert.deepStrictEqual({ ...ctx.afDuration }, { medianS: 150, nights: 5, basis: 'learned' });
    assert.strictEqual(slowAf(fused).length, 0);
    ({ fused } = await LogAnalysisManager.analyze(parsed(withAf(SESSION_LOG, 230)), null, null));
    const [finding] = slowAf(fused);
    assert.strictEqual(finding.title, '1 AF cycle(s) took over 1.5x the typical 150s');
    assert.ok(finding.detail.startsWith('Your median AF duration over 5 earlier nights with this telescope and sensor is 150s.'));

    // Without the rig, the reference median, whatever was learned; and nothing is learned
    imagingLogSession('2025-10-22');
    ({ fused, context: ctx } = await LogAnalysisManager.analyze(af170, null, null));
    assert.strictEqual(ctx.afDuration.basis, 'reference');
    assert.strictEqual(slowAf(fused).length, 1);
    const before = SettingsManager.getLearnedAfDuration().length;
    await LogAnalysisManager.learnAfDuration(ctx);
    assert.strictEqual(SettingsManager.getLearnedAfDuration().length, before);

    await SettingsManager.resetLearnedValues();
    assert.strictEqual(SettingsManager.getLearnedAfDuration().length, 0);
});

// --- Learned from your nights (Issue #466) ---

const LogAnalysisView = get(context, 'LogAnalysisView');

/** Run `astryx learned` with invoke() stubbed; returns { code, stdout } */
async function learnedCommand() {
    const out = { code: null, stdout: '' };
    context.window = {
        __TAURI__: {
            core: {
                invoke: async (command, args) => {
                    if (command === 'cli_write_stdout') out.stdout += new TextDecoder().decode(Uint8Array.from(args.bytes));
                    else if (command === 'cli_exit') out.code = args.code;
                    else if (command !== 'cli_write_stderr') throw new Error(`unexpected invoke ${command}`);
                },
            },
        },
    };
    context.TextEncoder = TextEncoder;
    await CliTasks.run({ command: 'learned' });
    return out;
}

const plain = value => JSON.parse(JSON.stringify(value));
// A night's date as the screen shows it, in the chosen Date Format
const day = date => TimeUtils.formatDisplayDate(date);

test('Learned from your nights: nothing learned shows the guiding row empty, its five nights to go, and the reference figures', async () => {
    await SettingsManager.resetLearnedValues();
    const summary = LogAnalysisManager.learnedSummary();
    assert.deepStrictEqual(plain(summary.guiding), { nights: 0, inUse: false, moreNights: 5, medianPx: null, newest: null });
    assert.deepStrictEqual(plain(summary.rigs), []);
    assert.deepStrictEqual(plain(LogAnalysisManager.learnedRows(summary)), [{
        label: 'Guiding, all rigs (imaging px)', nights: 0, af: '—', guiding: '—', newest: '—',
        status: '5 more nights before it\'s used', inUse: false, rig: null,
    }]);
    assert.strictEqual(LogAnalysisManager.learnedReferenceText(summary),
        'Until a figure is in use, the reference rig\'s: guiding median 1.12" (1.17 px at 0.96"/px), autofocus 109 s.');
});

test('Learned from your nights: guiding is one row for all rigs, autofocus one per rig, each in use from five nights', async () => {
    await SettingsManager.resetLearnedValues();
    Object.assign(EQUIPMENT.telescope, { focalLength: 500 });
    Object.assign(EQUIPMENT.sensor, { pixelSizeX: 3.76, pixelSizeY: 3.76 });
    try {
        for (const [day, rmsPx] of [[10, 1], [11, 2], [12, 3]]) await SettingsManager.addLearnedGuideRms({ start: `2025/10/${day} 20:00:00`, rmsPx });
        for (const day of [10, 11, 12, 13, 14]) {
            await SettingsManager.addLearnedAfDuration({ start: `2025/10/${day} 20:00:00`, telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 140 + day });
        }
        await SettingsManager.addLearnedAfDuration({ start: '2025/10/09 20:00:00', telescope: 'Other', sensor: 'ASI2600MM', afS: 60 });

        let summary = LogAnalysisManager.learnedSummary();
        assert.deepStrictEqual(plain(summary.guiding), { nights: 3, inUse: false, moreNights: 2, medianPx: 2, newest: '2025/10/12 20:00:00' });
        const scale = 206265 * 3.76 / 1000 / 500;
        const [other, redcat] = summary.rigs;
        assert.deepStrictEqual([other.telescope, other.nights, other.inUse, other.moreNights, other.afMedianS, other.guideMedianArcsec],
            ['Other', 1, false, 4, 60, null]);
        assert.deepStrictEqual([redcat.telescope, redcat.nights, redcat.inUse, redcat.moreNights, redcat.afMedianS, redcat.newest],
            ['RedCat 51', 5, true, 0, 152, '2025/10/14 20:00:00']);
        assert.ok(Math.abs(redcat.guideMedianArcsec - 2 * scale) < 1e-9);

        const rows = LogAnalysisManager.learnedRows(summary);
        assert.deepStrictEqual(plain(rows.map(r => [r.label, r.nights, r.af, r.guiding, r.newest, r.status])), [
            ['Guiding, all rigs (imaging px)', 3, '—', '2.00 px', day('2025-10-12'), '2 more nights before it\'s used'],
            ['Other + ASI2600MM', 1, '60 s', '—', day('2025-10-09'), '4 more nights before it\'s used'],
            ['RedCat 51 + ASI2600MM', 5, '152 s', `${(2 * scale).toFixed(2)}"`, day('2025-10-14'), 'In use'],
        ]);

        // Two more guiding nights put guiding in use
        for (const day of [13, 14]) await SettingsManager.addLearnedGuideRms({ start: `2025/10/${day} 20:00:00`, rmsPx: 2 });
        summary = LogAnalysisManager.learnedSummary();
        assert.deepStrictEqual([summary.guiding.nights, summary.guiding.inUse, summary.guiding.moreNights], [5, true, 0]);
        assert.strictEqual(LogAnalysisManager.learnedRows(summary)[0].status, 'In use');
    } finally {
        delete EQUIPMENT.telescope.focalLength;
        delete EQUIPMENT.sensor.pixelSizeX;
        delete EQUIPMENT.sensor.pixelSizeY;
    }
});

test('Learned from your nights: the Sub Gap and Dither Duration, each in use from its first night or at its default', async () => {
    await SettingsManager.resetLearnedValues();
    let summary = LogAnalysisManager.learnedSummary();
    assert.deepStrictEqual(plain(LogAnalysisManager.learnedTimingRows(summary)), [
        { label: 'Sub Gap', nights: 0, value: '5 s', newest: '—', status: 'Default (5 s)', inUse: false, timing: 'subGapS' },
        { label: 'Dither Duration', nights: 0, value: '25 s', newest: '—', status: 'Default (25 s)', inUse: false, timing: 'ditherS' },
    ]);
    await SettingsManager.addLearnedNight({ start: '2025/10/11 20:00:00', subGapS: 3, ditherS: null }, { subGapS: 3 });
    await SettingsManager.addLearnedNight({ start: '2025/10/10 20:00:00', subGapS: 4, ditherS: 20 }, { subGapS: 3.5, ditherS: 20 });
    summary = LogAnalysisManager.learnedSummary();
    assert.deepStrictEqual(plain(LogAnalysisManager.learnedTimingRows(summary).map(r => [r.nights, r.value, r.newest, r.status])), [
        [2, '3.5 s', day('2025-10-11'), 'In use'],
        [1, '20 s', day('2025-10-10'), 'In use'],
    ]);
    const html = LogAnalysisView._learnedHtml(LogAnalysisManager.learnedRows(summary), summary, LogAnalysisManager.learnedTimingRows(summary), LogAnalysisManager.learnedCalibrationRows(summary));
    assert.ok(html.includes('data-learned-reset="subGapS"') && html.includes('data-learned-reset="ditherS"'));
    assert.ok(html.includes('data-learned-reset="all"'), 'a learned timing alone offers Reset All');
    await SettingsManager.resetLearnedValues();
});

test('Learned from your nights: Reset on a timing sets it back to its default and drops its nights\' figures, keeping the other\'s', async () => {
    await SettingsManager.resetLearnedValues();
    await SettingsManager.addLearnedNight({ start: '2025/10/11 20:00:00', subGapS: 3, ditherS: null }, { subGapS: 3 });
    await SettingsManager.addLearnedNight({ start: '2025/10/10 20:00:00', subGapS: 4, ditherS: 20 }, { subGapS: 3.5, ditherS: 20 });
    await LogAnalysisManager.forgetLearned({ timing: 'subGapS' });
    assert.strictEqual(SettingsManager.getLearnedSubGapS(), 5);
    assert.strictEqual(SettingsManager.getLearnedDitherDurationS(), 20);
    // The night with only a Sub Gap is forgotten, so its log can teach again
    assert.deepStrictEqual(plain(SettingsManager.getLearnedNights()), [{ start: '2025/10/10 20:00:00', subGapS: null, ditherS: 20 }]);
    assert.ok(!SettingsManager.hasLearnedFromLog('2025/10/11 20:00:00'));
    await LogAnalysisManager.forgetLearned({ timing: 'ditherS' });
    assert.strictEqual(SettingsManager.getLearnedDitherDurationS(), 25);
    assert.deepStrictEqual(plain(SettingsManager.getLearnedNights()), []);
});

test('Learned from your nights: reset forgets one rig\'s autofocus or the guiding; Reset All forgets all four', async () => {
    await SettingsManager.resetLearnedValues();
    SettingsManager.settings.learnedSubGapS = 3.5;
    SettingsManager.settings.learnedDitherDurationS = 20;
    const seed = async () => {
        await SettingsManager.addLearnedGuideRms({ start: '2025/10/10 20:00:00', rmsPx: 1 });
        await SettingsManager.addLearnedAfDuration({ start: '2025/10/10 20:00:00', telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 100 });
        await SettingsManager.addLearnedAfDuration({ start: '2025/10/11 20:00:00', telescope: 'Other', sensor: 'ASI2600MM', afS: 60 });
    };
    const rigNames = () => LogAnalysisManager.learnedSummary().rigs.map(r => r.telescope);

    await seed();
    await LogAnalysisManager.forgetLearned({ rig: { telescope: 'Other', sensor: 'ASI2600MM' } });
    assert.deepStrictEqual(plain(rigNames()), ['RedCat 51']);
    assert.strictEqual(SettingsManager.getLearnedGuideRms().length, 1);

    await LogAnalysisManager.forgetLearned({ guiding: true });
    assert.strictEqual(SettingsManager.getLearnedGuideRms().length, 0);
    assert.deepStrictEqual(plain(rigNames()), ['RedCat 51']);

    assert.strictEqual(SettingsManager.settings.learnedSubGapS, 3.5, 'a guiding or rig reset keeps the timings');

    await seed();
    await LogAnalysisManager.forgetLearned();
    assert.strictEqual(SettingsManager.getLearnedGuideRms().length, 0);
    assert.deepStrictEqual(plain(rigNames()), []);
    assert.strictEqual(SettingsManager.getLearnedSubGapS(), 5);
    assert.strictEqual(SettingsManager.getLearnedDitherDurationS(), 25);

    // Saved, so it holds after a restart on either platform
    const saved = stores[get(context, 'APP_CONFIG.STORES.SETTINGS')].get('app-settings').data;
    assert.strictEqual(saved.learnedGuideRms, undefined);
    assert.strictEqual(saved.learnedAfDuration, undefined);
});

test('astryx learned prints the same rows as the screen, then the reference figures', async () => {
    await SettingsManager.resetLearnedValues();
    await SettingsManager.addLearnedAfDuration({ start: '2025/10/10 20:00:00', telescope: 'RedCat 51', sensor: 'ASI2600MM', afS: 100 });
    const { code, stdout } = await learnedCommand();
    assert.strictEqual(code, CliTasks.EXIT.OK);
    const lines = stdout.split('\n');
    assert.match(lines[0], /^Learned for\s+Nights\s+Median AF\s+Median Guiding RMS\s+Newest Night\s+Status$/);
    assert.match(lines[1], /^Guiding, all rigs \(imaging px\)\s+0\s+—\s+—\s+—\s+5 more nights before it's used$/);
    assert.ok(lines[2].startsWith('RedCat 51 + ASI2600MM'));
    assert.deepStrictEqual(lines[2].split(/\s{2,}/), ['RedCat 51 + ASI2600MM', '1', '100 s', '—', day('2025-10-10'), '4 more nights before it\'s used']);
    // Columns line up
    assert.strictEqual(lines[1].indexOf('  0  ') + 2, lines[0].indexOf('Nights'));
    assert.strictEqual(lines[2].indexOf('  1  ') + 2, lines[0].indexOf('Nights'));
    assert.strictEqual(lines[4], LogAnalysisManager.learnedReferenceText(LogAnalysisManager.learnedSummary()));
    assert.match(lines[6], /^Sequence Planner\s+Nights\s+Average\s+Newest Night\s+Status$/);
    assert.deepStrictEqual(lines[7].split(/\s{2,}/), ['Sub Gap', '0', '5 s', '—', 'Default (5 s)']);
    assert.deepStrictEqual(lines[8].split(/\s{2,}/), ['Dither Duration', '0', '25 s', '—', 'Default (25 s)']);
});

test('Learned from your nights shows telescope and sensor names as text, never markup', async () => {
    await SettingsManager.resetLearnedValues();
    const canary = '<b class="canary">"\'&';
    await SettingsManager.addLearnedAfDuration({ start: '2025/10/10 20:00:00', telescope: canary, sensor: canary, afS: 100 });
    const summary = LogAnalysisManager.learnedSummary();
    const html = LogAnalysisView._learnedHtml(LogAnalysisManager.learnedRows(summary), summary, LogAnalysisManager.learnedTimingRows(summary), LogAnalysisManager.learnedCalibrationRows(summary));
    assert.ok(!html.includes('<b class="canary">'));
    assert.ok(html.includes('&lt;b class=&quot;canary&quot;&gt;&quot;&#39;&amp; + &lt;b class=&quot;canary&quot;&gt;'));
    // A Reset per row with nights, and Reset All
    assert.ok(html.includes('data-learned-reset="1"'));
    assert.ok(!html.includes('data-learned-reset="0"'));
    assert.ok(html.includes('data-learned-reset="all"'));
    await SettingsManager.resetLearnedValues();
});

test('A finding that quotes a learned median links to Learned from your nights; one on the reference doesn\'t', () => {
    const SessionReportView = get(context, 'SessionReportView');
    const finding = code => ({ code, severity: 'info', title: 't', detail: 'd', confidence: 'measured', affectedSubs: [], ruledOut: [] });
    const fs = basis => ({ findings: [finding('D8_ELEVATED_GUIDING'), finding('D11_AF_DURATION_OUTLIER')], rmsBands: { basis } });
    const links = (guideBasis, afBasis) => SessionReportView._findingItems(fs(guideBasis), { afDuration: { basis: afBasis } })
        .map(i => i.quotesLearned);
    assert.deepStrictEqual(plain(links('learned', 'learned')), [true, true]);
    assert.deepStrictEqual(plain(links('rig', 'reference')), [false, false]);
    assert.deepStrictEqual(plain(links('learned', 'reference')), [true, false]);
    const html = SessionReportView._buildFindingsHtml(fs('learned'), { afDuration: { basis: 'reference' } });
    assert.strictEqual(html.split('class="log-learned-link"').length - 1, 1);
});

test('Learned from your nights: each guide rig\'s calibration, used from its third night, reset on its own (Issue #508)', async () => {
    await SettingsManager.resetLearnedValues();
    const rig = { camera: 'ZWO ASI120MM Mini', focalLengthMm: 120, binning: 2 };
    const night = (start, kMs) => SettingsManager.addLearnedCalibration({ start, ...rig, pixelScale: 12.9, kMs });
    await night('2025/10/10 20:00:00', 16000);
    await night('2025/10/11 20:00:00', 16400);
    let rows = LogAnalysisManager.learnedCalibrationRows(LogAnalysisManager.learnedSummary());
    assert.deepStrictEqual(plain(rows.map(r => [r.label, r.nights, r.inUse, r.status])),
        [['ZWO ASI120MM Mini, 120 mm, Bin2', 2, false, '1 more night before it\'s used']]);
    assert.strictEqual(LogAnalysisManager._learnedCalibration('2025/10/12 20:00:00', rig), null);
    await night('2025/10/12 20:00:00', 16200);
    // Loading a night again replaces it
    await night('2025/10/12 20:00:00', 16200);
    rows = LogAnalysisManager.learnedCalibrationRows(LogAnalysisManager.learnedSummary());
    assert.deepStrictEqual(plain(rows.map(r => [r.nights, r.step, r.status])), [[3, '1400 ms', 'In use']]);
    // A night's own figure is left out of what it's judged by
    assert.strictEqual(LogAnalysisManager._learnedCalibration('2025/10/12 20:00:00', rig), null);
    assert.strictEqual(LogAnalysisManager._learnedCalibration('2025/10/13 20:00:00', rig).kMs, 16200);
    assert.strictEqual(LogAnalysisManager._learnedCalibration('2025/10/13 20:00:00', { ...rig, binning: 1 }), null);

    const summary = LogAnalysisManager.learnedSummary();
    const html = LogAnalysisView._learnedHtml(LogAnalysisManager.learnedRows(summary), summary, LogAnalysisManager.learnedTimingRows(summary), LogAnalysisManager.learnedCalibrationRows(summary));
    assert.ok(html.includes('data-learned-reset="calibration-0"'));
    await LogAnalysisManager.forgetLearned({ guideRig: rig });
    assert.deepStrictEqual([...SettingsManager.getLearnedCalibration()], []);
});
