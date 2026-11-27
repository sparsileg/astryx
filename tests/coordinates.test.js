/**
 * coordinates.test.js
 * RA and Dec as Object Detail and the Viewfinder show them.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const TimeUtils = get(loadApp(['js/config.js', 'js/utils-time.js']), 'TimeUtils');

test('RA and Dec seconds that round to 60.0 carry into the minutes (Issue #403)', () => {
    assert.strictEqual(TimeUtils.formatRAHMS(5.58332), '05h 35m 00.0s');
    assert.strictEqual(TimeUtils.formatRAHMS(23.9999917), '00h 00m 00.0s', 'wraps at 24 h');
    assert.strictEqual(TimeUtils.formatDecDMS(-5.3999917), '−05° 24′ 00.0″');
    assert.strictEqual(TimeUtils.formatDecDMS(49.9999917), '+50° 00′ 00.0″');
    // Values away from a boundary show as before
    assert.strictEqual(TimeUtils.formatRAHMS(5.58), '05h 34m 48.0s');
    assert.strictEqual(TimeUtils.formatRAHMS(18.8933), '18h 53m 35.9s');
    assert.strictEqual(TimeUtils.formatDecDMS(-5.39), '−05° 23′ 24.0″');
    assert.strictEqual(TimeUtils.formatDecDMS(33.0287), '+33° 01′ 43.3″');
    assert.strictEqual(TimeUtils.formatDecDMS(-0.5, '-'), '-00° 30′ 00.0″', 'the Viewfinder\'s plain minus');
});
