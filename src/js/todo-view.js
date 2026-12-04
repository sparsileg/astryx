/**
 * todo-view.js
 * View controller for To Do List
 */

const ToDoView = {
    showsTargetData: true,          // re-renders on targets-updated / best-months-updated
    container: null,
    currentSort: 'rise', // 'type', 'month', or 'rise'
    riseTimeViewMode: 'chart',  // 'list' or 'chart'
    selectedDate: null,         // YYYY-MM-DD night every sort uses; tonight on each visit
    riseTimeData: null,         // the selected night's dusk, dawn and rise times
    nightMessage: null,         // why riseTimeData couldn't be worked out (HTML)

    /**
     * Check if a target is pinned
     */
    isTargetPinned(targetObject) {
        const pinnedTargets = DataManager.getPinnedTargets();
        return pinnedTargets.some(pinned => pinned.name === targetObject);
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
        // it from the night already worked out (Issue #443)
        if (!this._appearanceHandler) {
            this._appearanceHandler = () => {
                if (document.getElementById('todo-rise-chart')) this.renderCurrentSort();
            };
            document.addEventListener('appearance-changed', this._appearanceHandler);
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
        [['todo-prev-week', -7], ['todo-prev-day', -1], ['todo-next-day', 1], ['todo-next-week', 7]].forEach(([id, days]) => {
            const button = document.getElementById(id);
            if (button) DateInput.attachStepButton(button, input, days, onDate);
        });
    },

    /**
     * Local noon on the selected date, which the night's calculations start from
     */
    selectedNoon() {
        const [year, month, day] = this.selectedDate.split('-').map(Number);
        return new Date(year, month - 1, day, 12, 0, 0);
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
        // Rise Time and every chart need the selected night
        if (this.currentSort === 'rise' || this.riseTimeViewMode === 'chart') {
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

        // A minor planet's orbit is fetched when missing or a day old, and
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
                ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)} - ${info.timesText}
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
                ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)} - ${info.timesText}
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

        const { duskJD, dawnJD, darkness, location } = this.riseTimeData;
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

        // Add canvas
        todoContainer.innerHTML = `
            <div class="todo-rise-chart-container">
                <canvas id="todo-rise-chart"></canvas>
            </div>
        `;

        const canvas = document.getElementById('todo-rise-chart');
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        const container = canvas.parentElement;
        const containerWidth = container.clientWidth;
        const maxChartWidth = 1000;
        const chartWidth = Math.min(containerWidth - 80, maxChartWidth);

        const rowHeight = 40;
        const labelRowHeight = 24;
        const headerHeight = 60;
        const padding = 20;

        // Calculate total height accounting for label rows being shorter
        const totalHeight = headerHeight + padding * 2 +
              cleanRows.reduce((h, row) => h + (row.isLabel ? labelRowHeight : rowHeight), 0);
        const totalWidth = chartWidth + padding * 2;

        canvas.width = totalWidth;
        canvas.height = totalHeight;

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
            labelBand: styles.getPropertyValue('--todo-chart-label-band').trim()
        };

        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, totalWidth, totalHeight);

        // Each time in the offset in force at that instant, not the night's (Issue #335)
        const duskTime = TimeUtils.formatLocalTime(jdToDate(duskJD), location);
        const dawnTime = TimeUtils.formatLocalTime(jdToDate(dawnJD), location);

        const chartLeft = padding;
        const chartRight = padding + chartWidth;
        const chartCenter = chartLeft + chartWidth / 2;

        // Header
        ctx.fillStyle = textColor;
        ctx.font = `bold ${SettingsManager.scaledPx(14)}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText('Dusk', chartLeft + 5, padding + 15);
        ctx.textAlign = 'right';
        ctx.fillText('Dawn', chartRight - 5, padding + 15);

        const dateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        const formattedDate = this.selectedNoon().toLocaleDateString('en-US', dateOptions);

        ctx.font = '0.9rem sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${formattedDate}  •  Minimum altitude: ${minAltitude}°`, chartCenter, padding + 15);
        const edges = DARK_WINDOWS[darkness];
        ctx.fillText(`${edges.dusk}: ${duskTime}  •  ${edges.dawn}: ${dawnTime}${edges.note ? `  •  ${edges.note}` : ''}`, chartCenter, padding + 35);

        // Reset hit regions for click handling
        this._chartHitRegions = [];

        // Draw rows
        let currentY = padding + headerHeight;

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
            this._drawTargetBar(ctx, info, y, { chartLeft, chartWidth, duskJD, dawnJD, location, barColors });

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
     * Draw one target's bar in a chart row starting at y: altitude graph,
     * rise and set times, imaging status, and label (Issue #335)
     */
    _drawTargetBar(ctx, info, y, { chartLeft, chartWidth, duskJD, dawnJD, location, barColors }) {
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
            if (info.position) this.drawAltitudeGraph(ctx, info.position, barX, barY, barWidth, barHeight, duskJD, dawnJD, location);

            ctx.fillStyle = barColors.text;
            ctx.font = `${SettingsManager.scaledPx(12)}px sans-serif`;

            let labelX = barX + 5;
            if (info.riseJD >= duskJD) {
                ctx.textAlign = 'left';
                ctx.fillText(info.riseTime, barX + 5, barY + 20);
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

            // Draw target label with dark backing for contrast
            ctx.font = `bold ${SettingsManager.scaledPx(13)}px sans-serif`;
            ctx.textAlign = 'left';
            const chartTypeDisplay = OBJECT_TYPES[info.target.type] || info.target.type || '';
            // The pin marks a pinned bar, not its color alone (Issue #325)
            const pinIcon = isPinned ? '📌 ' : '';
            const chartLabel = chartTypeDisplay
                ? `${pinIcon}${info.target.object} ${chartTypeDisplay}`
                : `${pinIcon}${info.target.object}`;
            const labelTextX = labelX + statusWidth;
            const labelTextY = barY + 20;
            const labelTextWidth = ctx.measureText(chartLabel).width;
            const backingPad = 3;
            ctx.fillStyle = barColors.labelBand;
            ctx.fillRect(labelTextX - backingPad, labelTextY - 13, labelTextWidth + backingPad * 2, 16);
            ctx.fillStyle = barColors.text;
            ctx.fillText(chartLabel, labelTextX, labelTextY);

            if (info.setJD <= dawnJD) {
                ctx.font = `${SettingsManager.scaledPx(12)}px sans-serif`;
                ctx.textAlign = 'right';
                ctx.fillText(info.setTime, barX + barWidth - 5, barY + 20);
            }
        }
    },

    /**
     * Draw altitude graph inside a chart bar for a target.
     * @param {CanvasRenderingContext2D} ctx
     * @param {Object} position - { ra, dec }, or a moving target's track (getTargetPosition)
     * @param {number} barX - left edge of bar in canvas pixels
     * @param {number} barY - top edge of bar in canvas pixels
     * @param {number} barWidth - width of bar in canvas pixels
     * @param {number} barHeight - height of bar in canvas pixels
     * @param {number} duskJD - start of window (JD)
     * @param {number} dawnJD - end of window (JD)
     * @param {Object} location - location object with latitude, longitude
     */
    drawAltitudeGraph(ctx, position, barX, barY, barWidth, barHeight, duskJD, dawnJD, location) {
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
            const px = barX + (i / samplePoints) * barWidth;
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
                            ${icon}${pinIcon}${HtmlUtils.escapeHtml(displayName)}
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
        const target = DataManager.getTargets().find(t => t.object === targetId);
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
     * Get imaging status for a target object name.
     * Returns 'complete', 'active', or 'none'.
     * Requires _imagingProjects to be loaded via loadImagingProjects().
     */
    getImagingStatus(targetObject) {
        if (!this._imagingProjects || this._imagingProjects.length === 0) return 'none';
        const matches = this._imagingProjects.filter(p =>
            p.targetDesignations && p.targetDesignations.some(d => d === targetObject)
        );
        if (matches.length === 0) return 'none';
        if (matches.some(p => p.status === 'Completed')) return 'complete';
        return 'active';
    },

    /**
     * Load imaging projects into cache for status lookups.
     * Call once per render cycle.
     */
    async loadImagingProjects() {
        try {
            this._imagingProjects = await ImagingLogManager.getAllProjects();
        } catch (e) {
            this._imagingProjects = [];
        }
    }

};
