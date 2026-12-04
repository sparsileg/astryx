/**
 * clock-change.test.js
 * Log Analysis on nights when the clock changes (Issue #397): the ASIAir
 * logs local clock time, so a fall-back repeats an hour and a
 * spring-forward skips one. Durations must come out as on a night without
 * a change, the report must still show the log's own times, and guiding
 * must be matched to the subs it really ran under (Issues #437 item 3,
 * #440 item 1). just test-js runs this under four computer time zones.
 */

const { test } = require('node:test');
const assert = require('node:assert');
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
    'js/log-analysis-manager.js',
    'js/session-report-view.js',
]);
const { AsiairLogParser, SessionFusion, SessionInvariants, SessionReportView, LogAnalysisManager, TimeUtils } =
    get(context, '({ AsiairLogParser, SessionFusion, SessionInvariants, SessionReportView, LogAnalysisManager, TimeUtils })');

const NEW_YORK = { timezone: -5, timeZone: 'America/New_York' };
const BERLIN = { timezone: 1, timeZone: 'Europe/Berlin' };

const SUBS = 24;
const EXPOSURE_S = 300;
const GAP_S = 10;

// An instant as the clock at a zone shows it, in the log's format
const clockText = (ms, timeZone) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
    return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
};

// 24 subs of 300 s, 10 s apart, from startMs (UTC), logged on a zone's clock
const night = (startMs, timeZone) => {
    const at = s => clockText(startMs + s * 1000, timeZone);
    const lines = [
        `Log enabled at ${at(0)}`,
        `${at(0)} [Autorun|Begin] M 31 Start`,
        `${at(0)} Mount slews to target position: RA:0h42m44s DEC:+41°16'09"`,
        `${at(0)} Shooting ${SUBS} light frames, exposure ${EXPOSURE_S}.0s Bin1`,
    ];
    const subTimes = [];
    for (let i = 0; i < SUBS; i++) {
        const s = 60 + i * (EXPOSURE_S + GAP_S);
        subTimes.push(at(s));
        lines.push(`${at(s)} Exposure ${EXPOSURE_S}.0s image ${i + 1}#`);
    }
    lines.push(`${at(60 + SUBS * (EXPOSURE_S + GAP_S))} [Autorun|End] Finish Autorun`);
    return { text: lines.join('\n'), subTimes };
};

// The durations a clock change would throw off
const durations = parsed => {
    const subs = parsed.runs.flatMap(r => r.blocks.flatMap(b => b.subs));
    const gaps = subs.slice(1).map((sub, i) => (sub.startedAt - subs[i].startedAt) / 1000 - EXPOSURE_S);
    const imaging = parsed.events.filter(e => e.type === 'imaging').reduce((sum, e) => sum + e.durationS, 0);
    return { wallClockS: parsed.wallClock.wallClockS, imaging, minGap: Math.min(...gaps), maxGap: Math.max(...gaps) };
};

// Each night starts an hour or so before its change, so the change falls mid-run
const NIGHTS = {
    'US fall-back': { startMs: Date.UTC(2026, 10, 1, 4, 55), location: NEW_YORK, back: true },
    'US spring-forward': { startMs: Date.UTC(2026, 2, 8, 5, 55), location: NEW_YORK, back: false },
    'EU fall-back': { startMs: Date.UTC(2026, 9, 24, 23, 55), location: BERLIN, back: true },
    'EU spring-forward': { startMs: Date.UTC(2026, 2, 28, 23, 55), location: BERLIN, back: false },
};
// The same night a week earlier, with no change
const normal = (startMs, location) => durations(AsiairLogParser.parse(night(startMs - 7 * 86400000, location.timeZone).text));

test('With the night\'s location, a clock-change night gives the durations of a night without one, both ways, US and EU', () => {
    for (const [name, { startMs, location, back }] of Object.entries(NIGHTS)) {
        const expected = normal(startMs, location);
        assert.strictEqual(expected.minGap, GAP_S, `${name}: the night without a change`);
        const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text, location);
        assert.deepStrictEqual(durations(parsed), expected, name);
        assert.strictEqual(parsed.clockChange.shiftS, back ? 3600 : -3600, name);
        assert.strictEqual(parsed.clockChange.fromZone, true, name);
    }
});

