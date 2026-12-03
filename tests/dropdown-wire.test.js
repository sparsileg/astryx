/**
 * dropdown-wire.test.js
 * Dropdown.wire, the one wiring of the custom dropdowns (Issue #412): the
 * trigger opens and closes, picking an item updates the label, marks it
 * when asked and calls back, a disabled item does nothing, and with
 * DropdownPosition's capture listener only one dropdown is open at a time.
 * The page is a small stand-in DOM: elements with classes, a parent, and
 * click listeners that bubble until one stops propagation.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

class El {
    constructor(className = '', parent = null) {
        this.classes = new Set(className.split(' ').filter(Boolean));
        this.children = [];
        this.parent = parent;
        this.listeners = [];
        this.dataset = {};
        this.textContent = '';
        if (parent) parent.children.push(this);
        const classes = this.classes;
        this.classList = {
            add: c => classes.add(c),
            remove: c => classes.delete(c),
            contains: c => classes.has(c),
            toggle: (c, force = !classes.has(c)) => { force ? classes.add(c) : classes.delete(c); return force; },
        };
    }
    // Selectors used by the code under test: '.a' or '.a.b'
    matches(selector) {
        return selector.split('.').filter(Boolean).every(c => this.classes.has(c));
    }
    descendants() {
        return this.children.flatMap(child => [child, ...child.descendants()]);
    }
    querySelector(selector) { return this.descendants().find(el => el.matches(selector)) ?? null; }
    querySelectorAll(selector) { return this.descendants().filter(el => el.matches(selector)); }
    closest(selector) {
        for (let el = this; el; el = el.parent) if (el.matches(selector)) return el;
        return null;
    }
    contains(other) {
        for (let el = other; el; el = el.parent) if (el === this) return true;
        return false;
    }
    addEventListener(type, fn) { this.listeners.push({ type, fn }); }
}

const body = new El();
const captureListeners = {};
const page = {
    addEventListener: (type, fn) => { captureListeners[type] = fn; },
    querySelectorAll: selector => body.querySelectorAll(selector),
};
const context = loadApp(['js/config.js', 'js/dropdown.js', 'js/dropdown-position.js'], [], {
    globals: { document: page, requestAnimationFrame: () => {} },
});
const Dropdown = get(context, 'Dropdown');
get(context, 'DropdownPosition').init();

// A click: the document's capture listener, then each element's listeners
// from the target up, until one stops propagation
function click(target) {
    captureListeners.click({ target });
    let stopped = false;
    const event = { target, stopPropagation: () => { stopped = true; } };
    for (let el = target; el && !stopped; el = el.parent) {
        el.listeners.filter(l => l.type === 'click').forEach(l => l.fn(event));
    }
}

// .astryx-dropdown > trigger (> label) + menu > items
function makeDropdown(values) {
    const dropdown = new El('astryx-dropdown', body);
    const trigger = new El('astryx-dropdown-trigger', dropdown);
    const label = new El('', trigger);
    const menu = new El('astryx-dropdown-menu', dropdown);
    const items = values.map(value => {
        const item = new El('astryx-dropdown-item', menu);
        item.dataset.value = value;
        item.textContent = `Item ${value}`;
        return item;
    });
    return { dropdown, trigger, label, menu, items };
}
const isOpen = d => d.dropdown.classList.contains('open');
const selectedValues = d => d.items.filter(i => i.classList.contains('selected')).map(i => i.dataset.value);
const outside = new El('', body);

test('The trigger opens the dropdown and closes it again', () => {
    const d = makeDropdown(['a', 'b']);
    Dropdown.wire(d.dropdown);
    click(d.trigger);
    assert.ok(isOpen(d));
    click(d.trigger);
    assert.ok(!isOpen(d));
});

test('Picking an item shows it in the label, marks it, closes the dropdown and calls back', () => {
    const d = makeDropdown(['a', 'b', 'c']);
    d.items[0].classList.add('selected');
    const picked = [];
    Dropdown.wire(d.dropdown, { label: d.label, markSelected: true, onSelect: item => picked.push(item.dataset.value) });
    click(d.trigger);
    click(d.items[2]);
    assert.strictEqual(d.label.textContent, 'Item c');
    assert.deepStrictEqual(selectedValues(d), ['c']);
    assert.ok(!isOpen(d));
    assert.deepStrictEqual(picked, ['c']);
});

test('Without markSelected or a label, a pick leaves both alone', () => {
    const d = makeDropdown(['a', 'b']);
    d.label.textContent = 'Theme';
    d.items[0].classList.add('selected');
    const picked = [];
    Dropdown.wire(d.dropdown, { onSelect: item => picked.push(item.dataset.value) });
    click(d.trigger);
    click(d.items[1]);
    assert.strictEqual(d.label.textContent, 'Theme');
    assert.deepStrictEqual(selectedValues(d), ['a']);
    assert.deepStrictEqual(picked, ['b']);
    assert.ok(!isOpen(d));
});

test('A disabled item, or the menu outside any item, does nothing and leaves it open', () => {
    const d = makeDropdown(['a', 'b']);
    d.items[1].classList.add('disabled');
    const picked = [];
    Dropdown.wire(d.dropdown, { label: d.label, onSelect: item => picked.push(item.dataset.value) });
    click(d.trigger);
    click(d.items[1]);
    click(d.menu);
    assert.ok(isOpen(d));
    assert.strictEqual(d.label.textContent, '');
    assert.deepStrictEqual(picked, []);
    click(outside);
});

test('A click outside closes it; so does Escape', () => {
    const d = makeDropdown(['a']);
    Dropdown.wire(d.dropdown);
    click(d.trigger);
    click(outside);
    assert.ok(!isOpen(d));
    click(d.trigger);
    captureListeners.keydown({ key: 'Escape' });
    assert.ok(!isOpen(d));
});

test('Opening one wired dropdown closes the other', () => {
    const first = makeDropdown(['a']);
    const second = makeDropdown(['b']);
    Dropdown.wire(first.dropdown);
    Dropdown.wire(second.dropdown);
    click(first.trigger);
    click(second.trigger);
    assert.ok(!isOpen(first));
    assert.ok(isOpen(second));
    click(outside);
});

test('wireTrigger leaves the menu to its own handler, which keeps it open; close shuts it', () => {
    const d = makeDropdown(['a']);
    Dropdown.wireTrigger(d.dropdown);
    d.menu.addEventListener('click', e => e.stopPropagation());
    click(d.trigger);
    click(d.items[0]);
    assert.ok(isOpen(d));
    Dropdown.close(d.dropdown);
    assert.ok(!isOpen(d));
});
