/**
 * close-pass-view.js
 * The Utilities view's Close Passes card (Issue #473): the sidebar's
 * location, the Visible only, separation and look-ahead choices, the
 * search with its progress, and the report, with Save PDF, whose rows open
 * the Viewfinder on the pass. The choices and the last report are kept
 * until the app closes.
 */

const ClosePassView = {
    separationArcmin: APP_CONFIG.CLOSE_PASS_DEFAULT_SEPARATION_ARCMIN,
    lookAheadNights: APP_CONFIG.CLOSE_PASS_DEFAULT_LOOK_AHEAD_NIGHTS,
    visibleOnly: true,
    // The last search's passes and what it was asked: { passes, sepArcmin,
    // nights, visibleOnly, minAltitude, date, locationName, location, leftOut }
    report: null,
    _search: null,      // the AbortController of a search under way
    _locationHandler: null,

    /** Wire the card's controls and show the last report */
    init() {
        const card = document.getElementById('utilities-close-passes');
        if (!card) return;

        this._fillDropdown('close-pass-separation', APP_CONFIG.CLOSE_PASS_SEPARATIONS_ARCMIN.map(arcmin =>
            ({ value: arcmin, label: this.formatArcmin(arcmin) })), this.separationArcmin,
            value => { this.separationArcmin = value; });
        this._fillDropdown('close-pass-look-ahead', APP_CONFIG.CLOSE_PASS_LOOK_AHEADS.map(({ label, nights }) =>
            ({ value: nights, label })), this.lookAheadNights,
            value => { this.lookAheadNights = value; });

        this._showLocation();
        this._locationHandler = () => this._showLocation();
        document.addEventListener('selected-location-changed', this._locationHandler);

        const visible = document.getElementById('close-pass-visible-only');
        visible.checked = this.visibleOnly;
        visible.addEventListener('change', () => { this.visibleOnly = visible.checked; });

        document.getElementById('close-pass-find-btn').addEventListener('click', () => {
            if (this._search) this._search.abort();
            else this.find();
        });
        document.getElementById('close-pass-report').addEventListener('click', (e) => {
            if (e.target.closest('#close-pass-pdf-btn')) {
                if (this.report) ClosePassPdf.download(this.report);
                return;
            }
            const row = e.target.closest('tr[data-index]');
            if (!row) return;
            e.preventDefault();
            const pass = this.report?.passes[Number(row.dataset.index)];
            if (pass) FOVView.openOnPass(pass.a, pass.date, pass.jd);
        });

        this.renderReport();
    },

    /** A search under way stops with the view */
    destroy() {
        this._search?.abort();
        document.removeEventListener('selected-location-changed', this._locationHandler);
        this._locationHandler = null;
    },

    /** The sidebar's location, which the search uses */
    _showLocation() {
        const name = document.getElementById('close-pass-location-name');
        if (!name) return;
        const location = SettingsManager.getSelectedLocation();
        name.textContent = DataManager.getLocation(location) ? location : 'None';
    },

    /**
     * One of the card's dropdowns, its menu from the choices
     * @param {string} prefix - the dropdown's ID before -dropdown, -label, -menu
     * @param {Object[]} choices - [{ value (a number), label }]
     */
    _fillDropdown(prefix, choices, current, onChoose) {
        const dropdown = document.getElementById(`${prefix}-dropdown`);
        const label = document.getElementById(`${prefix}-label`);
        const menu = document.getElementById(`${prefix}-menu`);
        menu.innerHTML = '';
        choices.forEach(({ value, label: text }) => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.classList.toggle('selected', value === current);
            item.dataset.value = value;
            item.textContent = text;
            menu.appendChild(item);
        });
        label.textContent = choices.find(c => c.value === current)?.label ?? '';
        Dropdown.wire(dropdown, { label, markSelected: true, onSelect: item => onChoose(Number(item.dataset.value)) });
    },

    /** A separation in arcminutes as the card shows it: 5′, 1°, 1.5° */
    formatArcmin(arcmin) {
        return arcmin < 60 ? `${arcmin}′` : `${+(arcmin / 60).toFixed(2)}°`;
    },

    /** A pass's separation: arcminutes to a tenth under a degree, else degrees */
    formatSeparation(deg) {
        return deg < 1 ? `${(deg * 60).toFixed(1)}′` : `${deg.toFixed(2)}°`;
    },

    /** A target as the report names it: "NGC 2392 (Eskimo Nebula)" */
    targetName(target) {
        const common = target.common?.split(',')[0].trim();
        return common && common !== target.object ? `${target.object} (${common})` : target.object;
    },

    /**
     * Search with the card's choices from tonight, at the sidebar's
     * location. The desktop app first fetches minor planets' missing or
     * day-old orbits; a minor planet with no orbit is left out, and the
     * report says so.
     */
    async find() {
        const locationName = SettingsManager.getSelectedLocation();
        const location = DataManager.getLocation(locationName);
        if (!location) {
            UIManager.showToast('Choose a location first: Admin Tools → Manage Locations', 'warning');
            return;
        }
        const search = new AbortController();
        this._search = search;
        this._setRunning(true);

        const targets = DataManager.getTargets();
        const moving = targets.filter(t => !hasFixedPosition(t));
        if (window.__TAURI__) {
            this._showProgress(0, 'Fetching minor planet orbits…');
            await MinorPlanetOrbits.refresh(moving);
        }
        const movers = [];
        const leftOut = [];
        for (const target of moving) {
            const position = MinorPlanetOrbits.positionOf(target, location);
            if (position) movers.push({ target, track: position.ra });
            else leftOut.push(target);
        }

        const date = TimeUtils.getTonightString();
        const nights = this.lookAheadNights;
        const asked = {
            sepArcmin: this.separationArcmin,
            nights,
            visibleOnly: this.visibleOnly,
            minAltitude: SettingsManager.getGlobalMinAltitude(),
            date,
            locationName,
            location,
            leftOut
        };
        let passes = null;
        if (!search.signal.aborted) {
            passes = await ClosePassCalculations.find({
                movers,
                fixed: targets.filter(t => hasFixedPosition(t)),
                location,
                date,
                nights,
                separationDeg: asked.sepArcmin / 60,
                visibleOnly: asked.visibleOnly,
                minAltitude: asked.minAltitude,
                signal: search.signal,
                onProgress: fraction => this._showProgress(fraction,
                    `Night ${Math.min(nights, Math.ceil(fraction * nights))} of ${nights}`)
            });
        }

        this._search = null;
        this._setRunning(false);
        if (!passes) {
            UIManager.showToast('Close pass search stopped', 'info');
            return;
        }
        this.report = { ...asked, passes };
        this.renderReport();
    },

    /** Find becomes Stop while a search runs, and the progress shows */
    _setRunning(running) {
        const button = document.getElementById('close-pass-find-btn');
        if (!button) return;
        button.textContent = running ? 'Stop' : 'Find close passes';
        document.getElementById('close-pass-progress').hidden = !running;
        const pdf = document.getElementById('close-pass-pdf-btn');
        if (pdf) pdf.disabled = running;
        if (running) this._showProgress(0, '');
    },

    _showProgress(fraction, text) {
        const bar = document.getElementById('close-pass-progress-bar');
        const label = document.getElementById('close-pass-progress-text');
        if (!bar || !label) return;
        bar.style.width = `${(fraction * 100).toFixed(1)}%`;
        label.textContent = text;
    },

    /** The report's summary lines: what was searched, and what was left out */
    summary(report) {
        const lookAhead = APP_CONFIG.CLOSE_PASS_LOOK_AHEADS.find(l => l.nights === report.nights)?.label
            ?? `${report.nights} nights`;
        const count = report.passes.length;
        const lines = [
            `${count} close ${count === 1 ? 'pass' : 'passes'} within ${this.formatArcmin(report.sepArcmin)}, ` +
            `${lookAhead.toLowerCase()} from ${TimeUtils.formatDisplayDate(report.date)}, at ${report.locationName}` +
            (report.visibleOnly
                ? `; both objects visible (above ${report.minAltitude}° and the horizon profile, in darkness).`
                : '; visible or not.')
        ];
        if (report.leftOut.length) {
            lines.push(window.__TAURI__
                ? `Left out, no orbit: ${report.leftOut.map(t => this.targetName(t)).join(', ')}.`
                : 'Minor planets are left out: the web app can\'t fetch their orbits; the desktop app can.');
        }
        return lines;
    },

    /** One pass's cells as the report and its PDF show them */
    cells(pass, location) {
        return {
            night: TimeUtils.formatDisplayDate(pass.date),
            objects: `${this.targetName(pass.a)} – ${this.targetName(pass.b)}`,
            closest: this.formatSeparation(pass.separationDeg),
            time: TimeUtils.formatLocalTime(jdToDate(pass.jd), location),
            nights: pass.nights === 1 ? '1'
                : `${pass.nights}: ${TimeUtils.formatDisplayDate(pass.firstDate)} – ${TimeUtils.formatDisplayDate(pass.lastDate)}`,
            altitude: `${Math.round(pass.altitude)}°`,
            moon: `${Math.round(pass.moonIllumination)}%`,
            note: pass.notes.join(' ')
        };
    },

    /** The last report, with Save PDF by its first line, or nothing before the first search */
    renderReport() {
        const container = document.getElementById('close-pass-report');
        if (!container) return;
        if (!this.report) {
            container.innerHTML = '';
            return;
        }
        const escape = HtmlUtils.escapeHtml;
        const [first, ...rest] = this.summary(this.report).map(line => `<p class="close-pass-summary">${escape(line)}</p>`);
        const summary = `<div class="close-pass-report-head">${first}
                <button type="button" class="btn btn-secondary" id="close-pass-pdf-btn"${this._search ? ' disabled' : ''}>Save PDF</button>
            </div>${rest.join('')}`;
        if (!this.report.passes.length) {
            container.innerHTML = summary;
            return;
        }
        const rows = this.report.passes.map((pass, index) => {
            const c = this.cells(pass, this.report.location);
            const note = c.note
                ? `<span class="close-pass-note" title="${escape(c.note)}">⚠︎</span>`
                : '';
            return `<tr data-index="${index}">
                <td><a href="#" class="block-link close-pass-night">${escape(c.night)}</a></td>
                <td>${escape(c.objects)} ${note}</td>
                <td>${escape(c.closest)}</td>
                <td>${escape(c.time)}</td>
                <td>${escape(c.nights)}</td>
                <td>${escape(c.altitude)}</td>
                <td>${escape(c.moon)}</td>
            </tr>`;
        }).join('');
        container.innerHTML = `${summary}
            <table class="session-table close-pass-table">
                <thead><tr><th>Night</th><th>Objects</th><th>Closest</th><th>Time</th><th>Nights</th><th>Altitude</th><th>Moon</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
    }
};
