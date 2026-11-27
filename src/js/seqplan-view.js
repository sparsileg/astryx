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
    resizeListenerAdded: false,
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
        // Set default date to today (using local date, not UTC)
        DateInput.set(document.getElementById('seq-plan-date'), TimeUtils.getTodayString());

        this.loadSettings();
        this.attachEventHandlers();
        this.setupCollapsibleSections();
        SeqPlanTimeline.init();

        // Add window resize listener to redraw timeline   guard against accumulation
        if (!this.resizeListenerAdded) {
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
                }, 250);
            };
            window.addEventListener('resize', this._redrawTimeline);
            this.resizeListenerAdded = true;
        }

        // Re-render timeline on resize   Issue #129
        const canvasParent = document.getElementById('seq-plan-timeline')?.parentElement;
        if (canvasParent && typeof ResizeObserver !== 'undefined') {
            if (this._resizeObserver) {
                this._resizeObserver.disconnect();
                this._resizeObserver = null;
            }
            let resizeTimer = null;
            this._resizeObserver = new ResizeObserver(() => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    if (this.calculatedResults && this.calculatedResults.length > 0 && this.currentSession) {
                        const events = SeqPlanCalculations.generateTimelineEvents(
                            this.calculatedResults,
                            this.currentSession
                        );
                        SeqPlanTimeline.render(events, this.currentSession.sessionStartJD, this.currentSession.sessionEndJD, this.currentSession);
                    }
                }, 200);
            });
            this._resizeObserver.observe(canvasParent);
        }

        // Auto-generate plan
        this.debouncedGenerate();
        Log.debug('Sequence Planner initialized');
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
        this.currentTargets = pinned.map(target => ({
            targetId: target.name,
            name: target.name,
            ra: target.ra,
            dec: target.dec,
            common: target.common || '',
            exposureTime: SettingsManager.getSeqPlanExposure(target.name),
            allocatedPercent: 0, // Will be set to equal division
            userOrder: 0,
            suggestedOrder: 0,
            orderOverridden: false
        }));

        // Set equal allocation
        const equalPercent = 100 / this.currentTargets.length;
        this.currentTargets.forEach(target => {
            target.allocatedPercent = equalPercent;
        });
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
     * Helper: wire a simple custom dropdown (trigger toggle + item selection)
     * onSelect(value) is called when an item is picked.
     */
    _wireDropdown(triggerId, dropdownId, menuId, labelId, onSelect) {
        const trigger = document.getElementById(triggerId);
        const dropdown = document.getElementById(dropdownId);
        const menu = document.getElementById(menuId);
        if (!trigger || !dropdown || !menu) return;

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            dropdown.classList.toggle('open');
        });

        menu.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = e.target.closest('.astryx-dropdown-item');
            if (!item) return;
            menu.querySelectorAll('.astryx-dropdown-item').forEach(i => i.classList.remove('selected'));
            item.classList.add('selected');
            const label = document.getElementById(labelId);
            if (label) label.textContent = item.textContent;
            dropdown.classList.remove('open');
            if (onSelect) onSelect(item.dataset.value);
        });
    },

    /**
     * Populate location dropdown
     */
    populateLocationDropdown() {
        const menu = document.getElementById('seq-plan-location-menu');
        const label = document.getElementById('seq-plan-location-label');
        const trigger = document.getElementById('seq-plan-location-trigger');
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

        // Wire trigger once
        if (trigger && !trigger._listenerAttached) {
            trigger._listenerAttached = true;
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                dropdown.classList.toggle('open');
            });

            menu.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = e.target.closest('.astryx-dropdown-item');
                if (!item) return;
                menu.querySelectorAll('.astryx-dropdown-item').forEach(i => i.classList.remove('selected'));
                item.classList.add('selected');
                if (label) label.textContent = item.textContent;
                dropdown.classList.remove('open');
                this.debouncedGenerate();
            });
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
     * Load saved settings from SettingsManager
     */
    loadSettings() {
        const globalMinAlt = SettingsManager.getGlobalMinAltitude();
        this._setDropdownValue('seq-plan-min-altitude-menu', 'seq-plan-min-altitude-label', globalMinAlt);


        this._setDropdownValue(
            'seq-plan-af-interval-menu', 'seq-plan-af-interval-label',
            SettingsManager.getSetting('seqPlanAutofocusInterval', 60)
        );
        this._setDropdownValue(
            'seq-plan-af-duration-menu', 'seq-plan-af-duration-label',
            SettingsManager.getSetting('seqPlanAutofocusDuration', 2)
        );
        this._setDropdownValue(
            'seq-plan-flip-pause-menu', 'seq-plan-flip-pause-label',
            SettingsManager.getSetting('seqPlanMeridianFlipPause', APP_CONFIG.SEQ_PLAN_DEFAULT_FLIP_PAUSE_MINUTES)
        );
        this._setDropdownValue(
            'seq-plan-flip-duration-menu', 'seq-plan-flip-duration-label',
            SettingsManager.getSetting('seqPlanMeridianFlipDuration', 2)
        );
        this._setDropdownValue(
            'seq-plan-flip-offset-menu', 'seq-plan-flip-offset-label',
            SettingsManager.getSetting('seqPlanMeridianFlipOffset', 0)
        );
        this._setDropdownValue(
            'seq-plan-cal-duration-menu', 'seq-plan-cal-duration-label',
            SettingsManager.getSetting('seqPlanCalibrationDuration', 5)
        );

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
     * Save settings to SettingsManager
     */
    async saveSettings() {
        await SettingsManager.saveSetting('seqPlanAutofocusEnabled',
            document.getElementById('seq-plan-af-enabled').checked);
        await SettingsManager.saveSetting('seqPlanAutofocusInterval',
            parseFloat(this._getDropdownValue('seq-plan-af-interval-menu', '60')));
        await SettingsManager.saveSetting('seqPlanAutofocusDuration',
            parseFloat(this._getDropdownValue('seq-plan-af-duration-menu', '2')));

        await SettingsManager.saveSetting('seqPlanMeridianFlipPause',
            parseFloat(this._getDropdownValue('seq-plan-flip-pause-menu', '4')));
        await SettingsManager.saveSetting('seqPlanMeridianFlipDuration',
            parseFloat(this._getDropdownValue('seq-plan-flip-duration-menu', '2')));
        await SettingsManager.saveSetting('seqPlanMeridianFlipOffset',
            parseFloat(this._getDropdownValue('seq-plan-flip-offset-menu', '0')));

        await SettingsManager.saveSetting('seqPlanCalibrationDuration',
            parseFloat(this._getDropdownValue('seq-plan-cal-duration-menu', '5')));
        await SettingsManager.setFramesPerDither(
            parseInt(this._getDropdownValue('seq-plan-frames-per-dither-menu', '3')));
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
        const startTimeMenu = document.getElementById('seq-plan-start-time-menu');
        const startTimeDropdown = document.getElementById('seq-plan-start-time-dropdown');
        const customTimeInput = document.getElementById('seq-plan-custom-time');

        this._wireDropdown(
            'seq-plan-start-time-trigger',
            'seq-plan-start-time-dropdown',
            'seq-plan-start-time-menu',
            'seq-plan-start-time-label',
            (value) => {
                if (value === 'custom') {
                    customTimeInput.style.opacity = '1';
                    customTimeInput.style.pointerEvents = 'auto';
                    const date = DateInput.value(document.getElementById('seq-plan-date'));
                    const location = DataManager.getLocations()[this._getDropdownValue('seq-plan-location-menu')];
                    TimeInput.prefillDusk(customTimeInput, date, location);
                } else {
                    customTimeInput.style.opacity = '0';
                    customTimeInput.style.pointerEvents = 'none';
                }
                this.debouncedGenerate();
            }
        );

        if (customTimeInput) {
            TimeInput.attach(customTimeInput, () => this.debouncedGenerate());
        }

        // Min altitude dropdown — triggers full regeneration + override styling
        const globalMinAlt = SettingsManager.getGlobalMinAltitude();
        this._wireDropdown(
            'seq-plan-min-altitude-trigger',
            'seq-plan-min-altitude-dropdown',
            'seq-plan-min-altitude-menu',
            'seq-plan-min-altitude-label',
            (value) => {
                const trigger = document.getElementById('seq-plan-min-altitude-trigger');
                const isOverride = parseInt(value) !== globalMinAlt;
                if (trigger) {
                    trigger.classList.toggle('altitude-override-active', isOverride);
                    trigger.title = isOverride ? `Override active (global default: ${globalMinAlt}°)` : '';
                }
                this.debouncedGenerate();
            }
        );


        // Overhead dropdowns — trigger recalculation only
        this._wireDropdown(
            'seq-plan-af-interval-trigger',
            'seq-plan-af-interval-dropdown',
            'seq-plan-af-interval-menu',
            'seq-plan-af-interval-label',
            () => this.debouncedRecalculate()
        );
        this._wireDropdown(
            'seq-plan-af-duration-trigger',
            'seq-plan-af-duration-dropdown',
            'seq-plan-af-duration-menu',
            'seq-plan-af-duration-label',
            () => this.debouncedRecalculate()
        );
        this._wireDropdown(
            'seq-plan-flip-pause-trigger',
            'seq-plan-flip-pause-dropdown',
            'seq-plan-flip-pause-menu',
            'seq-plan-flip-pause-label',
            () => this.debouncedRecalculate()
        );
        this._wireDropdown(
            'seq-plan-flip-duration-trigger',
            'seq-plan-flip-duration-dropdown',
            'seq-plan-flip-duration-menu',
            'seq-plan-flip-duration-label',
            () => this.debouncedRecalculate()
        );
        this._wireDropdown(
            'seq-plan-flip-offset-trigger',
            'seq-plan-flip-offset-dropdown',
            'seq-plan-flip-offset-menu',
            'seq-plan-flip-offset-label',
            () => this.debouncedRecalculate()
        );
        this._wireDropdown(
            'seq-plan-cal-duration-trigger',
            'seq-plan-cal-duration-dropdown',
            'seq-plan-cal-duration-menu',
            'seq-plan-cal-duration-label',
            () => this.debouncedRecalculate()
        );

        // Frames per dither — updates dither unit span + recalculates
        this._wireDropdown(
            'seq-plan-frames-per-dither-trigger',
            'seq-plan-frames-per-dither-dropdown',
            'seq-plan-frames-per-dither-menu',
            'seq-plan-frames-per-dither-label',
            (value) => {
                const ditherUnit = document.getElementById('seq-plan-dither-unit');
                if (ditherUnit) ditherUnit.textContent = value === '0' ? 'no dither' : 'frames';
                this.debouncedRecalculate();
            }
        );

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
        const plan = SeqPlanCalculations.buildPlan(this.currentTargets, this.currentSession);
        if (!plan) {
            UIManager.showToast('No astronomical night at this location/date', 'error');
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
                    UIManager.showToast(`Start time ${session.customStartTime} is ${minutes} min before astronomical dusk`, 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
                }
            }
        }

        // Store last target's max allocation   set once per plan generation, never during slider interaction
        if (this.calculatedResults.length > 0) {
            const precedingPercent = this.calculatedResults
                .slice(0, this.calculatedResults.length - 1)
                .reduce((sum, t) => sum + t.allocatedPercent, 0);
            this._lastTargetMaxPercent = Math.ceil(100 - precedingPercent);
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

        return {
            date: date,
            location: location,
            // Location records don't hold their own name (Issue #330)
            locationName,
            minAltitude: parseInt(this._getDropdownValue('seq-plan-min-altitude-menu', '35')),
            startTimeMode: this._getDropdownValue('seq-plan-start-time-menu', 'dusk'),
            customStartTime: TimeInput.value(document.getElementById('seq-plan-custom-time')),
            autofocusEnabled: document.getElementById('seq-plan-af-enabled').checked,
            autofocusInterval: parseInt(this._getDropdownValue('seq-plan-af-interval-menu', '60')),
            autofocusDuration: parseInt(this._getDropdownValue('seq-plan-af-duration-menu', '2')),
            calibrationDuration: parseInt(this._getDropdownValue('seq-plan-cal-duration-menu', '5')),
            meridianFlipPause: parseInt(this._getDropdownValue('seq-plan-flip-pause-menu', '4')),
            meridianFlipDuration: parseInt(this._getDropdownValue('seq-plan-flip-duration-menu', '2')),
            meridianFlipOffset: parseInt(this._getDropdownValue('seq-plan-flip-offset-menu', '0')),
            // Not rounded: the learned values are in tenths (issue #295)
            interExposureTime: SettingsManager.getFramesPerDither() === 0
                ? SettingsManager.getLearnedSubGapS()
                : SettingsManager.getLearnedSubGapS() + SettingsManager.getLearnedDitherDurationS() / SettingsManager.getFramesPerDither()
        };
    },

    showTargetDetailModal(targetId) {
        const target = this.calculatedResults.find(t => t.targetId === targetId);
        if (!target || !this.currentSession) return;

        // Generate timeline events for this target only
        const events = SeqPlanCalculations.generateTimelineEvents([target], this.currentSession);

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
            }[event.type] || event.type;

            rows += `
                <tr>
                    <td>${HtmlUtils.escapeHtml(target.name)}</td>
                    <td>${typeLabel}</td>
                    <td>${startTime}</td>
                    <td>${endTime}</td>
                    <td style="text-align: right;">${durationMin}m</td>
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
                        <th style="text-align: right;">Duration</th>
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
                <div style="margin-top: 1rem;">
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
            <p style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <span><strong>Date:</strong> ${TimeUtils.formatDisplayDate(this.currentSession.date)}</span>
                <span><strong>Location:</strong> ${HtmlUtils.escapeHtml(this._getDropdownValue('seq-plan-location-menu'))}</span>
                <span><strong>Session:</strong> ${this._localTime(startTime)} - ${this._localTime(endTime)} (${duration.toFixed(1)}h)</span>
            </p>
            <h4 style="margin-top: 1.5rem;">Target Sequence:</h4>
    `;

        this.calculatedResults.forEach((target, index) => {
            const targetStartTime = target.imagingStartJD;
            const targetEndTime = target.imagingEndJD;
            const flipWarning = target.meridianFlipJD ? ' • ⚠ Includes meridian flip' : '';

            // Main imaging entry (full window)
            html += `
            <p style="margin-bottom: 0.5rem;">
                <strong>${index + 1}. <a href="#" class="block-link" data-action="show-target-detail" data-target-id="${HtmlUtils.escapeHtml(target.targetId)}">${HtmlUtils.escapeHtml(target.name)}</a></strong> •
                Start: ${this._localTime(targetStartTime)} •
                End: ${this._localTime(targetEndTime)} (${target.imagingMinutes.toFixed(0)}m) •
                ${target.exposureCount} × ${target.exposureTime}s${flipWarning}
            </p>
            `;

            // Add altitude constraint violation warnings as indented sub-items (if any)
            if (target.altitudeConstraint && !target.altitudeConstraint.isValid) {
                const constraint = target.altitudeConstraint;

                // Check if we have horizon violations to avoid duplicates
                const horizonViolations = target.horizonViolations || [];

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
            <p style="margin-bottom: 0.5rem; margin-left: 0rem;">
                <span style="color: var(--error-color);">⚠ ${HtmlUtils.escapeHtml(target.name)} • Altitude constraint</span> •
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
            <p style="margin-bottom: 0.5rem; margin-left: 0rem;">
                <span style="color: var(--error-color);">⚠ ${HtmlUtils.escapeHtml(target.name)} • Altitude constraint</span> •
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
            <p style="margin-bottom: 0.5rem; margin-left: 0rem;">
                <span style="color: var(--error-color);">⚠ ${HtmlUtils.escapeHtml(target.name)} • Horizon constraint</span> •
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
            <p class="seq-plan-skipped">Not planned, not above the minimum altitude long enough tonight: ${names}</p>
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

    // ============================================================================
    // PHASE 2 ADDITIONS TO SEQPLAN-VIEW.JS
    // ============================================================================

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
                <div style="display: flex; align-items: center; gap: 0.3rem;">
                    <input type="number"
                        class="seq-plan-exposure-input"
                        id="exposure-${HtmlUtils.escapeHtml(target.targetId)}"
                        value="${target.exposureTime}"
                        min="1">
                    <span style="font-size: 0.85rem; color: var(--text-secondary);">sec</span>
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
        const footer = document.getElementById('seq-plan-allocation-footer');
        const totalImages = document.getElementById('seq-plan-total-images');
        if (footer && totalImages) {
            const total = this.calculatedResults.reduce((sum, t) => sum + t.exposureCount, 0);
            totalImages.textContent = `Total images: ${total}`;
            footer.style.display = 'flex';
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

                // Only trigger on actual user input, not programmatic changes
                let isUserInput = false;

                slider.addEventListener('mousedown', () => {
                    isUserInput = true;
                });

                slider.addEventListener('touchstart', () => {
                    isUserInput = true;
                }, { passive: false });

                slider.addEventListener('input', (e) => {
                    if (isUserInput) {
                        this.handleSliderChange(target.targetId, parseFloat(e.target.value));
                        this.updateSliderBackground(slider);
                    }
                });

                slider.addEventListener('mouseup', () => {
                    isUserInput = false;
                });

                slider.addEventListener('touchend', () => {
                    isUserInput = false;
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
                this.calculatedResults[index].orderOverridden = true;
                this.calculatedResults[index - 1].orderOverridden = true;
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
                this.calculatedResults[index].orderOverridden = true;
                this.calculatedResults[index + 1].orderOverridden = true;
                this._afterReorder();
            });
        });
    },

    /**
     * Handle slider change with left-to-right priority
     */
    handleSliderChange(targetId, newPercent) {
        const targetIndex = this.calculatedResults.findIndex(t => t.targetId === targetId);
        if (targetIndex === -1) return;

        const oldPercent = this.calculatedResults[targetIndex].allocatedPercent;
        const diff = newPercent - oldPercent;

        const targetsToRight = this.calculatedResults.slice(targetIndex + 1);

        if (targetsToRight.length === 0) {
            const lastTarget = this.calculatedResults[targetIndex];
            const maxPercent = this._lastTargetMaxPercent ?? 100;
            if (newPercent > maxPercent) {
                newPercent = maxPercent;
                const slider = document.getElementById(`slider-${lastTarget.targetId}`);
                if (slider) {
                    slider.value = maxPercent.toFixed(0);
                    this.updateSliderBackground(slider);
                }
            }
            this.calculatedResults[targetIndex].allocatedPercent = newPercent;
        } else {
            const adjustment = -diff / targetsToRight.length;
            this.calculatedResults[targetIndex].allocatedPercent = newPercent;
            targetsToRight.forEach(target => {
                target.allocatedPercent = Math.max(0, target.allocatedPercent + adjustment);
            });
        }

        const total = this.calculatedResults.reduce((sum, t) => sum + t.allocatedPercent, 0);
        if (Math.abs(total - 100) > 0.01 && targetsToRight.length > 0) {
            const scale = 100 / total;
            this.calculatedResults.forEach(t => {
                t.allocatedPercent *= scale;
            });
        }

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
        const plan = SeqPlanCalculations.buildPlan(this.currentTargets, this.currentSession);
        if (!plan) {
            UIManager.showToast('No astronomical night at this location/date', 'error');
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
            UIManager.showToast('No astronomical night at this location/date', 'error');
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
        const min = slider.min || 0;
        const max = slider.max || 100;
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
                        }, 10);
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
                { text: typeLabel[e.type] || e.type, fontSize: 9, fillColor: bg },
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
            window.removeEventListener('resize', this._redrawTimeline);
            this._redrawTimeline = null;
            this.resizeListenerAdded = false;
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
        clearTimeout(this.recalculateTimer);
        this.recalculateTimer = null;
    }
};
