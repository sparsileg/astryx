/**
 * input-parsing.test.js
 * What the date and time boxes accept typed, in each Date Format (Issue #420).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp(['js/config.js', 'js/settings-manager.js', 'js/utils-time.js', 'js/date-input.js', 'js/time-input.js']);
const { SettingsManager, DateInput, TimeInput } = get(context, '({ SettingsManager, DateInput, TimeInput })');

const parseIn = (format, text) => {
    SettingsManager.settings.dateFormat = format;
    return DateInput.parse(text);
};

test('Each Date Format takes its own order, with or without separators, and YYYY-MM-DD always', () => {
    const accepted = {
        mdy: { '12/25/2026': '2026-12-25', '1/5/2026': '2026-01-05', '12252026': '2026-12-25', '2026-12-25': '2026-12-25', ' 12/25/2026 ': '2026-12-25' },
        dmy: { '25/12/2026': '2026-12-25', '5/1/2026': '2026-01-05', '25122026': '2026-12-25', '2026-12-25': '2026-12-25' },
        ymd: { '2026-12-25': '2026-12-25', '20261225': '2026-12-25' },
    };
    for (const [format, cases] of Object.entries(accepted)) {
        for (const [text, expected] of Object.entries(cases)) {
            assert.strictEqual(parseIn(format, text), expected, `${format} "${text}"`);
        }
    }
});

test('A date that isn\'t on the calendar, or isn\'t in the chosen order, is refused', () => {
    const refused = {
        mdy: ['02/30/2026', '13/01/2026', '25/12/2026', '2/29/2027', '12/25/26', '', 'tomorrow', '2026/12/25'],
        dmy: ['30/02/2026', '12/25/2026', '29/2/2027', '00/01/2026'],
        ymd: ['2026-02-30', '2026-13-01', '12/25/2026', '2026-1-5'],
    };
    for (const [format, texts] of Object.entries(refused)) {
        for (const text of texts) {
            assert.strictEqual(parseIn(format, text), null, `${format} "${text}"`);
        }
    }
    // A leap day is on the calendar only in a leap year
    assert.strictEqual(parseIn('mdy', '2/29/2028'), '2028-02-29');
});

test('A time is a complete 24-hour time, with or without the colon', () => {
    const accepted = { '21:30': '21:30', '2130': '21:30', '9:30': '09:30', '930': '09:30', '0:00': '00:00', '23:59': '23:59', ' 07:05 ': '07:05' };
    for (const [text, expected] of Object.entries(accepted)) {
        assert.strictEqual(TimeInput.parse(text), expected, `"${text}"`);
    }
    for (const text of ['2400', '24:00', '12:60', '9:5', '12345', '', 'noon', '9.30', '-1:00']) {
        assert.strictEqual(TimeInput.parse(text), null, `"${text}"`);
    }
});
