/**
 * moon-dial.test.js
 * The Interference level under Daily Visibility's Moon dial, as the Guide
 * describes it (Issues #426, #528): the Moon score in words.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const context = loadApp([
    'js/config.js',
    'js/dv-moon-dial.js',
]);
const DVMoonDial = get(context, 'DVMoonDial');

test('Interference follows the Guide\'s table (Issues #426, #528)', () => {
    const table = [
        [0, 'Severe'], [0.39, 'Severe'],
        [0.4, 'Significant'], [0.59, 'Significant'],
        [0.6, 'Some'], [0.79, 'Some'],
        [0.8, 'Minimal'], [0.94, 'Minimal'],
        [0.95, 'Negligible'], [1, 'Negligible'],
    ];
    for (const [score, expected] of table) assert.strictEqual(DVMoonDial.interferenceLevel(score), expected, `${score}`);
});
