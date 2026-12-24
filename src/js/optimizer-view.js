/**
 * optimizer-view.js
 * Target Optimizer view controller and UI
 */

const OptimizerView = {

    // In-memory pool from Filter Targets "Send to Optimizer"
    filterTargetsPool: null,

    // Current display mode: 'individual' or 'combinations'
    displayMode: 'individual',

    // Stored combinations
    currentCombos: null,

    // Session parameters for coverage calculation
    currentSession: null,

    // Stored results for persistence across navigation
    currentResults: null,
    // Counts execute() runs; one in progress stops when it changes (Issue #405)
    _runId: 0,
    // The last run's figures for the summary line, which outlast removing
    // cards and switching views (Issue #427)
    totalEvaluated: 0,
    scoredCount: 0,
    eliminationCounts: {},
    // Planets and minor planets the run left out (Issue #464)
    movingLeftOut: 0,

    // The Date, Start, and Source of the last run, restored on entry, and
    // the location and Min Altitude it ran for (Issue #332), with the
    // location's record and the candidates as they were (Issue #382)
    resultsInputs: null,

    // A target's Imaging Log projects, read once per run or render (Issue #456)
    _existingProjects: () => [],

    // Document listeners while the view is open (Issue #382)
    _rerunHandler: null,
    _todoUpdatedHandler: null,

    /**
     * Initialize Target Optimizer view
     */
    init() {
        Log.debug('Initializing Target Optimizer view');

        DateInput.set(document.getElementById('optimizer-date'), TimeUtils.getTonightString());

        this.updateFilterSourceOption();
        this.attachEventHandlers();
        this.attachDocumentListeners();

        // Show the results of the last run as they were left (cards removed
        // with ✕ stay removed), with the inputs that produced them; otherwise
        // run now (Issue #99). A run for another location or Min Altitude is
        // out of date, so it runs again with the same inputs (Issue #332).
        this.restoreResultsInputs();
        if (this.currentResults && this.currentResults.length > 0 && this.resultsCurrent()) {
            this._renderRestored();
        } else {
            this.execute();
        }

        Log.debug('Target Optimizer initialized');
    },

    /**
     * Show the last run's results, with the Imaging Log projects as they
     * are now (Issue #456)
     */
    async _renderRestored() {
        const runId = this._runId;
        await this._readExistingProjects();
        if (runId !== this._runId) return;
        if (this.displayMode === 'combinations' && this.currentCombos) {
            this.renderCombinations(this.currentCombos);
        } else {
            this.renderResults(this.currentResults);
        }
    },

    /**
     * Read the Imaging Log's projects and sessions for the cards, once per
     * run or render, not per card (Issue #456)
     */
    async _readExistingProjects() {
        try {
            const [projects, sessions] = await Promise.all([ImagingLogManager.getAllProjects(), ImagingLogManager.getAllSessions()]);
            this._existingProjects = ImagingLogManager.existingProjectsLookup(projects, sessions);
        } catch (error) {
            console.error('Error reading Imaging Log projects:', error);
            this._existingProjects = () => [];
        }
    },

    /**
     * A target's Imaging Log projects, one line each, for the right of its
     * card or combo line after a separator; empty when it has none
     * (Issue #456)
     */
    _existingProjectsHtml(designation) {
        const projects = this._existingProjects(designation);
        if (projects.length === 0) return '';
        const lines = projects.map(project => {
            const link = `<span class="optimizer-project-link" data-project-id="${HtmlUtils.escapeHtml(project.id)}" title="${HtmlUtils.escapeHtml(project.name)}">Existing Project</span>`
                + (project.completed ? ' (Completed)' : '');
            if (project.sessionCount === 0) {
                return `<div class="optimizer-project-line">${link}<span class="opt-sep">·</span><span>No imaging yet</span></div>`;
            }
            const first = TimeUtils.formatDisplayDate(project.firstDate);
            const dates = project.firstDate === project.lastDate ? first : `${first} – ${TimeUtils.formatDisplayDate(project.lastDate)}`;
            return `<div class="optimizer-project-line">${link}<span class="opt-sep">·</span><span>${dates}</span>`
                + `<span class="opt-sep">·</span><span>Imaging: ${ImagingLogView.formatIntegrationTime(project.seconds)}</span></div>`;
        });
        return `<div class="optimizer-projects">${lines.join('')}</div>`;
    },

    /** Existing Project opens that project in the Imaging Log (Issue #456) */
    _attachProjectLinks(container) {
        container.querySelectorAll('.optimizer-project-link').forEach(link => {
            link.addEventListener('click', (e) => {
                ImagingLogView.openProject(parseInt(e.currentTarget.dataset.projectId));
            });
        });
    },

    /**
     * Whether the last run was for the location, Min Altitude and Filter now
     * in use (Issues #332, #527), with the location's coordinates, time zone and horizon
     * and the candidates unchanged (Issue #382)
     */
    resultsCurrent() {
        const inputs = this.resultsInputs;
        const locationName = SettingsManager.getSelectedLocation();
        return inputs?.locationName === locationName
            && inputs.date === this._dateToShow(inputs)
            && inputs.minAltitude === SettingsManager.getGlobalMinAltitude()
            && inputs.moonFilter === SettingsManager.getMoonFilter()
            && inputs.locationKey === JSON.stringify(DataManager.getLocations()[locationName])
            && inputs.poolKey === JSON.stringify(OptimizerCalculations.assembleCandidatePool(this._source(inputs.sourceLabel)))
            && this.movingLeftOut === OptimizerCalculations.countNoFixedPosition(this._source(inputs.sourceLabel));
    },

    /**
     * The date to show for the last run: a run for the night that was
     * tonight then moves on to tonight now, at the selected location, so a
     * new location or a new day doesn't leave it on an old night; a date
     * the user picked stays (Issue #367)
     */
    _dateToShow(inputs) {
        return inputs.dateIsTonight ? TimeUtils.getTonightString() : inputs.date;
    },

    /** The candidate source a Source label names */
    _source(sourceLabel) {
        return sourceLabel?.startsWith('Filter Targets') ? 'filter' : 'todo';
    },

    /**
     * Rank again when the location, Min Altitude, a location's record or
     * the target database changes, or the To Do List when it's the source,
     * while the view is open (Issue #382)
     */
    attachDocumentListeners() {
        if (this._rerunHandler) return;
        this._rerunHandler = () => {
            // Issue #367: a run for tonight follows tonight to the new location
            const dateInput = document.getElementById('optimizer-date');
            if (this.resultsInputs && DateInput.value(dateInput) === this.resultsInputs.date) {
                DateInput.set(dateInput, this._dateToShow(this.resultsInputs));
            }
            this.execute();
        };
        this._todoUpdatedHandler = () => {
            if (this._source(document.getElementById('optimizer-source-label')?.textContent) === 'todo') this.execute();
        };
        for (const type of ['selected-location-changed', 'min-altitude-changed', 'locations-updated', 'targets-updated']) {
            document.addEventListener(type, this._rerunHandler);
        }
        document.addEventListener('todo-list-updated', this._todoUpdatedHandler);
    },

    /**
     * Cleanup when the view is left
     */
    destroy() {
        this._runId++;
        if (!this._rerunHandler) return;
        for (const type of ['selected-location-changed', 'min-altitude-changed', 'locations-updated', 'targets-updated']) {
            document.removeEventListener(type, this._rerunHandler);
        }
        document.removeEventListener('todo-list-updated', this._todoUpdatedHandler);
        this._rerunHandler = null;
        this._todoUpdatedHandler = null;
    },

    /**
     * Put the Date, Start, and Source that produced the current results back in the controls
     */
    restoreResultsInputs() {
        const inputs = this.resultsInputs;
        if (!inputs) return;
        DateInput.set(document.getElementById('optimizer-date'), this._dateToShow(inputs));
        document.getElementById('optimizer-start-label').textContent = inputs.startLabel;
        document.getElementById('optimizer-custom-time').value = inputs.customStartTime;
        this.showCustomTime(inputs.startLabel === 'Custom');
        // The Filter Targets count follows the pool now loaded
        document.getElementById('optimizer-source-label').textContent = inputs.sourceLabel.startsWith('Filter Targets')
            ? document.getElementById('optimizer-source-filter').textContent
            : inputs.sourceLabel;
    },

    showCustomTime(show) {
        const customTimeInput = document.getElementById('optimizer-custom-time');
        if (!customTimeInput) return;
        // Kept in its place in the row while hidden (Issue #428)
        customTimeInput.classList.toggle('concealed', !show);
    },

    /**
     * Update the Filter Targets source option based on whether a pool is loaded
     */
    updateFilterSourceOption() {
        const filterItem = document.getElementById('optimizer-source-filter');
        if (!filterItem) return;

        const loaded = this.filterTargetsPool?.length > 0;
        filterItem.classList.toggle('disabled', !loaded);
        if (loaded) {
            filterItem.textContent = `Filter Targets (${this.filterTargetsPool.length} targets)`;
        } else {
            filterItem.textContent = 'Filter Targets (none loaded)';
        }
    },

    /**
     * Attach event handlers
     */
    attachEventHandlers() {
        // Start time dropdown
        const startDropdown = document.getElementById('optimizer-start-dropdown');
        if (startDropdown) {
            Dropdown.wire(startDropdown, {
                label: document.getElementById('optimizer-start-label'),
                onSelect: (item) => {
                    const value = item.dataset.value;
                    this.showCustomTime(value === 'custom');
                    if (value === 'custom') {
                        TimeInput.prefillDusk(document.getElementById('optimizer-custom-time'),
                            DateInput.value(document.getElementById('optimizer-date')),
                            DataManager.getLocations()[SettingsManager.getSelectedLocation()]);
                    }
                    this.execute();
                }
            });
        }

        // The results update whenever a control holds a valid entry (Issue #99)
        TimeInput.attach(document.getElementById('optimizer-custom-time'), () => this.execute());
        DateInput.attach(document.getElementById('optimizer-date'), () => this.execute());

        // Source dropdown
        // The helper ignores the disabled Filter Targets item
        const sourceDropdown = document.getElementById('optimizer-source-dropdown');
        if (sourceDropdown) {
            Dropdown.wire(sourceDropdown, {
                label: document.getElementById('optimizer-source-label'),
                onSelect: () => this.execute()
            });
        }

        MoonFilterDropdown.wire(document.getElementById('optimizer-moon-filter-dropdown'), () => this.execute());
    },

    /**
     * Why the results hold no planets or minor planets, when the source had
     * some (Issue #464); empty otherwise
     */
    _movingNoteHtml() {
        const count = this.movingLeftOut;
        if (count === 0) return '';
        const text = count === 1
            ? '1 planet or minor planet left out: its position changes nightly'
            : `${count} planets or minor planets left out: their positions change nightly`;
        return `<span>${text}</span>`;
    },

    /**
     * Show why there are no results in their place. Runs are automatic, so
     * this replaces the toasts a run used to show (Issue #99)
     * @param {string} text
     */
    /**
     * The window ranked over, on a night without astronomical darkness
     * (Issue #384); empty otherwise
     */
    _windowNoteHtml() {
        const note = DARK_WINDOWS[this.currentSession.darkness].note;
        return note ? `<span class="optimizer-window-note">${HtmlUtils.escapeHtml(note)}</span>` : '';
    },

    showMessage(text) {
        this.currentResults = null;
        this.currentCombos = null;
        const container = document.getElementById('optimizer-results');
        if (!container) return;
        container.innerHTML = `<div class="card optimizer-message"><div class="card-body">${HtmlUtils.escapeHtml(text)}</div></div>`;
    },

    /**
     * Score the source's targets for the night and show them, in the current
     * display mode. Scoring runs in chunks with a progress line; a newer
     * run, or leaving the view, cancels one in progress, so holding the
     * date arrow doesn't queue runs (Issue #405)
     */
    async execute() {
        const runId = ++this._runId;
        const date = DateInput.value(document.getElementById('optimizer-date'));
        const sourceLabel = document.getElementById('optimizer-source-label')?.textContent;
        const source = this._source(sourceLabel);
        const startLabel = document.getElementById('optimizer-start-label')?.textContent;
        const startTimeMode = startLabel === 'Custom' ? 'custom' : 'dusk';
        const customStartTime = TimeInput.value(document.getElementById('optimizer-custom-time'));

        if (!date) {
            this.showMessage('Enter a date, or pick one from the calendar');
            return;
        }

        // Issues #271, #273: don't quietly start at dusk when the custom time isn't a time
        if (startTimeMode === 'custom' && !customStartTime) {
            this.showMessage('Enter the custom start time as 24-hour HH:MM, or choose Dusk');
            return;
        }

        this.resultsInputs = {
            date,
            dateIsTonight: date === TimeUtils.getTonightString(),
            startLabel,
            customStartTime,
            sourceLabel,
            locationName: SettingsManager.getSelectedLocation(),
            minAltitude: SettingsManager.getGlobalMinAltitude(),
            moonFilter: SettingsManager.getMoonFilter()
        };

        const locationName = SettingsManager.getSelectedLocation();
        if (!locationName) {
            this.showMessage('No location selected. Please set a location in settings.');
            return;
        }

        const location = DataManager.getLocations()[locationName];
        if (!location) {
            this.showMessage('Location data not found.');
            return;
        }

        // Calculate dusk/dawn for the session
        const timing = SeqPlanCalculations.calculateSessionTiming(date, location);
        if (!timing) {
            this.showMessage(`The sun doesn't set at ${locationName} on ${TimeUtils.formatDisplayDate(date)}, so there's no night to rank`);
            return;
        }

        // Determine session start JD: dusk, or the custom time in the location's timezone
        let sessionStartJD = timing.duskJD;
        if (startTimeMode === 'custom' && customStartTime) {
            const customStartJD = SeqPlanCalculations.resolveCustomStartJD(customStartTime, timing.duskJD, timing.dawnJD, location);
            if (customStartJD === null) {
                UIManager.showToast(`Start time ${customStartTime} isn't on the clock between ${APP_CONFIG.SEQ_PLAN_MAX_EARLY_START_MINUTES} min before dusk and dawn; starting at dusk`, 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
            } else {
                // Whole minutes, so typing dusk's own minute doesn't warn
                const minutes = Math.floor((timing.duskJD - customStartJD) * 1440);
                if (minutes >= 1) {
                    UIManager.showToast(`Start time ${customStartTime} is ${minutes} min before ${DARK_WINDOWS[timing.darkness].dusk.toLowerCase()}`, 'warning', APP_CONFIG.TOAST_LONG_DURATION_MS);
                }
            }
            sessionStartJD = customStartJD ?? timing.duskJD;
        }

        const session = {
            date,
            locationName,
            location,
            minAltitude: SettingsManager.getGlobalMinAltitude(),
            duskJD: timing.duskJD,
            darkness: timing.darkness,
            sessionStartJD,
            sessionEndJD: timing.dawnJD,
            moonFilter: this.resultsInputs.moonFilter
        };

        // Assemble candidate pool
        const candidates = OptimizerCalculations.assembleCandidatePool(source);
        this.resultsInputs.locationKey = JSON.stringify(location);
        this.resultsInputs.poolKey = JSON.stringify(candidates);
        this.movingLeftOut = OptimizerCalculations.countNoFixedPosition(source);
        if (candidates.length === 0) {
            const emptyText = source === 'todo' ? 'Your To Do List is empty' : 'No targets were sent from Target Selection';
            this.showMessage(this.movingLeftOut > 0
                ? 'Nothing to rank: planets and minor planets are left out, since their positions change nightly'
                : emptyText);
            return;
        }

        // Score candidates
        const ranked = await OptimizerCalculations.scoreCandidatesInChunks(candidates, session,
            (checked, total) => this.showMessage(`Ranking targets: ${checked.toLocaleString()} of ${total.toLocaleString()} checked`),
            () => runId !== this._runId);
        if (!ranked) return;
        const { scored: results, eliminationCounts, totalEvaluated } = ranked;
        if (results.length === 0) {
            this.showMessage('No targets meet minimum visibility requirements on this night');
            return;
        }
        await this._readExistingProjects();
        if (runId !== this._runId) return;

        this.totalEvaluated = totalEvaluated;
        this.scoredCount = results.length;
        this.eliminationCounts = eliminationCounts;

        // Store session for combination coverage calculation
        this.currentSession = session;

        if (this.displayMode === 'combinations') {
            this.currentResults = results;
            this.currentCombos = OptimizerCalculations.generateCombinations(results);
            this.renderCombinations(this.currentCombos);
        } else {
            this.renderResults(results);
        }
    },

    /**
     * A time as HH:MM in the session location's time zone (issue #263)
     */
    _localTime(jd) {
        return TimeUtils.formatLocalTime(jdToDate(jd), this.currentSession.location);
    },

    /**
     * Individual Targets / Best Combinations switch, styled like the
     * Viewfinder's Actual / Wider (Issue #289)
     */
    _modeToggleHtml() {
        const isCombos = this.displayMode === 'combinations';
        return `
                    <div class="mode-toggle optimizer-mode-toggle tooltip-host has-tip" data-tooltip-key="to_mode">
                        <button type="button" class="mode-toggle-option optimizer-mode-btn ${isCombos ? '' : 'active'}" data-mode="individual">Individual Targets</button>
                        <button type="button" class="mode-toggle-option optimizer-mode-btn ${isCombos ? 'active' : ''}" data-mode="combinations">Best Combinations</button>
                    </div>`;
    },

    /**
     * Render scored results into #optimizer-results
     * @param {Array} results - The run's scored candidates, less any removed with ✕
     */
    renderResults(results) {
        const container = document.getElementById('optimizer-results');
        if (!container) return;

        // Store results for pruning
        this.currentResults = results.slice();
        const removed = this.scoredCount - results.length;

        const showToggle = APP_CONFIG.FEATURES.OPTIMIZER_COMBINATIONS;

        let html = `
            <div class="card optimizer-results-card">
                <div class="card-header optimizer-results-header">
                    <h3>Suggested Targets</h3>
                    ${showToggle ? `
                    ${this._modeToggleHtml()}` : ''}
                </div>
                <div class="card-body">
                    <div class="optimizer-results-summary">
                        <span class="optimizer-summary-left">
                            <span>Scored the top ${this.scoredCount} of ${this.totalEvaluated} targets${removed > 0 ? `; ${removed} removed` : ''}</span>
                            ${this._movingNoteHtml()}
                            ${this._windowNoteHtml()}
                            <span class="tooltip-host has-tip" data-tooltip-key="to_scores">Scores</span>
                            <span class="tooltip-host has-tip" data-tooltip-key="to_composite">Composite score</span>
                        </span>
                        ${(() => {
                            const parts = Object.entries(this.eliminationCounts).map(([reason, count]) => `${count} ${reason.toLowerCase()}`);
                            return parts.length > 0
                                ? `<span class="optimizer-elimination-counts">${parts.join(' &bull; ')}</span>`
                                : '';
                        })()}
                    </div>
                    <div id="optimizer-candidate-list">
        `;

        results.forEach((target, index) => {
            const windowStart = this._localTime(target.windowStartJD);
            const windowEnd   = this._localTime(target.windowEndJD);
            const peakTime    = this._localTime(target.peakJD);
            const typeDisplay = OBJECT_TYPES?.[target.type] ?? (target.type || 'Unknown');
            const commonDisplay = target.common ? target.common.split(',')[0].trim() : '';
            // The parts of the night the Window leaves out (Issue #380)
            const alsoUpHTML = target.otherStretches.length > 0
                ? `<div class="optimizer-candidate-line1"><span class="opt-meta">Also up ${target.otherStretches
                    .map(s => `${this._localTime(s.startJD)}–${this._localTime(s.endJD)}`).join(', ')}</span></div>`
                : '';

            html += `
                <div class="optimizer-candidate-card" id="optimizer-card-${index}" data-index="${index}">
                    <div class="optimizer-rank-column">
                        <div class="optimizer-candidate-rank">${index + 1}</div>
                        <button class="optimizer-remove-btn" data-index="${index}" title="Remove from list">✕</button>
                    </div>
                    <div class="optimizer-candidate-body">
                        <div class="optimizer-candidate-line1">
                            <div class="optimizer-candidate-names">
                                <span class="opt-name">${HtmlUtils.escapeHtml(target.name)}</span>
                                ${commonDisplay ? `<span class="opt-sep">·</span><span class="opt-meta">${HtmlUtils.escapeHtml(commonDisplay)}</span>` : ''}
                                <span class="opt-sep">·</span><span class="opt-meta">${HtmlUtils.escapeHtml(typeDisplay)}</span>
                                <span class="opt-sep">·</span><span class="opt-meta">Min/Max Size: ${target.sizeMin ? target.sizeMin + '′' : '—'}/${target.sizeMax ? target.sizeMax + '′' : '—'}</span>
                            </div>
                        </div>
                        <div class="optimizer-candidate-line1">
                            <span class="opt-meta">Window: ${windowStart} – ${windowEnd} (${target.windowHours.toFixed(1)}h)</span>
                            <span class="opt-sep">·</span><span class="opt-meta">Peak: ${target.peakAltitude.toFixed(1)}° at ${peakTime}</span>
                            <span class="opt-sep">·</span><span class="opt-meta">Moon: ${target.moonSeparation.toFixed(0)}°</span>
                        </div>
                        ${alsoUpHTML}
                        <div class="optimizer-score-area">
                            <div class="optimizer-score-left">
                                <div class="optimizer-score-values">
                                    <span>${target.scores.window}</span>
                                    <span>${target.scores.altitude}</span>
                                    <span>${target.scores.centering}</span>
                                    <span>${target.scores.moon}</span>
                                </div>
                                <div class="optimizer-score-labels">
                                    <span>Window</span>
                                    <span>Altitude</span>
                                    <span>Centering</span>
                                    <span>Moon</span>
                                </div>
                                <div class="optimizer-composite-line">Composite Score: <strong>${target.scores.composite}</strong></div>
                            </div>
                        </div>
                    </div>
                    <div class="optimizer-card-side">
                        <div class="optimizer-card-buttons">
                            <button class="btn-secondary btn-sm optimizer-dv-btn" data-index="${index}" title="View Daily Visibility">Daily Visibility</button>
                            <button class="btn-secondary btn-sm optimizer-pin-card-btn" data-index="${index}" title="Add to Pinned Targets">📌 Pin</button>
                        </div>
                        ${this._existingProjectsHtml(target.id)}
                    </div>
                </div>
            `;
        });

        html += `
                    </div>
                </div>
            </div>
        `;

        container.innerHTML = html;
        this._attachProjectLinks(container);

        // Attach remove button listeners
        container.querySelectorAll('.optimizer-remove-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.currentTarget.dataset.index);
                this.removeCandidate(index);
            });
        });

        // Attach daily visibility button listeners
        container.querySelectorAll('.optimizer-dv-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.currentTarget.dataset.index);
                this.viewDailyVisibility(index);
            });
        });

        // Attach per-card pin button listeners
        container.querySelectorAll('.optimizer-pin-card-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.currentTarget.dataset.index);
                this.pinCandidate(index);
            });
        });

        // Attach mode toggle listeners
        container.querySelectorAll('.optimizer-mode-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const mode = e.currentTarget.dataset.mode;
                this.displayMode = mode;
                if (mode === 'combinations') {
                    const combos = OptimizerCalculations.generateCombinations(this.currentResults);
                    this.currentCombos = combos;
                    this.renderCombinations(combos);
                } else {
                    this.renderResults(this.currentResults);
                }
            });
        });
    },

    /**
     * Render combination results into #optimizer-results
     * @param {Object} combos - { singles, pairs, triplets } from generateCombinations()
     */
    renderCombinations(combos) {
        const container = document.getElementById('optimizer-results');
        if (!container) return;

        const allCombos = [
            ...combos.singles,
            ...combos.pairs,
            ...combos.triplets
        ];

        const nightHours = ((this.currentSession.sessionEndJD - this.currentSession.sessionStartJD) * 24).toFixed(1);

        let html = `
            <div class="card optimizer-results-card">
                <div class="card-header optimizer-results-header">
                    <h3>Best Combinations</h3>
                    ${this._modeToggleHtml()}
                </div>
                <div class="card-body">
                    <div class="optimizer-results-summary">
                        <span class="optimizer-summary-left">
                            ${this._movingNoteHtml()}
                            ${this._windowNoteHtml()}
                            <span class="tooltip-host has-tip" data-tooltip-key="to_coverage">Coverage</span>
                            <span class="tooltip-host has-tip" data-tooltip-key="to_comboScore">Combo score</span>
                        </span>
                    </div>
                    <div id="optimizer-combo-list">
        `;

        const sections = [
            { label: 'Solo Targets', items: combos.singles },
            { label: 'Pairs',        items: combos.pairs },
            { label: 'Triplets',     items: combos.triplets }
        ];

        sections.forEach(section => {
            html += `<div class="optimizer-combo-section-header">${section.label}</div>`;

            section.items.forEach((combo, index) => {
                const globalIndex = allCombos.indexOf(combo);

                // Union of windows: span from earliest start to latest end
                const unionStartJD = Math.min(...combo.targets.map(t => t.windowStartJD));
                const unionEndJD   = Math.max(...combo.targets.map(t => t.windowEndJD));
                const unionHours   = ((unionEndJD - unionStartJD) * 24).toFixed(1);

                let targetsHtml = '';
                combo.targets.forEach(t => {
                    const windowStart = this._localTime(t.windowStartJD);
                    const windowEnd   = this._localTime(t.windowEndJD);
                    const commonDisplay = t.common ? t.common.split(',')[0].trim() : '';
                    targetsHtml += `
                        <div class="optimizer-combo-target">
                            <div class="optimizer-combo-target-info">
                                <span class="opt-name">${HtmlUtils.escapeHtml(t.name)}</span>
                                ${commonDisplay ? `<span class="opt-sep">·</span><span class="opt-meta">${HtmlUtils.escapeHtml(commonDisplay)}</span>` : ''}
                                <span class="opt-sep">·</span><span class="opt-meta">Window: ${windowStart} – ${windowEnd} (${t.windowHours.toFixed(1)}h)</span>
                                <span class="opt-sep">·</span><span class="opt-meta">Peak: ${t.peakAltitude.toFixed(1)}°</span>
                                <span class="opt-sep">·</span><span class="opt-meta">Score: ${t.scores.composite}</span>
                            </div>
                            ${this._existingProjectsHtml(t.id)}
                        </div>
                    `;
                });

                html += `
                    <div class="optimizer-candidate-card" id="optimizer-combo-${globalIndex}" data-index="${globalIndex}">
                        <div class="optimizer-candidate-rank">${index + 1}</div>
                        <div class="optimizer-candidate-body">
                            <div class="optimizer-candidate-line1 optimizer-line-split">
                                <div class="optimizer-combo-summary">
                                    <span class="opt-meta">Coverage: ${unionHours}h / ${nightHours}h</span>
                                    <span class="opt-sep">·</span>
                                    <span class="opt-meta">Combo score: ${combo.comboScore.toFixed(0)}</span>
                                </div>
                                <button class="btn-secondary btn-sm optimizer-replace-btn" data-index="${globalIndex}">Replace Pinned Targets</button>
                            </div>
                            <div class="optimizer-combo-targets">
                                ${targetsHtml}
                            </div>
                        </div>
                    </div>
                `;
            });
        });

        html += `
                    </div>
                </div>
            </div>
        `;

        container.innerHTML = html;
        this._attachProjectLinks(container);

        // Attach mode toggle listeners
        container.querySelectorAll('.optimizer-mode-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const mode = e.currentTarget.dataset.mode;
                this.displayMode = mode;
                if (mode === 'individual') {
                    this.renderResults(this.currentResults);
                }
            });
        });

        // Attach replace pinned targets listeners
        container.querySelectorAll('.optimizer-replace-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.currentTarget.dataset.index);
                this.replacePinnedTargets(index);
            });
        });
    },

    /**
     * Replace all pinned targets with the targets from a combo
     * @param {number} index - Index in this.currentCombos
     */
    async replacePinnedTargets(index) {
        const allCombos = [
            ...this.currentCombos.singles,
            ...this.currentCombos.pairs,
            ...this.currentCombos.triplets
        ];
        const combo = allCombos[index];
        if (!combo) return;

        const targetNames = combo.targets.map(t => t.name).join(', ');
        if (!await UIManager.confirm(`Replace all pinned targets with:\n${targetNames}?`)) return;

        // Unpin all current pinned targets
        const pinned = DataManager.getPinnedTargets().slice();
        for (const p of pinned) {
            await DataManager.unpinTarget(p.name);
        }

        // Pin combo targets
        let pinnedCount = 0;
        for (const candidate of combo.targets) {
            const target = DataManager.getTarget(candidate.id);
            if (!target) continue;
            await DataManager.pinTarget(DataManager.pinnedRecord(target));
            pinnedCount++;
        }

        UIManager.markDataChanged();
        VisibilityTargets.updatePinnedDisplay();
        UIManager.showToast(`Pinned targets replaced with ${pinnedCount} target${pinnedCount !== 1 ? 's' : ''}`, 'success');
    },

    /**
     * Remove a candidate from the displayed list
     * @param {number} index - Index in currentResults
     */
    removeCandidate(index) {
        this.currentResults.splice(index, 1);
        this.renderResults(this.currentResults);
    },

    /**
     * Pin a single candidate to pinned targets
     * @param {number} index - Index in currentResults
     */
    async pinCandidate(index) {
        const candidate = this.currentResults[index];
        if (!candidate) return;

        const target = DataManager.getTarget(candidate.id);
        if (!target) {
            UIManager.showToast('Target not found', 'error');
            return;
        }

        const alreadyPinned = DataManager.getPinnedTargets().some(p => p.name === candidate.id);
        if (alreadyPinned) {
            UIManager.showToast(`${candidate.name} is already pinned`, 'warning');
            return;
        }

        await DataManager.pinTarget(DataManager.pinnedRecord(target));
        UIManager.markDataChanged();
        VisibilityTargets.updatePinnedDisplay();
        UIManager.showToast(`${candidate.name} pinned`, 'success');
    },

    /**
     * Open Daily Visibility chart for a candidate directly
     * @param {number} index - Index in currentResults
     */
    viewDailyVisibility(index) {
        const candidate = this.currentResults[index];
        if (!candidate) return;

        // Find full target object from DataManager
        const target = DataManager.getTarget(candidate.id);
        if (!target) {
            UIManager.showToast('Target not found', 'error');
            return;
        }

        // Set current target for visibility system
        VisibilityTargets.setCurrentTarget(target);

        // The night the card was ranked for (Issue #382)
        const { date, locationName, minAltitude } = this.currentSession;
        const skyglowData = DailyVisibilityCalculations.assembleSkyglowData(
            target, date, locationName, minAltitude, true
        );

        if (!skyglowData) {
            UIManager.showToast('Location not found', 'error');
            return;
        }

        DailyVisibilityView.currentData = skyglowData;
        window.location.hash = '#daily-visibility';
    },

    /**
     * Receive filter targets pool from Target Filter
     * Called by TargetFilter "Send to Optimizer" button (Phase 5)
     * @param {Array} targets - Filtered target array
     */
    receiveFilterPool(targets) {
        this.filterTargetsPool = targets;
        this.updateFilterSourceOption();
        // Results from the previous pool are out of date: run again on entry (Issue #99)
        if (this.resultsInputs?.sourceLabel.startsWith('Filter Targets')) {
            this.currentResults = null;
            this.currentCombos = null;
        }
    }

};
