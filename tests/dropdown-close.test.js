/**
 * dropdown-close.test.js
 * Opening a dropdown closes every other one, and Escape closes them all
 * (Issue #412). The page is a stand-in: dropdowns, the clicks the
 * capture-phase listener sees, and the trigger handlers views attach.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

const listeners = {};
const dropdowns = [];
const page = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    querySelectorAll: sel => sel === '.astryx-dropdown.open' ? dropdowns.filter(d => d.open) : [],
};
const context = loadApp(['js/config.js', 'js/dropdown.js', 'js/dropdown-position.js'], [], {
    globals: { document: page, requestAnimationFrame: () => {} },
});
const DropdownPosition = get(context, 'DropdownPosition');
DropdownPosition.init();

// A dropdown with a trigger and a menu item inside it
function dropdown(name) {
    const d = { name, open: false, trigger: { setAttribute: (attr, value) => { d.expanded = value; } }, item: {} };
    // Closed through Dropdown.setOpen, which also sets the trigger's aria-expanded (Issue #444)
    d.classList = { toggle: (c, on) => { if (c === 'open') d.open = on; } };
    d.querySelector = sel => (sel === '.astryx-dropdown-trigger' ? d.trigger : null);
    d.contains = el => el === d.trigger || el === d.item;
    dropdowns.push(d);
    return d;
}
const dateFormat = dropdown('date-format');
const minAlt = dropdown('min-alt');
const elsewhere = {};

// What a click does: the capture listener, then the trigger's own toggle
const clickTrigger = d => { listeners.click({ target: d.trigger }); d.open = !d.open; };
const openNames = () => dropdowns.filter(d => d.open).map(d => d.name);

test('Opening a dropdown closes the one already open', () => {
    clickTrigger(dateFormat);
    assert.deepStrictEqual(openNames(), ['date-format']);
    clickTrigger(minAlt);
    assert.deepStrictEqual(openNames(), ['min-alt']);
});

test('A click inside the open dropdown leaves it open for its own handler; its trigger toggles it shut', () => {
    listeners.click({ target: minAlt.item });
    assert.deepStrictEqual(openNames(), ['min-alt']);
    clickTrigger(minAlt);
    assert.deepStrictEqual(openNames(), []);
});

test('A click elsewhere closes it', () => {
    clickTrigger(dateFormat);
    listeners.click({ target: elsewhere });
    assert.deepStrictEqual(openNames(), []);
});

test('Escape closes the open dropdown; other keys don\'t', () => {
    clickTrigger(dateFormat);
    listeners.keydown({ key: 'Enter' });
    assert.deepStrictEqual(openNames(), ['date-format']);
    listeners.keydown({ key: 'Escape', stopPropagation() {} });
    assert.deepStrictEqual(openNames(), []);
});
