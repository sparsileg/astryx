/**
 * tonight.test.js
 * Every view's default date is tonight on the selected location's clock,
 * still the night in progress before noon there, whatever the computer's
 * time zone (Issues #279, #367). Runs in all four test time zones.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');
const { SITES } = require('./lib/sites');

// Far enough east that its afternoon is home's small hours
const SYDNEY = { timezone: 10, timeZone: 'Australia/Sydney' };

const tonightAt = (now, setup = '') => {
    const context = loadApp(['js/config.js', 'js/settings-manager.js', 'js/utils-time.js', 'js/data-manager.js'], [], { now });
    get(context, `SettingsManager.settings.dstConfig.mode = 'auto'`);
    get(context, setup);
    return context;
};

test('Tonight is the location\'s night, with the noon cutoff on its clock (Issue #367)', () => {
    const cases = [
        // 01:00 EDT: still the night of the 14th
        ['2026-07-15T05:00:00Z', 'home', '2026-07-14'],
        // 13:00 EDT: the coming night
        ['2026-07-15T17:00:00Z', 'home', '2026-07-15'],
        // 11:59 EDT, a minute before the cutoff
        ['2026-07-15T15:59:00Z', 'home', '2026-07-14'],
        // 19:00 HST on the 14th: the night of the 14th, with no cutoff
        ['2026-07-15T05:00:00Z', 'maunaKea', '2026-07-14'],
        // 15:00 AEST in Sydney when it's 01:00 at home: the coming night of the 15th
        ['2026-07-15T05:00:00Z', 'sydney', '2026-07-15'],
    ];
    for (const [now, site, expected] of cases) {
        const context = tonightAt(now);
        const TimeUtils = get(context, 'TimeUtils');
        assert.strictEqual(TimeUtils.getTonightStringAt(SITES[site] ?? SYDNEY), expected, `${site} at ${now}`);
    }
});

test('Every view\'s default is tonight at the selected location (Issue #367)', () => {
    const context = tonightAt('2026-07-15T05:00:00Z');
    get(context, `DataManager.locations = { Home: ${JSON.stringify(SITES.home)} }`);
    get(context, `SettingsManager.settings.selectedLocation = 'Home'`);
    assert.strictEqual(get(context, 'TimeUtils.getTonightString()'), '2026-07-14');
});

test('With no location selected, tonight comes from the computer\'s clock, with the same cutoff (Issue #367)', () => {
    const now = '2026-07-15T05:00:00Z';
    const context = tonightAt(now);
    get(context, `SettingsManager.settings.selectedLocation = null`);
    const local = new Date(now);
    if (local.getHours() < 12) local.setDate(local.getDate() - 1);
    const expected = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
    assert.strictEqual(get(context, 'TimeUtils.getTonightString()'), expected);
});
