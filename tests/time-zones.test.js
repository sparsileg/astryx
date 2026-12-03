/**
 * time-zones.test.js
 * Daylight saving follows each location's own time zone, not the time zone
 * of the computer running the app, and every view decides it for a night at
 * the same moment. just test-js runs this under four computer time zones.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

const context = loadApp([
    'js/config.js',
    'js/settings-manager.js',
    'js/utils-time.js',
]);
const { SettingsManager, TimeUtils } = get(context, '({ SettingsManager, TimeUtils })');

test('standard offsets come from the IANA zone, half-hour zones included', () => {
    const cases = {
        'America/New_York': -5, 'Europe/London': 0, 'Europe/Dublin': 0, 'Asia/Kolkata': 5.5,
        'America/St_Johns': -3.5, 'Australia/Adelaide': 9.5, 'America/Santiago': -4,
        'Pacific/Honolulu': -10, 'UTC': 0,
    };
    for (const [zone, offset] of Object.entries(cases)) {
        assert.strictEqual(TimeUtils.standardOffsetHours(zone, new Date(Date.UTC(2026, 0, 1))), offset, zone);
    }
});

test('daylight saving follows the location, in either hemisphere', () => {
    const night = (y, m, d) => new Date(y, m - 1, d);
    const cases = [
        ['home', night(2026, 1, 15), false], ['home', night(2026, 7, 15), true],
        ['london', night(2026, 7, 15), true], ['helsinki', night(2026, 12, 15), false],
        // Southern summer is northern winter
        ['cerroTololo', night(2026, 1, 15), true], ['cerroTololo', night(2026, 7, 15), false],
        // No daylight saving at all
        ['capeTown', night(2026, 1, 15), false], ['maunaKea', night(2026, 7, 15), false],
        ['equator', night(2026, 7, 15), false],
    ];
    for (const [site, date, expected] of cases) {
        assert.strictEqual(SettingsManager.isDSTOnDate(date, SITES[site]), expected, `${site} ${date.toDateString()}`);
    }
});

test('the night of a clock change takes the evening\'s clock', () => {
    // US clocks change at 02:00 on 2026-03-08 and 2026-11-01
    const cases = [['2026-03-07', false], ['2026-03-08', true], ['2026-10-31', true], ['2026-11-01', false]];
    for (const [date, expected] of cases) {
        const [y, m, d] = date.split('-').map(Number);
        assert.strictEqual(SettingsManager.isDSTOnDate(new Date(y, m - 1, d), SITES.home), expected, date);
    }
    // At an instant, the change lands at 02:00 local (07:00 UTC)
    assert.strictEqual(SettingsManager.isDSTActive(new Date(Date.UTC(2026, 2, 8, 6, 59)), SITES.home), false);
    assert.strictEqual(SettingsManager.isDSTActive(new Date(Date.UTC(2026, 2, 8, 7, 1)), SITES.home), true);
});

test('a location without a time zone gets no daylight saving', () => {
    const { timeZone, ...noZone } = SITES.home;
    assert.strictEqual(SettingsManager.isDSTOnDate(new Date(2026, 6, 15), noZone), false);
});

test('plan times show the location\'s clock, whatever the computer\'s zone (issue #263)', () => {
    // 2026-07-15 03:30 UTC: 23:30 EDT at home (the evening before), 17:30 HST
    // on Mauna Kea, 04:30 BST in London, 09:00 IST for a half-hour zone
    const instant = new Date(Date.UTC(2026, 6, 15, 3, 30));
    assert.strictEqual(TimeUtils.formatLocalTime(instant, SITES.home), '23:30');
    assert.strictEqual(TimeUtils.formatLocalTime(instant, SITES.maunaKea), '17:30');
    assert.strictEqual(TimeUtils.formatLocalTime(instant, SITES.london), '04:30');
    assert.strictEqual(TimeUtils.formatLocalTime(instant, { timezone: 5.5, timeZone: 'Asia/Kolkata' }), '09:00');
    // Agrees with the time Daily Visibility shows for the same instant
    assert.ok(TimeUtils.formatLocalTimeWithDate(instant, SITES.home).startsWith('23:30 '));
});

// East of UTC+12, where local noon falls on the previous UTC day (Issue #420)
const AUCKLAND = { timezone: 12, timeZone: 'Pacific/Auckland' };
const CHATHAM = { timezone: 12.75, timeZone: 'Pacific/Chatham' };

/**
 * Every wall-clock time, at 15-minute steps, from `from` for `hours` hours
 * at a location, with the instants Intl says show it there: none in the
 * spring-forward gap, two in the repeated hour
 */
