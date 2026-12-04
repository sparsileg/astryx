/**
 * dropdown-wire.test.js
 * Dropdown.wire, the one wiring of the custom dropdowns (Issue #412): the
 * trigger opens and closes, picking an item updates the label, marks it
 * when asked and calls back, a disabled item does nothing, and with
 * DropdownPosition's capture listener only one dropdown is open at a time.
 * From the keyboard (Issue #444): open, move, pick, and Escape back to the
 * trigger. The page is a small stand-in DOM: elements with classes, a
 * parent, listeners that bubble until one stops propagation, and the
 * focused element.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { loadApp, get } = require('./lib/app-context');

class El {
    constructor(className = '', parent = null, tag = 'div') {
        this.tag = tag;
        this.hidden = false;
        this.attributes = {};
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
    // Selectors used by the code under test: '.a', '.a.b' or a tag name
    matches(selector) {
        if (!selector.startsWith('.')) return this.tag === selector;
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
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() { page.activeElement = this; }
    click() { click(this); }
}

const body = new El();
const captureListeners = {};
const page = {
    activeElement: null,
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

// A key on the focused element: the document's capture listener, then
// the element's listeners and its ancestors', until one stops propagation
function press(key, target = page.activeElement) {
    let stopped = false;
    let prevented = false;
    const event = {
        key, target,
        stopPropagation: () => { stopped = true; },
        preventDefault: () => { prevented = true; },
    };
    captureListeners.keydown(event);
    for (let el = target; el && !stopped; el = el.parent) {
        el.listeners.filter(l => l.type === 'keydown').forEach(l => l.fn(event));
    }
    return { stopped, prevented };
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

test('The trigger opens the dropdown and closes it again, and says which (Issue #444)', () => {
    const d = makeDropdown(['a', 'b']);
    Dropdown.wire(d.dropdown);
    assert.strictEqual(d.trigger.attributes['aria-expanded'], 'false');
    click(d.trigger);
    assert.ok(isOpen(d));
    assert.strictEqual(d.trigger.attributes['aria-expanded'], 'true');
    click(d.trigger);
    assert.ok(!isOpen(d));
    assert.strictEqual(d.trigger.attributes['aria-expanded'], 'false');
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
    assert.strictEqual(d.trigger.attributes['aria-expanded'], 'false');
    click(d.trigger);
    press('Escape', outside);
    assert.ok(!isOpen(d));
    assert.strictEqual(d.trigger.attributes['aria-expanded'], 'false');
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

test('The trigger is in the Tab order and says it opens a menu (Issue #444)', () => {
    const d = makeDropdown(['a']);
    Dropdown.wire(d.dropdown);
    assert.strictEqual(d.trigger.tabIndex, 0);
    assert.strictEqual(d.trigger.attributes.role, 'button');
    assert.strictEqual(d.trigger.attributes['aria-haspopup'], 'true');
});

test('From the keyboard: Enter opens on the picked item, the arrows skip a disabled one, Enter picks (Issue #444)', () => {
    const d = makeDropdown(['a', 'b', 'c', 'd']);
    d.items[1].classList.add('selected');
    d.items[2].classList.add('disabled');
    const picked = [];
    Dropdown.wire(d.dropdown, { label: d.label, markSelected: true, onSelect: item => picked.push(item.dataset.value) });
    d.trigger.focus();
    assert.ok(press('Enter').prevented);
    assert.ok(isOpen(d));
    assert.strictEqual(page.activeElement, d.items[1]);
    assert.strictEqual(d.items[1].tabIndex, -1, 'made focusable');
    press('ArrowDown');
    assert.strictEqual(page.activeElement, d.items[3], 'the disabled item is skipped');
    press('ArrowDown');
    assert.strictEqual(page.activeElement, d.items[3], 'stays on the last');
    press('Home');
    assert.strictEqual(page.activeElement, d.items[0]);
    press('ArrowUp');
    assert.strictEqual(page.activeElement, d.items[0], 'stays on the first');
    press('End');
    press('ArrowUp');
    assert.strictEqual(page.activeElement, d.items[1]);
    assert.ok(press(' ').prevented, 'Space picks, and does not scroll');
    assert.ok(!isOpen(d));
    assert.strictEqual(d.label.textContent, 'Item b');
    assert.deepStrictEqual(picked, ['b']);
    assert.strictEqual(page.activeElement, d.trigger, 'the focus is back on the trigger, not a hidden item');
    press('ArrowDown');
    assert.strictEqual(page.activeElement, d.items[1], 'opens on the pick');
    press('ArrowDown');
    press('Enter');
    assert.deepStrictEqual(selectedValues(d), ['d']);
    assert.deepStrictEqual(picked, ['b', 'd']);
    assert.strictEqual(page.activeElement, d.trigger);
});

test('Down opens on the first item when none is picked; Enter on the open trigger closes it (Issue #444)', () => {
    const d = makeDropdown(['a', 'b']);
    Dropdown.wire(d.dropdown);
    d.trigger.focus();
    press('ArrowDown');
    assert.ok(isOpen(d));
    assert.strictEqual(page.activeElement, d.items[0]);
    d.trigger.focus();
    press('Enter');
    assert.ok(!isOpen(d));
    assert.strictEqual(page.activeElement, d.trigger);
    assert.ok(!press('a').prevented, 'other keys are left alone');
});

test('Escape closes the menu and gives the focus back to its trigger, and goes no further (Issue #444)', () => {
    const d = makeDropdown(['a', 'b']);
    Dropdown.wire(d.dropdown);
    d.trigger.focus();
    press('Enter');
    press('ArrowDown');
    assert.strictEqual(page.activeElement, d.items[1]);
    assert.ok(press('Escape').stopped, 'a dialog the dropdown is in stays open');
    assert.ok(!isOpen(d));
    assert.strictEqual(page.activeElement, d.trigger);
    assert.ok(!press('Escape').stopped, 'with no dropdown open, Escape goes on to the dialog');
});

test('A checkbox list moves between its checkboxes; Enter ticks, Space is the checkbox\'s own (Issue #444)', () => {
    const d = makeDropdown(['a', 'b']);
    const boxes = d.items.map(item => {
        const box = new El('', item, 'input');
        box.type = 'checkbox';
        box.ticks = 0;
        box.addEventListener('click', () => { box.ticks++; });
        return box;
    });
    Dropdown.wireTrigger(d.dropdown);
    d.menu.addEventListener('click', e => e.stopPropagation());
    d.trigger.focus();
    press('Enter');
    assert.strictEqual(page.activeElement, boxes[0]);
    press('ArrowDown');
    assert.strictEqual(page.activeElement, boxes[1]);
    press('Enter');
    assert.strictEqual(boxes[1].ticks, 1);
    assert.ok(isOpen(d), 'the list stays open');
    assert.ok(!press(' ').prevented);
    assert.strictEqual(boxes[1].ticks, 1, 'Space left to the browser, which ticks it once');
    Dropdown.close(d.dropdown);
});