test('Without a location a fall-back is found from the log\'s step back of an hour; a spring-forward is left alone', () => {
    for (const [name, { startMs, location, back }] of Object.entries(NIGHTS)) {
        const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text);
        if (back) {
            assert.deepStrictEqual(durations(parsed), normal(startMs, location), name);
            assert.strictEqual(parsed.clockChange.fromZone, false, name);
        } else {
            // A +1 h step can't be told from an hour's pause
            assert.strictEqual(parsed.clockChange, null, name);
            assert.strictEqual(durations(parsed).maxGap, GAP_S + 3600, name);
        }
    }
});

test('Before the fix the fall-back night lost an hour: the repeated hour gave a sub gap of nearly -1 h', () => {
    const { startMs, location } = NIGHTS['US fall-back'];
    const { text } = night(startMs, location.timeZone);
    // A night with no change has no correction to make
    assert.strictEqual(AsiairLogParser.parse(night(startMs - 7 * 86400000, location.timeZone).text, location).clockChange, null);
    // The log itself steps back: the first sub after the change is logged before the one ahead of it
    const times = text.split('\n').map(l => TimeUtils.parseWallClock(l.replace('Log enabled at ', ''))).filter(Boolean);
    assert.ok(times.some((t, i) => i > 0 && t < times[i - 1]));
});

test('Report times are the log\'s own, and Data Quality says the clock changed', () => {
    for (const [name, { startMs, location, back }] of Object.entries(NIGHTS)) {
        for (const withLocation of back ? [true, false] : [true]) {
            const { text, subTimes } = night(startMs, location.timeZone);
            const asiairParsed = AsiairLogParser.parse(text, withLocation ? location : null);
            const fused = SessionFusion.fuseNight(asiairParsed);
            const label = `${name}${withLocation ? '' : ', no location'}`;
            assert.deepStrictEqual([...fused.subs].map(s => TimeUtils.formatWallClock(AsiairLogParser.logClock(s.startedAt))), subTimes, label);
            assert.deepStrictEqual([...fused.subs].map(s => AsiairLogParser.fmtTime(s.startedAt)), subTimes.map(t => t.slice(11, 16)), label);
            const note = SessionReportView._dataQualityNotes({ asiairParsed }).join(' ');
            const changedAt = TimeUtils.formatWallClock(asiairParsed.clockChange.textAt).slice(11, 16);
            assert.ok(note.includes(`The clock went ${back ? 'back' : 'forward'} an hour at ${changedAt}`), `${label}: ${note}`);
        }
    }
});

test('A log time converts to its real instant across a clock change, for the astronomy', () => {
    for (const [name, { startMs, location }] of Object.entries(NIGHTS)) {
        const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text, location);
        SessionFusion.fuseNight(parsed);
        const subs = parsed.runs.flatMap(r => r.blocks.flatMap(b => b.subs));
        subs.forEach((sub, i) => {
            const expected = startMs + (60 + i * (EXPOSURE_S + GAP_S)) * 1000;
            assert.strictEqual(AsiairLogParser.toInstant(sub.startedAt, location).getTime(), expected, `${name} sub ${i + 1}`);
        });
    }
});

