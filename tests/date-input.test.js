/**
 * date-input.test.js
 * The date boxes' ◀ ▶ step buttons.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

// Timers the test runs by hand: tick(ms) fires whatever is due
let now = 0;
let timers = [];
const addTimer = (fn, ms, repeat) => {
    const timer = { fn, at: now + ms, ms, repeat };
    timers.push(timer);
    return timer;
};
const clearTimer = timer => { timers = timers.filter(t => t !== timer); };
const tick = ms => {
    const end = now + ms;
    for (let due; (due = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]);) {
        now = due.at;
        if (due.repeat) due.at += due.ms; else clearTimer(due);
        due.fn();
    }
    now = end;
};

const context = loadApp(['js/config.js', 'js/settings-manager.js', 'js/utils-time.js', 'js/date-input.js'], [], {
    globals: {
        setTimeout: (fn, ms) => addTimer(fn, ms, false), clearTimeout: clearTimer,
        setInterval: (fn, ms) => addTimer(fn, ms, true), clearInterval: clearTimer,
    },
});
const { APP_CONFIG, DateInput } = get(context, '({ APP_CONFIG, DateInput })');

// A ▶ button on a box showing 2026-03-10, and the dates it stepped to
const stepButton = () => {
    const listeners = {};
    const button = { addEventListener: (type, fn) => { listeners[type] = fn; } };
    const input = { value: '2026-03-10', classList: { remove() {} } };
    const steps = [];
    DateInput.attachStepButton(button, input, 1, date => steps.push(date));
    const fire = (type, detail = 1) => listeners[type]({ detail });
    return { input, steps, fire };
};

test('Releasing a held step button doesn\'t step one more day (Issue #402)', () => {
    const { input, steps, fire } = stepButton();
    fire('mousedown');
    tick(APP_CONFIG.DATE_STEP_HOLD_DELAY_MS + 2 * APP_CONFIG.DATE_STEP_REPEAT_MS);
    fire('mouseup');
    fire('click');
    assert.deepStrictEqual(steps, ['2026-03-11', '2026-03-12']);
    assert.strictEqual(DateInput.value(input), '2026-03-12');
});

test('A click, a press released before it repeats, and the keyboard each step one day (Issue #402)', () => {
    const { steps, fire } = stepButton();
    // A quick click
    fire('mousedown'); fire('mouseup'); fire('click');
    // Held past the hold delay but released before the first repeat
    fire('mousedown');
    tick(APP_CONFIG.DATE_STEP_HOLD_DELAY_MS + APP_CONFIG.DATE_STEP_REPEAT_MS / 2);
    fire('mouseup'); fire('click');
    assert.deepStrictEqual(steps, ['2026-03-11', '2026-03-12']);

    // A hold dragged off the button (no click), then Enter on it
    fire('mousedown');
    tick(APP_CONFIG.DATE_STEP_HOLD_DELAY_MS + APP_CONFIG.DATE_STEP_REPEAT_MS);
    fire('mouseleave');
    fire('click', 0);
    assert.deepStrictEqual(steps, ['2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14']);
    tick(10 * APP_CONFIG.DATE_STEP_REPEAT_MS);
    assert.strictEqual(steps.length, 4, 'stopped repeating');
});
