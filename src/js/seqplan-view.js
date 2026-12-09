/**
 * seqplan-view.js
 * Main view controller and UI for Sequence Planner
 */

const SeqPlanView = {
    currentSession: null,
    currentTargets: [],
    calculatedResults: [],
    skippedTargets: [],
    debounceTimer: null,
    recalculateTimer: null,     // its own timer, so it can't cancel a pending regenerate (Issue #330)
    _exposureTimers: {},        // one per target row (Issue #330)
    isInitializing: false,
    _planPinnedKey: null,       // the pinned targets calculatedResults was planned for
    _resizeObserver: null,

    /**
     * Initialize Sequence Planner view
     */
    async init() {
        Log.debug('Initializing Sequence Planner view');
        // Load pinned targets
        await this.loadPinnedTargets();
        // Populate dropdowns
        this.populateLocationDropdown();
        DateInput.set(document.getElementById('seq-plan-date'), TimeUtils.getTonightString());

        this.loadSettings();
        this.attachEventHandlers();
        this.setupCollapsibleSections();
        SeqPlanTimeline.init();

        // One debounced redraw of the timeline, guarded against accumulation:
        // on a theme or font size change (Issue #443) and when the canvas's
        // container resizes (Issue #129), which a window resize also does,
        // so there is no window resize listener as well (Issue #430)
        if (!this._redrawTimeline) {
            let resizeTimer;
            this._redrawTimeline = () => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    if (this.calculatedResults && this.calculatedResults.length > 0 && this.currentSession) {
                        const events = SeqPlanCalculations.generateTimelineEvents(
                            this.calculatedResults,
                            this.currentSession
                        );
                        SeqPlanTimeline.render(events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);
                    }
                }, APP_CONFIG.RESIZE_REDRAW_DELAY_MS);
            };
            document.addEventListener('appearance-changed', this._redrawTimeline);
        }

        const canvasParent = document.getElementById('seq-plan-timeline')?.parentElement;
        if (canvasParent && typeof ResizeObserver !== 'undefined') {
            if (this._resizeObserver) {
                this._resizeObserver.disconnect();
                this._resizeObserver = null;
            }
            this._resizeObserver = new ResizeObserver(this._redrawTimeline);
            this._resizeObserver.observe(canvasParent);
        }

        // A plan made earlier this session comes back as it was left;
        // otherwise a plan is made from the inputs
        if (!this._restorePlan()) this.debouncedGenerate();
        Log.debug('Sequence Planner initialized');
    },

    /**
     * The pinned targets as they were planned: names and positions
     */
    _pinnedKey() {
        return DataManager.getPinnedTargets().map(t => `${t.name}|${t.ra}|${t.dec}`).sort().join(';');
    },

    /**
     * Whether the plan kept from the last visit still fits: the same pinned
     * targets, and its location still there, unchanged
     */
    _planIsCurrent() {
        const session = this.currentSession;
        if (!session || this.calculatedResults.length === 0) return false;
        const location = DataManager.getLocations()[session.locationName];
        return this._planPinnedKey === this._pinnedKey()
            && JSON.stringify(location) === JSON.stringify(session.location);
    },

    /**
     * Show the plan kept from the last visit, with its inputs, order and
     * shares, instead of making one. Reset & Optimize makes it afresh.
     * Not done when the pinned targets or its location have changed since:
     * the plan is then made again from the inputs.
     * @returns {boolean} true if the plan was restored
     */
    _restorePlan() {
        if (!this._planIsCurrent()) return false;
        const session = this.currentSession;

        DateInput.set(document.getElementById('seq-plan-date'), session.date);
        this._setDropdownValue('seq-plan-location-menu', 'seq-plan-location-label', session.locationName);
        this._setDropdownValue('seq-plan-start-time-menu', 'seq-plan-start-time-label', session.startTimeMode);
        const customTime = document.getElementById('seq-plan-custom-time');
        customTime.value = session.customStartTime;
        customTime.classList.toggle('concealed', session.startTimeMode !== 'custom');
        this._setDropdownValue('seq-plan-min-altitude-menu', 'seq-plan-min-altitude-label', session.minAltitude);
        this._markAltitudeOverride(session.minAltitude);

        this.isInitializing = true;
        this.displayResults();
        this.renderTargetAllocation();
        requestAnimationFrame(() => {
            const current = this.currentSession;   // replaced if the overheads changed
            const events = SeqPlanCalculations.generateTimelineEvents(this.calculatedResults, current);
            SeqPlanTimeline.render(events, current.sessionStartJD, current.sessionEndJD, current);
            this.isInitializing = false;
        });

        // Overheads that changed since, the learned sub gap and dither for one
        // (a log analysis), are applied to the plan as it is
        const now = this.buildSessionConfig();
        const fields = ['autofocusEnabled', 'interExposureTime', ...this._overheadDropdowns().map(d => d.field)];
        if (fields.some(field => now[field] !== session[field])) this.recalculateWithoutOptimization();
        return true;
    },

    /**
     * Load pinned targets from DataManager
     */
    async loadPinnedTargets() {
        const pinned = DataManager.getPinnedTargets();
        if (pinned.length === 0) {
            UIManager.showToast('No pinned targets. Please pin targets first.', 'warning');
            // Nothing left to plan; the unpinned targets' plan goes too (Issue #330)
            this.currentTargets = [];
            this.clearPlan();
            return;
        }

        // Convert pinned targets to planning format; each starts with the
        // exposure last typed for it (issue #264)
        // A planet or minor planet keeps its catalogue record, to be placed
        // for the plan's location and night (Issue #462 step 2)
        this.currentTargets = pinned.map(target => {
            const record = DataManager.getTarget(target.name) ?? target;
            return {
                targetId: target.name,
                name: target.name,
                ra: target.ra,
                dec: target.dec,
                body: hasFixedPosition(record) ? null : record,
                common: target.common ?? '',
                exposureTime: SettingsManager.getSeqPlanExposure(target.name),
                allocatedPercent: 0 // Will be set to equal division
            };
        });

        // Set equal allocation
        const equalPercent = 100 / this.currentTargets.length;
        this.currentTargets.forEach(target => {
            target.allocatedPercent = equalPercent;
        });
    },

    /**
     * The targets to plan, a planet or minor planet where it is at each time
     * from the plan's location (getTargetPosition). A minor planet whose
     * orbit isn't saved is left out, saying why, while it's fetched; the
     * plan is made again when the fetch is done (Issue #462 step 2)
     * @returns {Object[]} copies of currentTargets
     */
    _placeTargets(session) {
        const bodies = this.currentTargets.filter(t => t.body).map(t => t.body);
        MinorPlanetOrbits.refresh(bodies).then(fetched => {
            if (fetched && App.currentView === this) this.debouncedGenerate();
        });
        const placed = [];
        const leftOut = [];
        for (const target of this.currentTargets) {
            const position = target.body ? MinorPlanetOrbits.positionOf(target.body, session.location) : target;
            if (position) placed.push({ ...target, ra: position.ra, dec: position.dec });
            else leftOut.push(`${target.name} (${MinorPlanetOrbits.noPositionText(target.body)})`);
        }
        if (leftOut.length > 0) {
            UIManager.showToast(`Left out of the plan, no position: ${leftOut.join(', ')}`, 'info');
        }
        return placed;
    },

    /**
     * A plan time as HH:MM in the plan location's time zone (issue #263)
     */
    _localTime(jd) {
        return TimeUtils.formatLocalTime(jdToDate(jd), this.currentSession.location);
    },

    /**
     * Helper: get selected value from a custom dropdown menu
     */
    _getDropdownValue(menuId, fallback = '') {
        return document.getElementById(menuId)
            ?.querySelector('.astryx-dropdown-item.selected')
            ?.dataset.value ?? fallback;
    },

    /**
     * Helper: set selected item in a custom dropdown by value, update label
     */
    _setDropdownValue(menuId, labelId, value) {
        const menu = document.getElementById(menuId);
        if (!menu) return;
        menu.querySelectorAll('.astryx-dropdown-item').forEach(item => {
            item.classList.toggle('selected', item.dataset.value === String(value));
        });
        const selected = menu.querySelector('.astryx-dropdown-item.selected');
        const label = document.getElementById(labelId);
        if (label && selected) label.textContent = selected.textContent;
    },

    /**
     * Helper: wire the dropdown `${id}-dropdown` with its `${id}-label`;
     * onSelect(value) is called when an item is picked.
     */
    _wireDropdown(id, onSelect) {
        const dropdown = document.getElementById(`${id}-dropdown`);
        if (!dropdown) return;
        Dropdown.wire(dropdown, {
            label: document.getElementById(`${id}-label`),
            markSelected: true,
            onSelect: item => onSelect(item.dataset.value)
        });
    },

    /**
     * Populate location dropdown
     */
    populateLocationDropdown() {
        const menu = document.getElementById('seq-plan-location-menu');
        const label = document.getElementById('seq-plan-location-label');
        const dropdown = document.getElementById('seq-plan-location-dropdown');
        if (!menu) return;

        const locations = DataManager.getLocations();
        const globalLocation = SettingsManager.getSelectedLocation();

        menu.innerHTML = '';

        const placeholder = document.createElement('div');
        placeholder.className = 'astryx-dropdown-item';
        placeholder.dataset.value = '';
        placeholder.textContent = 'Select location...';
        menu.appendChild(placeholder);

        Object.keys(locations).forEach(name => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = name;
            item.textContent = name;
            if (name === globalLocation) {
                item.classList.add('selected');
            }
            menu.appendChild(item);
        });

        // Set label to global location if available
        if (globalLocation && locations[globalLocation]) {
            if (label) label.textContent = globalLocation;
        } else {
            if (label) label.textContent = 'Select location...';
        }

        // Wire once
        if (dropdown && !dropdown._listenerAttached) {
            dropdown._listenerAttached = true;
            Dropdown.wire(dropdown, { label, markSelected: true, onSelect: () => this.debouncedGenerate() });
        }

        if (!this._pinnedTargetsHandler) {
            this._pinnedTargetsHandler = async () => {
                await this.loadPinnedTargets();
                this.debouncedGenerate();
            };
            this._locationsHandler = () => this.populateLocationDropdown();
            document.addEventListener('pinned-targets-updated', this._pinnedTargetsHandler);
            document.addEventListener('locations-updated', this._locationsHandler);
        }
        if (!this._globalLocationChangedHandler) {
            this._globalLocationChangedHandler = () => {
                this.populateLocationDropdown();
                this.debouncedGenerate();
            };
            document.addEventListener('selected-location-changed', this._globalLocationChangedHandler);
        }
    },

    /**
     * Each overhead dropdown, the setting it is saved as, and its default,
     * so loading, saving and planning read them the same way (Issue #430)
     */
    _overheadDropdowns() {
        return [
            { field: 'autofocusInterval',    id: 'seq-plan-af-interval',   setting: 'seqPlanAutofocusInterval',    fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_AF_INTERVAL_MINUTES },
            { field: 'autofocusDuration',    id: 'seq-plan-af-duration',   setting: 'seqPlanAutofocusDuration',    fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_AF_DURATION_MINUTES },
            { field: 'calibrationDuration',  id: 'seq-plan-cal-duration',  setting: 'seqPlanCalibrationDuration',  fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_CALIBRATION_MINUTES },
            { field: 'meridianFlipPause',    id: 'seq-plan-flip-pause',    setting: 'seqPlanMeridianFlipPause',    fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_PAUSE_MINUTES },
            { field: 'meridianFlipDuration', id: 'seq-plan-flip-duration', setting: 'seqPlanMeridianFlipDuration', fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_DURATION_MINUTES },
            { field: 'meridianFlipOffset',   id: 'seq-plan-flip-offset',   setting: 'seqPlanMeridianFlipOffset',   fallback: APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_OFFSET_MINUTES },
        ];
    },

    /** An overhead dropdown's minutes, or its default if none is selected (Issue #430) */
    _overheadValue({ id, fallback }) {
        return parseInt(this._getDropdownValue(`${id}-menu`, String(fallback)));
    },

    /**
     * Load saved settings from SettingsManager
     */
    loadSettings() {
        const globalMinAlt = SettingsManager.getGlobalMinAltitude();
        this._setDropdownValue('seq-plan-min-altitude-menu', 'seq-plan-min-altitude-label', globalMinAlt);

        for (const dropdown of this._overheadDropdowns()) {
            this._setDropdownValue(`${dropdown.id}-menu`, `${dropdown.id}-label`,
                SettingsManager.getSetting(dropdown.setting, dropdown.fallback));
        }

        const framesPerDither = SettingsManager.getFramesPerDither();
        this._setDropdownValue(
            'seq-plan-frames-per-dither-menu', 'seq-plan-frames-per-dither-label',
            framesPerDither
        );
        const ditherUnit = document.getElementById('seq-plan-dither-unit');
        if (ditherUnit) ditherUnit.textContent = framesPerDither === 0 ? 'no dither' : 'frames';

        document.getElementById('seq-plan-af-enabled').checked =
            SettingsManager.getSetting('seqPlanAutofocusEnabled', true);
    },

    /**
     * Save settings to SettingsManager, in one write (Issue #430)
     */
    async saveSettings() {
        const values = {
            seqPlanAutofocusEnabled: document.getElementById('seq-plan-af-enabled').checked,
            framesPerDither: parseInt(this._getDropdownValue('seq-plan-frames-per-dither-menu',
                String(APP_CONFIG.DEFAULT_FRAMES_PER_DITHER))),
        };
        for (const dropdown of this._overheadDropdowns()) values[dropdown.setting] = this._overheadValue(dropdown);
        await SettingsManager.saveSettingValues(values);
    },

    /**
     * Attach event handlers
     */
    attachEventHandlers() {
        // Date input triggers full regeneration
        const dateEl = document.getElementById('seq-plan-date');
        if (dateEl) {
            DateInput.attach(dateEl, () => this.debouncedGenerate());
        }

        // Start time dropdown
        const customTimeInput = document.getElementById('seq-plan-custom-time');

        this._wireDropdown('seq-plan-start-time', (value) => {
            if (value === 'custom') {
                customTimeInput.classList.remove('concealed');
                const date = DateInput.value(document.getElementById('seq-plan-date'));
                const location = DataManager.getLocations()[this._getDropdownValue('seq-plan-location-menu')];
                TimeInput.prefillDusk(customTimeInput, date, location);
            } else {
                customTimeInput.classList.add('concealed');
            }
            this.debouncedGenerate();
        });

        if (customTimeInput) {
            TimeInput.attach(customTimeInput, () => this.debouncedGenerate());
        }

        // Min altitude dropdown — triggers full regeneration + override styling
        this._wireDropdown('seq-plan-min-altitude', (value) => {
            this._markAltitudeOverride(value);
            this.debouncedGenerate();
        });


        // Overhead dropdowns — trigger recalculation only
        this._wireDropdown('seq-plan-af-interval', () => this.debouncedRecalculate());
        this._wireDropdown('seq-plan-af-duration', () => this.debouncedRecalculate());
        this._wireDropdown('seq-plan-flip-pause', () => this.debouncedRecalculate());
        this._wireDropdown('seq-plan-flip-duration', () => this.debouncedRecalculate());
        this._wireDropdown('seq-plan-flip-offset', () => this.debouncedRecalculate());
        this._wireDropdown('seq-plan-cal-duration', () => this.debouncedRecalculate());

        // Frames per dither — updates dither unit span + recalculates
        this._wireDropdown('seq-plan-frames-per-dither', (value) => {
            const ditherUnit = document.getElementById('seq-plan-dither-unit');
            if (ditherUnit) ditherUnit.textContent = value === '0' ? 'no dither' : 'frames';
            this.debouncedRecalculate();
        });

        const afCheckbox = document.getElementById('seq-plan-af-enabled');
        if (afCheckbox) {
            afCheckbox.addEventListener('change', () => this.debouncedRecalculate());
        }

        // Reset & Optimize button
        const resetBtn = document.getElementById('seq-plan-reset-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => this.resetAndOptimize());
        }
    },

    /**
     * Style the minimum altitude as an override when it isn't the global one
     */
    _markAltitudeOverride(value) {
        const globalMinAlt = SettingsManager.getGlobalMinAltitude();
        const trigger = document.getElementById('seq-plan-min-altitude-trigger');
        const isOverride = parseInt(value) !== globalMinAlt;
        if (trigger) {
            trigger.classList.toggle('altitude-override-active', isOverride);
            trigger.title = isOverride ? `Override active (global default: ${globalMinAlt}°)` : '';
        }
    },

    /*
     * Trigger plan generation with debouncing
     */
    debouncedGenerate() {
        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
        }
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = null;
            this.generatePlan();
        }, APP_CONFIG.SEQ_PLAN_REGENERATE_DELAY_MS);
    },

    /**
     * Remove the plan from the screen: results, timeline and target rows.
     * Used when there's nothing to plan, or no plan could be made, so the
     * screen never keeps a plan its controls no longer act on (Issue #330)
     */
    clearPlan() {
        this.calculatedResults = [];
        this.skippedTargets = [];
        const resultsDiv = document.getElementById('seq-plan-results');
        if (resultsDiv) resultsDiv.innerHTML = '';
        const targetList = document.getElementById('seq-plan-target-list');
        if (targetList) {
            targetList.classList.remove('seq-plan-target-grid');
            targetList.innerHTML = '<p class="seq-plan-no-plan">No plan</p>';
        }
        const totalImages = document.getElementById('seq-plan-total-images');
        if (totalImages) totalImages.textContent = '';
        if (SeqPlanTimeline.ctx) SeqPlanTimeline.clear();
    },

    /**
     * Generate imaging plan
     */
    async generatePlan() {
        // Every return before the render below resets it, or the sliders
        // and exposure boxes stop responding (Issue #330)
        this.isInitializing = true;

        // Validate inputs
        if (!this.validateInputs()) {
            this.isInitializing = false;
            this.clearPlan();
            return;
        }

        // Save settings
        await this.saveSettings();

        // Build session configuration and plan the night
        this.currentSession = this.buildSessionConfig();
        const placed = this._placeTargets(this.currentSession);
        if (placed.length === 0) {
            this.isInitializing = false;
            this.clearPlan();
            return;
        }
        const plan = SeqPlanCalculations.buildPlan(placed, this.currentSession);
        if (!plan) {
            UIManager.showToast(this._noNightMessage(), 'error');
            this.isInitializing = false;
            this.clearPlan();
            return;
        }
        if (plan.results.length === 0) {
            UIManager.showToast('None of the pinned targets is above the minimum altitude long enough tonight', 'error');
            this.isInitializing = false;
            this.clearPlan();
            return;
        }
        this.calculatedResults = plan.results;
        this.skippedTargets = plan.skipped;
        this._planPinnedKey = this._pinnedKey();
        const events = plan.events;

        const session = this.currentSession;
        if (session.startTimeMode === 'custom' && session.customStartTime) {
            const customStartJD = SeqPlanCalculations.customStartJD(session);
            if (customStartJD === null) {
                UIManager.showToast(`Start time ${session.customStartTime} isn't on the clock between ${APP_CONFIG.SEQ_PLAN_MAX_EARLY_START_MINUTES} min before dusk and dawn; the plan starts at dusk`, 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
            } else {
                // Whole minutes, so typing dusk's own minute doesn't warn
                const minutes = Math.floor((session.duskJD - customStartJD) * 1440);
                if (minutes >= 1) {
                    UIManager.showToast(`Start time ${session.customStartTime} is ${minutes} min before ${DARK_WINDOWS[session.darkness].dusk.toLowerCase()}`, 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
                }
            }
        }

        // Display results
        this.displayResults();
        this.renderTargetAllocation();

        // Render timeline AFTER UI layout settles
        requestAnimationFrame(() => {
            SeqPlanTimeline.render(events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);
            this.isInitializing = false;
        });
    },

    /**
     * Validate user inputs
     * @returns {boolean} True if valid
     */
    validateInputs() {
        const location = this._getDropdownValue('seq-plan-location-menu');
        if (!location) {
            UIManager.showToast('Please select a location', 'error');
            return false;
        }

        if (this.currentTargets.length === 0) {
            UIManager.showToast('No pinned targets available', 'error');
            return false;
        }

        return true;
    },

    /**
     * Build session configuration from form inputs
     * @returns {Object} Session configuration
     */
    buildSessionConfig() {
        const date = DateInput.value(document.getElementById('seq-plan-date'));
        const locationName = this._getDropdownValue('seq-plan-location-menu');
        const location = DataManager.getLocations()[locationName];

        const overheads = Object.fromEntries(this._overheadDropdowns().map(d => [d.field, this._overheadValue(d)]));
        return {
            date: date,
            location: location,
            // Location records don't hold their own name (Issue #330)
            locationName,
            minAltitude: parseInt(this._getDropdownValue('seq-plan-min-altitude-menu', String(APP_CONFIG.DEFAULT_MIN_ALTITUDE_DEG))),
            startTimeMode: this._getDropdownValue('seq-plan-start-time-menu', 'dusk'),
            customStartTime: TimeInput.value(document.getElementById('seq-plan-custom-time')),
            autofocusEnabled: document.getElementById('seq-plan-af-enabled').checked,
            ...overheads,
            // Not rounded: the learned values are in tenths (issue #295)
            interExposureTime: SettingsManager.getFramesPerDither() === 0
                ? SettingsManager.getLearnedSubGapS()
                : SettingsManager.getLearnedSubGapS() + SettingsManager.getLearnedDitherDurationS() / SettingsManager.getFramesPerDither()
        };
    },

    showTargetDetailModal(targetId) {
        const target = this.calculatedResults.find(t => t.targetId === targetId);
        if (!target || !this.currentSession) return;

        const events = SeqPlanCalculations.targetEvents(this.calculatedResults, this.currentSession, targetId);

        // Build table rows
        let rows = '';
        events.forEach(event => {
            const startTime = this._localTime(event.startJD);
            const endTime = this._localTime(event.endJD);
            const durationMin = ((event.endJD - event.startJD) * 24 * 60).toFixed(1);

            const typeLabel = {
                'autofocus':  'Autofocus',
                'calibration': 'Calibration',
                'imaging':    'Imaging',
                'flip':       'Meridian Flip'
            }[event.type] ?? event.type;

            rows += `
                <tr>
                    <td>${HtmlUtils.escapeHtml(target.name)}</td>
                    <td>${typeLabel}</td>
                    <td>${startTime}</td>
                    <td>${endTime}</td>
                    <td class="seq-plan-duration">${durationMin}m</td>
                </tr>`;
        });

        const html = `
            <table class="session-table">
                <thead>
                    <tr>
                        <th>Target</th>
                        <th>Event</th>
                        <th>Start</th>
                        <th>End</th>
                        <th class="seq-plan-duration">Duration</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                </tbody>
            </table>`;

        // Store events for PDF generation
        this._modalEvents = events;
        this._modalTargetId = target.targetId;

        // Open modal and inject content directly
        UIManager.openModal(null, `${target.name} — Session Detail`, null);
        const modalBody = document.getElementById('modal-body');
        if (modalBody) {
            modalBody.innerHTML = html + `
                <div class="seq-plan-modal-actions">
                    <button class="btn btn-secondary btn-sm" data-action="download-pdf">Download PDF</button>
                </div>`;
            const pdfBtn = modalBody.querySelector('[data-action="download-pdf"]');
            if (pdfBtn) {
                pdfBtn.addEventListener('click', () => {
                    this.downloadPDF(this._modalTargetId, this._modalEvents, this.currentSession);
                });
            }
        }
    },

    /**
     * Why there's no plan: the sun doesn't set (Issue #384)
     */
    _noNightMessage() {
        return `The sun doesn't set at ${this.currentSession.locationName} on ${TimeUtils.formatDisplayDate(this.currentSession.date)}, so there's no night to plan`;
    },

    /**
     * Display calculation results
     */
    displayResults() {
        const resultsDiv = document.getElementById('seq-plan-results');
        if (!resultsDiv) return;

        // Format session times
        const startTime = this.currentSession.sessionStartJD;
        const endTime = this.currentSession.sessionEndJD;
        const duration = (this.currentSession.sessionEndJD - this.currentSession.sessionStartJD) * 24;

        let html = `
    <div class="card">
        <div class="card-header">
            <h3>Imaging Plan</h3>
        </div>
        <div class="card-body">
            <p class="seq-plan-summary">
                <span><strong>Date:</strong> ${TimeUtils.formatDisplayDate(this.currentSession.date)}</span>
                <span><strong>Location:</strong> ${HtmlUtils.escapeHtml(this._getDropdownValue('seq-plan-location-menu'))}</span>
                <span><strong>Session:</strong> ${this._localTime(startTime)} - ${this._localTime(endTime)} (${duration.toFixed(1)}h)</span>
                ${DARK_WINDOWS[this.currentSession.darkness].note ? `<span class="seq-plan-window-note">${HtmlUtils.escapeHtml(DARK_WINDOWS[this.currentSession.darkness].note)}</span>` : ''}
            </p>
            <h4 class="seq-plan-sequence-heading">Target Sequence:</h4>
    `;

        this.calculatedResults.forEach((target, index) => {
            const targetStartTime = target.imagingStartJD;
            const targetEndTime = target.imagingEndJD;
            const flipWarning = target.meridianFlipJD ? ' • ⚠ Includes meridian flip'
                : target.stopsForFlip ? ' • Stops at the meridian flip pause, no time for a sub after the flip' : '';
            // A turn a slider made too short for a sub (Issue #386)
            const subs = target.exposureCount > 0
                ? `${target.exposureCount} × ${target.exposureTime}s${flipWarning}`
                : 'Not planned: no time for a sub in this turn';

            // Main imaging entry (full window)
            html += `
            <p class="seq-plan-sequence-entry">
                <strong>${index + 1}. <a href="#" class="block-link" data-action="show-target-detail" data-target-id="${HtmlUtils.escapeHtml(target.targetId)}">${HtmlUtils.escapeHtml(target.name)}</a></strong> •
                Start: ${this._localTime(targetStartTime)} •
                End: ${this._localTime(targetEndTime)} (${target.imagingMinutes.toFixed(0)}m) •
                ${subs}
            </p>
            `;

            // Add altitude constraint violation warnings as indented sub-items (if any)
            if (target.altitudeConstraint && !target.altitudeConstraint.isValid) {
                const constraint = target.altitudeConstraint;

                // Check if we have horizon violations to avoid duplicates
                const horizonViolations = target.horizonViolations ?? [];

                // Helper function to check if a time period overlaps with any horizon violation
                const overlapsHorizonViolation = (startJD, endJD) => {
                    return horizonViolations.some(hv => {
                        return (startJD < hv.endJD && endJD > hv.startJD);
                    });
                };

                if (constraint.violationType === 'starts_early' || constraint.violationType === 'both') {
                    const violationMinutes = (constraint.validStartJD - target.imagingStartJD) * 1440;
                    if (violationMinutes >= 1 && !overlapsHorizonViolation(target.imagingStartJD, constraint.validStartJD)) {
                        const violationStart = target.imagingStartJD;
                        const violationEnd = constraint.validStartJD;

                        html += `
            <p class="seq-plan-sequence-entry">
                <span class="seq-plan-constraint-warning">⚠ ${HtmlUtils.escapeHtml(target.name)} • Altitude constraint</span> •
                Start: ${this._localTime(violationStart)} •
                End: ${this._localTime(violationEnd)} (${violationMinutes.toFixed(0)}m)
            </p>
                        `;
                    }
                }

                if (constraint.violationType === 'ends_late' || constraint.violationType === 'both') {
                    const violationMinutes = (target.imagingEndJD - constraint.validEndJD) * 1440;
                    if (violationMinutes >= 1 && !overlapsHorizonViolation(constraint.validEndJD, target.imagingEndJD)) {
                        const violationStart = constraint.validEndJD;
                        const violationEnd = target.imagingEndJD;

                        html += `
            <p class="seq-plan-sequence-entry">
                <span class="seq-plan-constraint-warning">⚠ ${HtmlUtils.escapeHtml(target.name)} • Altitude constraint</span> •
                Start: ${this._localTime(violationStart)} •
                End: ${this._localTime(violationEnd)} (${violationMinutes.toFixed(0)}m)
            </p>
                        `;
                    }
                }
            }

            // Add horizon violation warnings as indented sub-items (if any)
            if (target.horizonViolations && target.horizonViolations.length > 0) {
                target.horizonViolations.forEach(violation => {
                    const violationMinutes = (violation.endJD - violation.startJD) * 1440;
                    if (violationMinutes < 1) return;

                    const violationStart = violation.startJD;
                    const violationEnd = violation.endJD;

                    html += `
            <p class="seq-plan-sequence-entry">
                <span class="seq-plan-constraint-warning">⚠ ${HtmlUtils.escapeHtml(target.name)} • Horizon constraint</span> •
                Start: ${this._localTime(violationStart)} •
                End: ${this._localTime(violationEnd)} (${violationMinutes.toFixed(0)}m)
            </p>
                    `;
                });
            }
        });

        if (this.skippedTargets.length > 0) {
            const names = this.skippedTargets.map(target => HtmlUtils.escapeHtml(target.name)).join(', ');
            html += `
            <p class="seq-plan-skipped">Not planned, not above the minimum altitude long enough tonight for a sub: ${names}</p>
            `;
        }

        html += `
        </div>
    </div>
    `;

        resultsDiv.innerHTML = html;

        if (!resultsDiv._listenerAttached) {
            resultsDiv._listenerAttached = true;
            resultsDiv.addEventListener('click', (e) => {
                const link = e.target.closest('[data-action="show-target-detail"]');
                if (!link) return;
                e.preventDefault();
                this.showTargetDetailModal(link.dataset.targetId);
            });
        }
    },

    /**
     * Render target allocation UI with per-target controls
     */
    renderTargetAllocation() {
        const container = document.getElementById('seq-plan-target-list');
        if (!container || this.calculatedResults.length === 0) return;
        container.innerHTML = '';
        container.classList.add('seq-plan-target-grid');

        this.calculatedResults.forEach((target, index) => {
            const row = document.createElement('div');
            row.className = 'seq-plan-target-row';
            row.dataset.targetId = target.targetId;

            row.innerHTML = `
                <div class="seq-plan-move-buttons">
                    <button class="seq-plan-move-up" title="Move up">&#8963;</button>
                    <button class="seq-plan-move-down" title="Move down">&#8964;</button>
                </div>
                <div class="seq-plan-target-name">${HtmlUtils.escapeHtml(target.name)}</div>
                <div class="seq-plan-exposure-cell">
                    <input type="number"
                        class="seq-plan-exposure-input"
                        id="exposure-${HtmlUtils.escapeHtml(target.targetId)}"
                        value="${target.exposureTime}"
                        min="1">
                    <span class="seq-plan-exposure-unit">sec</span>
                </div>
                <div>
                    <input type="range"
                           class="seq-plan-slider"
                           id="slider-${HtmlUtils.escapeHtml(target.targetId)}"
                           min="0"
                           max="100"
                           step="1"
                           value="${target.allocatedPercent.toFixed(0)}">
                </div>
                <div class="seq-plan-allocation-value" id="value-${HtmlUtils.escapeHtml(target.targetId)}">
                    ${target.allocatedPercent.toFixed(0)}% • ${target.exposureCount} × ${target.exposureTime}s
                </div>
            `;

            container.appendChild(row);
        });

        // Attach event listeners
        this.attachTargetAllocationListeners();

        // Update footer with total image count
        const totalImages = document.getElementById('seq-plan-total-images');
        if (totalImages) {
            const total = this.calculatedResults.reduce((sum, t) => sum + t.exposureCount, 0);
            totalImages.textContent = `Total images: ${total}`;
        }
    },

    /**
     * Attach event listeners for target allocation controls
     */
    attachTargetAllocationListeners() {
        // Slider change listeners with auto-balancing
        this.calculatedResults.forEach(target => {
            const slider = document.getElementById(`slider-${target.targetId}`);
            if (slider) {
                // Initial background
                this.updateSliderBackground(slider);

                // Setting slider.value in code fires no input event, so every
                // input is the user's, mouse, touch or keyboard (Issue #387)
                slider.addEventListener('input', (e) => {
                    this.handleSliderChange(target.targetId, parseFloat(e.target.value));
                    this.updateSliderBackground(slider);
                });
            }

            // Exposure time: recalculate once typing pauses. Each row has its
            // own timer, so typing in the next row doesn't drop this one (Issue #330)
            const exposureInput = document.getElementById(`exposure-${target.targetId}`);
            if (exposureInput) {
                exposureInput.addEventListener('input', (e) => {
                    clearTimeout(this._exposureTimers[target.targetId]);
                    this._exposureTimers[target.targetId] = setTimeout(() => {
                        delete this._exposureTimers[target.targetId];
                        this.handleExposureChange(target.targetId, parseFloat(e.target.value));
                    }, APP_CONFIG.SEQ_PLAN_EXPOSURE_INPUT_DELAY_MS);
                });
            }
        });

        // Up/down move buttons
        document.querySelectorAll('.seq-plan-move-up').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const row = btn.closest('.seq-plan-target-row');
                const targetId = row.dataset.targetId;
                const index = this.calculatedResults.findIndex(t => t.targetId === targetId);
                if (index <= 0) return;
                [this.calculatedResults[index - 1], this.calculatedResults[index]] =
                    [this.calculatedResults[index], this.calculatedResults[index - 1]];
                this._afterReorder();
            });
        });

        document.querySelectorAll('.seq-plan-move-down').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const row = btn.closest('.seq-plan-target-row');
                const targetId = row.dataset.targetId;
                const index = this.calculatedResults.findIndex(t => t.targetId === targetId);
                if (index >= this.calculatedResults.length - 1) return;
                [this.calculatedResults[index], this.calculatedResults[index + 1]] =
                    [this.calculatedResults[index + 1], this.calculatedResults[index]];
                this._afterReorder();
            });
        });
    },

    /**
     * Handle slider change with left-to-right priority: the targets before
     * the moved one keep their share, it gets at most what they leave, and
     * the targets after it give or take the difference evenly, none below
     * 0, so the shares never add up to more than 100% (Issue #387)
     */
    handleSliderChange(targetId, newPercent) {
        const targetIndex = this.calculatedResults.findIndex(t => t.targetId === targetId);
        if (targetIndex === -1) return;

        const sum = targets => targets.reduce((total, t) => total + t.allocatedPercent, 0);
        const moved = this.calculatedResults[targetIndex];
        const before = sum(this.calculatedResults.slice(0, targetIndex));
        const after = this.calculatedResults.slice(targetIndex + 1);
        newPercent = Math.min(Math.max(newPercent, 0), 100 - before);

        if (newPercent < moved.allocatedPercent) {
            const share = (moved.allocatedPercent - newPercent) / after.length;
            after.forEach(t => { t.allocatedPercent += share; });
        } else {
            // Free time first, then evenly from the targets after it; one
            // that runs out leaves the rest to the others (smallest first)
            let need = Math.max(0, before + newPercent + sum(after) - 100);
            const giving = [...after].sort((a, b) => a.allocatedPercent - b.allocatedPercent);
            giving.forEach((t, i) => {
                const taken = Math.min(t.allocatedPercent, need / (giving.length - i));
                t.allocatedPercent -= taken;
                need -= taken;
            });
        }
        moved.allocatedPercent = newPercent;

        this.calculatedResults.forEach(target => {
            const slider = document.getElementById(`slider-${target.targetId}`);
            if (slider) {
                slider.value = target.allocatedPercent.toFixed(0);
                this.updateSliderBackground(slider);
            }
        });

        this.recalculateAndUpdate();
    },

    /**
     * Handle exposure time change
     */
    async handleExposureChange(targetId, newExposure) {
        const target = this.calculatedResults.find(t => t.targetId === targetId);
        if (target && newExposure > 0) {
            target.exposureTime = newExposure;
            // Plans are rebuilt from currentTargets; keep the typed time there too
            const source = this.currentTargets.find(t => t.targetId === targetId);
            if (source) source.exposureTime = newExposure;
            this.recalculateAndUpdate();
            // Remembered across restarts, and counts as a data change (issue #264)
            if (newExposure !== SettingsManager.getSeqPlanExposure(targetId)) {
                await SettingsManager.setSeqPlanExposure(targetId, newExposure);
                await UIManager.markDataChanged();
            }
        }
    },

    /**
     * Recalculate exposure counts and update UI
     */
    recalculateAndUpdate() {
        if (this.isInitializing) return;

        this.calculatedResults = SeqPlanCalculations.planResults(this.calculatedResults, this.currentSession);

        this.calculatedResults.forEach(target => {
            const slider = document.getElementById(`slider-${target.targetId}`);
            const valueDisplay = document.getElementById(`value-${target.targetId}`);
            if (slider) {
                slider.value = target.allocatedPercent.toFixed(0);
            }
            if (valueDisplay) {
                valueDisplay.textContent = `${target.allocatedPercent.toFixed(0)}% • ${target.exposureCount} × ${target.exposureTime}s`;
            }
        });

        const events = SeqPlanCalculations.generateTimelineEvents(
            this.calculatedResults,
            this.currentSession
        );
        SeqPlanTimeline.render(events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);

        this.displayResults();

        const totalImages = document.getElementById('seq-plan-total-images');
        if (totalImages) {
            const total = this.calculatedResults.reduce((sum, t) => sum + t.exposureCount, 0);
            totalImages.textContent = `Total images: ${total}`;
        }
    },



    _afterReorder() {
        SeqPlanCalculations.applySessionWindow(this.calculatedResults, this.currentSession);
        this.recalculateAndUpdate();
        this.renderTargetAllocation();
    },

    /**
     * Reset allocations and re-optimize target order
     */
    async resetAndOptimize() {
        if (!this.currentSession || this.calculatedResults.length === 0) return;

        this.currentSession = this.buildSessionConfig();
        const placed = this._placeTargets(this.currentSession);
        if (placed.length === 0) return;
        const plan = SeqPlanCalculations.buildPlan(placed, this.currentSession);
        if (!plan) {
            UIManager.showToast(this._noNightMessage(), 'error');
            return;
        }
        if (plan.results.length === 0) {
            UIManager.showToast('None of the pinned targets is above the minimum altitude long enough tonight', 'error');
            return;
        }
        this.calculatedResults = plan.results;
        this.skippedTargets = plan.skipped;
        this.currentTargets = [...this.calculatedResults, ...this.skippedTargets];

        SeqPlanTimeline.render(plan.events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);

        this.displayResults();
        this.renderTargetAllocation();

        UIManager.showToast('Plan reset and optimized', 'success');
    },

    /**
     * Recalculate plan without re-optimizing (for overhead setting changes)
     */
    debouncedRecalculate() {
        clearTimeout(this.recalculateTimer);
        this.recalculateTimer = setTimeout(() => {
            this.recalculateTimer = null;
            // A pending regenerate reads these settings too, and replaces the plan (Issue #330)
            if (this.debounceTimer) return;
            this.recalculateWithoutOptimization();
        }, APP_CONFIG.SEQ_PLAN_RECALCULATE_DELAY_MS);
    },

    /**
     * Recalculate plan keeping current target order
     */
    async recalculateWithoutOptimization() {
        if (!this.currentSession || this.calculatedResults.length === 0) return;

        await this.saveSettings();

        this.currentSession = this.buildSessionConfig();
        const plan = SeqPlanCalculations.replan(this.calculatedResults, this.currentSession);
        if (!plan) {
            UIManager.showToast(this._noNightMessage(), 'error');
            return;
        }
        this.calculatedResults = plan.results;

        SeqPlanTimeline.render(plan.events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);

        this.displayResults();
        this.renderTargetAllocation();
    },

    /**
     * Update slider background with two-tone gradient
     */
    updateSliderBackground(slider) {
        if (!slider) return;
        const value = slider.value;
        const min = Number(slider.min);
        const max = Number(slider.max);
        const percentage = ((value - min) / (max - min)) * 100;

        slider.style.background = `linear-gradient(to right, var(--primary-color) 0%, var(--primary-color) ${percentage}%, var(--border-color) ${percentage}%, var(--border-color) 100%)`;
    },

    /**
     * Setup collapsible section handlers
     */
    setupCollapsibleSections() {
        document.querySelectorAll('.seqplan-ss-header').forEach(header => {
            header.addEventListener('click', () => {
                const targetId = header.dataset.collapseTarget;
                const targetBody = document.getElementById(targetId);

                if (targetBody) {
                    header.classList.toggle('collapsed');

                    if (targetBody.classList.contains('collapsed')) {
                        targetBody.classList.remove('collapsed');
                    } else {
                        setTimeout(() => {
                            targetBody.classList.add('collapsed');
                        }, APP_CONFIG.SEQ_PLAN_COLLAPSE_DELAY_MS);
                    }
                }
            });
        });
    },

    /**
     * Generate and download a PDF of the sequence plan for a single target.
     */
    downloadPDF(targetId, events, session) {
        const target = this.calculatedResults.find(t => t.targetId === targetId);
        if (!target) return;

        const colors = {
            headerBg: '#2c3e50',
            headerText: '#ffffff',
            rowAlt: '#f2f4f6',
            rowWhite: '#ffffff',
        };

        const typeLabel = {
            'autofocus':   'Autofocus',
            'calibration': 'Guide Calibration',
            'imaging':     'Imaging',
            'flip':        'Meridian Flip'
        };

        const detailRows = events.map((e, idx) => {
            const startTime = TimeUtils.formatLocalTime(jdToDate(e.startJD), session.location);
            const endTime = TimeUtils.formatLocalTime(jdToDate(e.endJD), session.location);
            const durationMin = ((e.endJD - e.startJD) * 24 * 60).toFixed(1);
            const bg = idx % 2 === 0 ? colors.rowWhite : colors.rowAlt;

            return [
                { text: target.name, fontSize: 9, fillColor: bg },
                { text: typeLabel[e.type] ?? e.type, fontSize: 9, fillColor: bg },
                { text: startTime, fontSize: 9, fillColor: bg },
                { text: endTime, fontSize: 9, fillColor: bg },
                { text: durationMin + 'm', fontSize: 9, fillColor: bg, alignment: 'right' },
            ];
        });

        const docDefinition = {
            pageSize: 'LETTER',
            pageMargins: [54, 54, 54, 54],
            defaultStyle: { font: 'Roboto', fontSize: 9 },
            styles: {
                title: { fontSize: 14, bold: true, color: '#2c3e50', margin: [0, 0, 0, 2] },
                subtitle: { fontSize: 8, color: '#555555', margin: [0, 0, 0, 8] },
                tableHeader: { fontSize: 9, bold: true, color: colors.headerText, fillColor: colors.headerBg },
            },
            content: [
                { text: `${target.name} — Sequence Plan`, style: 'title' },
                { text: `${TimeUtils.formatDisplayDate(session.date)}  •  ${session.locationName ?? ''}`, style: 'subtitle' },
                {
                    table: {
                        headerRows: 1,
                        widths: [80, 130, 40, 40, 50],
                        body: [
                            [
                                { text: 'Target', style: 'tableHeader' },
                                { text: 'Event', style: 'tableHeader' },
                                { text: 'Start', style: 'tableHeader' },
                                { text: 'End', style: 'tableHeader' },
                                { text: 'Duration', style: 'tableHeader', alignment: 'right' },
                            ],
                            ...detailRows,
                        ]
                    },
                    layout: {
                        hLineWidth: () => 0.5,
                        vLineWidth: () => 0,
                        hLineColor: () => '#cccccc',
                        paddingLeft: () => 5,
                        paddingRight: () => 5,
                        paddingTop: () => 3,
                        paddingBottom: () => 3,
                    }
                },
            ]
        };

        const filename = `${target.name.replace(/\s+/g, '_')}_${session.date.replace(/-/g, '')}_sequence-plan.pdf`;
        pdfMake.createPdf(docDefinition).download(filename);
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        if (this._redrawTimeline) {
            document.removeEventListener('appearance-changed', this._redrawTimeline);
            this._redrawTimeline = null;
        }
        if (this._pinnedTargetsHandler) {
            document.removeEventListener('pinned-targets-updated', this._pinnedTargetsHandler);
            this._pinnedTargetsHandler = null;
        }
        if (this._locationsHandler) {
            document.removeEventListener('locations-updated', this._locationsHandler);
            this._locationsHandler = null;
        }
        if (this._globalLocationChangedHandler) {
            document.removeEventListener('selected-location-changed', this._globalLocationChangedHandler);
            this._globalLocationChangedHandler = null;
        }
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        Object.values(this._exposureTimers).forEach(clearTimeout);
        this._exposureTimers = {};
        // A plan made after leaving would replace the one kept for the next visit
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        clearTimeout(this.recalculateTimer);
        this.recalculateTimer = null;
    }
};
