/**
 * target-filter.js
 * Target filtering functionality with preset support
 */

const TargetFilter = {
    // Lazy loading state
    allResults: [],
    displayedCount: 0,
    isLoading: false,

    // Filter scope (all or todo)
    filterScope: 'all',

    // Filter definitions
    filters: {
        catalog: {
            type: 'multi-select',
            label: 'Catalog',
            values: new Set(),
            available: []
        },
        type: {
            type: 'multi-select',
            label: 'Type',
            values: new Set(),
            available: []
        },
        month: {
            type: 'single-select',
            label: 'Observable in Month',
            value: null,
            available: [
                { value: null, label: 'Any month' },
                { value: 1, label: 'January' },
                { value: 2, label: 'February' },
                { value: 3, label: 'March' },
                { value: 4, label: 'April' },
                { value: 5, label: 'May' },
                { value: 6, label: 'June' },
                { value: 7, label: 'July' },
                { value: 8, label: 'August' },
                { value: 9, label: 'September' },
                { value: 10, label: 'October' },
                { value: 11, label: 'November' },
                { value: 12, label: 'December' }
            ]
        },
        size: {
            type: 'numeric-min',
            label: 'Size (arc min)',
            value: null,
            placeholder: 'Min size...'
        },
        magnitude: {
            type: 'numeric-max',
            label: 'Magnitude',
            value: null,
            placeholder: 'Max magnitude...'
        },
        // Issue #530: null, 'any-note', 'astryx' or 'mine'
        notes: {
            type: 'single-select',
            label: 'Notes',
            value: null
        },
        // Issue #534: text the note contains, as typed; desktop only
        notesText: {
            type: 'text',
            label: 'Notes contain',
            value: ''
        }
    },

    /**
     * Initialize - scan database for available options
     */
    initialize() {
        Log.debug('Initializing TargetFilter...');

        const catalogSet = new Set();
        const typeSet = new Set();

        // Scan entire database
        DataManager.targetDatabase.forEach(target => {
            if (target.catalogue) catalogSet.add(target.catalogue);
            if (target.type) typeSet.add(target.type);
        });

        // Populate available options
        this.filters.catalog.available = Array.from(catalogSet).sort();
        this.filters.type.available = Array.from(typeSet).sort();
    },

    /**
     * Apply current filters to targets, one target per object
     */
    applyFilters(targets) {
        return this.deduplicateTwins(this.matchLimits(this.matchChoices(targets)));
    },

    /**
     * The targets in the ticked catalogs and types, twins and all: a name
     * search lists every twin whose name matches (Issues #314, #478)
     */
    matchChoices(targets) {
        let filtered = targets;

        // Catalog filter
        if (this.filters.catalog.values.size > 0) {
            filtered = filtered.filter(t =>
                t.catalogue && this.filters.catalog.values.has(t.catalogue)
            );
        } else {
            // No catalogs selected = show no results
            filtered = [];
        }

        // Type filter
        if (this.filters.type.values.size > 0) {
            filtered = filtered.filter(t =>
                t.type && this.typeTicked(t.type)
            );
        } else {
            // No types selected = show no results
            filtered = [];
        }

        return filtered;
    },

    /** Whether a type is ticked, or shown with one that is (Issue #533) */
    typeTicked(type) {
        const ticked = this.filters.type.values;
        return ticked.has(type) || ticked.has(APP_CONFIG.FILTER_TYPE_SHOWN_WITH[type]);
    },

    /**
     * The targets within the Visibility, Min Size, Limiting Mag and Notes limits,
     * which Show all lifts from a name search (Issue #478)
     */
    matchLimits(targets) {
        let filtered = targets;

        // Month filter
        if (this.filters.month.value !== null) {
            filtered = filtered.filter(t =>
                this.isVisibleInMonth(t, this.filters.month.value)
            );
        }

        // Size filter - targets with no size data are always included, and
        // so are planets and minor planets, which aren't framed by their
        // size (Issue #464)
        if (this.filters.size.value !== null) {
            filtered = filtered.filter(t =>
                !hasFixedPosition(t) || !t.size_max || t.size_max >= this.filters.size.value
            );
        }

        // Magnitude filter - targets with no magnitude are always included,
        // and so are planets and minor planets (Issue #464)
        if (this.filters.magnitude.value !== null) {
            filtered = filtered.filter(t =>
                !hasFixedPosition(t) || !t.mag || t.mag <= this.filters.magnitude.value
            );
        }

        // Notes filter (Issue #530), and the text a note contains (Issue #534)
        const notes = this.filters.notes.value;
        const text = this.filters.notesText.value.trim().toLowerCase();
        if (notes !== null || text !== '') {
            const matches = note => note !== null && note.text.toLowerCase().includes(text);
            filtered = filtered.filter(t =>
                (notes !== 'mine' && matches(DataManager.getAstryxNote(t))) ||
                (notes !== 'astryx' && DataManager.getMyNotes(t).some(matches))
            );
        }

        return filtered;
    },

    /**
     * One target per object: of twins in the results (one group in the
     * target database), the one from the best-ranked catalogue, or the
     * lowest `rank`, the first of equals (Issues #477, #491)
     */
    deduplicateTwins(targets, rank = t => DataManager.catalogueRank(t.catalogue)) {
        const best = new Map();
        for (const target of targets) {
            const key = DataManager.twinKey(target);
            const shown = best.get(key);
            if (!shown || rank(target) < rank(shown)) best.set(key, target);
        }
        const kept = new Set(best.values());
        return targets.filter(t => kept.has(t));
    },

    /**
     * What the Results card says about a search's matches that only the
     * unticked catalogs and types leave out, or '' when there are none: the
     * object (its twin of lowest `rank`, as `rowName` heads its row) when
     * there is one, else how many,
     * and those catalogs and types (Issue #491)
     */
    untickedMatchesText(matches, chosen, rank, rowName) {
        const twinKey = target => DataManager.twinKey(target);
        const listed = new Set(chosen.map(twinKey));
        const left = matches.filter(t => !listed.has(twinKey(t)));
        if (left.length === 0) return '';

        const names = new Set();
        for (const target of left) {
            if (!this.filters.catalog.values.has(target.catalogue)) names.add(target.catalogue);
            if (!this.typeTicked(target.type)) names.add(OBJECT_TYPES[target.type] ?? target.type);
        }
        const objects = this.deduplicateTwins(left, rank);
        const where = names.size > APP_CONFIG.SEARCH_UNTICKED_NAMES_SHOWN
            ? 'catalogs and types that aren\'t ticked'
            : `${this.joinNames([...names])}, which ${names.size === 1 ? 'isn\'t' : 'aren\'t'} ticked`;
        return objects.length === 1
            ? `${rowName(objects[0])} is in ${where}`
            : `${objects.length} more matches in ${where}`;
    },

    /** Names joined for a sentence: "A", "A and B", "A, B and C" */
    joinNames(names) {
        return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    },

    /**
     * Check if target is visible in given month (handles wrap-around)
     */
    isVisibleInMonth(target, month) {
        const selectedLocation = SettingsManager.getSelectedLocation();
        const visibilityStart = target.visibilityStart?.[selectedLocation];
        const visibilityEnd = target.visibilityEnd?.[selectedLocation];

        if (!visibilityStart || !visibilityEnd) {
            return false;
        }

        // Wrap-around case: end > 12 means it crosses into next year
        if (visibilityEnd > 12) {
            // e.g., start=11, end=15 means Nov, Dec, Jan(13), Feb(14), Mar(15)
            const unwrappedEnd = visibilityEnd - 12;
            return month >= visibilityStart || month <= unwrappedEnd;
        } else {
            // Normal case: no wrap-around
            return month >= visibilityStart && month <= visibilityEnd;
        }
    },

    /**
     * Natural sort comparator for target names (handles C9 vs C10 correctly)
     */
    naturalSort(a, b) {
        const ax = [], bx = [];

        a.object.replace(/(\d+)|(\D+)/g, (_, num, str) => {
            ax.push([num || Infinity, str || '']);
        });
        b.object.replace(/(\d+)|(\D+)/g, (_, num, str) => {
            bx.push([num || Infinity, str || '']);
        });

        while (ax.length && bx.length) {
            const an = ax.shift();
            const bn = bx.shift();
            const nn = (an[0] - bn[0]) || an[1].localeCompare(bn[1]);
            if (nn) return nn;
        }

        return ax.length - bx.length;
    },

    /**
     * Shuffle array using Fisher-Yates algorithm
     */
    shuffleArray(array) {
        const shuffled = [...array];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
    },

    /**
     * Reset all filters
     */
    resetFilters() {
        this.filters.catalog.values.clear();
        this.filters.type.values.clear();
        this.filters.month.value = null;
        this.filters.size.value = null;
        this.filters.magnitude.value = null;
        this.clearNotesFilter();
    },

    /** Notes back to Any, with any text (Issues #530, #534) */
    clearNotesFilter() {
        this.filters.notes.value = null;
        const label = document.getElementById('target-filter-notes-label');
        if (label) label.textContent = 'Any';
        this.filters.notesText.value = '';
        const textInput = document.getElementById('target-filter-notes-text');
        if (textInput) textInput.value = '';
    },

    /**
     * Select all catalogs
     */
    selectAllCatalogs() {
        this.filters.catalog.available.forEach(catalog => {
            const checkbox = document.getElementById(`catalog-${catalog}`);
            if (checkbox) {
                checkbox.checked = true;
                this.filters.catalog.values.add(catalog);
            }
        });
        this.updateDropdownLabel('catalog');
        this.applyFiltersToSearch();

        // Close the dropdown
        const catalogDropdown = document.querySelector('#target-filter-catalog-trigger')?.parentElement;
        if (catalogDropdown) Dropdown.close(catalogDropdown);
    },

    /**
     * Deselect all catalogs
     */
    deselectAllCatalogs() {
        this.filters.catalog.available.forEach(catalog => {
            const checkbox = document.getElementById(`catalog-${catalog}`);
            if (checkbox) {
                checkbox.checked = false;
            }
        });
        this.filters.catalog.values.clear();
        this.updateDropdownLabel('catalog');
        this.applyFiltersToSearch();
    },

    /**
     * Select all types
     */
    selectAllTypes() {
        this.filters.type.available.forEach(type => {
            const checkbox = document.getElementById(`type-${type}`);
            if (checkbox) {
                checkbox.checked = true;
                this.filters.type.values.add(type);
            }
        });
        this.updateDropdownLabel('type');
        this.applyFiltersToSearch();

        // Close the dropdown
        const typeDropdown = document.querySelector('#target-filter-type-trigger')?.parentElement;
        if (typeDropdown) Dropdown.close(typeDropdown);
    },

    /**
     * Deselect all types
     */
    deselectAllTypes() {
        this.filters.type.available.forEach(type => {
            const checkbox = document.getElementById(`type-${type}`);
            if (checkbox) {
                checkbox.checked = false;
            }
        });
        this.filters.type.values.clear();
        this.updateDropdownLabel('type');
        this.applyFiltersToSearch();
    },

    /**
     * Check if any filters are active
     */
    hasActiveFilters() {
        return this.filters.catalog.values.size > 0 ||
            this.filters.type.values.size > 0 ||
            this.filters.month.value !== null ||
            this.filters.size.value !== null ||
            this.filters.magnitude.value !== null ||
            this.filters.notes.value !== null ||
            this.filters.notesText.value !== '';
    },

    /**
     * Initialize UI elements
     */
    initUI() {
        this.populateDropdowns();
        this.attachEventHandlers();
        this.restoreUIState();

        // Default to all catalogs selected if none are selected
        if (this.filters.catalog.values.size === 0) {
            this.selectAllCatalogs();
        }

        // Default to all types selected if none are selected
        if (this.filters.type.values.size === 0) {
            this.selectAllTypes();
        }

        // Set default values for size and magnitude if not already set
        if (this.filters.size.value === null) {
            this.filters.size.value = SettingsManager.getFilterMinSize();
            const sizeInput = document.getElementById('target-filter-size');
            if (sizeInput) sizeInput.value = this.filters.size.value;
        }
        if (this.filters.magnitude.value === null) {
            this.filters.magnitude.value = SettingsManager.getFilterMaxMag();
            const magInput = document.getElementById('target-filter-magnitude');
            if (magInput) magInput.value = this.filters.magnitude.value;
        }

        // Apply filters automatically on initialization. Keep the saved search:
        // loadLastTarget re-runs it after this, if it was used last.
        this.runFilters();

        // Imaging status badges need ToDoView's project cache; load it once and
        // re-render whatever is currently shown so badges reflect real status
        // rather than the 'none' default. Re-render in place (not a fresh
        // applyFiltersToSearch pass) so an active free-text search isn't clobbered.
        if (typeof ToDoView !== 'undefined' && ToDoView.loadImagingProjects) {
            ToDoView.loadImagingProjects().then(() => {
                this.displayFilterResults(this.allResults, this._lastPreserveOrder, this._hidden, this._searchQuery);
            });
        }
    },

    /**
     * Restore UI state from filter values
     */
    restoreUIState() {
        // Restore filter scope radio button
        const filterRadio = document.querySelector(`input[name="target-filter-scope"][value="${this.filterScope}"]`);
        if (filterRadio) {
            filterRadio.checked = true;
        }

        // Restore catalog checkboxes
        this.filters.catalog.values.forEach(value => {
            const checkbox = document.getElementById(`catalog-${value}`);
            if (checkbox) checkbox.checked = true;
        });
        this.updateDropdownLabel('catalog');

        // Restore type checkboxes
        this.filters.type.values.forEach(value => {
            const checkbox = document.getElementById(`type-${value}`);
            if (checkbox) checkbox.checked = true;
        });
        this.updateDropdownLabel('type');

        // Restore month dropdown
        if (this.filters.month.value !== null) {
            const monthMenu = document.getElementById('target-filter-month-menu');
            const label = document.getElementById('target-filter-month-label');
            if (monthMenu && label) {
                const item = monthMenu.querySelector(`[data-value="${this.filters.month.value}"]`);
                if (item) label.textContent = item.textContent;
            }
        }

        // Restore notes dropdown (Issue #530)
        if (this.filters.notes.value !== null) {
            const item = document.querySelector(`#target-filter-notes-menu [data-value="${this.filters.notes.value}"]`);
            if (item) document.getElementById('target-filter-notes-label').textContent = item.textContent;
        }

        // Restore the notes text; the web app has a line in its place (Issue #534)
        const desktop = Boolean(window.__TAURI__);
        const textRow = document.getElementById('target-filter-notes-text-desktop');
        if (textRow) {
            textRow.hidden = !desktop;
            document.getElementById('target-filter-notes-text-web').hidden = desktop;
            document.getElementById('target-filter-notes-text').value = this.filters.notesText.value;
        }

        // Restore size input
        const sizeInput = document.getElementById('target-filter-size');
        if (sizeInput && this.filters.size.value !== null) {
            sizeInput.value = this.filters.size.value;
        }

        // Restore magnitude input
        const magInput = document.getElementById('target-filter-magnitude');
        if (magInput && this.filters.magnitude.value !== null) {
            magInput.value = this.filters.magnitude.value;
        }

        // Auto-apply filters if any are active
        if (this.hasActiveFilters()) {
            const allTargets = DataManager.targetDatabase;
            const filtered = this.applyFilters(allTargets);
            this.displayFilterResults(filtered);
        }
    },

    /**
     * Populate dropdown menus with checkboxes
     */
    populateDropdowns() {
        // Populate catalog dropdown
        const catalogMenu = document.getElementById('target-filter-catalog-menu');
        if (catalogMenu) {
            const checkboxesHTML = this.filters.catalog.available
                  .map(catalog => `
                    <div class="astryx-dropdown-item">
                        <input type="checkbox" id="catalog-${HtmlUtils.escapeHtml(catalog)}" value="${HtmlUtils.escapeHtml(catalog)}">
                        <label for="catalog-${HtmlUtils.escapeHtml(catalog)}">${HtmlUtils.escapeHtml(catalog)}</label>
                    </div>
                `).join('');

            catalogMenu.innerHTML = `
                <div class="filter-dropdown-actions">
                    <button type="button" class="btn-secondary btn-sm" id="catalog-select-all">Select All</button>
                    <button type="button" class="btn-secondary btn-sm" id="catalog-select-none">Select None</button>
                </div>
                ${checkboxesHTML}
            `;
        }

        // Populate type dropdown
        const typeMenu = document.getElementById('target-filter-type-menu');
        if (typeMenu) {
            const checkboxesHTML = this.filters.type.available
                .map(type => {
                    const displayName = OBJECT_TYPES[type] || type;
                    return `
                        <div class="astryx-dropdown-item">
                            <input type="checkbox" id="type-${HtmlUtils.escapeHtml(type)}" value="${HtmlUtils.escapeHtml(type)}">
                            <label for="type-${HtmlUtils.escapeHtml(type)}">${HtmlUtils.escapeHtml(displayName)}</label>
                        </div>
                    `;
                }).join('');

            typeMenu.innerHTML = `
                <div class="filter-dropdown-actions">
                    <button type="button" class="btn-secondary btn-sm" id="type-select-all">Select All</button>
                    <button type="button" class="btn-secondary btn-sm" id="type-select-none">Select None</button>
                </div>
                ${checkboxesHTML}
            `;
        }
    },

    /**
     * Attach event handlers for filter UI
     */
    attachEventHandlers() {
        // Catalog dropdown toggle
        const catalogDropdown = document.getElementById('target-filter-catalog-trigger')?.parentElement;
        if (catalogDropdown) Dropdown.wireTrigger(catalogDropdown);

        // Type dropdown toggle
        const typeDropdown = document.getElementById('target-filter-type-trigger')?.parentElement;
        if (typeDropdown) Dropdown.wireTrigger(typeDropdown);

        // Catalog checkbox changes
        const catalogMenu = document.getElementById('target-filter-catalog-menu');
        if (catalogMenu) {
            // Stop propagation on all clicks to prevent dropdown from closing
            catalogMenu.addEventListener('click', (e) => {
                e.stopPropagation();
            });

            catalogMenu.addEventListener('change', (e) => {
                if (e.target.type === 'checkbox' && e.target.id.startsWith('catalog-')) {
                    const value = e.target.value;
                    if (e.target.checked) {
                        this.filters.catalog.values.add(value);
                    } else {
                        this.filters.catalog.values.delete(value);
                    }
                    this.updateDropdownLabel('catalog');
                    this.applyFiltersToSearch();
                }
            });

            // Select All/None buttons
            catalogMenu.addEventListener('click', (e) => {
                if (e.target.id === 'catalog-select-all') {
                    this.selectAllCatalogs();
                } else if (e.target.id === 'catalog-select-none') {
                    this.deselectAllCatalogs();
                }
            });
        }

        // Type checkboxes
        const typeMenu = document.getElementById('target-filter-type-menu');
        if (typeMenu) {
            typeMenu.addEventListener('click', (e) => {
                e.stopPropagation();
                if (e.target.type === 'checkbox') {
                    const value = e.target.value;
                    if (e.target.checked) {
                        this.filters.type.values.add(value);
                    } else {
                        this.filters.type.values.delete(value);
                    }
                    this.updateDropdownLabel('type');
                    this.applyFiltersToSearch();
                }
            });

            // Select All/None buttons
            typeMenu.addEventListener('click', (e) => {
                if (e.target.id === 'type-select-all') {
                    this.selectAllTypes();
                } else if (e.target.id === 'type-select-none') {
                    this.deselectAllTypes();
                }
            });
        }

        // Filter scope radio buttons (All Targets vs To Do List)
        const filterRadios = document.querySelectorAll('input[name="target-filter-scope"]');
        filterRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.filterScope = radio.value;
                this.applyFiltersToSearch();
            });
        });

        // Month dropdown
        const monthDropdown = document.getElementById('target-filter-month-trigger')?.parentElement;
        if (monthDropdown) {
            Dropdown.wire(monthDropdown, {
                label: document.getElementById('target-filter-month-label'),
                onSelect: (item) => {
                    const value = item.dataset.value;
                    this.filters.month.value = value ? parseInt(value) : null;
                    this.applyFiltersToSearch();
                }
            });
        }

        // Notes dropdown (Issue #530)
        const notesDropdown = document.getElementById('target-filter-notes-trigger')?.parentElement;
        if (notesDropdown) {
            Dropdown.wire(notesDropdown, {
                label: document.getElementById('target-filter-notes-label'),
                onSelect: (item) => {
                    this.filters.notes.value = item.dataset.value || null;
                    this.applyFiltersToSearch();
                }
            });
        }

        // Notes text input (Issue #534)
        const notesTextInput = document.getElementById('target-filter-notes-text');
        if (notesTextInput) {
            notesTextInput.addEventListener('input', (e) => {
                this.filters.notesText.value = e.target.value;
                this.applyFiltersToSearch();
            });
        }

        // Size input
        const sizeInput = document.getElementById('target-filter-size');
        if (sizeInput) {
            sizeInput.addEventListener('input', (e) => {
                this.filters.size.value = e.target.value ? parseFloat(e.target.value) : null;
                this.applyFiltersToSearch();
            });
        }

        // Magnitude input
        const magInput = document.getElementById('target-filter-magnitude');
        if (magInput) {
            magInput.addEventListener('input', (e) => {
                this.filters.magnitude.value = e.target.value ? parseFloat(e.target.value) : null;
                this.applyFiltersToSearch();
            });
        }

        // Apply button
        const applyBtn = document.getElementById('target-filter-apply-btn');
        if (applyBtn) {
            applyBtn.addEventListener('click', () => {
                this.applyFiltersToSearch();
            });
        }

        // Show all: the matches the filters hide from a name search (Issue #478)
        const showAllBtn = document.getElementById('target-filter-show-all-btn');
        if (showAllBtn) {
            showAllBtn.addEventListener('click', () => this.showAllMatches());
        }

        // Reset button
        const resetBtn = document.getElementById('target-filter-reset-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                this.resetFiltersUI();
            });
        }

    },

    /**
     * Update dropdown label to show selection count
     */
    updateDropdownLabel(filterName) {
        const filter = this.filters[filterName];
        const label = document.getElementById(`target-filter-${filterName}-label`);
        if (!label) return;
        const count = filter.values.size;
        if (count === 0) {
            label.textContent = `No selection`;
        } else if (count === 1) {
            const value = Array.from(filter.values)[0];
            // Use human-readable name for types
            const displayValue = filterName === 'type' ? (OBJECT_TYPES[value] || value) : value;
            label.textContent = displayValue;
        } else {
            label.textContent = `${count} ${filterName}s selected`;
        }
    },

    /**
     * Show the results for the changed filters: the search in the search
     * box, within them, or the filter results when there is none (Issue #478)
     */
    applyFiltersToSearch() {
        const query = document.getElementById('target-name')?.value ?? '';
        if (query.length >= APP_CONFIG.TARGET_SEARCH_MIN_CHARS) {
            VisibilityTargets.search(query);
        } else {
            this.runFilters();
        }
    },

    /**
     * Lift the limits (any month, no size or magnitude limit, any notes and text), so the
     * search lists the matches they hid; the ticked catalogs and types
     * stay (Issue #478)
     */
    showAllMatches() {
        this.filters.month.value = null;
        const monthLabel = document.getElementById('target-filter-month-label');
        if (monthLabel) monthLabel.textContent = 'Any month';
        this.filters.size.value = null;
        this.filters.magnitude.value = null;
        this.clearNotesFilter();
        for (const id of ['target-filter-size', 'target-filter-magnitude']) {
            const input = document.getElementById(id);
            if (input) input.value = '';
        }
        this.applyFiltersToSearch();
    },

    /**
     * Run the current filters and display results
     */
    runFilters() {
        // Get initial target set based on filter scope
        const filterScope = document.querySelector('input[name="target-filter-scope"]:checked')?.value;
        let targets;

        if (filterScope === 'todo') {
            // Start with To Do List targets only
            targets = ToDoManager.getToDoTargets();
        } else {
            // Start with entire database
            targets = DataManager.targetDatabase;
        }

        // Apply filters to the selected target set
        const filtered = this.applyFilters(targets);

        // Display results
        this.displayFilterResults(filtered);
    },

    // Badge icons for Pinned status — shape-based (colorblind-safe), matches ToDoView.IMAGING_STATUS_ICONS style
    PINNED_STATUS_ICONS: {
        false: '<svg width="14" height="14" viewBox="0 0 12 12" style="vertical-align:middle"><path d="M6 1 L9 4 L7 6 L7 9 L6 11 L5 9 L5 6 L3 4 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
        true:  '<svg width="14" height="14" viewBox="0 0 12 12" style="vertical-align:middle"><path d="M6 1 L9 4 L7 6 L7 9 L6 11 L5 9 L5 6 L3 4 Z" fill="currentColor" stroke="currentColor" stroke-width="1.2"/></svg>'
    },

    // Badge icons for To Do status
    TODO_STATUS_ICONS: {
        false: '<svg width="14" height="14" viewBox="0 0 12 12" style="vertical-align:middle"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
        true:  '<svg width="14" height="14" viewBox="0 0 12 12" style="vertical-align:middle"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3.2 6.2 L5.2 8.2 L8.8 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    },

    /**
     * Get all known designators for a target row: its own object name plus
     * aliases from the 'other' field (e.g. "C 9" also lists "Sh 2-155, LBN 529").
     * The same physical object exists as separate catalog rows in the database,
     * and pins/To-Do entries/imaging projects may be recorded under any one of
     * its names — badge checks need to consider all of them, not just this row's.
     * Names the target had in earlier target databases count too (Issue #477).
     */
    getTargetDesignators(target) {
        const designators = [target.object, ...DataManager.formerNames(target)];
        DataManager.otherNames(target).forEach(alias => {
            if (!designators.includes(alias)) {
                designators.push(alias);
            }
        });
        return designators;
    },

    /** The designator the target is pinned under, if any (Issue #424) */
    pinnedDesignator(target) {
        const pinnedTargets = DataManager.getPinnedTargets();
        return this.getTargetDesignators(target).find(d => pinnedTargets.some(p => p.name === d));
    },

    /** The designator the target is on the To Do List under, if any (Issue #424) */
    toDoDesignator(target) {
        return this.getTargetDesignators(target).find(d => ToDoManager.isInToDoList(d));
    },

    /**
     * Build badge HTML for a result row: Pinned / To Do / Imaging Status.
     * Checks all of the target's known designators (see getTargetDesignators),
     * not just this row's own name, so aliased catalog entries for the same
     * object show consistent badges.
     * Requires ToDoView.loadImagingProjects() to have run for an accurate imaging badge;
     * falls back to 'none' until that cache is populated.
     */
    /**
     * Redraw the badges on the results already shown, in place, so the list
     * keeps its order and scroll position after a Pin or To Do change
     */
    refreshResultBadges() {
        const resultsDiv = document.getElementById('target-filter-results');
        if (!resultsDiv) return;

        resultsDiv.querySelectorAll('.target-result').forEach((row, i) => {
            const target = this.allResults[i];
            const badges = row.querySelector('.target-result-badges');
            if (target && badges) badges.innerHTML = this.buildBadgesHtml(target);
        });
    },

    buildBadgesHtml(target) {
        const designators = this.getTargetDesignators(target);
        const pinned = this.pinnedDesignator(target) !== undefined;
        const inToDo = this.toDoDesignator(target) !== undefined;

        let imagingStatus = 'none';
        if (typeof ToDoView !== 'undefined') {
            for (const d of designators) {
                const status = ToDoView.getImagingStatus(d);
                if (status === 'complete') {
                    imagingStatus = 'complete';
                    break;
                }
                if (status === 'active') {
                    imagingStatus = 'active';
                }
            }
        }
        const imagingIcon = (typeof ToDoView !== 'undefined' && ToDoView.IMAGING_STATUS_ICONS[imagingStatus])
              ? ToDoView.IMAGING_STATUS_ICONS[imagingStatus]
              : '';

        return `
            <span class="target-result-badge${pinned ? '' : ' inactive'}" title="${pinned ? 'Pinned' : 'Not pinned'}">${this.PINNED_STATUS_ICONS[pinned]}</span>
            <span class="target-result-badge${inToDo ? '' : ' inactive'}" title="${inToDo ? 'On To Do list' : 'Not on To Do list'}">${this.TODO_STATUS_ICONS[inToDo]}</span>
            <span class="target-result-badge${imagingStatus !== 'none' ? '' : ' inactive'}" title="Imaging: ${imagingStatus}">${imagingIcon}</span>
        `;
    },

    /**
     * Display filtered results with lazy loading. A name search passes its
     * query, whose matches among each row's other designations are
     * highlighted (Issue #488)
     */
    displayFilterResults(results, preserveOrder = false, hidden = { outsideLimits: 0, unticked: '' }, query = '') {
        const resultsDiv = document.getElementById('target-filter-results');
        const countDiv = document.getElementById('target-filter-results-count');

        if (!resultsDiv || !countDiv) return;

        // A name search's matches in the ticked catalogs and types that the
        // limits leave out (Issue #478), and those the unticked catalogs and
        // types leave out (Issue #491). Kept for the imaging-badge re-render
        this._hidden = hidden;
        const outside = hidden.outsideLimits;
        const hiddenDiv = document.getElementById('target-filter-hidden-matches');
        if (hiddenDiv) {
            hiddenDiv.hidden = outside === 0;
            document.getElementById('target-filter-hidden-count').textContent =
                `${outside} more ${outside === 1 ? 'match' : 'matches'} outside the limits`;
        }
        const untickedDiv = document.getElementById('target-filter-unticked-matches');
        if (untickedDiv) {
            untickedDiv.hidden = hidden.unticked === '';
            untickedDiv.textContent = hidden.unticked;
        }

        // Update count
        if (results.length === 0) {
            countDiv.textContent = 'No targets match filters';
            resultsDiv.innerHTML = '<div style="padding: 1rem; text-align: center; color: var(--text-secondary);">No results found</div>';
            // Drop the previous results, which both buttons read (Issue #328)
            this.allResults = [];
            this.displayedCount = 0;
            this.updateImagingProgramButton();
            return;
        }

        this._searchQuery = query;

        // Remember the mode used for this.allResults, so an async re-render
        // (e.g. the imaging-badge refresh above) can replay the same mode
        // instead of defaulting back to shuffle.
        this._lastPreserveOrder = preserveOrder;

        // Process results (randomize or sort) - skip when caller has already
        // ordered results by relevance (e.g. name search's exact-match-first sort)
        const processed = preserveOrder ?
              results :
              APP_CONFIG.FILTER_RANDOMIZE_RESULTS ?
              this.shuffleArray(results) :
              results.sort((a, b) => this.naturalSort(a, b));

        // Store all results and reset state
        this.allResults = processed.slice(0, APP_CONFIG.FILTER_MAX_TOTAL_RESULTS);
        this.displayedCount = 0;
        resultsDiv.innerHTML = '';

        // Update count display
        const totalToShow = Math.min(this.allResults.length, APP_CONFIG.FILTER_MAX_TOTAL_RESULTS);
        countDiv.textContent = `Showing 0 of ${totalToShow} unique results`;

        this.loadMoreResults(); // Display initial batch
        this.attachScrollListener(); // for lazy loading
        this.updateImagingProgramButton();

        // Attach click handler (do this after updating button state)
        const createProgramBtn = document.getElementById('create-imaging-program-btn');
        if (createProgramBtn) {
            // Remove old handler if exists
            const newBtn = createProgramBtn.cloneNode(true);
            createProgramBtn.parentNode.replaceChild(newBtn, createProgramBtn);

            // Attach new handler
            newBtn.addEventListener('click', () => {
                this.openCreateProgramModal();
            });
        }

        // Attach Send to Optimizer button handler
        const sendToOptimizerBtn = document.getElementById('send-to-optimizer-btn');
        if (sendToOptimizerBtn) {
            const newBtn = sendToOptimizerBtn.cloneNode(true);
            sendToOptimizerBtn.parentNode.replaceChild(newBtn, sendToOptimizerBtn);

            newBtn.addEventListener('click', () => {
                OptimizerView.receiveFilterPool(this.allResults);
                UIManager.showToast(`${this.allResults.length} targets sent to Optimizer`, 'success');
            });
        }
    },

    /**
     * A result row's common name with its other designations in
     * parentheses, or the designations alone when it has no common name;
     * those the search query matches are highlighted (Issue #488)
     */
    resultNamesHtml(target, commonName, heading) {
        // A row headed by one of the other names lists the target's own
        // name in its place (Issue #490)
        const others = heading === undefined
            ? DataManager.otherNames(target)
            : [target.object, ...DataManager.otherNames(target).filter(name => name !== heading)];
        if (others.length === 0) return HtmlUtils.escapeHtml(commonName);

        const matched = this._searchQuery ? DataManager.matchingOtherNames(target, this._searchQuery) : new Set();
        const othersHtml = others.map(name => matched.has(name)
            ? `<span class="target-result-match">${HtmlUtils.escapeHtml(name)}</span>`
            : HtmlUtils.escapeHtml(name)).join(', ');
        return commonName ? `${HtmlUtils.escapeHtml(commonName)} (${othersHtml})` : othersHtml;
    },

    /**
     * Load and display next batch of results
     */
    loadMoreResults() {
        if (this.isLoading) return;
        if (this.displayedCount >= this.allResults.length) return;

        this.isLoading = true;
        const resultsDiv = document.getElementById('target-filter-results');
        const countDiv = document.getElementById('target-filter-results-count');

        if (!resultsDiv) {
            this.isLoading = false;
            return;
        }

        // Calculate batch
        const batchSize = this.displayedCount === 0 ? APP_CONFIG.FILTER_INITIAL_RESULTS_BATCH : APP_CONFIG.FILTER_LAZY_LOAD_BATCH_SIZE;
        const start = this.displayedCount;
        const end = Math.min(start + batchSize, this.allResults.length);
        const batch = this.allResults.slice(start, end);

        // Render batch
        batch.forEach(target => {
            const resultDiv = document.createElement('div');
            resultDiv.className = 'target-result';

            const commonName = target.common ? target.common.split(',')[0].trim() : '';
            const constellation = target.constellation ? (CONSTELLATIONS[target.constellation] || target.constellation) : '';
            const typeDisplay = target.type ? (OBJECT_TYPES[target.type] || target.type) : 'Unknown type';
            const badgesHtml = this.buildBadgesHtml(target);
            // A search for a name held only in other fields heads the row
            // with that name (Issue #490)
            const heading = this._searchQuery ? DataManager.otherOnlyName(target, this._searchQuery) : undefined;

            resultDiv.innerHTML = `
            <div class="target-result-row">
                <div class="target-result-left">
                    <span class="target-name">${HtmlUtils.escapeHtml(heading ?? target.object)}</span>${TargetNotesView.markerHtml(target)}
                    <span class="target-result-badges">${badgesHtml}</span>
                </div>
                <div class="target-result-secondary">${HtmlUtils.escapeHtml(typeDisplay)}</div>
            </div>
            <div class="target-result-row">
                <div class="target-result-secondary target-result-names">${this.resultNamesHtml(target, commonName, heading)}</div>
                <div class="target-result-secondary target-result-constellation">${HtmlUtils.escapeHtml(constellation)}</div>
            </div>
           `;

            resultDiv.addEventListener('click', () => {
                VisibilityTargets.select(target);
            });

            resultsDiv.appendChild(resultDiv);
        });

        this.displayedCount = end;

        // Update count
        if (countDiv) {
            countDiv.textContent = `Showing ${this.displayedCount} of ${this.allResults.length} unique results`;
        }

        this.isLoading = false;

        // If the panel isn't scrollable yet (batch fit without overflow) but
        // more results remain, scroll-based lazy load can never fire — load
        // the next batch immediately instead of waiting for a scroll event
        if (this.displayedCount < this.allResults.length &&
            resultsDiv.scrollHeight <= resultsDiv.clientHeight) {
            this.loadMoreResults();
        }
    },

    /**
     * Attach scroll listener for lazy loading
     */
    attachScrollListener() {
        const resultsDiv = document.getElementById('target-filter-results');
        if (!resultsDiv) return;

        // Remove old listener if exists
        if (this.scrollHandler) {
            resultsDiv.removeEventListener('scroll', this.scrollHandler);
        }

        // Create new handler
        this.scrollHandler = () => {
            const scrollThreshold = 100; // Load more when within 100px of bottom
            const scrollPosition = resultsDiv.scrollTop + resultsDiv.clientHeight;
            const scrollHeight = resultsDiv.scrollHeight;

            if (scrollPosition >= scrollHeight - scrollThreshold) {
                this.loadMoreResults();
            }
        };

        resultsDiv.addEventListener('scroll', this.scrollHandler);
    },

    /**
     * Update the Create Imaging Program button visibility and state, and
     * show Send to Optimizer only when there are results to send (Issue #328)
     */
    updateImagingProgramButton() {
        const resultCount = this.allResults.length;
        const sendButton = document.getElementById('send-to-optimizer-btn');
        if (sendButton) sendButton.hidden = resultCount === 0;

        const button = document.getElementById('create-imaging-program-btn');
        if (!button) return;

        if (resultCount === 0) {
            // No results - hide button
            button.style.display = 'none';
        } else if (resultCount > APP_CONFIG.FILTER_MAX_IMAGING_PROGRAM_TARGETS) {
            // Too many results - show enabled but with warning tooltip
            button.style.display = 'block';
            button.disabled = false;
            button.title = `Too many results (${resultCount}). Click to see details.`;
        } else {
            // Valid range - show enabled
            button.style.display = 'block';
            button.disabled = false;
            button.title = `Create imaging program with ${resultCount} target(s)`;
        }
    },

    /**
     * Open modal to create imaging program from filtered results
     */
    openCreateProgramModal() {
        const targetCount = this.allResults.length;

        // Check if results exceed maximum
        if (targetCount > APP_CONFIG.FILTER_MAX_IMAGING_PROGRAM_TARGETS) {
            UIManager.openModal('filter-results-too-many-template', 'Too Many Results', (action) => {
                if (action === 'ok') {
                    UIManager.closeModal();
                }
            });

            // Update count in warning modal
            const tooManyCount = document.getElementById('too-many-count');
            if (tooManyCount) {
                tooManyCount.textContent = targetCount;
            }

            return;
        }

        UIManager.openModal('create-program-from-filter-template', 'Create Imaging Program', async (action, modalBody) => {
            if (action === 'create') {
                await this.createImagingProgram(modalBody);
            } else if (action === 'cancel') {
                UIManager.closeModal();
            }
        });

        // Update target count in modal
        const countSpan = document.getElementById('filter-target-count');
        if (countSpan) {
            countSpan.textContent = targetCount;
        }
    },

    /**
     * Create imaging program from filtered results
     */
    async createImagingProgram(modalBody) {
        const programNameInput = document.getElementById('program-name-input');
        const programName = programNameInput?.value.trim();

        if (!programName) {
            UIManager.showToast('Please enter a program name', 'error');
            return;
        }

        // Create program with target designations (names only), one per object (Issue #394)
        const targetDesignations = ImagingLogManager.onePerObject(this.allResults);

        const programData = {
            name: programName,
            targetDesignations: targetDesignations
        };

        try {
            await ImagingLogManager.createProgram(programData);
            UIManager.markDataChanged();
            UIManager.closeModal();
            UIManager.showToast(`Program "${programName}" created with ${targetDesignations.length} targets`, 'success');

            // Switch to Imaging Log view
            window.location.hash = '#imaging-log';

            // Switch to Programs tab after view loads
            setTimeout(() => {
                if (typeof ImagingLogView !== 'undefined' && ImagingLogView.switchTab) {
                    ImagingLogView.switchTab('programs');
                }
            }, APP_CONFIG.PROGRAMS_TAB_SWITCH_DELAY_MS);
        } catch (error) {
            console.error('Error creating program:', error);
            UIManager.showToast('Error creating program: ' + error.message, 'error');
        }
    },

    /**
     * Reset all filters and UI (the Reset button). A search in the search
     * box stays and runs again within the defaults (Issue #478)
     */
    resetFiltersUI() {
        this.resetFilters();

        // Clear checkboxes
        document.querySelectorAll('.astryx-dropdown-menu input[type="checkbox"]').forEach(cb => {
            cb.checked = false;
        });

        // Reset labels
        this.updateDropdownLabel('catalog');
        this.updateDropdownLabel('type');

        // Reset month dropdown
        const monthLabel = document.getElementById('target-filter-month-label');
        if (monthLabel) monthLabel.textContent = 'Any month';
        this.filters.month.value = null;

        const sizeInput = document.getElementById('target-filter-size');
        if (sizeInput) {
            sizeInput.value = SettingsManager.getFilterMinSize();
            this.filters.size.value = SettingsManager.getFilterMinSize();
        }

        const magInput = document.getElementById('target-filter-magnitude');
        if (magInput) {
            magInput.value = SettingsManager.getFilterMaxMag();
            this.filters.magnitude.value = SettingsManager.getFilterMaxMag();
        }

        // Clear results display
        const resultsDiv = document.getElementById('target-filter-results');
        const countDiv = document.getElementById('target-filter-results-count');
        if (resultsDiv) resultsDiv.innerHTML = '';
        if (countDiv) countDiv.textContent = 'No filters applied';

        // Default to all catalogs and types selected
        this.selectAllCatalogs();
        this.selectAllTypes();
        UIManager.showToast('Filters reset', 'success');
    }
};
