/**
 * todo-view.js
 * View controller for To Do List
 */

const ToDoView = {
    showsTargetData: true,          // re-renders on targets-updated / best-months-updated
    container: null,
    currentSort: 'rise', // 'type', 'month', 'year' (Year's Best, Issue #482), 'planets' (Planets' Year, Issue #483) or 'rise'
    riseTimeViewMode: 'chart',  // 'list' or 'chart'
    selectedDate: null,         // YYYY-MM-DD night every sort uses; tonight on each visit
    riseTimeData: null,         // the selected night's dusk, dawn and rise times
    nightMessage: null,         // why riseTimeData couldn't be worked out (HTML)
    yearCache: null,            // Year's Best: { key, twilightCache, scores } for a location (Issue #482)
    planetsCache: null,         // Planets' Year: { key, nights, scores } for a location and months (Issue #483)

    /**
     * Check if a target is pinned, under its name or a former one (Issue #477)
     */
    isTargetPinned(targetObject) {
        const pinnedTargets = DataManager.getPinnedTargets();
        return pinnedTargets.some(pinned => DataManager.currentTargetName(pinned.name) === targetObject);
    },

    /**
     * Render the To Do List view
     */
    render(container) {
        this.container = container;

        // Load template
        const template = document.getElementById('todo-template');
        const content = template.content.cloneNode(true);

        container.innerHTML = '';
        container.appendChild(content);

        // Date and sort controls in the header
        this.selectedDate = TimeUtils.getTonightString();
        this.addDateControl();
        this.addSortDropdown();
        this.renderStatusLegend();

        // Render the list
        this.renderToDoList();

        this.listenForUpdates();
        this.watchSize();
    },

    /**
     * Keep the charts' headers just under the view's own (Issue #546), and
     * the bar chart as wide as its place, until destroy()
     */
    watchSize() {
        const header = this.container.querySelector('.view-sticky-header');
        const view = this.container.querySelector('.todo-view');
        this._sizeObserver?.disconnect();
        this._sizeObserver = new ResizeObserver(() => {
            view.style.setProperty('--todo-header-height', `${Math.floor(header.getBoundingClientRect().height)}px`);
            const canvas = document.getElementById('todo-rise-chart');
            if (canvas && canvas.width !== this.barChartWidth(canvas) + this.BAR_CHART.padding * 2) this.renderCurrentSort();
        });
        this._sizeObserver.observe(header);
        this._sizeObserver.observe(view);
    },

    /**
     * Redraw when something the view shows changes, until destroy()
     */
    listenForUpdates() {
        if (!this._todoUpdatedHandler) {
            this._todoUpdatedHandler = () => this.renderToDoList();
            document.addEventListener('todo-list-updated', this._todoUpdatedHandler);
        }
        // Pinning changes the chart's bars and the lists' pin marks, not the
        // night: redraw from what's already worked out (Issue #472)
        if (!this._pinnedTargetsHandler) {
            this._pinnedTargetsHandler = () => this.renderCurrentSort();
            document.addEventListener('pinned-targets-updated', this._pinnedTargetsHandler);
        }
        if (!this._locationChangedHandler) {
            this._locationChangedHandler = () => this.renderToDoList();
            document.addEventListener('selected-location-changed', this._locationChangedHandler);
        }
        // A chart takes the theme's colors and font size when drawn: redraw
        // it from the night already worked out (Issue #443), as it is for a
        // changed note's marker (Issue #530)
        if (!this._appearanceHandler) {
            this._appearanceHandler = () => {
                if (document.getElementById('todo-rise-chart') || document.querySelector('.todo-year-chart')) this.renderCurrentSort();
            };
            document.addEventListener('appearance-changed', this._appearanceHandler);
            document.addEventListener('target-notes-updated', this._appearanceHandler);
        }
        if (!this._minAltitudeChangedHandler) {
            this._minAltitudeChangedHandler = () => this.renderToDoList();
            document.addEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
        }
    },

    /**
     * The Date box: the night the rise times and charts are for, and the month
     * Best Month starts from
     */
    addDateControl() {
        const input = document.getElementById('todo-date');
        if (!input) return;
        const onDate = (date) => {
            if (date === this.selectedDate) return;
            this.selectedDate = date;
            this.renderToDoList();
        };
        DateInput.set(input, this.selectedDate);
        DateInput.attach(input, onDate);
        DateInput.attachStepButtons('todo', input, onDate);
    },

    /**
     * Local noon on the selected date, which the night's calculations start from
     */
    selectedNoon() {
        const [year, month, day] = this.selectedDate.split('-').map(Number);
        return new Date(year, month - 1, day, 12, 0, 0);
    },

    /**
     * The chart's vertical lines: midnight on the location's clock and every
     * TODO_HOUR_LINE_STEP hours either side of it, in the selected night
     * (Issue #525)
     * @returns {Array} { fraction: 0 at duskJD to 1 at dawnJD, isMidnight, label }
     */
    hourLines(duskJD, dawnJD, location) {
        const [year, month, day] = this.selectedDate.split('-').map(Number);
        const step = APP_CONFIG.TODO_HOUR_LINE_STEP;
        const lines = [];
        for (let n = -Math.floor(12 / step); n * step <= 12; n++) {
            const instant = TimeUtils.wallClockToInstant(new Date(Date.UTC(year, month - 1, day + 1, n * step)), location);
            const fraction = (dateToJD(instant) - duskJD) / (dawnJD - duskJD);
            if (fraction < 0 || fraction > 1) continue;
            const isMidnight = n === 0;
            lines.push({ fraction, isMidnight, label: isMidnight ? 'Midnight' : TimeUtils.formatLocalTime(instant, location) });
        }
        return lines;
    },

    /**
     * Initialize sort dropdown and toggle button from template
     */
    addSortDropdown() {
        const dropdown = document.getElementById('todo-sort-dropdown');
        const menu = document.getElementById('todo-sort-menu');
        const label = document.getElementById('todo-sort-label');

        if (dropdown && menu && label) {
            // Set initial label
            const initialItem = menu.querySelector(`[data-value="${this.currentSort}"]`);
            if (initialItem) label.textContent = initialItem.textContent;

            Dropdown.wire(dropdown, {
                label,
                onSelect: (item) => {
                    const newSort = item.dataset.value;
                    if (newSort !== this.currentSort) {
                        this.currentSort = newSort;
                        this.updateToggleButton();
                        this.renderToDoList();
                    }
                }
            });
        }

        this.updateToggleButton();
        this.attachChartToggle();
    },

    /**
     * Explain the imaging status icons beside each target (Issue #99)
     */
    renderStatusLegend() {
        const legend = document.getElementById('todo-status-legend');
        if (!legend) return;
        legend.innerHTML = `
            <span>${this.IMAGING_STATUS_ICONS.none}Not in a project</span>
            <span>${this.IMAGING_STATUS_ICONS.active}In a project</span>
            <span>${this.IMAGING_STATUS_ICONS.complete}Project completed</span>
        `;
    },

    /**
     * Show or hide the chart toggle button based on current sort
     */
    updateToggleButton() {
        const toggleBtn = document.getElementById('toggle-rise-chart');
        if (!toggleBtn) return;
        toggleBtn.classList.remove('u-invisible');
        toggleBtn.textContent = this.riseTimeViewMode === 'list' ? '📊 Chart' : '📝 List';
    },

    /**
     * Render the To Do list (delegates to appropriate method based on sort)
     */
    async renderToDoList() {
        await this.loadImagingProjects();
        // Rise Time and every chart but the year views need the selected night
        const yearView = this.currentSort === 'year' || this.currentSort === 'planets';
        if (this.currentSort === 'rise' || (this.riseTimeViewMode === 'chart' && !yearView)) {
            this.calculateNight();
        }
        this.renderCurrentSort();
    },

    /**
     * Show the list in its current sort, from the night already worked out
     */
    renderCurrentSort() {
        if (this.currentSort === 'month') {
            this.renderByMonth();
        } else if (this.currentSort === 'year') {
            this.renderByYear();
        } else if (this.currentSort === 'planets') {
            this.renderByPlanets();
        } else if (this.currentSort === 'rise') {
            this.renderByRiseTime();
        } else {
            this.renderByType();
        }
    },

    /**
     * Render To Do list grouped by type
     */
    renderByType() {
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;

        const toDoTargets = ToDoManager.getToDoTargets();

        if (toDoTargets.length === 0) {
            todoContainer.innerHTML = this.getEmptyMessage();
            return;
        }

        // Group targets by type
        const groupedByType = {};
        toDoTargets.forEach(target => {
            const type = target.type || 'Unknown';
            if (!groupedByType[type]) {
                groupedByType[type] = [];
            }
            groupedByType[type].push(target);
        });

        // Sort each group by bestMonth
        const selectedLocation = SettingsManager.getSelectedLocation();
        Object.keys(groupedByType).forEach(type => {
            groupedByType[type].sort((a, b) => {
                const aMonth = a.bestMonth?.[selectedLocation];
                const bMonth = b.bestMonth?.[selectedLocation];
                if (!aMonth) return 1;
                if (!bMonth) return -1;
                return aMonth - bMonth;
            });
        });

        if (this.riseTimeViewMode === 'chart') {
            // Build ordered list of label rows and target rows for chart
            const sortedTypes = Object.keys(groupedByType).sort();
            const rows = [];
            sortedTypes.forEach(type => {
                const typeDisplay = OBJECT_TYPES[type] || type;
                rows.push({ isLabel: true, label: typeDisplay });
                groupedByType[type].forEach(target => rows.push({ isLabel: false, target }));
            });
            this.renderGroupedChart(rows);
            return;
        }

        // Build HTML
        const sortedTypes = Object.keys(groupedByType).sort();
        const html = sortedTypes.map(type => {
            const typeDisplay = OBJECT_TYPES[type] || type;
            const targets = groupedByType[type];
            return this.buildCard(typeDisplay, targets, null, false);
        }).join('');

        todoContainer.innerHTML = html;
        this.attachEventListeners();
    },

    /**
     * Render To Do list grouped by best month
     */
    renderByMonth() {
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;

        const toDoTargets = ToDoManager.getToDoTargets();

        if (toDoTargets.length === 0) {
            todoContainer.innerHTML = this.getEmptyMessage();
            return;
        }

        // Group targets by bestMonth
        const groupedByMonth = {};
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                            'July', 'August', 'September', 'October', 'November', 'December'];

        // Initialize all months
        for (let i = 1; i <= 12; i++) {
            groupedByMonth[i] = [];
        }
        groupedByMonth['none'] = [];

        // Group targets
        const selectedLocation = SettingsManager.getSelectedLocation();
        toDoTargets.forEach(target => {
            const bestMonth = target.bestMonth?.[selectedLocation];
            if (bestMonth && bestMonth >= 1 && bestMonth <= 12) {
                groupedByMonth[bestMonth].push(target);
            } else {
                groupedByMonth['none'].push(target);
            }
        });

        // Sort each group by type
        Object.keys(groupedByMonth).forEach(month => {
            groupedByMonth[month].sort((a, b) => {
                const typeA = a.type || 'ZZZ';
                const typeB = b.type || 'ZZZ';
                return typeA.localeCompare(typeB);
            });
        });

        // Build HTML - start one month before current month, then wrap around
        let html = '';

        // Calculate starting month (one month before the selected date's)
        const selectedMonth = this.selectedNoon().getMonth() + 1; // 1-12
        const startMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;

        if (this.riseTimeViewMode === 'chart') {
            // Build ordered list of label rows and target rows for chart
            const rows = [];
            for (let offset = 0; offset < 12; offset++) {
                let monthNum = startMonth + offset;
                if (monthNum > 12) monthNum -= 12;
                const targets = groupedByMonth[monthNum];
                if (targets.length > 0) {
                    rows.push({ isLabel: true, label: monthNames[monthNum - 1] });
                    targets.forEach(target => rows.push({ isLabel: false, target }));
                }
            }
            if (groupedByMonth['none'].length > 0) {
                rows.push({ isLabel: true, label: 'No Best Month Data' });
                groupedByMonth['none'].forEach(target => rows.push({ isLabel: false, target }));
            }
            this.renderGroupedChart(rows);
            return;
        }

        // Add month cards in order starting from startMonth
        for (let offset = 0; offset < 12; offset++) {
            let monthNum = startMonth + offset;
            if (monthNum > 12) monthNum -= 12; // Wrap around

            const targets = groupedByMonth[monthNum];
            if (targets.length > 0) {
                const monthName = `${monthNames[monthNum - 1]} (${targets.length})`;
                html += this.buildCard(monthName, targets, null, true);
            }
        }

        // Add "No Best Month Data" card if needed
        if (groupedByMonth['none'].length > 0) {
            const notObsName = `No Best Month Data (${groupedByMonth['none'].length})`;
            html += this.buildCard(notObsName, groupedByMonth['none'], null, true);
        }

        todoContainer.innerHTML = html;
        this.attachEventListeners();
    },

    // -------------------------------------------------------------------------
    // Year's Best (Issue #482)
    // -------------------------------------------------------------------------

    /**
     * The twelve months the year views show, starting one month before the
     * selected night's, as Best Month does: [1-12, ...]
     */
    yearMonths() {
        const selectedMonth = this.selectedNoon().getMonth() + 1;
        const startMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;
        return Array.from({ length: 12 }, (_, i) => (startMonth + i - 1) % 12 + 1);
    },

    /** A month's short name, 1-12 */
    shortMonthName(month) {
        return new Date(2000, month - 1, 1).toLocaleDateString('en-US', { month: 'short' });
    },

    /**
     * A target's year scored at a location, as BestMonths.scoreYear gives it.
     * The location's nights are worked out once, and each target once until
     * its position or type changes, while the view stays on that location.
     */
    yearScores(target, locationName, location) {
        const key = `${locationName}|${location.latitude}|${location.longitude}|${new Date().getFullYear()}`;
        if (this.yearCache?.key !== key) {
            this.yearCache = { key, twilightCache: BestMonths.buildTwilightCache(location), scores: new Map() };
        }
        const targetKey = `${target.object}|${target.ra}|${target.dec}|${target.type}`;
        if (!this.yearCache.scores.has(targetKey)) {
            this.yearCache.scores.set(targetKey, BestMonths.scoreYear(target, location, this.yearCache.twilightCache));
        }
        return this.yearCache.scores.get(targetKey);
    },

    /**
     * The months from start to end, a stored visibility window (end past 12
     * when it wraps into the next year), hold the month
     */
    isInWindow(month, start, end) {
        if (start === null || start === undefined || end === null || end === undefined) return false;
        return (month >= start && month <= end) || (month + 12 >= start && month + 12 <= end);
    },

    /**
     * Sort targets by best month, in the order the months are shown, then by
     * the day of the month of the best night, so a month's targets follow the
     * order they come into their best, then by the better best night, then
     * by name; targets with none go last
     * @param {Object[]} entries - { target, bestMonth, bestDay, score }
     */
    sortByYearMonth(entries, months) {
        const position = month => (month ? months.indexOf(month) : months.length);
        return entries.sort((a, b) =>
            position(a.bestMonth) - position(b.bestMonth) ||
            (a.bestDay ?? 0) - (b.bestDay ?? 0) ||
            b.score - a.score ||
            a.target.object.localeCompare(b.target.object));
    },

    /**
     * Render the To Do list as Year's Best: a chart of each target's best
     * night month by month, or a list of each one's best month, observable
     * months and peak altitude
     */
    renderByYear() {
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;

        const toDoTargets = ToDoManager.getToDoTargets();
        if (toDoTargets.length === 0) {
            todoContainer.innerHTML = this.getEmptyMessage();
            return;
        }

        const locationName = SettingsManager.getSelectedLocation();
        const location = locationName ? DataManager.getLocation(locationName) : null;
        if (!location) {
            todoContainer.innerHTML = `
                <div class="todo-empty-message">
                    <p class="todo-empty-title">No location selected</p>
                    <p>Select an observer location from the sidebar to see each target's year.</p>
                </div>
            `;
            return;
        }

        if (this.riseTimeViewMode === 'chart') {
            this.renderYearChart(toDoTargets, locationName, location);
        } else {
            this.renderYearList(toDoTargets, locationName, location);
        }
        this.updateToggleButtonText();
    },

    /**
     * The name a year view shows for a target: status icon, pin, its first
     * common name and then its designation, quieter, kept short so the
     * months get the width; every common name is in its title
     */
    yearTargetLabel(target) {
        const firstName = this.getCommonNames(target.common).split(',')[0].trim();
        const pinIcon = this.isTargetPinned(target.object) ? '📌 ' : '';
        const designation = HtmlUtils.escapeHtml(target.object);
        const name = firstName
            ? `${HtmlUtils.escapeHtml(firstName)} <span class="todo-year-designation">${designation}</span>`
            : designation;
        return `${this.IMAGING_STATUS_ICONS[this.getImagingStatus(target.object)]}${pinIcon}${name}${TargetNotesView.markerHtml(target)}`;
    },

    /** Every common name, for a year view's name title */
    yearTargetTitle(target) {
        return HtmlUtils.escapeHtml(target.common ? `${target.object} (${target.common})` : target.object);
    },

    /**
     * The power a year chart raises a month's score to for its shading. A
     * theme whose bar color shows faint shading plainly can ask for a
     * steeper falloff in --todo-year-contrast (#482)
     */
    yearContrast() {
        const themeContrast = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--todo-year-contrast'));
        return Number.isFinite(themeContrast) ? themeContrast : APP_CONFIG.TODO_YEAR_SCORE_CONTRAST;
    },

    /** A year chart's month: shaded by its best night (0-1), the best month ringed */
    yearCell(score, best, contrast) {
        const opacity = score > 0 ? Math.pow(score, contrast) : 0;
        const fill = opacity >= APP_CONFIG.TODO_YEAR_MIN_OPACITY
            ? `<span class="todo-year-fill" style="opacity: ${opacity.toFixed(2)}"></span>`
            : '';
        return `<td class="todo-year-cell${best ? ' todo-year-best' : ''}">${fill}</td>`;
    },

    /**
     * Year's Best and Planets' Year chart: the month names in a table of
     * their own over the rows', so they stay in view as the rows scroll up
     * under them, and move sideways with them in a narrow window (Issue #546)
     * @param {string} tooltipKey - explains the chart
     * @param {number[]} months - its columns
     * @param {string} body - the rows (HTML)
     */
    yearChart(tooltipKey, months, body) {
        const selectedMonth = this.selectedNoon().getMonth() + 1;
        const header = months.map(month =>
            `<th class="todo-year-month${month === selectedMonth ? ' todo-year-now' : ''}">${this.shortMonthName(month)}</th>`).join('');
        const columns = `<colgroup><col class="todo-year-name-col">${'<col>'.repeat(months.length)}</colgroup>`;
        return `
            <div class="todo-year-chart">
                <div class="todo-chart-header">
                    <div class="todo-chart-top">
                        <div class="todo-year-header">
                            <table class="todo-year-table">
                                ${columns}
                                <thead>
                                    <tr>
                                        <th class="todo-year-name"><span class="tooltip-host has-tip" data-tooltip-key="${tooltipKey}">Best night each month</span></th>
                                        ${header}
                                    </tr>
                                </thead>
                            </table>
                        </div>
                    </div>
                </div>
                <div class="todo-chart-rows">
                    <div class="todo-year-rows">
                        <table class="todo-year-table">
                            ${columns}
                            ${body}
                        </table>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Wire a year chart just put in the view: its rows select their targets,
     * and its two tables share the widest name's column and scroll sideways
     * together
     */
    wireYearChart(todoContainer) {
        const chart = todoContainer.querySelector('.todo-year-chart');
        if (!chart) return;
        // Before the width is set, each name column is as wide as its names
        const nameWidth = Math.max(...[...chart.querySelectorAll('.todo-year-name')].map(cell => cell.getBoundingClientRect().width));
        chart.style.setProperty('--todo-year-name-width', `${Math.ceil(nameWidth)}px`);
        chart.classList.add('todo-year-aligned');
        const header = chart.querySelector('.todo-year-header');
        const rows = chart.querySelector('.todo-year-rows');
        rows.addEventListener('scroll', () => { header.scrollLeft = rows.scrollLeft; });
        chart.querySelectorAll('.todo-year-row').forEach(row => {
            row.addEventListener('click', () => this.selectTarget(row.dataset.targetId));
        });
    },

    /**
     * Year's Best chart: a row per target, a column per month, each cell
     * shaded by the month's best night and the best month outlined. Targets
     * with no fixed place among the stars, or never high enough here, are
     * listed under it.
     */
    renderYearChart(toDoTargets, locationName, location) {
        const months = this.yearMonths();

        const charted = [];
        const moving = [];
        const neverHigh = [];
        toDoTargets.forEach(target => {
            if (!hasFixedPosition(target)) {
                moving.push(target);
                return;
            }
            const result = this.yearScores(target, locationName, location);
            if (result.bestMonth === null) {
                neverHigh.push(target);
            } else {
                charted.push({ target, bestMonth: result.bestMonth, bestDay: result.bestDay, score: result.monthScores[result.bestMonth - 1], monthScores: result.monthScores });
            }
        });
        this.sortByYearMonth(charted, months);

        let html = '';
        if (charted.length > 0) {
            const contrast = this.yearContrast();
            const rows = charted.map(({ target, bestMonth, monthScores }) => {
                const cells = months.map(month => this.yearCell(monthScores[month - 1], month === bestMonth, contrast)).join('');
                const pinned = this.isTargetPinned(target.object) ? ' todo-target-pinned' : '';
                return `
                    <tr class="todo-year-row" data-target-id="${HtmlUtils.escapeHtml(target.object)}">
                        <th class="todo-year-name" scope="row"><span class="todo-year-target${pinned}" title="${this.yearTargetTitle(target)}">${this.yearTargetLabel(target)}</span></th>
                        ${cells}
                    </tr>`;
            }).join('');
            html += this.yearChart('todo_yearChart', months, `<tbody>${rows}</tbody>`);
        }
        if (moving.length > 0) {
            html += this.buildCard(`Planets and minor planets: they move, so have no best month here; Sort by Planets' Year shows theirs (${moving.length})`, moving, null, true);
        }
        if (neverHigh.length > 0) {
            html += this.buildCard(`Never high enough at ${HtmlUtils.escapeHtml(locationName)} (${neverHigh.length})`, neverHigh, null, true);
        }

        const todoContainer = document.getElementById('todo-container');
        todoContainer.innerHTML = html;
        this.attachEventListeners();
        this.wireYearChart(todoContainer);
    },

    /**
     * Year's Best list: each target's best month, the months it is
     * observable, its peak altitude, and whether the selected night is in
     * those months, from the location's Best Months results
     */
    renderYearList(toDoTargets, locationName, location) {
        const months = this.yearMonths();
        const selectedMonth = this.selectedNoon().getMonth() + 1;

        // Ordered as the chart is, by the best night worked out here; a
        // target with no fixed place keeps the location's stored result
        const entries = toDoTargets.map(target => {
            if (!hasFixedPosition(target)) {
                return { target, bestMonth: target.bestMonth?.[locationName] ?? null, bestDay: null, score: 0 };
            }
            const result = this.yearScores(target, locationName, location);
            return {
                target,
                bestMonth: result.bestMonth,
                bestDay: result.bestDay,
                score: result.bestMonth ? result.monthScores[result.bestMonth - 1] : 0
            };
        });
        this.sortByYearMonth(entries, months);

        const rows = entries.map(({ target, bestMonth }) => {
            const start = target.visibilityStart?.[locationName] ?? null;
            const end = target.visibilityEnd?.[locationName] ?? null;
            const peak = target.peakAltitude?.[locationName] ?? null;
            const observable = start !== null && end !== null
                ? `${this.shortMonthName(start)} – ${this.shortMonthName((end - 1) % 12 + 1)}`
                : '—';
            const inSeason = this.isInWindow(selectedMonth, start, end)
                ? '<span class="todo-year-in-season">✓</span>'
                : '';
            const id = HtmlUtils.escapeHtml(target.object);
            const pinned = this.isTargetPinned(target.object) ? ' todo-target-pinned' : '';
            return `
                <tr>
                    <td class="todo-year-name"><a href="#" class="todo-target-link${pinned}" data-target-id="${id}" title="${this.yearTargetTitle(target)}">${this.yearTargetLabel(target)}</a></td>
                    <td>${bestMonth ? this.shortMonthName(bestMonth) : '—'}</td>
                    <td>${observable}</td>
                    <td>${peak !== null && hasFixedPosition(target) ? `${Math.round(peak)}°` : '—'}</td>
                    <td class="todo-year-season-cell">${inSeason}</td>
                    <td><button class="btn-remove-todo" data-target-id="${id}">Remove</button></td>
                </tr>`;
        }).join('');

        document.getElementById('todo-container').innerHTML = `
            <div class="todo-type-card">
                <table class="todo-year-list">
                    <thead>
                        <tr>
                            <th class="todo-year-name">Target</th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="td_bestMonth">Best Month</span></th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="td_observable">Observable</span></th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="td_peakAlt">Peak Alt</span></th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="todo_yearInSeason">In Season</span></th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        `;
        this.attachEventListeners();
    },

    /**
     * The first month Planets' Year shows, at noon on the 1st: the month
     * before the selected night's, as the year views start (Issue #483)
     */
    planetsYearStart() {
        const selected = this.selectedNoon();
        return new Date(selected.getFullYear(), selected.getMonth() - 1, 1, 12);
    },

    /**
     * A planet's or minor planet's year scored at a location, as
     * BestMonths.scoreMovingYear gives it, or null for a minor planet with no
     * orbit. The nights are worked out once for a location and months, and
     * each object once (a minor planet again when a new orbit comes).
     */
    planetsYearScores(target, locationName, location) {
        const start = this.planetsYearStart();
        const key = `${locationName}|${location.latitude}|${location.longitude}|${start.getFullYear()}-${start.getMonth()}`;
        if (this.planetsCache?.key !== key) {
            this.planetsCache = { key, nights: BestMonths.buildWindowNights(location, start), scores: new Map() };
        }
        const { nights, scores } = this.planetsCache;
        if (!scores.has(target.object)) {
            const position = MinorPlanetOrbits.positionOf(target, location);
            if (!position) return null;
            scores.set(target.object, BestMonths.scoreMovingYear(target, location, position.ra, nights));
        }
        return scores.get(target.object);
    },

    /**
     * Render Planets' Year: every planet and minor planet in the catalogue,
     * on the To Do List or not, month by month over the twelve months the
     * year views show, as a chart or a list (Issue #483)
     */
    renderByPlanets() {
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;

        const locationName = SettingsManager.getSelectedLocation();
        const location = locationName ? DataManager.getLocation(locationName) : null;
        if (!location) {
            todoContainer.innerHTML = `
                <div class="todo-empty-message">
                    <p class="todo-empty-title">No location selected</p>
                    <p>Select an observer location from the sidebar to see the planets' year.</p>
                </div>
            `;
            return;
        }

        const moving = DataManager.getTargets().filter(target => !hasFixedPosition(target));
        // A minor planet's orbit is fetched when missing or a week old, and
        // its year worked out again with it
        MinorPlanetOrbits.refresh(moving).then(fetched => {
            if (!fetched) return;
            moving.filter(target => !isMajorPlanet(target)).forEach(target => this.planetsCache?.scores.delete(target.object));
            if (App.currentView === this && this.currentSort === 'planets') this.renderCurrentSort();
        });

        const months = this.yearMonths();
        const start = this.planetsYearStart();
        const entries = moving.map(target => {
            const result = this.planetsYearScores(target, locationName, location);
            const bestDate = result?.bestDate ?? null;
            return {
                target,
                result,
                bestMonth: bestDate ? bestDate.getMonth() + 1 : null,
                bestDay: bestDate ? bestDate.getDate() : null,
                score: 1
            };
        });
        // Minor planets with no orbit go in one line for each reason, not a
        // row each saying the same (the web app has none of them)
        const group = (title, members) => {
            const unplaced = new Map();
            members.filter(e => !e.result).forEach(({ target }) => {
                const text = MinorPlanetOrbits.noPositionText(target);
                unplaced.set(text, [...(unplaced.get(text) ?? []), target]);
            });
            return { title, entries: this.sortByYearMonth(members.filter(e => e.result), months), unplaced };
        };
        const groups = [
            group('Planets', entries.filter(e => isMajorPlanet(e.target))),
            group('Minor planets', entries.filter(e => !isMajorPlanet(e.target)))
        ].filter(g => g.entries.length > 0 || g.unplaced.size > 0);

        const end = new Date(start.getFullYear(), start.getMonth() + 11, 1);
        const span = `${this.shortMonthName(start.getMonth() + 1)} ${start.getFullYear()} – ${this.shortMonthName(end.getMonth() + 1)} ${end.getFullYear()}`;
        const note = `<p class="todo-planets-note">Every planet and minor planet, on your To Do List or not, ${span}, at ${HtmlUtils.escapeHtml(locationName)}.</p>`;

        todoContainer.innerHTML = note + (this.riseTimeViewMode === 'chart'
            ? this.planetsYearChart(groups, months)
            : this.planetsYearList(groups));
        this.attachEventListeners();
        this.wireYearChart(todoContainer);
        this.updateToggleButtonText();
    },

    /** Why Planets' Year has no best night for an object it could place */
    planetsYearMissing(target, result) {
        if (result.inner) return `Never ${APP_CONFIG.PLANETS_YEAR_INNER.minAltitude}° up at dusk or dawn in these months`;
        return `Never above ${BestMonths.getTypeConfiguration(target.type).altitude}° in the dark in these months`;
    },

    /** A Planets' Year best night: its date, as the app writes dates */
    planetsYearDate(date) {
        const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        return TimeUtils.formatDisplayDate(iso);
    },

    /**
     * A group's objects with no orbit, a row for each reason: the reason,
     * then their names
     */
    planetsYearUnplaced(group, columns) {
        return [...group.unplaced].map(([text, targets]) => {
            const names = targets.map(target => HtmlUtils.escapeHtml(this.getCommonNames(target.common).split(',')[0].trim() || target.object));
            return `<tr><td class="todo-year-missing" colspan="${columns}">${HtmlUtils.escapeHtml(text)}: ${names.join(', ')}</td></tr>`;
        }).join('');
    },

    /** How a Planets' Year object is seen on its best night */
    planetsYearSeen(result) {
        if (result.inner) {
            return result.evening
                ? `Evening, ${Math.round(result.altitude)}° up at dusk`
                : `Morning, ${Math.round(result.altitude)}° up at dawn`;
        }
        return `${result.darkHours.toFixed(1)} h up in the dark`;
    },

    /** Planets' Year chart: the year chart, grouped, each row selecting its object */
    planetsYearChart(groups, months) {
        const contrast = this.yearContrast();
        const body = groups.map(group => {
            const rows = group.entries.map(({ target, result, bestMonth }) => {
                const cells = result.monthScores
                    ? result.monthScores.map((score, i) => this.yearCell(score, months[i] === bestMonth, contrast)).join('')
                    : `<td class="todo-year-missing" colspan="${months.length}">${HtmlUtils.escapeHtml(this.planetsYearMissing(target, result))}</td>`;
                const pinned = this.isTargetPinned(target.object) ? ' todo-target-pinned' : '';
                return `
                    <tr class="todo-year-row" data-target-id="${HtmlUtils.escapeHtml(target.object)}">
                        <th class="todo-year-name" scope="row"><span class="todo-year-target${pinned}" title="${this.yearTargetTitle(target)}">${this.yearTargetLabel(target)}</span></th>
                        ${cells}
                    </tr>`;
            }).join('');
            return `
                <tbody>
                    <tr><th class="todo-year-group" colspan="${months.length + 1}" scope="rowgroup">${group.title}</th></tr>
                    ${rows}
                    ${this.planetsYearUnplaced(group, months.length + 1)}
                </tbody>`;
        }).join('');
        return this.yearChart('todo_planetsChart', months, body);
    },

    /** Planets' Year list: each object's best night, how it's seen then, and how far */
    planetsYearList(groups) {
        const body = groups.map(group => {
            const rows = group.entries.map(({ target, result }) => {
                const id = HtmlUtils.escapeHtml(target.object);
                const pinned = this.isTargetPinned(target.object) ? ' todo-target-pinned' : '';
                const name = `<td class="todo-year-name"><a href="#" class="todo-target-link${pinned}" data-target-id="${id}" title="${this.yearTargetTitle(target)}">${this.yearTargetLabel(target)}</a></td>`;
                if (!result.bestDate) {
                    return `<tr>${name}<td class="todo-year-missing" colspan="3">${HtmlUtils.escapeHtml(this.planetsYearMissing(target, result))}</td></tr>`;
                }
                return `
                    <tr>
                        ${name}
                        <td>${this.planetsYearDate(result.bestDate)}</td>
                        <td>${this.planetsYearSeen(result)}</td>
                        <td>${result.distance.toFixed(2)} AU</td>
                    </tr>`;
            }).join('');
            return `
                <tbody>
                    <tr><th class="todo-year-group" colspan="4" scope="rowgroup">${group.title}</th></tr>
                    ${rows}
                    ${this.planetsYearUnplaced(group, 4)}
                </tbody>`;
        }).join('');
        return `
            <div class="todo-type-card">
                <table class="todo-year-list">
                    <thead>
                        <tr>
                            <th class="todo-year-name">Object</th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="todo_planetsBestNight">Best Night</span></th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="todo_planetsSeen">Seen</span></th>
                            <th><span class="tooltip-host has-tip" data-tooltip-key="todo_planetsDistance">Distance</span></th>
                        </tr>
                    </thead>
                    ${body}
                </table>
            </div>
        `;
    },

    /**
     * Work out the selected night's dusk, dawn, and each target's rise time
     * into riseTimeData, or say in nightMessage why it can't be done
     */
    calculateNight() {
        this.riseTimeData = null;
        this.nightMessage = null;
        const toDoTargets = ToDoManager.getToDoTargets();

        // Get selected location
        const locationName = SettingsManager.getSelectedLocation();
        if (!locationName) {
            this.nightMessage = `
            <div class="todo-empty-message">
                <p class="todo-empty-title">   No location selected</p>
                <p>Please select an observer location from the sidebar to calculate rise times.</p>
            </div>
        `;
            return;
        }

        const location = DataManager.getLocation(locationName);
        if (!location) {
            this.nightMessage = `
            <div class="todo-empty-message">
                <p class="todo-empty-title">⚠️ Location not found</p>
            </div>
        `;
            return;
        }

        // Dusk and dawn of the selected night
        const night = this.selectedNoon();
        const isDST = SettingsManager.isDSTOnDate(night, location);

        // The darkest window there is, as the Optimizer and Sequence
        // Planner use (Issues #376, #384)
        const darkWindow = findDarkestWindow(night, location.latitude, location.longitude, location.timezone, isDST);
        if (!darkWindow) {
            this.nightMessage = `
            <div class="todo-empty-message">
                <p class="todo-empty-title">⚠️ The sun doesn't set</p>
                <p>At this location and date, the sun doesn't set, so there's no night to show.</p>
            </div>
        `;
            return;
        }
        const { duskJD, dawnJD, darkness } = darkWindow;

        const minAltitude = SettingsManager.getGlobalMinAltitude();
        const minDarkHours = APP_CONFIG.MIN_CONTINUOUS_DARK_HOURS;
        const observable = [];
        const notObservable = [];

        const nightSamples = getNightSamples(duskJD, dawnJD, location.longitude);

        // A minor planet's orbit is fetched when missing or a week old, and
        // the night worked out again with it (Issue #462 step 2)
        MinorPlanetOrbits.refresh(toDoTargets).then(fetched => {
            if (fetched && App.currentView === this) this.renderToDoList();
        });

        // Calculate rise/set times for each target
        toDoTargets.forEach(target => {
            // A planet or minor planet where it is at each time (Issue #462 step 2)
            const position = MinorPlanetOrbits.positionOf(target, location);
            // A minor planet with no orbit: listed as not observable, saying why
            if (!position) {
                notObservable.push({
                    target: target, position: null, riseJD: dawnJD, setJD: dawnJD, riseTime: 'N/A', setTime: 'N/A',
                    timesText: MinorPlanetOrbits.noPositionText(target), darkHours: 0, isCircumpolar: false
                });
                return;
            }

            // Clearing the horizon profile too, as Daily Visibility does with Horizon ticked (Issue #375)
            // The longest stretch in the night, as the Optimizer and Daily Visibility take it (Issue #380)
            const { riseJD, setJD } = findLongestNightVisibility(duskJD, dawnJD, position.ra, position.dec,
                                                  location.latitude, location.longitude, minAltitude, location.horizon);

            // Never below minAltitude, from its lower culmination (Issue #375);
            // a moving target's Dec at the middle of the night
            const dec = positionAt(position.ra, position.dec, (duskJD + dawnJD) / 2).dec;
            const isCircumpolar = getLowestAltitude(dec, location.latitude) >= minAltitude;

            // Longest unbroken stretch above altitude in darkness
            const darkHours = getHoursAboveAltitude(nightSamples, position.ra, position.dec, location.latitude, minAltitude,
                                                    location.horizon).longestHours;

            // Format rise/set times
            let riseTimeStr = 'N/A';
            let setTimeStr = 'N/A';

            if (isCircumpolar) {
                riseTimeStr = 'Circumpolar';
                setTimeStr = 'Circumpolar';
            } else {
                if (riseJD) {
                    riseTimeStr = TimeUtils.formatLocalTime(jdToDate(riseJD), location);
                }
                if (setJD) {
                    setTimeStr = TimeUtils.formatLocalTime(jdToDate(setJD), location);
                }
            }

            const targetInfo = {
                target: target,
                position: position,
                riseJD: riseJD || duskJD,
                setJD: setJD || dawnJD,
                riseTime: riseTimeStr,
                setTime: setTimeStr,
                timesText: `Rise: ${riseTimeStr}, Set: ${setTimeStr}`,
                darkHours: darkHours,
                isCircumpolar: isCircumpolar
            };

            // Circumpolar too: a night under minDarkHours suits no target (Issue #375)
            if (darkHours >= minDarkHours) {
                observable.push(targetInfo);
            } else {
                notObservable.push(targetInfo);
            }
        });

        // Sort observable targets: circumpolar first, then by rise time
        observable.sort((a, b) => {
            if (a.isCircumpolar && !b.isCircumpolar) return -1;
            if (!a.isCircumpolar && b.isCircumpolar) return 1;
            return a.riseJD - b.riseJD;
        });

        // Sort not observable by rise time
        notObservable.sort((a, b) => a.riseJD - b.riseJD);

        // Store data for chart view
        this.riseTimeData = {
            observable: observable,
            notObservable: notObservable,
            duskJD: duskJD,
            dawnJD: dawnJD,
            darkness: darkness,
            location: location
        };
    },

    /**
     * Render To Do list sorted by rise time on the selected night
     */
    renderByRiseTime() {
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;

        if (ToDoManager.getToDoTargets().length === 0) {
            todoContainer.innerHTML = this.getEmptyMessage();
            return;
        }

        if (!this.riseTimeData) {
            todoContainer.innerHTML = this.nightMessage;
            return;
        }

        // Render based on view mode
        if (this.riseTimeViewMode === 'chart') {
            this.renderRiseTimeChart();
        } else {
            this.renderRiseTimeList();
        }
    },

    /**
     * Render rise time data as a list
     */
    renderRiseTimeList() {
        this.updateToggleButtonText();
        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer || !this.riseTimeData) return;

        const { observable, notObservable } = this.riseTimeData;

        let html = '';

        // Build observable targets
        if (observable.length > 0) {
            const targets = observable.map((info) => {
                const commonNames = this.getCommonNames(info.target.common);
                const typeDisplay = OBJECT_TYPES[info.target.type] || info.target.type || '';
                const typePart = typeDisplay ? ` ${typeDisplay}` : '';
                const displayName = commonNames ? `${info.target.object}${typePart} (${commonNames})` : `${info.target.object}${typePart}`;

                const isPinned = this.isTargetPinned(info.target.object);
                const pinIcon = isPinned ? '📌 ' : '';
                const pinnedClass = isPinned ? ' todo-target-pinned' : '';
                const status = this.getImagingStatus(info.target.object);
                const icon = this.IMAGING_STATUS_ICONS[status];

                return `
        <span class="todo-target-item">
            <a href="#" class="todo-target-link${pinnedClass}" data-target-id="${HtmlUtils.escapeHtml(info.target.object)}">
                ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)}${TargetNotesView.markerHtml(info.target)} - ${info.timesText}
            </a>
            <button class="btn-remove-todo" data-target-id="${HtmlUtils.escapeHtml(info.target.object)}">
                Remove
            </button>
        </span>
    `;
            });

            html += this.buildCard(`Observable (${observable.length})`, null, targets.join(''), true, 'todo_observable');
        }

        // Build not observable targets
        if (notObservable.length > 0) {
            const targets = notObservable.map((info) => {
                const commonNames = this.getCommonNames(info.target.common);
                const typeDisplay = OBJECT_TYPES[info.target.type] || info.target.type || '';
                const typePart = typeDisplay ? ` ${typeDisplay}` : '';
                const displayName = commonNames ? `${info.target.object}${typePart} (${commonNames})` : `${info.target.object}${typePart}`;

                const isPinned = this.isTargetPinned(info.target.object);
                const pinIcon = isPinned ? '📌 ' : '';
                const pinnedClass = isPinned ? ' todo-target-pinned' : '';
                const status = this.getImagingStatus(info.target.object);
                const icon = this.IMAGING_STATUS_ICONS[status];

                return `
        <span class="todo-target-item">
            <a href="#" class="todo-target-link${pinnedClass}" data-target-id="${HtmlUtils.escapeHtml(info.target.object)}">
                ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)}${TargetNotesView.markerHtml(info.target)} - ${info.timesText}
            </a>
            <button class="btn-remove-todo" data-target-id="${HtmlUtils.escapeHtml(info.target.object)}">
                Remove
            </button>
        </span>
    `;
            });

            html += this.buildCard(`Not Observable (${notObservable.length})`, null, targets.join(''), true, 'todo_notObservable');
        }

        todoContainer.innerHTML = html;
        this.attachEventListeners();
    },

    /**
     * Render rise time data as a Gantt chart: the grouped chart with no
     * group labels, in rise order (Issue #335)
     */
    renderRiseTimeChart() {
        this.renderGroupedChart((this.riseTimeData?.observable ?? []).map(info => ({ isLabel: false, target: info.target })));
    },

    // The bar chart's measures, in pixels
    BAR_CHART: { maxWidth: 1000, sideRoom: 80, rowHeight: 40, labelRowHeight: 24, headerHeight: 60, padding: 20 },

    /** How wide the night is drawn in the card a bar chart's canvas is in */
    barChartWidth(canvas) {
        const card = canvas.closest('.todo-chart-rows');
        return Math.min(card.clientWidth - this.BAR_CHART.sideRoom, this.BAR_CHART.maxWidth);
    },

    /**
     * Render the Gantt chart for every sort: Type and Best Month rows come
     * with group labels, Rise Time rows without
     * @param {Array} rows - Array of { isLabel, label } or { isLabel, target } objects
     */
    renderGroupedChart(rows) {
        this.updateToggleButtonText();

        const todoContainer = document.getElementById('todo-container');
        if (!todoContainer) return;
        if (!this.riseTimeData) {
            todoContainer.innerHTML = this.nightMessage;
            return;
        }

        const { duskJD, dawnJD, location } = this.riseTimeData;
        const minAltitude = SettingsManager.getGlobalMinAltitude();

        // Filter rows to only include label rows and observable targets
        const observableObjects = new Set(this.riseTimeData.observable.map(o => o.target.object));
        const filteredRows = rows.filter(row => row.isLabel || observableObjects.has(row.target.object));

        // Drop label rows that have no observable targets after them
        const cleanRows = [];
        for (let i = 0; i < filteredRows.length; i++) {
            const row = filteredRows[i];
            if (row.isLabel) {
                const nextTarget = filteredRows.slice(i + 1).find(r => !r.isLabel);
                const nextLabel = filteredRows.slice(i + 1).find(r => r.isLabel);
                if (nextTarget && (!nextLabel || filteredRows.indexOf(nextTarget) < filteredRows.indexOf(nextLabel))) {
                    cleanRows.push(row);
                }
            } else {
                cleanRows.push(row);
            }
        }

        if (cleanRows.filter(r => !r.isLabel).length === 0) {
            todoContainer.innerHTML = `
                <div class="todo-empty-message">
                    <p class="todo-empty-title">📋 No observable targets</p>
                    <p>No targets are above ${minAltitude}° for ${APP_CONFIG.MIN_CONTINUOUS_DARK_HOURS} hours of darkness.</p>
                </div>
            `;
            return;
        }

        // The header is a canvas of its own, which stays in view as the rows
        // scroll under it (Issue #546)
        todoContainer.innerHTML = `
            <div>
                <div class="todo-chart-header">
                    <div class="todo-chart-top"><canvas id="todo-rise-header"></canvas></div>
                </div>
                <div class="todo-chart-rows"><canvas id="todo-rise-chart"></canvas></div>
            </div>
        `;

        const canvas = document.getElementById('todo-rise-chart');
        if (!canvas) return;

        const header = document.getElementById('todo-rise-header');
        const { rowHeight, labelRowHeight, headerHeight, padding } = this.BAR_CHART;
        // The heights first: with them the view has its scroll bar, which the
        // width allows for, and keeps its place. Label rows are shorter
        header.height = padding + headerHeight;
        canvas.height = padding + cleanRows.reduce((h, row) => h + (row.isLabel ? labelRowHeight : rowHeight), 0);
        const chartWidth = this.barChartWidth(canvas);
        const totalWidth = chartWidth + padding * 2;
        header.width = totalWidth;
        canvas.width = totalWidth;
        const ctx = canvas.getContext('2d');

        const styles = getComputedStyle(document.documentElement);
        const bgColor = styles.getPropertyValue('--card-bg').trim();
        const textColor = styles.getPropertyValue('--text-color').trim();
        const textSecondary = styles.getPropertyValue('--text-secondary').trim();
        const borderColor = styles.getPropertyValue('--border-color').trim();
        // The bars' colours and the text drawn on them, from the theme (Issue #418)
        const barColors = {
            bar: styles.getPropertyValue('--todo-bar').trim(),
            pinned: styles.getPropertyValue('--todo-bar-pinned').trim(),
            text: styles.getPropertyValue('--todo-chart-text').trim(),
            labelBand: styles.getPropertyValue('--todo-chart-label-band').trim(),
            midnightLine: styles.getPropertyValue('--todo-midnight-line').trim(),
            hourLine: styles.getPropertyValue('--todo-hour-line').trim()
        };

        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const chartLeft = padding;
        const hourLines = this.hourLines(duskJD, dawnJD, location);
        this._drawChartHeader(header, { chartLeft, chartWidth, hourLines, bgColor, textColor, textSecondary });

        // Reset hit regions for click handling
        this._chartHitRegions = [];

        // Draw rows
        let currentY = 0;

        cleanRows.forEach(row => {
            if (row.isLabel) {
                // Label row — just text, no bar
                ctx.fillStyle = textSecondary;
                ctx.font = `bold ${SettingsManager.scaledPx(14)}px sans-serif`;
                ctx.textAlign = 'left';
                ctx.fillText(row.label.toUpperCase(), chartLeft + 5, currentY + 18);
                currentY += labelRowHeight;
                return;
            }

            // Target row — find rise time data
            const info = this.riseTimeData.observable.find(o => o.target.object === row.target.object);
            if (!info) { currentY += rowHeight; return; }

            const y = currentY;
            this._drawTargetBar(ctx, info, y, { chartLeft, chartWidth, rowHeight, hourLines, duskJD, dawnJD, location, barColors });

            // Row separator
            ctx.strokeStyle = borderColor;
            ctx.lineWidth = 0.5;
            ctx.globalAlpha = 0.3;
            ctx.beginPath();
            ctx.moveTo(padding, y + rowHeight);
            ctx.lineTo(totalWidth - padding, y + rowHeight);
            ctx.stroke();
            ctx.globalAlpha = 1.0;

            currentY += rowHeight;
        });

        // Attach canvas click handler
        if (this._canvasClickHandler) {
            canvas.removeEventListener('click', this._canvasClickHandler);
        }
        this._canvasClickHandler = (e) => {
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;
            const cx = (e.clientX - rect.left) * scaleX;
            const cy = (e.clientY - rect.top) * scaleY;
            const hit = this._chartHitRegions.find(r => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
            if (hit) this.selectTarget(hit.targetId);
        };
        canvas.addEventListener('click', this._canvasClickHandler);
    },

    /**
     * Draw the bar chart's header on its canvas: the night, the minimum
     * altitude, dusk and dawn, and each hour line's time over the line
     */
    _drawChartHeader(canvas, { chartLeft, chartWidth, hourLines, bgColor, textColor, textSecondary }) {
        const { duskJD, dawnJD, darkness, location } = this.riseTimeData;
        const { headerHeight, padding } = this.BAR_CHART;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const chartRight = chartLeft + chartWidth;
        const chartCenter = chartLeft + chartWidth / 2;
        // Each time in the offset in force at that instant, not the night's (Issue #335)
        const duskTime = TimeUtils.formatLocalTime(jdToDate(duskJD), location);
        const dawnTime = TimeUtils.formatLocalTime(jdToDate(dawnJD), location);

        ctx.fillStyle = textColor;
        ctx.font = `bold ${SettingsManager.scaledPx(14)}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText('Dusk', chartLeft + 5, padding + 15);
        ctx.textAlign = 'right';
        ctx.fillText('Dawn', chartRight - 5, padding + 15);
        ctx.font = `${SettingsManager.scaledPx(14)}px sans-serif`;
        ctx.fillText(dawnTime, chartRight - 5, padding + 35);
        ctx.textAlign = 'left';
        ctx.fillText(duskTime, chartLeft + 5, padding + 35);

        const dateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        const formattedDate = this.selectedNoon().toLocaleDateString('en-US', dateOptions);

        ctx.font = '0.9rem sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${formattedDate}  •  Minimum altitude: ${SettingsManager.getGlobalMinAltitude()}°`, chartCenter, padding + 15);
        // Says so when dusk and dawn aren't the astronomical ones
        const { note } = DARK_WINDOWS[darkness];
        if (note) ctx.fillText(note, chartCenter, padding + 35);

        ctx.font = `${SettingsManager.scaledPx(12)}px sans-serif`;
        for (const line of hourLines) {
            ctx.fillStyle = line.isMidnight ? textColor : textSecondary;
            ctx.fillText(line.label, chartLeft + chartWidth * line.fraction, padding + headerHeight - 5);
        }
    },

    /**
     * Draw one target's bar in a chart row starting at y: altitude graph,
     * hour lines, rise and set times, imaging status, and label
     * (Issue #335)
     */
    _drawTargetBar(ctx, info, y, { chartLeft, chartWidth, rowHeight, hourLines, duskJD, dawnJD, location, barColors }) {
        const startJD = Math.max(info.riseJD, duskJD);
        const endJD = Math.min(info.setJD, dawnJD);
        if (endJD > startJD) {
            const barStartFraction = (startJD - duskJD) / (dawnJD - duskJD);
            const barEndFraction = (endJD - duskJD) / (dawnJD - duskJD);
            const barX = chartLeft + chartWidth * barStartFraction;
            const barWidth = chartWidth * (barEndFraction - barStartFraction);
            const barY = y + 5;
            const barHeight = 30;

            // Store hit region for click handling
            this._chartHitRegions.push({ x: barX, y: barY, w: barWidth, h: barHeight, targetId: info.target.object });

            const isPinned = this.isTargetPinned(info.target.object);
            const barColor = isPinned ? barColors.pinned : barColors.bar;

            ctx.fillStyle = barColor;
            ctx.globalAlpha = 0.7;
            ctx.fillRect(barX, barY, barWidth, barHeight);
            ctx.globalAlpha = 1.0;

            ctx.strokeStyle = barColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(barX, barY, barWidth, barHeight);

            // Draw altitude graph inside bar
            if (info.position) this.drawAltitudeGraph(ctx, info.position, { barX, barY, barWidth, barHeight, chartLeft, chartWidth, duskJD, dawnJD, location });

            // Over the graph and under the texts (Issue #525)
            for (const { fraction, isMidnight } of hourLines) {
                const x = chartLeft + chartWidth * fraction;
                ctx.strokeStyle = isMidnight ? barColors.midnightLine : barColors.hourLine;
                ctx.lineWidth = isMidnight ? APP_CONFIG.TODO_MIDNIGHT_LINE_WIDTH : APP_CONFIG.TODO_HOUR_LINE_WIDTH;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + rowHeight);
                ctx.stroke();
            }

            ctx.font = `${SettingsManager.scaledPx(12)}px sans-serif`;

            let labelX = barX + 5;
            if (info.riseJD >= duskJD) {
                ctx.textAlign = 'left';
                this._drawBackedText(ctx, info.riseTime, barX + 5, barY + 20, barColors);
                labelX = barX + 5 + ctx.measureText(info.riseTime).width + 30;
            } else {
                labelX = barX + 30;
            }

            // Draw imaging status indicator as canvas circle
            const status = this.getImagingStatus(info.target.object);
            const circleR = 7;
            const circleX = labelX + circleR;
            const circleY = barY + 16;

            ctx.beginPath();
            ctx.arc(circleX, circleY, circleR, 0, Math.PI * 2);
            if (status === 'complete') {
                ctx.fillStyle = barColors.text;
                ctx.fill();
            } else if (status === 'active') {
                ctx.strokeStyle = barColors.text;
                ctx.lineWidth = 1.5;
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(circleX, circleY, circleR, -Math.PI * 0.5, Math.PI * 0.5);
                ctx.lineTo(circleX, circleY);
                ctx.closePath();
                ctx.fillStyle = barColors.text;
                ctx.fill();
            } else {
                ctx.strokeStyle = barColors.text;
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }
            const statusWidth = circleR * 2 + 6;

            ctx.font = `bold ${SettingsManager.scaledPx(13)}px sans-serif`;
            ctx.textAlign = 'left';
            const chartTypeDisplay = OBJECT_TYPES[info.target.type] || info.target.type || '';
            // The pin marks a pinned bar, not its color alone (Issue #325)
            const pinIcon = isPinned ? '📌 ' : '';
            const chartLabel = chartTypeDisplay
                ? `${pinIcon}${info.target.object} ${chartTypeDisplay}`
                : `${pinIcon}${info.target.object}`;
            this._drawBackedText(ctx, chartLabel, labelX + statusWidth, barY + 20, barColors);
            const markerX = labelX + statusWidth + ctx.measureText(chartLabel).width + 8;
            TargetNotesView.drawMarker(ctx, info.target, markerX, barY + 8, barColors);

            if (info.setJD <= dawnJD) {
                ctx.font = `${SettingsManager.scaledPx(12)}px sans-serif`;
                ctx.textAlign = 'right';
                this._drawBackedText(ctx, info.setTime, barX + barWidth - 5, barY + 20, barColors);
            }
        }
    },

    /**
     * Draw text on a chart bar over a translucent dark band, so it reads on
     * any bar color, in the context's font and alignment ('left' or 'right')
     */
    _drawBackedText(ctx, text, x, y, barColors) {
        const pad = 3;
        const width = ctx.measureText(text).width;
        const left = ctx.textAlign === 'right' ? x - width : x;
        ctx.fillStyle = barColors.labelBand;
        ctx.fillRect(left - pad, y - 13, width + pad * 2, 16);
        ctx.fillStyle = barColors.text;
        ctx.fillText(text, x, y);
    },

    /**
     * Draw altitude graph inside a chart bar for a target, on the row's
     * time scale: the bar shows its part of the night's curve (Issue #525)
     * @param {CanvasRenderingContext2D} ctx
     * @param {Object} position - { ra, dec }, or a moving target's track (getTargetPosition)
     * @param {number} barX - left edge of bar in canvas pixels
     * @param {number} barY - top edge of bar in canvas pixels
     * @param {number} barWidth - width of bar in canvas pixels
     * @param {number} barHeight - height of bar in canvas pixels
     * @param {number} chartLeft - dusk in canvas pixels
     * @param {number} chartWidth - dusk to dawn in canvas pixels
     * @param {number} duskJD - start of window (JD)
     * @param {number} dawnJD - end of window (JD)
     * @param {Object} location - location object with latitude, longitude
     */
    drawAltitudeGraph(ctx, position, { barX, barY, barWidth, barHeight, chartLeft, chartWidth, duskJD, dawnJD, location }) {
        const samplePoints = APP_CONFIG.TODO_ALTITUDE_SAMPLE_POINTS;
        const style = APP_CONFIG.TODO_ALTITUDE_GRAPH_STYLE;
        const alpha = APP_CONFIG.TODO_ALTITUDE_GRAPH_ALPHA;
        const lineWidth = APP_CONFIG.TODO_ALTITUDE_GRAPH_LINE_WIDTH;

        const cssStyles = getComputedStyle(document.documentElement);
        const graphColor = cssStyles.getPropertyValue('--todo-altitude-graph-color').trim();

        // Sample altitude across dusk-dawn window
        const points = [];
        for (let i = 0; i <= samplePoints; i++) {
            const jd = duskJD + (i / samplePoints) * (dawnJD - duskJD);
            const alt = getAltitude(jd, position.ra, position.dec, location.latitude, location.longitude);
            // Map alt 0-90 to bar coordinates (bottom to top of bar)
            const clampedAlt = Math.max(0, Math.min(90, alt));
            const px = chartLeft + (i / samplePoints) * chartWidth;
            const py = barY + barHeight - (clampedAlt / 90) * barHeight;
            points.push({ px, py });
        }

        ctx.save();
        // Clip to bar bounds so graph doesn't bleed outside
        ctx.beginPath();
        ctx.rect(barX, barY, barWidth, barHeight);
        ctx.clip();

        ctx.globalAlpha = alpha;

        if (style === 'fill') {
            ctx.beginPath();
            ctx.moveTo(points[0].px, barY + barHeight);
            points.forEach(p => ctx.lineTo(p.px, p.py));
            ctx.lineTo(points[points.length - 1].px, barY + barHeight);
            ctx.closePath();
            ctx.fillStyle = graphColor;
            ctx.fill();
            // Outline — fully opaque for contrast
            ctx.globalAlpha = 1.0;
            ctx.beginPath();
            points.forEach((p, i) => i === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py));
            ctx.strokeStyle = graphColor;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        } else {
            ctx.beginPath();
            points.forEach((p, i) => i === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py));
            ctx.strokeStyle = graphColor;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        }

        ctx.restore();
    },


    /**
     * Attach event listener to chart toggle button
     */
    attachChartToggle() {
        const toggleBtn = document.getElementById('toggle-rise-chart');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                this.riseTimeViewMode = this.riseTimeViewMode === 'list' ? 'chart' : 'list';
                this.updateToggleButton();
                this.renderToDoList();
            });
        }
    },


    /**
     * Build a card for a group of targets
     */
    buildCard(title, targets, customContent = null, showType = false, tooltipKey = null) {
        let content;

        if (customContent) {
            // Use provided HTML content (for rise time view)
            content = customContent;
        } else {
            // Generate from targets array (for type/month views)
            content = targets.map((target) => {
                const commonNames = this.getCommonNames(target.common);
                const typeDisplay = showType ? (OBJECT_TYPES[target.type] || target.type || '') : '';
                const typePart = typeDisplay ? ` ${typeDisplay}` : '';
                const displayName = commonNames ? `${target.object}${typePart} (${commonNames})` : `${target.object}${typePart}`;
                const status = this.getImagingStatus(target.object);
                const icon = this.IMAGING_STATUS_ICONS[status];
                const isPinned = this.isTargetPinned(target.object);
                const pinIcon = isPinned ? '📌 ' : '';
                const pinnedClass = isPinned ? ' todo-target-pinned' : '';

                return `
                    <span class="todo-target-item">
                        <a href="#" class="todo-target-link${pinnedClass}" data-target-id="${HtmlUtils.escapeHtml(target.object)}">
                            ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)}${TargetNotesView.markerHtml(target)}
                        </a>
                        <button class="btn-remove-todo" data-target-id="${HtmlUtils.escapeHtml(target.object)}">
                            Remove
                        </button>
                    </span>
                `;
            }).join('');
        }

        return `
            <div class="todo-type-card">
                ${tooltipKey
                    ? `<h3><span class="tooltip-host has-tip" data-tooltip-key="${tooltipKey}">${title}</span></h3>`
                    : `<h3>${title}</h3>`}
                <div class="todo-targets">
                    ${content}
                </div>
            </div>
        `;
    },

    /**
     * Get empty list message
     */
    getEmptyMessage() {
        return `
            <div class="todo-empty-message">
                <p class="todo-empty-title">📋 Your To Do List is empty</p>
                <p>Add targets from the Target Selection view to start building your imaging list.</p>
            </div>
        `;
    },

    /**
     * Get first two common names
     */
    getCommonNames(commonField) {
        if (!commonField) return '';

        const names = commonField.split(',').map(n => n.trim());
        if (names.length <= 2) {
            return names.join(', ');
        }
        return names.slice(0, 2).join(', ');
    },

    /**
     * Update toggle button text based on current view mode
     */
    updateToggleButtonText() {
        const toggleBtn = document.getElementById('toggle-rise-chart');
        if (toggleBtn) {
            toggleBtn.textContent = this.riseTimeViewMode === 'list' ? '📊 Chart' : '📝 List';
        }
    },

    /**
     * Set the current target — shared by list link clicks and canvas bar clicks
     * @param {string} targetId
     */
    selectTarget(targetId) {
        const target = DataManager.getTarget(targetId);
        if (target) {
            VisibilityTargets.select(target);
        }
    },

    /**
     * Attach event listeners to target links and remove buttons
     */
    attachEventListeners() {
        // Target links
        document.querySelectorAll('.todo-target-link').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                this.selectTarget(link.dataset.targetId);
            });
        });

        // Remove buttons
        document.querySelectorAll('.btn-remove-todo').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const targetId = btn.dataset.targetId;
                await ToDoManager.removeFromToDoList(targetId);
                UIManager.markDataChanged();
                UIManager.showToast(`Removed ${targetId} from To Do List`, 'success');
            });
        });
    },

    /**
     * Cleanup when view is destroyed
     */
    destroy() {
        this._sizeObserver?.disconnect();
        this._sizeObserver = null;
        if (this._pinnedTargetsHandler) {
            document.removeEventListener('pinned-targets-updated', this._pinnedTargetsHandler);
            this._pinnedTargetsHandler = null;
        }
        if (this._todoUpdatedHandler) {
            document.removeEventListener('todo-list-updated', this._todoUpdatedHandler);
            this._todoUpdatedHandler = null;
        }
        if (this._locationChangedHandler) {
            document.removeEventListener('selected-location-changed', this._locationChangedHandler);
            this._locationChangedHandler = null;
        }
        if (this._minAltitudeChangedHandler) {
            document.removeEventListener('min-altitude-changed', this._minAltitudeChangedHandler);
            this._minAltitudeChangedHandler = null;
        }
        if (this._appearanceHandler) {
            document.removeEventListener('appearance-changed', this._appearanceHandler);
            document.removeEventListener('target-notes-updated', this._appearanceHandler);
            this._appearanceHandler = null;
        }
    },

    // -------------------------------------------------------------------------
    // Imaging status (issue #143)
    // -------------------------------------------------------------------------

    // SVG circle icons for imaging status
    IMAGING_STATUS_ICONS: {
        none:     '<svg width="16" height="16" viewBox="0 0 12 12" style="vertical-align:middle;margin-right:4px"><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
        active:   '<svg width="16" height="16" viewBox="0 0 12 12" style="vertical-align:middle;margin-right:4px"><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 1 A5 5 0 0 1 6 11 Z" fill="currentColor"/></svg>',
        complete: '<svg width="16" height="16" viewBox="0 0 12 12" style="vertical-align:middle;margin-right:4px"><circle cx="6" cy="6" r="5" fill="currentColor" stroke="currentColor" stroke-width="1.5"/></svg>'
    },

    /**
     * Get imaging status for a target object name, from the projects that
     * name it by any of its designations (Issue #517).
     * Returns 'complete', 'active', or 'none'.
     * Requires loadImagingProjects() to have run.
     */
    getImagingStatus(targetObject) {
        const projects = this._projectsByDesignation?.get(targetObject);
        if (!projects) return 'none';
        return [...projects].some(p => p.status === 'Completed') ? 'complete' : 'active';
    },

    /**
     * Load imaging projects, by designation, into cache for status lookups.
     * Call once per render cycle.
     */
    async loadImagingProjects() {
        try {
            this._projectsByDesignation = ImagingLogManager.projectsByDesignation(await ImagingLogManager.getAllProjects());
        } catch (e) {
            console.error('Failed to load imaging projects for their status:', e);
            this._projectsByDesignation = new Map();
        }
    }

};
