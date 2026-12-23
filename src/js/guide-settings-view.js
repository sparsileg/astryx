/**
 * guide-settings-view.js
 * The Utilities view's Guide Settings card (Issue #507): the imaging
 * rig, its guide scope and guide camera (filled in from the telescope's
 * guide gear, and changeable), the guide camera's binning, the guide rate
 * and the mount; the night at the sidebar's location and the pinned
 * targets; and the starting points GuideSettingsCalculations works out.
 * The choices are kept in Settings.
 */

const GuideSettingsView = {
    _handlers: [],
    _renderToken: 0,   // a render whose forecast arrives after a newer render's is dropped

    /** Wire the card's controls and show the settings */
    init() {
        const card = document.getElementById('utilities-guide-settings');
        if (!card) return;

        [['gs-telescope', 'telescope'], ['gs-sensor', 'sensor'], ['gs-guide-camera', 'guideCamera']].forEach(([prefix, key]) => {
            Dropdown.wire(document.getElementById(`${prefix}-dropdown`), {
                label: document.getElementById(`${prefix}-label`),
                markSelected: true,
                onSelect: item => this._choose(key === 'telescope'
                    ? { telescope: item.dataset.value, ...this._rigGuideGear(item.dataset.value) }
                    : { [key]: item.dataset.value }),
            });
        });
        Dropdown.wire(document.getElementById('gs-guide-scope-dropdown'), {
            label: document.getElementById('gs-guide-scope-label'),
            markSelected: true,
            onSelect: item => this._choose({ offAxis: item.dataset.offAxis === 'true', guideScope: item.dataset.value }),
        });
        const G = APP_CONFIG.GUIDE_SETTINGS;
        this._fillFixed('gs-binning', APP_CONFIG.GUIDE_BINNINGS.map(bin => ({ value: bin, label: `Bin${bin}` })), 'binning', 1);
        this._fillFixed('gs-guide-rate', G.GUIDE_RATES.map(rate => ({ value: rate, label: `${rate}×` })), 'guideRate', G.DEFAULT_GUIDE_RATE);
        this._fillFixed('gs-mount', G.MOUNTS.map(m => ({ value: m.id, label: m.label })), 'mount', G.MOUNTS[0].id);

        const date = document.getElementById('gs-date');
        DateInput.set(date, TimeUtils.getTonightString());
        DateInput.attach(date, () => this.render());

        this.fillEquipmentMenus();
        const on = (type, handler) => {
            document.addEventListener(type, handler);
            this._handlers.push([type, handler]);
        };
        const refill = () => { this.fillEquipmentMenus(); this.render(); };
        on('telescopes-updated', refill);
        on('sensors-updated', refill);
        on('selected-location-changed', () => this.render());
        on('pinned-targets-updated', () => this.render());
        this.render();
    },

    destroy() {
        this._handlers.forEach(([type, handler]) => document.removeEventListener(type, handler));
        this._handlers = [];
    },

    /** The choices, each with its starting value until picked */
    _choices() {
        const G = APP_CONFIG.GUIDE_SETTINGS;
        const c = SettingsManager.getGuideSettingsChoices();
        return {
            telescope: c.telescope ?? '', sensor: c.sensor ?? '',
            offAxis: c.offAxis ?? false, guideScope: c.guideScope ?? '', guideCamera: c.guideCamera ?? '',
            binning: c.binning ?? 1, guideRate: c.guideRate ?? G.DEFAULT_GUIDE_RATE, mount: c.mount ?? G.MOUNTS[0].id,
        };
    },

    async _choose(changes) {
        await SettingsManager.setGuideSettingsChoices(changes);
        this.fillEquipmentMenus();
        this.render();
    },

    // An imaging telescope's own guide gear, from Manage Equipment (Issue #506)
    _rigGuideGear(telescope) {
        const rig = DataManager.guideRig(telescope);
        if (!rig) return {};
        return { offAxis: rig.offAxis, guideScope: rig.offAxis ? '' : (rig.scopeName ?? ''), guideCamera: rig.cameraName ?? '' };
    },

    /** A dropdown of fixed choices; values are numbers or ids as given */
    _fillFixed(prefix, choices, key, fallback) {
        const current = SettingsManager.getGuideSettingsChoices()[key] ?? fallback;
        const menu = document.getElementById(`${prefix}-menu`);
        menu.innerHTML = '';
        choices.forEach(({ value, label }) => {
            const item = document.createElement('div');
            item.className = 'astryx-dropdown-item';
            item.dataset.value = value;
            item.textContent = label;
            item.classList.toggle('selected', value === current);
            menu.appendChild(item);
        });
        document.getElementById(`${prefix}-label`).textContent = choices.find(c => c.value === current)?.label ?? '';
        Dropdown.wire(document.getElementById(`${prefix}-dropdown`), {
            label: document.getElementById(`${prefix}-label`),
            markSelected: true,
            onSelect: item => this._choose({ [key]: typeof fallback === 'number' ? Number(item.dataset.value) : item.dataset.value }),
        });
    },

    /**
     * The four equipment menus from Manage Equipment, imaging gear apart
     * from guide gear (Issue #506), each ending in "Manage equipment…";
     * a pick that no longer exists shows as not chosen
     */
    fillEquipmentMenus() {
        const c = this._choices();
        const lists = [
            { prefix: 'gs-telescope', names: Object.keys(DataManager.getImagingTelescopes()), picked: c.telescope, placeholder: 'Select telescope...', tab: 'telescopes' },
            { prefix: 'gs-sensor', names: Object.keys(DataManager.getImagingSensors()), picked: c.sensor, placeholder: 'Select camera...', tab: 'sensors' },
            { prefix: 'gs-guide-scope', names: Object.keys(DataManager.getGuideScopes()), picked: c.offAxis ? null : c.guideScope, placeholder: 'Select guide scope...', tab: 'telescopes', offAxis: c.offAxis },
            { prefix: 'gs-guide-camera', names: Object.keys(DataManager.getGuideCameras()), picked: c.guideCamera, placeholder: 'Select guide camera...', tab: 'sensors' },
        ];
        lists.forEach(({ prefix, names, picked, placeholder, tab, offAxis }) => {
            const menu = document.getElementById(`${prefix}-menu`);
            const label = document.getElementById(`${prefix}-label`);
            if (!menu || !label) return;
            menu.innerHTML = '';
            const items = [{ value: '', label: placeholder }];
            if (offAxis !== undefined) items.push({ value: '', label: EquipmentForm.OFF_AXIS_LABEL, offAxis: true });
            items.push(...names.map(name => ({ value: name, label: name })));
            items.forEach(({ value, label: text, offAxis: isOffAxis }) => {
                const item = document.createElement('div');
                item.className = 'astryx-dropdown-item';
                item.dataset.value = value;
                if (isOffAxis) item.dataset.offAxis = 'true';
                item.textContent = text;
                const selected = isOffAxis ? !!offAxis : (!offAxis && !!picked && value === picked);
                item.classList.toggle('selected', selected);
                menu.appendChild(item);
            });
            Dropdown.appendManageItem(menu, 'Manage equipment…', () => UIManager.openManageEquipmentModal(tab));
            label.textContent = offAxis ? EquipmentForm.OFF_AXIS_LABEL : (picked && names.includes(picked) ? picked : placeholder);
        });
    },

    /**
     * The scales, night and targets the sums need, or a message saying
     * what's missing: { input } or { message }
     */
    _gather() {
        const c = this._choices();
        const telescope = DataManager.getImagingTelescopes()[c.telescope];
        const sensor = DataManager.getImagingSensors()[c.sensor];
        const guideScope = c.offAxis ? telescope : DataManager.getGuideScopes()[c.guideScope];
        const guideCamera = DataManager.getGuideCameras()[c.guideCamera];
        const imagingScale = FOVCalculations.plateScale(telescope, sensor);
        const guideScaleBin1 = FOVCalculations.plateScale(guideScope, guideCamera);
        if (!imagingScale) return { message: 'Choose the imaging telescope and camera.' };
        if (!guideScaleBin1) return { message: 'Choose the guide scope (or Off-axis guider) and guide camera.' };

        const locationName = SettingsManager.getSelectedLocation();
        const location = DataManager.getLocation(locationName);
        if (!location) return { message: 'Choose a location in the sidebar.' };
        const date = DateInput.value(document.getElementById('gs-date'));
        if (!date) return { message: 'Enter a date.' };
        const timing = SeqPlanCalculations.calculateSessionTiming(date, location);
        if (!timing) return { message: 'The sun doesn\'t set that night at this location.' };

        const guideScale = guideScaleBin1 * c.binning;
        const { targets, leftOut, bodies } = this._placeTargets(DataManager.getPinnedTargets(), timing, location);
        const rms = LogAnalysisManager.usualGuideRms();
        return {
            input: {
                imagingScale, guideScale,
                guideRate: c.guideRate,
                mount: APP_CONFIG.GUIDE_SETTINGS.MOUNTS.find(m => m.id === c.mount),
                learnedCalibration: LogAnalysisManager.learnedCalibrationForScale(guideScale),
                learnedRms: rms.medianPx != null ? rms : null,
                targets,
                forecast: null,
                timeText: jd => TimeUtils.formatLocalTime(jdToDate(jd), location),
            },
            date, location, locationName, timing, leftOut, bodies,
        };
    },

    /**
     * The pinned targets for the sums, a planet or minor planet where it is
     * that night (Issue #514): its peak from its track, its Dec in the
     * middle of the night. A minor planet with no orbit is left out.
     * @returns {Object} { targets, leftOut (text for each target left out),
     *     bodies (the catalogue records whose orbits may need fetching) }
     */
    _placeTargets(pinned, timing, location) {
        const targets = [];
        const leftOut = [];
        const records = pinned.map(t => DataManager.getTarget(t.name) ?? t);
        pinned.forEach((t, i) => {
            const position = hasFixedPosition(records[i]) ? t : MinorPlanetOrbits.positionOf(records[i], location);
            if (!position) {
                leftOut.push(`${t.name} (${MinorPlanetOrbits.noPositionText(records[i])})`);
                return;
            }
            targets.push({
                name: t.name,
                decDeg: positionAt(position.ra, position.dec, (timing.duskJD + timing.dawnJD) / 2).dec,
                peakAltDeg: getPeakAltitude(timing.duskJD, timing.dawnJD, position.ra, position.dec, location.latitude, location.longitude).altitude,
                subS: SettingsManager.getSeqPlanExposure(t.name),
            });
        });
        return { targets, leftOut, bodies: records.filter(r => MinorPlanetOrbits.needsOrbit(r)) };
    },

    /**
     * Show the settings at once, then again with the night's forecast
     * when it arrives; Daily Visibility's forecast covers only the next
     * few nights
     */
    async render() {
        const report = document.getElementById('gs-report');
        if (!report) return;
        const token = ++this._renderToken;
        let gathered = this._gather();
        if (gathered.message) {
            report.innerHTML = `<p class="empty-message">${HtmlUtils.escapeHtml(gathered.message)}</p>`;
            return;
        }
        // Started before gathering again, so a missing orbit reads as being
        // fetched; the settings are worked out again when it arrives
        if (gathered.bodies.length > 0) {
            MinorPlanetOrbits.refresh(gathered.bodies).then(fetched => {
                if (fetched && token === this._renderToken) this.render();
            });
            gathered = this._gather();
        }
        this._show(gathered, 'Fetching the forecast…');
        const forecast = await this._forecast(gathered);
        if (token !== this._renderToken) return;
        gathered.input.forecast = forecast;
        this._show(gathered, forecast ? null
            : 'No forecast for this night, so wind and the Jet Stream aren\'t taken into account. Daily Visibility forecasts the next few nights.');
    },

    // The forecast's dark hours summed up, null without one
    async _forecast({ date, location, timing }) {
        const data = await DailyVisibilityView.fetchCloudData(location.latitude, location.longitude, date);
        if (!data) return null;
        const [year, month, day] = date.split('-').map(Number);
        const isDST = SettingsManager.isDSTOnDate(new Date(year, month - 1, day), location);
        const { startJD } = getNoonToNoonWindow(date, location.timezone, isDST);
        const hours = data.wind.map((windMph, i) => ({
            jd: startJD + i / 24,
            windMph,
            jetLevel: data.jet ? DailyVisibilityView.jetLevel(data.jet[i]) : null,
        }));
        return GuideSettingsCalculations.nightForecast(hours, timing.duskJD, timing.dawnJD);
    },

    _show({ input, date, locationName, leftOut }, note) {
        const esc = HtmlUtils.escapeHtml;
        const rows = GuideSettingsCalculations.settings(input);
        const targets = input.targets.length > 0
            ? input.targets.map(t => esc(t.name)).join(', ')
            : 'none pinned; pin the night\'s targets to check the calibration step against them';
        const scales = `Imaging ${input.imagingScale.toFixed(2)}"/px, guide ${input.guideScale.toFixed(2)}"/px`;
        document.getElementById('gs-report').innerHTML = `
            <p class="gs-summary">${esc(TimeUtils.formatDisplayDate(date))} at ${esc(locationName)} • ${scales} • Targets: ${targets}</p>
            ${leftOut.length > 0 ? `<p class="gs-summary">Left out, no position: ${esc(leftOut.join(', '))}</p>` : ''}
            ${note ? `<p class="gs-summary">${esc(note)}</p>` : ''}
            <table class="session-table gs-table">
                <thead><tr><th>Setting</th><th>Starting point</th><th>Why</th></tr></thead>
                <tbody>${rows.map(r => `<tr><td>${esc(r.setting)}</td><td class="gs-value">${esc(r.value)}</td><td>${esc(r.reason)}</td></tr>`).join('')}</tbody>
            </table>
            <p class="gs-summary">Starting points: refine them from the guide graph and from Log Analysis.</p>`;
    },
};
