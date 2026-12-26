/**
 * target-search.js
 * Target search and selection functionality
 */

const VisibilityTargets = {
    searchTimeout: null,
    currentTarget: null, // Track the selected target
    LAST_TARGET_KEY: 'lastSelectedTargetRef',       // { name, ra, dec, common } (Issue #333)
    OLD_LAST_TARGET_KEY: 'lastSelectedTarget',      // the whole record, read once to migrate

    /**
     * Initialize target functionality
     */
    init() {
        this.attachEventHandlers();
        this.updatePinnedDisplay();
    },

    /**
     * Attach event handlers
     */
    attachEventHandlers() {
        const targetInput = document.getElementById('target-name');
        if (targetInput) {
            targetInput.addEventListener('input', (e) => this.handleSearch(e.target.value));
            HtmlUtils.selectOnEntry(targetInput);
        }
    },

    /**
     * Handle target search
     */
    handleSearch(query) {
        clearTimeout(this.searchTimeout);

        // A search keeps the filters and lists the matches within them (Issue #478)
        if (query.length < APP_CONFIG.TARGET_SEARCH_MIN_CHARS) {
            localStorage.setItem('lastSearchQuery', '');
            TargetFilter.runFilters();
            return;
        }

        localStorage.setItem('lastSearchQuery', query);

        this.searchTimeout = setTimeout(() => {
            this.search(query);
        }, APP_CONFIG.SEARCH_DEBOUNCE_MS);
    },

    /** Empty the search box and forget its search, with one still waiting to run */
    clearSearch() {
        clearTimeout(this.searchTimeout);
        localStorage.setItem('lastSearchQuery', '');
        const targetInput = document.getElementById('target-name');
        if (targetInput) targetInput.value = '';
    },

    /**
     * Search for targets
     */
    search(query) {
        // Check filter scope first
        const filterScope = document.querySelector('input[name="target-filter-scope"]:checked')?.value;

        let matches = DataManager.searchTargets(query);
        if (filterScope === 'todo') {
            // The catalogue search, kept to targets on the To Do List under
            // any of their names, as the To Do badge counts them: "m31"
            // finds "M 31", and "NGC 4038" finds it when C 60 is listed (Issue #424)
            matches = matches.filter(target => TargetFilter.toDoDesignator(target) !== undefined);
        }

        // Only the matches that pass the filters, one row per object: the
        // twin named exactly as typed, else one with the name in its other
        // field only (Issue #490), else the best-ranked catalog's. The
        // Results card counts the objects the limits leave out, which Show
        // all lists (Issue #478), and names the unticked catalogs and types
        // that leave others out (Issue #491)
        const { matchesWhole } = DataManager.queryMatcher(query);
        const rowName = target => DataManager.otherOnlyName(target, query) ?? target.object;
        const rank = target => {
            if (matchesWhole(target.object.toLowerCase())) return -Infinity;
            return rowName(target) !== target.object ? -Number.MAX_VALUE : DataManager.catalogueRank(target.catalogue);
        };
        const chosen = TargetFilter.matchChoices(matches);
        const results = TargetFilter.deduplicateTwins(TargetFilter.matchLimits(chosen), rank);
        const hidden = {
            outsideLimits: new Set(chosen.map(target => DataManager.twinKey(target))).size - results.length,
            unticked: TargetFilter.untickedMatchesText(matches, chosen, rank, rowName)
        };

        // Sort: exact matches first, then starts-with, then contains
        const lowerQuery = query.toLowerCase();
        results.sort((a, b) => {
            const aObj = a.object.toLowerCase();
            const bObj = b.object.toLowerCase();
            // Check exact matches
            if (aObj === lowerQuery && bObj !== lowerQuery) return -1;
            if (bObj === lowerQuery && aObj !== lowerQuery) return 1;
            // Check starts-with
            if (aObj.startsWith(lowerQuery) && !bObj.startsWith(lowerQuery)) return -1;
            if (bObj.startsWith(lowerQuery) && !aObj.startsWith(lowerQuery)) return 1;
            // Both match same way, maintain order
            return 0;
        });
        TargetFilter.displayFilterResults(results, true, hidden, query);
    },


    /**
     * Make a target the Current Target and open its detail modal
     */
    select(target) {
        this.changeCurrentTarget(target);
        UIManager.openObjectDetailModal(target);
    },

    /**
     * Make a target the Current Target and have the open view redraw for it
     */
    changeCurrentTarget(target) {
        this.setCurrentTarget(target);
        document.dispatchEvent(new CustomEvent('current-target-changed'));
    },

    /**
     * Make a target the Current Target for every view, without opening its details.
     * A planet or minor planet becomes it too: each view places it at the
     * times it samples (Issue #462 step 2)
     */
    setCurrentTarget(target) {
        this.currentTarget = target;

        // Only set if DailyVisibilityCalculations exists
        if (typeof DailyVisibilityCalculations !== 'undefined') {
            DailyVisibilityCalculations.currentTarget = target;
        }
        if (typeof YearlyObservabilityView !== 'undefined') {
            YearlyObservabilityView.currentTarget = target;
        }

        // Save its name and position only, never a copy of the record, so
        // a restart finds the catalogue's current values (Issue #333). An
        // asteroid from the check isn't there, so its orbit is saved (Issue #532)
        localStorage.setItem(this.LAST_TARGET_KEY, JSON.stringify(MinorPlanetOrbits.isFromCheck(target)
            ? { name: target.object, elements: target.elements }
            : { name: target.object, ra: target.ra, dec: target.dec, common: target.common ?? '' }));

        // Update sidebar current target display
        UIManager.updateSidebarCurrentTarget(target.object);
    },

    /**
     * The catalogue's current record for a saved { name, ra, dec, common },
     * or those saved fields when it's no longer in the catalogue; for a
     * saved asteroid from the check, { name, elements }, its record (Issue #532)
     * @returns {{ target: Object, limited: boolean }}
     */
    _resolveSaved(saved) {
        if (MinorPlanetOrbits.isFromCheck(saved)) {
            return { target: MinorPlanetOrbits.recordFromCheck(saved.name, saved.elements), limited: false };
        }
        const fullTarget = DataManager.getTarget(saved.name);
        if (fullTarget) return { target: fullTarget, limited: false };
        return {
            target: { object: saved.name, ra: saved.ra, dec: saved.dec, common: saved.common ?? '' },
            limited: true
        };
    },

    /**
     * Point the current target at the catalogue's newest record, after the
     * targets are reloaded (a Best Months run or an import) (Issue #333)
     */
    refreshCurrentTarget() {
        const current = this.currentTarget;
        if (!current) return;
        this.setCurrentTarget(this._resolveSaved({ ...current, name: current.object }).target);
    },

    /**
     * Load last selected target
     */
    loadLastTarget() {
        // Before Issue #333 the whole record was saved under the old key; keep its name and position
        const oldTarget = localStorage.getItem(this.OLD_LAST_TARGET_KEY);
        if (oldTarget) {
            try {
                const old = JSON.parse(oldTarget);
                localStorage.setItem(this.LAST_TARGET_KEY, JSON.stringify({
                    name: old.object, ra: old.ra, dec: old.dec, common: old.common ?? ''
                }));
            } catch (e) {
                console.error('Failed to read the old last target:', e);
            }
            localStorage.removeItem(this.OLD_LAST_TARGET_KEY);
        }

        const lastTarget = localStorage.getItem(this.LAST_TARGET_KEY);
        if (lastTarget) {
            try {
                this.setCurrentTarget(this._resolveSaved(JSON.parse(lastTarget)).target);

                // Restore search box and re-run the last search if there was one
                const targetNameInput = document.getElementById('target-name');
                const lastQuery = localStorage.getItem('lastSearchQuery');
                if (lastQuery && targetNameInput) {
                    targetNameInput.value = lastQuery;
                    this.search(lastQuery);
                } else if (targetNameInput) {
                    targetNameInput.value = '';
                }

            } catch (e) {
                console.error('Failed to load last target:', e);
            }
        }
    },

    /**
     * Unpin a target
     */
    async unpin(name) {
        const success = await DataManager.unpinTarget(name);
        if (success) {
            UIManager.showToast(`Target "${name}" unpinned`, 'success');
            UIManager.markDataChanged();
            this.updatePinnedDisplay();
        }
    },

    /**
     * Use a pinned target
     */
    usePinned(target) {
        const { target: targetToSelect, limited } = this._resolveSaved(target);

        // Views that show the current target switch to it at once, for
        // comparing pinned targets; elsewhere it opens in the detail modal
        // (Issues #374, #462)
        if (App.currentView?.followsCurrentTarget) {
            this.changeCurrentTarget(targetToSelect);
        } else {
            this.select(targetToSelect);
        }
        if (limited) {
            UIManager.showToast('Limited target data available', 'warning');
        }
    },

    /**
     * Update pinned targets display
     */
    updatePinnedDisplay() {
        const displayDiv = document.getElementById('sidebar-pinned-targets');
        if (!displayDiv) return;

        // Get fresh pinned targets data
        const pinned = DataManager.getPinnedTargets();

        if (pinned.length === 0) {
            displayDiv.innerHTML = '<p class="sidebar-pinned-empty">No pinned targets yet</p>';
            return;
        }

        displayDiv.innerHTML = '';
        pinned.forEach(target => {
            const chip = document.createElement('div');
            chip.className = 'sidebar-pinned-chip';

            // Build label with common name if available
            const label = target.common
                  ? `${target.name} (${target.common})`
                  : target.name;

            chip.innerHTML = `
                <span class="sidebar-pinned-chip-name">${HtmlUtils.escapeHtml(label)}</span>
                ${TargetNotesView.markerHtml(DataManager.getTarget(target.name) ?? { object: target.name })}
                <button class="sidebar-pinned-chip-remove">×</button>
            `;

            const nameSpan = chip.querySelector('.sidebar-pinned-chip-name');
            nameSpan.addEventListener('click', () => this.usePinned(target));

            const removeBtn = chip.querySelector('.sidebar-pinned-chip-remove');
            removeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.unpin(target.name);
            });

            displayDiv.appendChild(chip);
        });
    }
};