// #440 item 1: PHD2 counts each frame from its session's start in real
// time, so after a fall-back each sub must be matched to the guiding it
// really ran under, not the guiding of an hour earlier
test('On a fall-back night, a stretch of bad guiding rejects only the subs that ran under it', () => {
    const { startMs, location } = NIGHTS['US fall-back'];
    const guideStartMs = startMs - 5 * 60000;
    const subStartS = i => 60 + i * (EXPOSURE_S + GAP_S) + 5 * 60;
    // Bad guiding under subs 12-14, by real time from the guide session's start
    const badFrom = subStartS(11), badTo = subStartS(13) + EXPOSURE_S;
    const frames = [];
    for (let t = 0; t < 3 * 3600; t += 2) {
        const bad = t >= badFrom && t < badTo;
        const wobble = (t % 4 === 0 ? 1 : -1) * (bad ? 3 : 0.3);
        frames.push({ n: frames.length + 1, t, raRaw: wobble, decRaw: wobble, snr: 30, settled: true });
    }
    const phd2Parsed = {
        sessions: [{
            num: 1, startTime: clockText(guideStartMs, location.timeZone).replace(/\//g, '-'), endTime: null,
            equipment: { pixelScaleArcsec: 1 }, frames, drops: [], ditherEvents: [], settleWindows: [],
        }],
        equipment: { pixelScale: 1 },
    };
    for (const withLocation of [true, false]) {
        const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text, withLocation ? location : null);
        const fused = SessionFusion.fuseNight(parsed, phd2Parsed);
        const rejected = fused.subs.filter(s => s.tier === 'reject').map(s => s.imageNo);
        assert.deepStrictEqual([...rejected], [12, 13, 14], withLocation ? 'with location' : 'detected');
    }
});

test('A PHD2 session that starts after a fall-back is put on the evening\'s clock too', () => {
    const { startMs, location } = NIGHTS['US fall-back'];
    const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text, location);
    SessionFusion.fuseNight(parsed);
    // 06:30 UTC is 01:30 EST, after the change and before the previous session's 01:45 EDT: 02:30 on the evening's EDT clock
    const evening = AsiairLogParser.toEveningClock(TimeUtils.parseWallClock(clockText(Date.UTC(2026, 10, 1, 6, 30), location.timeZone)),
        TimeUtils.parseWallClock(clockText(Date.UTC(2026, 10, 1, 5, 45), location.timeZone)));
    assert.strictEqual(TimeUtils.formatWallClock(evening), '2026/11/01 02:30:00');
    // 05:30 UTC is 01:30 EDT, before the change: unchanged
    const before = AsiairLogParser.toEveningClock(TimeUtils.parseWallClock(clockText(Date.UTC(2026, 10, 1, 5, 30), location.timeZone)),
        TimeUtils.parseWallClock(clockText(Date.UTC(2026, 10, 1, 5, 0), location.timeZone)));
    assert.strictEqual(TimeUtils.formatWallClock(before), '2026/11/01 01:30:00');
});

// #397: everything else that sets guide sessions against the subs reads
// their times on the evening's clock too
test('On a fall-back night, guide sessions after the change still cover their blocks and count by pier side', () => {
    const { startMs, location } = NIGHTS['US fall-back'];
    const at = s => clockText(startMs + s * 1000, location.timeZone).replace(/\//g, '-');
    // One 20-minute guide session after another, through the whole run
    const sessions = Array.from({ length: 7 }, (_, i) => ({
        num: i + 1, startTime: at(i * 1200), endTime: at(i * 1200 + 1190),
        geometry: { pierSide: 'East' }, stats: { totRms: 0.5 + i / 100 },
        equipment: { pixelScaleArcsec: 1 }, frames: [], drops: [], ditherEvents: [], settleWindows: [],
    }));
    const phd2Parsed = { sessions, equipment: { pixelScale: 1 } };
    const parsed = AsiairLogParser.parse(night(startMs, location.timeZone).text, location);
    const times = [...AsiairLogParser.guideTimes(sessions).values()];
    times.forEach((t, i) => {
        assert.strictEqual(AsiairLogParser.toInstant(t.start, location).getTime(), startMs + i * 1200000, `start ${i + 1}`);
        assert.strictEqual(t.end - t.start, 1190000, `length ${i + 1}`);
    });
    const fused = SessionFusion.fuseNight(parsed, phd2Parsed);
    assert.strictEqual(SessionInvariants._checkI5(fused, parsed, phd2Parsed).passed, true);
    // The seventh session starts after the last sub does
    assert.match(SessionReportView._pierSideText(fused, phd2Parsed), /\(n=6\)/);
    assert.strictEqual(LogAnalysisManager.logTimeRanges(parsed, phd2Parsed).guide.end.getTime(), times[6].end.getTime());
});