const wallClocks = (location, from, hours) => {
    const format = new Intl.DateTimeFormat('en-CA', {
        timeZone: location.timeZone, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const text = instant => {
        const p = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
        return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}:${p.second}`;
    };
    const start = Date.parse(from);
    const shown = new Map();
    // Instants a day either side, so every wall time in the window is found
    for (let t = start - 86400000; t <= start + (hours + 24) * 3600000; t += 900000) {
        const key = text(new Date(t));
        shown.set(key, [...(shown.get(key) ?? []), t]);
    }
    // The window's wall times, stepped as text so the gap's are included
    const times = [];
    const first = TimeUtils.parseWallClock(text(new Date(start))).getTime();
    for (let t = first; t <= first + hours * 3600000; t += 900000) {
        times.push(TimeUtils.formatWallClock(new Date(t)));
    }
    return times.map(time => ({ time, instants: shown.get(time) ?? [] }));
};

test('A log time on a clock-change night names an instant showing that time, either hemisphere (Issue #420)', () => {
    const nights = [
        // US spring forward (02:00 → 03:00) and fall back (02:00 → 01:00)
        [SITES.home, '2026-03-08T03:00:00Z'], [SITES.home, '2026-11-01T03:00:00Z'],
        // Chile changes at midnight: back an hour on 4–5 April, forward on 5–6 September
        [SITES.cerroTololo, '2026-04-04T23:00:00Z'], [SITES.cerroTololo, '2026-09-05T23:00:00Z'],
        // New Zealand, UTC+12/+13
        [AUCKLAND, '2026-04-04T10:00:00Z'], [AUCKLAND, '2026-09-26T10:00:00Z'],
    ];
    for (const [location, from] of nights) {
        const times = wallClocks(location, from, 8);
        const repeated = times.filter(t => t.instants.length === 2);
        const missing = times.filter(t => t.instants.length === 0);
        assert.strictEqual(repeated.length + missing.length, 4, `${location.timeZone} ${from}: the window holds the change`);
        for (const { time, instants } of times) {
            const result = TimeUtils.wallClockToInstant(TimeUtils.parseWallClock(time), location).getTime();
            if (instants.length) {
                // An ordinary time is its one instant; a repeated one, either of its two
                assert.ok(instants.includes(result), `${location.timeZone} ${time}`);
            } else {
                // A time the clock skipped can't be in a log: it lands within the hour
                // either side, not a day or an offset away
                const shown = times.flatMap(t => t.instants);
                assert.ok(Math.min(...shown.map(t => Math.abs(t - result))) <= 3600000, `${location.timeZone} ${time} skipped`);
            }
        }
    }
});

test('Standard offset and daylight saving at UTC+12 and +12:45, where noon is the previous UTC day (Issue #420)', () => {
    assert.strictEqual(TimeUtils.standardOffsetHours(AUCKLAND.timeZone, new Date(Date.UTC(2026, 0, 1))), 12);
    assert.strictEqual(TimeUtils.standardOffsetHours(CHATHAM.timeZone, new Date(Date.UTC(2026, 0, 1))), 12.75);
    // New Zealand clocks go back on 2026-04-05 and forward on 2026-09-27, both at night's end:
    // each change night takes the evening's clock
    const cases = [['2026-01-15', true], ['2026-04-04', true], ['2026-04-05', false], ['2026-07-15', false],
        ['2026-09-26', false], ['2026-09-27', true], ['2026-12-15', true]];
    for (const location of [AUCKLAND, CHATHAM]) {
        for (const [date, expected] of cases) {
            const [y, m, d] = date.split('-').map(Number);
            assert.strictEqual(SettingsManager.isDSTOnDate(new Date(y, m - 1, d), location), expected, `${location.timeZone} ${date}`);
        }
    }
    // 2026-07-15 03:30 UTC is 15:30 NZST and 16:15 at Chatham; in January, 16:30 NZDT
    assert.strictEqual(TimeUtils.formatLocalTime(new Date(Date.UTC(2026, 6, 15, 3, 30)), AUCKLAND), '15:30');
    assert.strictEqual(TimeUtils.formatLocalTime(new Date(Date.UTC(2026, 6, 15, 3, 30)), CHATHAM), '16:15');
    assert.strictEqual(TimeUtils.formatLocalTime(new Date(Date.UTC(2026, 0, 15, 3, 30)), AUCKLAND), '16:30');
});

// ── A standard offset that changed after the location was saved (Issue #366) ──

const loaded = loadApp(['js/config.js', 'js/settings-manager.js', 'js/utils-time.js', 'js/data-manager.js']);
const writes = [];
let stored = [];
loaded.DBManager = { getAll: async () => stored, put: async (store, record) => { writes.push(record); } };
const LoadedData = get(loaded, 'DataManager');
const LoadedTime = get(loaded, 'TimeUtils');
const ALMATY = { name: 'Almaty', latitude: 43.24, longitude: 76.95, elevation: 800, timezone: 6, timeZone: 'Asia/Almaty', bortle: 5, horizon: [] };

test('Asia/Almaty went from +6 to +5 on 2024-03-01: a standard offset is measured from the instant asked about (Issue #366)', () => {
    assert.strictEqual(TimeUtils.standardOffsetHours('Asia/Almaty', new Date(Date.UTC(2023, 6, 1))), 6);
    // Measured from 1 January, the year of the change still gave +6
    assert.strictEqual(TimeUtils.standardOffsetHours('Asia/Almaty', new Date(Date.UTC(2024, 2, 15))), 5);
    assert.strictEqual(TimeUtils.standardOffsetHours('Asia/Almaty', new Date(Date.UTC(2026, 0, 15))), 5);
});

test('A location stored with its zone\'s old standard offset takes the current one when locations load, and is saved (Issue #366)', async () => {
    stored = [{ ...ALMATY }, { ...SITES.home, name: 'Home', horizon: [] }];
    writes.length = 0;
    await LoadedData.loadLocations();
    const almaty = LoadedData.getLocation('Almaty');
    assert.strictEqual(almaty.timezone, 5);
    assert.deepStrictEqual(writes.map(w => [w.name, w.timezone]), [['Almaty', 5]], 'only the changed location is saved');
    // 2026-01-15 18:00 UTC is 23:00 in Almaty, not midnight
    assert.strictEqual(LoadedTime.locationOffsetHours(new Date(Date.UTC(2026, 0, 15, 18)), almaty), 5);
    assert.strictEqual(LoadedTime.locationOffsetHours(new Date(Date.UTC(2026, 6, 15, 18)), almaty), 5);
});
