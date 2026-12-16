/**
 * keyboard-access.test.js
 * Keyboard access to the app shell (Issue #444 item 8): the sidebar's
 * views open on Enter or Space, the system menus (⚙ and ?, Issue #493) open,
 * move and close from the keyboard, and the dialog is marked as one, takes the focus when
 * it opens and gives it back to what opened it when it closes. The page is
 * a small stand-in DOM: elements with an id, classes, a parent, listeners
 * that bubble, and a document that tracks the focused element.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, get } = require('./lib/app-context');

const INDEX = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');

const page = { activeElement: null };

class El {
    constructor({ id = '', className = '', parent = null, tag = '' } = {}) {
        this.id = id;
        this.tag = tag;
        this.attributes = {};
        this.disabled = false;
        this.classes = new Set(className.split(' ').filter(Boolean));
        this.children = [];
        this.parent = null;
        this.parentElement = null;
        this.listeners = [];
        this.dataset = {};
        this.style = {};
        this.hidden = false;
        this.textContent = '';
        const classes = this.classes;
        this.classList = {
            add: c => classes.add(c),
            remove: c => classes.delete(c),
            contains: c => classes.has(c),
            toggle: (c, force = !classes.has(c)) => { force ? classes.add(c) : classes.delete(c); return force; },
        };
        if (parent) parent.appendChild(this);
    }
    appendChild(child) {
        child.parent = child.parentElement = this;
        this.children.push(child);
        return child;
    }
    remove() {
        if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
    }
    set innerHTML(html) { this.children = []; }
    // One compound selector: 'tag', '#id', '.a.b', 'tag#id.a' or '[data-x="y"]'
    matchesOne(selector) {
        const data = selector.match(/^\[data-([\w-]+)="([^"]*)"\]$/);
        if (data) return this.dataset[data[1]] === data[2];
        const m = selector.match(/^([a-z]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)$/);
        if (!m) return false;  // other attribute selectors: none here
        const [, tag, id, classes] = m;
        return (!tag || this.tag === tag) && (!id || this.id === id)
            && classes.split('.').filter(Boolean).every(c => this.classes.has(c));
    }
    // A list of selectors, each compound selectors joined by spaces (descendant)
    matches(selector) {
        if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
        const parts = selector.split(' ');
        if (!this.matchesOne(parts.pop())) return false;
        let el = this.parent;
        for (const part of parts.reverse()) {
            while (el && !el.matchesOne(part)) el = el.parent;
            if (!el) return false;
            el = el.parent;
        }
        return true;
    }
    descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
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
    getClientRects() { return this.hidden ? [] : [{}]; }
    getBoundingClientRect() { return { bottom: 0, left: 0 }; }
    focus() { page.activeElement = this; }
    // A click from the keyboard, as a browser makes it: no mouse press
    click() { dispatch(this, 'click', { detail: 0 }); }
}

const body = new El();
const documentListeners = [];
Object.assign(page, {
    body,
    readyState: 'loading',
    addEventListener: (type, fn) => documentListeners.push({ type, fn }),
    getElementById: id => body.querySelector(`#${id}`),
    querySelector: selector => body.querySelector(selector),
    querySelectorAll: selector => body.querySelectorAll(selector),
});

// An event from the target up through its ancestors to the document,
// until a listener stops it; returns whether the default was prevented
function dispatch(target, type, props = {}) {
    let stopped = false;
    let prevented = false;
    const event = {
        type, target, ...props,
        stopPropagation: () => { stopped = true; },
        preventDefault: () => { prevented = true; },
    };
    for (let el = target; el && !stopped; el = el.parent) {
        el.listeners.filter(l => l.type === type).forEach(l => l.fn(event));
    }
    if (!stopped) documentListeners.filter(l => l.type === type).forEach(l => l.fn(event));
    return { prevented, stopped };
}
const press = (target, key) => dispatch(target, 'keydown', { key });

const window = { location: { hash: '' } };
const context = loadApp(['js/config.js', 'js/ui-manager.js', 'js/dropdown.js', 'js/app.js'], [], {
    globals: { document: page, window, TutorialManager: { tutorialsInOrder: () => [] } },
});
const { App, UIManager } = get(context, '({ App, UIManager })');

// The sidebar: three views, one opened by a function rather than the hash
const navList = new El({ className: 'nav-list', parent: body });
const nav = ['target-select', 'todo', 'daily-visibility'].map(view => {
    const item = new El({ className: 'nav-item', parent: navList });
    item.dataset.view = view;
    return item;
});

// ⚙ and its menu: two items, a hidden one, a submenu with one item; ? and
// its menu with one item (Issue #493)
const systemBtn = new El({ id: 'setup-menu-btn', className: 'system-btn', parent: body });
const systemMenu = new El({ id: 'setup-menu', className: 'system-menu', parent: body });
const menuItem = (action, parent = systemMenu, className = 'menu-item') => {
    const item = new El({ className, parent });
    item.dataset.action = action;
    return item;
};
const settingsItem = menuItem('settings');
const hiddenItem = menuItem('resume-tutorial');
hiddenItem.hidden = true;
const adminItem = menuItem('maintenance', systemMenu, 'menu-item menu-parent');
adminItem.dataset.submenu = 'maintenance-submenu';
const adminSubmenu = new El({ id: 'maintenance-submenu', className: 'menu-submenu', parent: systemMenu });
const bestMonthsItem = menuItem('calculate-best-months', adminSubmenu, 'menu-item submenu-item');
const backupItem = menuItem('new-backup');
const helpBtn = new El({ id: 'help-menu-btn', className: 'system-btn', parent: body });
const helpMenu = new El({ id: 'help-menu', className: 'system-menu', parent: body });
const guideItem = menuItem('guide-pdf', helpMenu);

// The dialog, as index.html has it
const modal = new El({ id: 'modal', className: 'modal', parent: body });
const modalContent = new El({ className: 'modal-content', parent: modal });
new El({ id: 'modal-title', parent: modalContent });
const headerButtons = new El({ id: 'modal-header-buttons', parent: modalContent });
const closeButton = new El({ id: 'modal-close', tag: 'button', parent: headerButtons });
const modalBody = new El({ id: 'modal-body', parent: modalContent });

App.setupNavigation();
UIManager.setupSystemMenus();
UIManager.setupModalCloseHandlers();
const opened = [];
UIManager.handleSystemAction = action => {
    opened.push(action);
    UIManager.openModal('no-template', action);
};
UIManager.createDailyVisibilityChart = () => opened.push('daily-visibility');

test('index.html: every sidebar view is in the Tab order; the dialog is a labelled, focusable dialog (Issue #444)', () => {
    const navItems = [...INDEX.matchAll(/<li class="nav-item[^>]*>/g)].map(m => m[0]);
    assert.strictEqual(navItems.length, 10);
    assert.deepStrictEqual(navItems.filter(li => !li.includes('tabindex="0"')), []);
    const dialog = INDEX.match(/<div class="modal-content"[^>]*>/)[0];
    for (const attribute of ['role="dialog"', 'aria-modal="true"', 'aria-labelledby="modal-title"', 'tabindex="-1"']) {
        assert.ok(dialog.includes(attribute), attribute);
    }
    assert.match(INDEX, /<h3 id="modal-title">/);
});

test('A sidebar view opens on Enter or Space, and no other key (Issue #444)', () => {
    assert.ok(press(nav[1], 'Enter').prevented, 'Enter is taken');
    assert.strictEqual(window.location.hash, '#todo');
    window.location.hash = '';
    assert.ok(press(nav[0], ' ').prevented, 'Space does not scroll');
    assert.strictEqual(window.location.hash, '#target-select');
    press(nav[2], 'Enter');
    assert.deepStrictEqual(opened.splice(0), ['daily-visibility']);
    window.location.hash = '';
    assert.ok(!press(nav[1], 'a').prevented);
    assert.strictEqual(window.location.hash, '');
});

test('⚙ opens its menu with Enter; the arrows skip hidden and folded items; Escape closes it back to ⚙ (Issues #444, #493)', () => {
    systemBtn.focus();
    systemBtn.click();  // Enter on a button
    assert.ok(systemMenu.classList.contains('active'));
    assert.strictEqual(page.activeElement, settingsItem);
    press(settingsItem, 'ArrowDown');
    assert.strictEqual(page.activeElement, adminItem, 'the hidden Resume item is skipped');
    press(adminItem, 'ArrowDown');
    assert.strictEqual(page.activeElement, backupItem, 'the folded submenu is skipped');
    press(backupItem, 'ArrowUp');
    press(adminItem, 'Enter');
    assert.ok(adminSubmenu.classList.contains('expanded'), 'Enter unfolds Maintenance');
    press(adminItem, 'ArrowDown');
    assert.strictEqual(page.activeElement, bestMonthsItem);
    press(bestMonthsItem, 'Home');
    assert.strictEqual(page.activeElement, settingsItem);
    press(settingsItem, 'End');
    assert.strictEqual(page.activeElement, backupItem);
    assert.ok(press(backupItem, 'Escape').stopped, 'Escape goes no further, so a dialog under it stays');
    assert.ok(!systemMenu.classList.contains('active'));
    assert.ok(!adminSubmenu.classList.contains('expanded'));
    assert.strictEqual(page.activeElement, systemBtn);
});

test('Opening one system menu closes the other, and a dialog from ? gives the focus back to ? (Issue #493)', () => {
    systemBtn.focus();
    press(systemBtn, 'ArrowDown');
    assert.ok(systemMenu.classList.contains('active'));
    helpBtn.focus();
    press(helpBtn, 'ArrowDown');
    assert.ok(helpMenu.classList.contains('active'));
    assert.ok(!systemMenu.classList.contains('active'), 'opening ? closes ⚙');
    assert.strictEqual(systemBtn.attributes['aria-expanded'], 'false');
    assert.strictEqual(page.activeElement, guideItem);
    press(guideItem, 'Enter');
    assert.deepStrictEqual(opened.splice(0), ['guide-pdf']);
    assert.ok(!helpMenu.classList.contains('active'));
    UIManager.closeModal();
    assert.strictEqual(page.activeElement, helpBtn);
});

test('The dialog takes the focus and gives it back to what opened it (Issue #444)', () => {
    const opener = new El({ parent: body });
    opener.focus();
    UIManager.openModal('no-template', 'Test');
    assert.ok(modal.classList.contains('active'));
    assert.strictEqual(page.activeElement, modalContent);
    // A second dialog over the first keeps the first one's opener
    UIManager.openModal('no-template', 'Second');
    press(modalContent, 'Escape');
    assert.ok(!modal.classList.contains('active'));
    assert.strictEqual(page.activeElement, opener);
});

test('A dialog opened from the system menu gives the focus back to its button (Issues #444, #493)', () => {
    systemBtn.focus();
    press(systemBtn, 'ArrowDown');
    assert.strictEqual(page.activeElement, settingsItem, 'Down opens it too');
    press(settingsItem, 'Enter');
    assert.deepStrictEqual(opened.splice(0), ['settings']);
    assert.ok(!systemMenu.classList.contains('active'));
    assert.strictEqual(page.activeElement, modalContent, 'closing the menu leaves the focus in the dialog');
    UIManager.closeModal();
    assert.strictEqual(page.activeElement, systemBtn);
});

test('⚙ says whether its menu is open (Issue #444)', () => {
    systemBtn.focus();
    press(systemBtn, 'ArrowDown');
    assert.strictEqual(systemBtn.attributes['aria-expanded'], 'true');
    press(page.activeElement, 'Escape');
    assert.strictEqual(systemBtn.attributes['aria-expanded'], 'false');
});

test('Tab and Shift+Tab go round the dialog\'s controls, skipping hidden and disabled ones (Issue #444)', () => {
    const first = new El({ tag: 'button', parent: modalBody });
    const off = new El({ tag: 'button', parent: modalBody });
    off.disabled = true;
    const unseen = new El({ tag: 'button', parent: modalBody });
    unseen.hidden = true;
    const last = new El({ tag: 'button', parent: modalBody });
    const tab = shiftKey => dispatch(page.activeElement, 'keydown', { key: 'Tab', shiftKey });
    UIManager.openModal('no-template', 'Trap');
    assert.strictEqual(page.activeElement, modalContent);
    assert.ok(tab(false).prevented);
    assert.strictEqual(page.activeElement, closeButton, 'from the dialog itself, Tab goes to its first control');
    assert.ok(!tab(false).prevented, 'between controls, the browser moves the focus');
    last.focus();
    assert.ok(tab(false).prevented);
    assert.strictEqual(page.activeElement, closeButton, 'past the last, back to the first');
    assert.ok(tab(true).prevented);
    assert.strictEqual(page.activeElement, last, 'Shift+Tab from the first goes to the last');
    const behind = new El({ tag: 'button', parent: body });
    behind.focus();
    tab(false);
    assert.strictEqual(page.activeElement, closeButton, 'the focus behind the dialog comes back into it');
    UIManager.closeModal();
    behind.focus();
    assert.ok(!tab(false).prevented, 'with no dialog open, Tab is the browser\'s');
    [first, off, unseen, last, behind].forEach(el => el.remove());
});
