/**
 * dropdown.js
 * The one wiring of the custom .astryx-dropdown controls (Issue #412): the
 * trigger opens and closes its dropdown, and a click on a menu item picks
 * it. Views pass what differs (the label, whether the menu keeps a
 * .selected item, what a pick does); closing the other dropdowns on a
 * click, and all of them on Escape, is DropdownPosition's.
 *
 * Keyboard (Issue #444): the trigger takes the focus; Enter or Space
 * opens and closes it, and an arrow key opens it. Open, the focus is on the
 * picked item (else the first); the arrow keys, Home and End move it, and
 * Enter or Space picks. Escape closes and gives the focus back to the
 * trigger (DropdownPosition).
 */

const Dropdown = {

    /**
     * Wire a dropdown's trigger and menu. Picking an item (not a .disabled
     * one) marks it .selected when markSelected is set, shows its text in
     * the label when one is given, closes the dropdown, then calls
     * onSelect(item).
     * @param {Element} dropdown - the .astryx-dropdown
     * @param {Object} [options]
     * @param {Element|null} [options.label] - the trigger's label element
     * @param {boolean} [options.markSelected] - the menu keeps its pick as .selected
     * @param {Function} [options.onSelect] - called with the picked item
     */
    wire(dropdown, { label = null, markSelected = false, onSelect = null } = {}) {
        this.wireTrigger(dropdown);
        const menu = dropdown.querySelector('.astryx-dropdown-menu');
        menu.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = e.target.closest('.astryx-dropdown-item');
            if (!item || item.classList.contains('disabled')) return;
            if (markSelected) {
                menu.querySelectorAll('.astryx-dropdown-item').forEach(i => i.classList.toggle('selected', i === item));
            }
            if (label) label.textContent = item.textContent;
            this.close(dropdown);
            if (onSelect) onSelect(item);
        });
    },

    /**
     * Add a "Manage …" row at the foot of a menu (Issue #493). It opens the
     * dialog where the menu's choices are kept, rather than being one of
     * them, so it handles its own click: it is never marked picked and
     * leaves the label as it was. Call it again after each refill.
     * @param {Element} menu - the .astryx-dropdown-menu
     * @param {string} text - the row's text
     * @param {Function} open - opens the dialog
     */
    appendManageItem(menu, text, open) {
        const item = document.createElement('div');
        item.className = 'astryx-dropdown-item dropdown-manage-item';
        item.textContent = text;
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            this.close(menu.closest('.astryx-dropdown'));
            open();
        });
        menu.appendChild(item);
    },

    /**
     * Wire only the trigger, for a menu that handles its own clicks and
     * stays open while it's used (the Target Filter's checkbox lists)
     */
    wireTrigger(dropdown) {
        const trigger = dropdown.querySelector('.astryx-dropdown-trigger');
        const menu = dropdown.querySelector('.astryx-dropdown-menu');
        trigger.tabIndex = 0;
        trigger.setAttribute('role', 'button');
        trigger.setAttribute('aria-haspopup', 'true');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            this.setOpen(dropdown, !dropdown.classList.contains('open'));
        });
        trigger.addEventListener('keydown', (e) => {
            const toggles = this.isPickKey(e.key);
            if (!toggles && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            // Clicked, so DropdownPosition closes the others and places it
            if (toggles || !dropdown.classList.contains('open')) trigger.click();
            if (!dropdown.classList.contains('open')) return;
            const items = this.menuItems(menu);
            this.focusItem(items.find(i => i.classList.contains('selected')) ?? items[0]);
        });
        menu.addEventListener('keydown', (e) => this.menuKeydown(e, this.menuItems(menu)));
    },

    /**
     * Open or close a dropdown; its trigger tells screen readers which
     * (aria-expanded, Issue #444)
     */
    setOpen(dropdown, open) {
        dropdown.classList.toggle('open', open);
        dropdown.querySelector('.astryx-dropdown-trigger')?.setAttribute('aria-expanded', String(open));
    },

    /**
     * Close a dropdown. The focus, if it was on an item (a pick from the
     * keyboard), goes back to the trigger rather than a hidden item (Issue #444)
     */
    close(dropdown) {
        this.setOpen(dropdown, false);
        if (dropdown.querySelector('.astryx-dropdown-menu').contains(document.activeElement)) {
            dropdown.querySelector('.astryx-dropdown-trigger').focus();
        }
    },

    isPickKey(key) {
        return key === 'Enter' || key === ' ';
    },

    /** A menu's items the keyboard can reach: not .disabled, not hidden */
    menuItems(menu) {
        return [...menu.querySelectorAll('.astryx-dropdown-item')]
            .filter(item => !item.classList.contains('disabled') && !item.hidden);
    },

    /**
     * Focus an item: its own control if it has one (a checkbox list's
     * input), else the item, made focusable here since menus are rebuilt
     */
    focusItem(item) {
        if (!item) return;
        const control = item.querySelector('input');
        if (control) {
            control.focus();
            return;
        }
        item.tabIndex = -1;
        item.focus();
    },

    /**
     * A key in an open menu of the given items (Issue #444): the arrow
     * keys move the focus, Home and End go to the ends, Enter or Space
     * clicks the focused item. Space on a checkbox is left to the
     * checkbox. Shared with the system menu.
     */
    menuKeydown(e, items) {
        const index = items.findIndex(item => item.contains(e.target));
        const moves = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
        if (e.key in moves) {
            e.preventDefault();
            this.focusItem(items[Math.min(Math.max(moves[e.key], 0), items.length - 1)]);
        } else if (this.isPickKey(e.key) && index >= 0) {
            if (e.key === ' ' && e.target.type === 'checkbox') return;
            e.preventDefault();
            e.target.click();
        }
    }
};
