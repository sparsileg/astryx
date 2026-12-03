/**
 * dropdown.js
 * The one wiring of the custom .astryx-dropdown controls (Issue #412): the
 * trigger opens and closes its dropdown, and a click on a menu item picks
 * it. Views pass what differs (the label, whether the menu keeps a
 * .selected item, what a pick does); closing the other dropdowns on a
 * click, and all of them on Escape, is DropdownPosition's.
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
     * Wire only the trigger, for a menu that handles its own clicks and
     * stays open while it's used (the Target Filter's checkbox lists)
     */
    wireTrigger(dropdown) {
        dropdown.querySelector('.astryx-dropdown-trigger').addEventListener('click', (e) => {
            e.stopPropagation();
            dropdown.classList.toggle('open');
        });
    },

    close(dropdown) {
        dropdown.classList.remove('open');
    }
};
