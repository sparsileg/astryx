/**
 * appearance.test.js
 * A theme or font size change tells the views that draw with theme colors
 * or scaled text to redraw (Issue #443).
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

// A page with the theme's <link>, a yo-view template, and real events
const page = new EventTarget();
let themeHref = 'css/themes/dark.css';
const themeLink = new EventTarget();
themeLink.getAttribute = () => themeHref;
Object.defineProperty(themeLink, 'href', { set: value => { themeHref = value; } });
const elements = {
    'theme-css': themeLink,
    'yo-view-template': { content: { cloneNode: () => ({}) } },
    'daily-visibility-template': { content: { cloneNode: () => ({}) } },
};
page.getElementById = id => elements[id] ?? null;
page.documentElement = { style: {} };

const context = loadApp(['js/config.js', 'js/early-appearance.js', 'js/settings-manager.js', 'js/yearly-observability-view.js', 'js/daily-visibility-view.js'], [], {
    globals: {
        document: page, CustomEvent, localStorage: { getItem: () => null },
        // The page has no dropdowns; ui-checks 527 covers this one
        MoonFilterDropdown: { wire() {} },
    },
});
const { SettingsManager, YearlyObservabilityView, DailyVisibilityView } =
    get(context, '({ SettingsManager, YearlyObservabilityView, DailyVisibilityView })');

let changes = 0;
page.addEventListener('appearance-changed', () => changes++);

test('A font size change is announced at once, a theme change once its stylesheet loads (Issue #443)', () => {
    changes = 0;
    SettingsManager.applyFontSize(16);
    assert.strictEqual(changes, 1);

    SettingsManager.applyTheme('Night');
    assert.strictEqual(themeLink.getAttribute('href'), 'css/themes/night.css');
    assert.strictEqual(changes, 1, 'not before the stylesheet loads');
    themeLink.dispatchEvent(new Event('load'));
    assert.strictEqual(changes, 2);

    // The same theme again loads nothing, so it leaves no listener behind
    SettingsManager.applyTheme('Night');
    themeLink.dispatchEvent(new Event('load'));
    assert.strictEqual(changes, 2);
});

test('Yearly Observability redraws its graph on an appearance change while open, and not after (Issue #443)', () => {
    const drawn = [];
    YearlyObservabilityView.displayYearlyObservabilityGraph = () => {};
    YearlyObservabilityView.renderYearlyObservabilityGraph = (altitudeData, inputs) => drawn.push(inputs.targetName);
    YearlyObservabilityView.lastGraphData = { altitudeData: [], inputs: { targetName: 'M 31' } };
    const container = { innerHTML: '', appendChild() {}, querySelector: () => null };

    YearlyObservabilityView.render(container);
    page.dispatchEvent(new CustomEvent('appearance-changed'));
    assert.deepStrictEqual(drawn, ['M 31']);

    YearlyObservabilityView.destroy();
    page.dispatchEvent(new CustomEvent('appearance-changed'));
    assert.deepStrictEqual(drawn, ['M 31']);
});

test('Daily Visibility redraws its timeline on an appearance change while open, and not after (Issue #404)', () => {
    const drawn = [];
    DailyVisibilityView.initControls = () => {};
    DailyVisibilityView.attachEventHandlers = () => {};
    DailyVisibilityView.performAnalysis = () => {};
    DailyVisibilityView.generateGradientTimeline = data => drawn.push(data.targetName);
    const container = { innerHTML: '', appendChild() {}, querySelector: () => null };

    DailyVisibilityView.currentData = { targetName: 'M 31' };
    DailyVisibilityView.render(container);
    page.dispatchEvent(new CustomEvent('appearance-changed'));
    assert.deepStrictEqual(drawn, ['M 31']);

    DailyVisibilityView.destroy();
    page.dispatchEvent(new CustomEvent('appearance-changed'));
    assert.deepStrictEqual(drawn, ['M 31']);
});
