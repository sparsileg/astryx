/**
 * moon-filter-dropdown.js
 * The Filter dropdown of the Target Optimizer and Yearly Observability
 * (Issue #527): one remembered choice, the same in both, of the filter the
 * Moon is scored for. What it does to the score is getMoonScore's.
 */

const MoonFilterDropdown = {

    /**
     * Show the choice and wire a view's dropdown to change it
     * @param {Element} dropdown - the view's .astryx-dropdown
     * @param {Function} onChange - called once the new choice is in use
     */
    wire(dropdown, onChange) {
        const label = dropdown.querySelector('.astryx-dropdown-trigger span');
        label.textContent = dropdown.querySelector(`[data-value="${SettingsManager.getMoonFilter()}"]`).textContent;
        Dropdown.wire(dropdown, {
            label,
            onSelect: (picked) => {
                // In use at once; the save finishes behind it
                SettingsManager.saveSetting('moonFilter', picked.dataset.value)
                    .catch(error => console.error('Error saving the Filter choice:', error));
                onChange();
            }
        });
    }
};
